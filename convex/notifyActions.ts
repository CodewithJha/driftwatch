"use node";
import { v } from "convex/values";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  createConnectLink,
  createGithubIssue,
  listConnections,
  listGithubIssues,
  sendSlackMessage,
  type ConnectionSummary,
} from "./composioClient";
import {
  GITHUB_LABELS,
  githubBody,
  githubTitle,
  slackChannel,
  slackText,
  splitRepo,
  type AlertContext,
} from "./lib/alertBody";
import {
  SLACK_INVITE_REASON,
  classifyResult,
  classifyThrown,
  isConfigBug,
  type Classified,
} from "./lib/composioResult";
import { ALERT_RETRY_DELAYS_MS, CONNECT_RETRY_GUARD_MS, MAX_ALERT_ATTEMPTS } from "./lib/constants";
import { fail } from "./lib/errors";
import { captureAction } from "./lib/sentryNode";
import { withSentry } from "./lib/withSentry";

/** On a retry the previous attempt may have created the issue before its result was recorded. */
async function findExistingIssue(
  who: { userId: string; connectedAccountId?: string },
  c: AlertContext,
): Promise<string | undefined> {
  const { owner, repo } = splitRepo(c.channel.target);
  const res = await listGithubIssues(who, { owner, repo, labels: GITHUB_LABELS.slice(0, 1) });
  if (res.successful !== true) return undefined;
  const marker = `<!-- driftwatch:${c.change._id} -->`;
  const hit = (node: unknown, depth: number): string | undefined => {
    if (depth > 5 || node === null || typeof node !== "object") return undefined;
    if (Array.isArray(node)) {
      for (const n of node) {
        const f = hit(n, depth + 1);
        if (f) return f;
      }
      return undefined;
    }
    const o = node as Record<string, unknown>;
    if (typeof o["body"] === "string" && o["body"].includes(marker)) {
      const u = o["html_url"];
      return typeof u === "string" ? u : "";
    }
    for (const v of Object.values(o)) {
      const f = hit(v, depth + 1);
      if (f !== undefined) return f;
    }
    return undefined;
  };
  let data = res.data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data) as unknown;
    } catch {
      return undefined;
    }
  }
  return hit(data, 0);
}

const LABEL_FAILURE = /label|\b422\b|validation failed/i;

type Delivery = { outcome: Classified; thrown?: unknown };

async function deliver(c: AlertContext): Promise<Delivery> {
  const who = {
    userId: c.channel.composioUserId,
    ...(c.channel.connectedAccountId ? { connectedAccountId: c.channel.connectedAccountId } : {}),
  };
  try {
    if (c.channel.type === "slack") {
      const res = await sendSlackMessage(who, {
        channel: slackChannel(c.channel.target, process.env.SLACK_CHANNEL_IDS ?? ""),
        text: slackText(c),
      });
      return { outcome: classifyResult("slack", res, process.env.SLACK_WORKSPACE_URL ?? "") };
    }
    const { owner, repo } = splitRepo(c.channel.target);
    const issue = { owner, repo, title: githubTitle(c), body: githubBody(c) };
    if (c.attempt > 1) {
      const existing = await findExistingIssue(who, c);
      if (existing !== undefined) {
        return { outcome: { kind: "sent", ...(existing ? { externalUrl: existing } : {}) } };
      }
    }
    let res = await createGithubIssue(who, { ...issue, labels: GITHUB_LABELS });
    // Labels are best effort (API F-3): retry once without them inside the same attempt.
    if (!res.successful && LABEL_FAILURE.test(res.error ?? "")) {
      res = await createGithubIssue(who, issue);
    }
    return { outcome: classifyResult("github", res) };
  } catch (e) {
    return { outcome: classifyThrown(e), thrown: e };
  }
}

export const sendAlert = internalAction({
  args: { alertId: v.id("alerts") },
  handler: withSentry(
    "notifyActions.sendAlert",
    async (ctx: ActionCtx, { alertId }: { alertId: Id<"alerts"> }): Promise<null> => {
      const begin = await ctx.runMutation(internal.notify.beginAlertAttempt, { alertId });
      if (!begin.proceed) return null;
      const { attempt, channelId } = begin;
      const { outcome, thrown } = await deliver(begin);
      if (isConfigBug(thrown)) {
        captureAction(thrown, { tags: { op: "notifyActions.sendAlert", configBug: "true" } });
      }

      if (outcome.kind === "sent") {
        await ctx.runMutation(internal.notify.markAlert, {
          alertId,
          status: "sent",
          attempts: attempt,
          sentAt: Date.now(),
          ...(outcome.externalUrl ? { externalUrl: outcome.externalUrl } : {}),
        });
        return null;
      }
      if (outcome.kind === "auth") {
        await ctx.runMutation(internal.notify.markAlert, {
          alertId,
          status: "failed",
          attempts: attempt,
          error: outcome.reason,
        });
        await ctx.runMutation(internal.notify.setConnection, {
          channelId,
          connection: "error",
          lastError: outcome.reason,
        });
        return null;
      }
      if (outcome.kind === "retry" && attempt < MAX_ALERT_ATTEMPTS) {
        const delay =
          ALERT_RETRY_DELAYS_MS[attempt - 1] ??
          ALERT_RETRY_DELAYS_MS[ALERT_RETRY_DELAYS_MS.length - 1] ??
          0;
        await ctx.runMutation(internal.notify.markAlert, {
          alertId,
          status: "pending",
          attempts: attempt,
          nextAttemptAt: Date.now() + delay,
          error: outcome.reason,
        });
        await ctx.scheduler.runAfter(delay, internal.notifyActions.sendAlert, { alertId });
        return null;
      }
      await ctx.runMutation(internal.notify.markAlert, {
        alertId,
        status: "failed",
        attempts: attempt,
        error: outcome.reason,
      });
      if (outcome.kind === "fatal" && outcome.reason === SLACK_INVITE_REASON) {
        await ctx.runMutation(internal.notify.setConnection, {
          channelId,
          connection: "active",
          lastError: outcome.reason,
        });
      }
      return null;
    },
  ),
});

