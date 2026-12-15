import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { AlertContext } from "./lib/alertBody";
import { canSee, readOwner, requireOwner } from "./lib/auth";
import { utcDay } from "./lib/budgetState";
import {
  ALERT_CLAIM_TTL_MS,
  ALERT_STALE_CLAIM_MS,
  MAX_ALERTS_PER_DAY,
  MAX_ALERT_ATTEMPTS,
  MAX_CHANNELS_PER_OWNER,
} from "./lib/constants";
import { fail } from "./lib/errors";
import { sanitizeError } from "./lib/redact";
import { relevant } from "./lib/relevance";
import { sweepStalledWork } from "./scan";

const SWEEP_BATCH = 20;
const SWEEP_AFTER_MS = 60_000;
const SWEEP_STAGGER_MS = 2_000;
const CANDIDATE_CHANNELS = 200;
const DIFF_LINES = 40;

const GITHUB_TARGET = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;
const SLACK_ID_TARGET = /^[CG][A-Z0-9]{8,}$/;
const SLACK_NAME_TARGET = /^#?[a-z0-9._-]{1,80}$/;

const channelType = v.union(v.literal("github"), v.literal("slack"));
const connectionState = v.union(
  v.literal("none"),
  v.literal("pending"),
  v.literal("active"),
  v.literal("error"),
);
const alertStatus = v.union(
  v.literal("pending"),
  v.literal("sent"),
  v.literal("failed"),
  v.literal("skipped"),
);
const skipReason = v.union(
  v.literal("rate_limited"),
  v.literal("channel_disabled"),
  v.literal("not_connected"),
  v.literal("not_relevant"),
);

export type ChannelRow = {
  _id: Id<"alertChannels">;
  type: "github" | "slack";
  target: string;
  connection: Doc<"alertChannels">["connection"];
  enabled: boolean;
  alertsToday: number;
  lastError?: string;
};

export type BeginAttempt =
  | { proceed: false; reason: "not_pending" | "channel_disabled" | "in_flight" }
  | ({ proceed: true; channelId: Id<"alertChannels"> } & AlertContext);

export const isValidTarget = (type: "github" | "slack", target: string): boolean =>
  type === "github"
    ? GITHUB_TARGET.test(target)
    : SLACK_ID_TARGET.test(target) || SLACK_NAME_TARGET.test(target);

async function ownedChannel(
  ctx: QueryCtx,
  ownerKey: string,
  channelId: Id<"alertChannels">,
): Promise<Doc<"alertChannels">> {
  const channel = await ctx.db.get(channelId);
  if (!channel) throw fail("NOT_FOUND", "Channel not found");
  if (channel.ownerKey !== ownerKey) throw fail("FORBIDDEN", "Not your channel");
  return channel;
}

export const channels = query({
  args: { ownerKey: v.string() },
  handler: async (ctx, { ownerKey }): Promise<ChannelRow[]> => {
    const owner = await readOwner(ctx, ownerKey);
    if (!owner) return [];
    const today = utcDay(Date.now());
    const rows = await ctx.db
      .query("alertChannels")
      .withIndex("by_owner", (q) => q.eq("ownerKey", owner.ownerKey))
      .take(MAX_CHANNELS_PER_OWNER + 4);
    return rows.map((c) => ({
      _id: c._id,
      type: c.type,
      target: c.target,
      connection: c.connection,
      enabled: c.enabled,
      alertsToday: c.quotaDay === today ? c.alertsToday : 0,
      ...(c.lastError !== undefined ? { lastError: c.lastError } : {}),
    }));
  },
});

export const alertsForChange = query({
  args: { ownerKey: v.string(), changeId: v.id("changes") },
  handler: async (ctx, { ownerKey, changeId }) => {
    const owner = await readOwner(ctx, ownerKey);
    if (!owner) return [];
    const rows = await ctx.db
      .query("alerts")
      .withIndex("by_change", (q) => q.eq("changeId", changeId))
      .take(50);
    const out = [];
    for (const a of rows) {
      const channel = await ctx.db.get(a.channelId);
      if (!channel || channel.ownerKey !== owner.ownerKey) continue;
      out.push({
        _id: a._id,
        channelId: a.channelId,
        channelType: channel.type,
        target: channel.target,
        status: a.status,
        attempts: a.attempts,
        ...(a.nextAttemptAt !== undefined ? { nextAttemptAt: a.nextAttemptAt } : {}),
        ...(a.externalUrl !== undefined ? { externalUrl: a.externalUrl } : {}),
        ...(a.skipReason !== undefined ? { skipReason: a.skipReason } : {}),
        ...(a.error !== undefined ? { error: a.error } : {}),
        ...(a.sentAt !== undefined ? { sentAt: a.sentAt } : {}),
      });
    }
    return out;
  },
});