export const startConnect = action({
  args: { ownerKey: v.string(), channelId: v.id("alertChannels") },
  handler: withSentry(
    "notifyActions.startConnect",
    async (
      ctx: ActionCtx,
      { ownerKey, channelId }: { ownerKey: string; channelId: Id<"alertChannels"> },
    ): Promise<{ redirectUrl: string | null }> => {
      const channel = await ctx.runQuery(internal.notify.channelForConnect, {
        ownerKey,
        channelId,
      });
      if (
        channel.connection === "pending" &&
        Date.now() - channel.patchedAt < CONNECT_RETRY_GUARD_MS
      ) {
        throw fail("STATE_CONFLICT", "A connection is already in progress");
      }
      // Composio refuses a second link while an account is active, so adopt the existing one.
      let existing: ConnectionSummary[] = [];
      try {
        existing = await listConnections(channel.type, channel.composioUserId);
      } catch {
        // A failed lookup falls through to the normal link request.
      }
      const active = existing.find((i) => i.status === "ACTIVE");
      if (active) {
        await ctx.runMutation(internal.notify.setConnection, {
          channelId,
          connection: "active",
          connectedAccountId: active.id,
        });
        return { redirectUrl: null };
      }
      const appUrl = (process.env.APP_URL ?? "").replace(/\/+$/, "");
      let link: { id: string; redirectUrl: string };
      try {
        link = await createConnectLink(
          channel.type,
          channel.composioUserId,
          appUrl ? `${appUrl}/settings?channel=${channelId}` : undefined,
        );
      } catch (cause) {
        throw Object.assign(fail("UPSTREAM_FAILED", "Could not start the connection"), { cause });
      }
      await ctx.runMutation(internal.notify.setConnection, { channelId, connection: "pending" });
      return { redirectUrl: link.redirectUrl };
    },
  ),
});

type Connection = "none" | "pending" | "active" | "error";

const STATUS_REASON: Record<string, string> = {
  EXPIRED: "Connection expired",
  FAILED: "Connection failed",
  INACTIVE: "connection disabled",
  REVOKED: "Connection revoked",
};

export function mapConnection(
  items: ConnectionSummary[],
  current: Connection,
): { connection: Connection; connectedAccountId?: string; lastError?: string } {
  const active = items.find((i) => i.status === "ACTIVE");
  if (active) return { connection: "active", connectedAccountId: active.id };
  const latest = items[0];
  if (!latest) return { connection: current };
  // A fresh link stays INITIALIZING until the user opens it, then INITIATED until they approve.
  if (latest.status === "INITIALIZING" || latest.status === "INITIATED") {
    return { connection: "pending" };
  }
  return {
    connection: "error",
    lastError: latest.reason ?? STATUS_REASON[latest.status] ?? "Connection error",
  };
}

export const refreshConnection = action({
  args: { ownerKey: v.string(), channelId: v.id("alertChannels") },
  handler: withSentry(
    "notifyActions.refreshConnection",
    async (
      ctx: ActionCtx,
      { ownerKey, channelId }: { ownerKey: string; channelId: Id<"alertChannels"> },
    ): Promise<{ connection: Connection }> => {
      const channel = await ctx.runQuery(internal.notify.channelForConnect, {
        ownerKey,
        channelId,
      });
      let items: ConnectionSummary[];
      try {
        items = await listConnections(channel.type, channel.composioUserId);
      } catch (cause) {
        throw Object.assign(fail("UPSTREAM_FAILED", "Could not check the connection"), { cause });
      }
      const next = mapConnection(items, channel.connection);
      if (
        next.connection !== channel.connection ||
        (next.connectedAccountId && next.connectedAccountId !== channel.connectedAccountId)
      ) {
        await ctx.runMutation(internal.notify.setConnection, { channelId, ...next });
      }
      return { connection: next.connection };
    },
  ),
});