export const saveChannel = mutation({
  args: { ownerKey: v.string(), type: channelType, target: v.string() },
  handler: async (ctx, { ownerKey, type, target }): Promise<{ channelId: Id<"alertChannels"> }> => {
    const owner = await requireOwner(ctx, ownerKey);
    const trimmed = target.trim();
    if (!isValidTarget(type, trimmed)) {
      throw fail("INVALID_ARGUMENT", type === "github" ? "Use owner/repo" : "Use a Slack channel");
    }
    const rows = await ctx.db
      .query("alertChannels")
      .withIndex("by_owner", (q) => q.eq("ownerKey", owner.ownerKey))
      .take(MAX_CHANNELS_PER_OWNER + 1);
    const existing = rows.find((c) => c.type === type && c.target === trimmed);
    if (existing) return { channelId: existing._id };
    if (rows.length >= MAX_CHANNELS_PER_OWNER) {
      throw fail("INVALID_ARGUMENT", `At most ${MAX_CHANNELS_PER_OWNER} channels`);
    }
    const now = Date.now();
    const channelId = await ctx.db.insert("alertChannels", {
      ownerKey: owner.ownerKey,
      type,
      target: trimmed,
      composioUserId: "dw_" + owner.ownerKey,
      connection: "none",
      enabled: false,
      alertsToday: 0,
      quotaDay: utcDay(now),
      patchedAt: now,
    });
    return { channelId };
  },
});

export const setEnabled = mutation({
  args: { ownerKey: v.string(), channelId: v.id("alertChannels"), enabled: v.boolean() },
  handler: async (ctx, { ownerKey, channelId, enabled }): Promise<null> => {
    const owner = await requireOwner(ctx, ownerKey);
    const channel = await ownedChannel(ctx, owner.ownerKey, channelId);
    if (enabled && channel.connection !== "active") {
      throw fail("STATE_CONFLICT", "Connect the channel first");
    }
    await ctx.db.patch(channelId, { enabled, patchedAt: Date.now() });
    return null;
  },
});

export const channelForConnect = internalQuery({
  args: { ownerKey: v.string(), channelId: v.id("alertChannels") },
  handler: async (ctx, { ownerKey, channelId }) => {
    const c = await ownedChannel(ctx, ownerKey, channelId);
    return {
      type: c.type,
      composioUserId: c.composioUserId,
      connection: c.connection,
      patchedAt: c.patchedAt ?? c._creationTime,
      ...(c.connectedAccountId !== undefined ? { connectedAccountId: c.connectedAccountId } : {}),
    };
  },
});

export const setConnection = internalMutation({
  args: {
    channelId: v.id("alertChannels"),
    connection: connectionState,
    connectedAccountId: v.optional(v.string()),
    lastError: v.optional(v.string()),
  },
  handler: async (ctx, a): Promise<null> => {
    const channel = await ctx.db.get(a.channelId);
    if (!channel) return null;
    await ctx.db.patch(a.channelId, {
      connection: a.connection,
      patchedAt: Date.now(),
      lastError: a.lastError === undefined ? undefined : sanitizeError(a.lastError),
      ...(a.connectedAccountId !== undefined ? { connectedAccountId: a.connectedAccountId } : {}),
    });
    return null;
  },
});

type EnsureResult = { alertId: Id<"alerts">; created: boolean; status: Doc<"alerts">["status"] };

/** Reads by_change_channel, then inserts: one mutation, so a repeat call never creates a second row. */
async function ensureAlert(
  ctx: MutationCtx,
  changeId: Id<"changes">,
  channel: Doc<"alertChannels">,
  now: number,
): Promise<EnsureResult> {
  const existing = await ctx.db
    .query("alerts")
    .withIndex("by_change_channel", (q) => q.eq("changeId", changeId).eq("channelId", channel._id))
    .unique();
  if (existing) return { alertId: existing._id, created: false, status: existing.status };

  if (channel.connection !== "active") {
    const alertId = await ctx.db.insert("alerts", {
      changeId,
      channelId: channel._id,
      status: "skipped",
      skipReason: "not_connected",
      attempts: 0,
      createdAt: now,
    });
    return { alertId, created: true, status: "skipped" };
  }
  const today = utcDay(now);
  const used = channel.quotaDay === today ? channel.alertsToday : 0;
  if (used >= MAX_ALERTS_PER_DAY) {
    const alertId = await ctx.db.insert("alerts", {
      changeId,
      channelId: channel._id,
      status: "skipped",
      skipReason: "rate_limited",
      attempts: 0,
      createdAt: now,
    });
    return { alertId, created: true, status: "skipped" };
  }
  await ctx.db.patch(channel._id, { alertsToday: used + 1, quotaDay: today });
  const alertId = await ctx.db.insert("alerts", {
    changeId,
    channelId: channel._id,
    status: "pending",
    attempts: 0,
    nextAttemptAt: now,
    createdAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.notifyActions.sendAlert, { alertId });
  return { alertId, created: true, status: "pending" };
}

/** Severity threshold and origin (BACKEND 8.1 step 1). Seeded rows never alert. */
const alertable = (c: Doc<"changes">) =>
  c.severity === "high" && (c.origin === "scan" || c.origin === "demo");

export const dispatchAlerts = internalMutation({
  args: { changeId: v.id("changes") },
  handler: async (ctx, { changeId }): Promise<{ created: number; skipped: number }> => {
    const change = await ctx.db.get(changeId);
    if (!change || !alertable(change)) return { created: 0, skipped: 0 };
    const site = await ctx.db.get(change.siteId);
    if (!site) return { created: 0, skipped: 0 };
    const now = Date.now();
    const candidates = await ctx.db.query("alertChannels").take(CANDIDATE_CHANNELS);
    const stacks = new Map<string, Doc<"stacks"> | null>();
    let created = 0;
    let skipped = 0;
    for (const channel of candidates) {
      if (!channel.enabled) continue;
      const own = site.ownerKey === channel.ownerKey;
      if (!own) {
        if (!canSee(site.ownerKey, channel.ownerKey)) continue;
        if (!stacks.has(channel.ownerKey)) {
          stacks.set(
            channel.ownerKey,
            await ctx.db
              .query("stacks")
              .withIndex("by_owner", (q) => q.eq("ownerKey", channel.ownerKey))
              .unique(),
          );
        }
        if (!site.alertAll && !relevant(change, stacks.get(channel.ownerKey))) continue;
      }
      const r = await ensureAlert(ctx, changeId, channel, now);
      if (!r.created) continue;
      if (r.status === "pending") created++;
      else skipped++;
    }
    return { created, skipped };
  },
});

export const createAlertIfNeeded = internalMutation({
  args: { changeId: v.id("changes"), channelId: v.id("alertChannels") },
  handler: async (ctx, { changeId, channelId }) => {
    const channel = await ctx.db.get(channelId);
    if (!channel) throw fail("NOT_FOUND", "Channel not found");
    if (!(await ctx.db.get(changeId))) throw fail("NOT_FOUND", "Change not found");
    const { alertId, created } = await ensureAlert(ctx, changeId, channel, Date.now());
    return { alertId, created };
  },
});

async function buildContext(
  ctx: QueryCtx,
  alert: Doc<"alerts">,
  channel: Doc<"alertChannels">,
  attempt: number,
): Promise<AlertContext | null> {
  const change = await ctx.db.get(alert.changeId);
  if (!change) return null;
  const diff = await ctx.db
    .query("changeDiffs")
    .withIndex("by_change", (q) => q.eq("changeId", change._id))
    .unique();
  const diffPreview = (diff?.diffText ?? change.diffPreview)
    .split("\n")
    .slice(0, DIFF_LINES)
    .join("\n");
  const base = (process.env.APP_URL ?? "").replace(/\/+$/, "");
  return {
    attempt,
    change: {
      _id: change._id,
      siteName: change.siteName,
      pageUrl: change.pageUrl,
      severity: change.severity,
      title: change.title,
      summary: change.summary,
      detectedAt: change.detectedAt,
    },
    items: change.items,
    diffPreview,
    migrationLinks: change.migrationLinks,
    channel: {
      type: channel.type,
      target: channel.target,
      composioUserId: channel.composioUserId,
      ...(channel.connectedAccountId !== undefined
        ? { connectedAccountId: channel.connectedAccountId }
        : {}),
    },
    changeUrl: base === "" ? "" : `${base}/c/${change._id}`,
  };
}

export const getAlertContext = internalQuery({
  args: { alertId: v.id("alerts") },
  handler: async (ctx, { alertId }): Promise<AlertContext | null> => {
    const alert = await ctx.db.get(alertId);
    if (!alert) return null;
    const channel = await ctx.db.get(alert.channelId);
    return channel ? buildContext(ctx, alert, channel, alert.attempts) : null;
  },
});

/** Claims the alert for one attempt. A concurrent or repeated call gets `in_flight`. */
export const beginAlertAttempt = internalMutation({
  args: { alertId: v.id("alerts") },
  handler: async (ctx, { alertId }): Promise<BeginAttempt> => {
    const alert = await ctx.db.get(alertId);
    if (!alert || alert.status !== "pending") return { proceed: false, reason: "not_pending" };
    const now = Date.now();
    const channel = await ctx.db.get(alert.channelId);
    if (!channel || !channel.enabled) {
      await ctx.db.patch(alertId, {
        status: "skipped",
        skipReason: "channel_disabled",
        claimedAt: undefined,
        nextAttemptAt: undefined,
      });
      return { proceed: false, reason: "channel_disabled" };
    }
    if (alert.claimedAt !== undefined && now - alert.claimedAt < ALERT_CLAIM_TTL_MS) {
      return { proceed: false, reason: "in_flight" };
    }
    const attempt = alert.attempts + 1;
    const context = await buildContext(ctx, alert, channel, attempt);
    if (!context) {
      await ctx.db.patch(alertId, {
        status: "failed",
        error: "change no longer exists",
        claimedAt: undefined,
        nextAttemptAt: undefined,
      });
      return { proceed: false, reason: "not_pending" };
    }
    await ctx.db.patch(alertId, { claimedAt: now, lastAttemptAt: now, attempts: attempt });
    return { proceed: true, channelId: channel._id, ...context };
  },
});

export const markAlert = internalMutation({
  args: {
    alertId: v.id("alerts"),
    status: alertStatus,
    attempts: v.optional(v.number()),
    nextAttemptAt: v.optional(v.number()),
    externalUrl: v.optional(v.string()),
    error: v.optional(v.string()),
    sentAt: v.optional(v.number()),
    skipReason: v.optional(skipReason),
  },
  handler: async (ctx, a): Promise<null> => {
    const alert = await ctx.db.get(a.alertId);
    if (!alert) return null;
    // A sent or skipped row never regresses, and a late retry cannot revive a failed one.
    if (alert.status === "sent" || alert.status === "skipped") return null;
    if (alert.status === "failed" && a.status === "pending") return null;
    await ctx.db.patch(a.alertId, {
      status: a.status,
      claimedAt: undefined,
      attempts: a.attempts ?? alert.attempts,
      nextAttemptAt: a.status === "pending" ? a.nextAttemptAt : undefined,
      ...(a.externalUrl !== undefined ? { externalUrl: a.externalUrl } : {}),
      ...(a.error !== undefined ? { error: sanitizeError(a.error) } : {}),
      ...(a.status === "sent" ? { sentAt: a.sentAt ?? Date.now() } : {}),
      ...(a.skipReason !== undefined ? { skipReason: a.skipReason } : {}),
    });
    return null;
  },
});

/** Cron target (BACKEND 8.3): re-queues stalled alerts, extractions and runs. */
export const sweepStalled = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ extractions: number; alerts: number; runs: number }> => {
    const now = Date.now();
    const { runs, extractions } = await sweepStalledWork(ctx, now);
    const due = await ctx.db
      .query("alerts")
      .withIndex("by_status_next", (q) =>
        q.eq("status", "pending").lte("nextAttemptAt", now - SWEEP_AFTER_MS),
      )
      .take(SWEEP_BATCH);
    let alerts = 0;
    for (const a of due) {
      const claimAge = a.claimedAt === undefined ? Infinity : now - a.claimedAt;
      if (a.claimedAt !== undefined && claimAge >= ALERT_STALE_CLAIM_MS) {
        await ctx.db.patch(a._id, { claimedAt: undefined });
      }
      if (claimAge < ALERT_CLAIM_TTL_MS) continue;
      if (a.attempts >= MAX_ALERT_ATTEMPTS) {
        await ctx.db.patch(a._id, {
          status: "failed",
          claimedAt: undefined,
          nextAttemptAt: undefined,
          error: a.error ?? "delivery did not complete",
        });
        continue;
      }
      await ctx.scheduler.runAfter(alerts * SWEEP_STAGGER_MS, internal.notifyActions.sendAlert, {
        alertId: a._id,
      });
      alerts++;
    }
    return { extractions, alerts, runs };
  },
});
