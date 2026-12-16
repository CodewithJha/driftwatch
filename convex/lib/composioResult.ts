import { truncate } from "./alertBody";
import { redactTokens } from "./redact";

export type ComposioResult = {
  data?: unknown;
  error?: string | null;
  successful?: boolean;
  logId?: string;
};

export type Classified =
  | { kind: "sent"; externalUrl?: string }
  | { kind: "retry"; reason: string }
  | { kind: "auth"; reason: string }
  | { kind: "fatal"; reason: string };

export const SLACK_INVITE_REASON = "Invite the connected user to the channel";

const MAX_REASON = 300;
const clean = (s: string) => truncate(redactTokens(s), MAX_REASON);

const AUTH = [
  "bad credentials",
  "401",
  "403",
  "unauthorized",
  "forbidden",
  "resource not accessible",
  "not connected",
  "no connected account",
  "revoked",
  "expired",
  "invalid_auth",
  "token_revoked",
  "account_inactive",
];
const SLACK_INVITE = ["not_in_channel", "channel_not_found", "channel_is_archived"];
const FATAL = [
  "not found",
  "must have push access",
  "issues are disabled",
  "410",
  "team_not_found",
  "missing_scope",
  "invalid_arguments",
  "validation failed",
];
const TRANSIENT = [
  "rate limit",
  "rate_limited",
  "ratelimited",
  "429",
  "timeout",
  "timed out",
  "502",
  "503",
  "504",
  "bad gateway",
  "service unavailable",
  "gateway",
  "econnreset",
  "econnrefused",
  "enotfound",
  "fetch failed",
  "network",
  "socket",
];

const has = (text: string, needles: string[]) =>
  needles.some((n) => (/^\d+$/.test(n) ? new RegExp(`\\b${n}\\b`).test(text) : text.includes(n)));

function messageOf(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return "";
}

/** Finds `html_url` in the tool data, searching the documented nesting levels. */
export function extractIssueUrl(res: ComposioResult): string | undefined {
  const seen = new Set<unknown>();
  const visit = (node: unknown, depth: number): string | undefined => {
    if (depth > 4 || node === null || typeof node !== "object" || seen.has(node)) return undefined;
    seen.add(node);
    const o = node as Record<string, unknown>;
    const direct = o["html_url"];
    if (typeof direct === "string" && /^https:\/\//.test(direct)) return direct;
    for (const key of ["details", "response_data", "data"]) {
      const found = visit(o[key], depth + 1);
      if (found) return found;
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
  return visit(data, 0);
}

function classifyText(text: string, raw: string): Classified {
  const lower = text.toLowerCase();
  if (has(lower, SLACK_INVITE)) {
    return { kind: "fatal", reason: SLACK_INVITE_REASON };
  }
  if (has(lower, AUTH)) return { kind: "auth", reason: clean(raw) };
  if (has(lower, TRANSIENT)) return { kind: "retry", reason: clean(raw) };
  if (has(lower, FATAL)) return { kind: "fatal", reason: clean(raw) };
  return { kind: "retry", reason: clean(raw) };
}

/** Builds a Slack message permalink from the send response (channel id and ts) and the workspace url. */
export function slackPermalink(res: ComposioResult, workspaceUrl: string): string | undefined {
  const base = workspaceUrl.trim().replace(/\/+$/, "");
  if (!/^https:\/\//.test(base)) return undefined;
  let data = res.data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data) as unknown;
    } catch {
      return undefined;
    }
  }
  let channel: string | undefined;
  let ts: string | undefined;
  const visit = (node: unknown, depth: number) => {
    if (depth > 4 || node === null || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    const msgTs = typeof o["ts"] === "string" ? o["ts"] : undefined;
    const ch = typeof o["channel"] === "string" ? o["channel"] : undefined;
    if (!ts && msgTs && /^\d+\.\d+$/.test(msgTs)) ts = msgTs;
    if (!channel && ch && /^[CGD][A-Z0-9]+$/.test(ch)) channel = ch;
    for (const key of ["message", "details", "response_data", "data"]) visit(o[key], depth + 1);
  };
  visit(data, 0);
  if (!channel || !ts) return undefined;
  return `${base}/archives/${channel}/p${ts.replace(".", "")}`;
}

/** Maps a returned (non-throwing) tool result to a dispatch decision. API 5.7. */
export function classifyResult(
  type: "github" | "slack",
  res: ComposioResult,
  workspaceUrl = "",
): Classified {
  if (res.successful === true) {
    if (type === "github") return { kind: "sent", externalUrl: extractIssueUrl(res) };
    const link = slackPermalink(res, workspaceUrl);
    return link ? { kind: "sent", externalUrl: link } : { kind: "sent" };
  }
  const raw = res.error ?? (typeof res.data === "string" ? res.data : "") ?? "";
  return classifyText(
    raw === "" ? "tool reported failure" : raw,
    raw === "" ? "tool reported failure" : raw,
  );
}

/** Maps a thrown error to a dispatch decision. */
export function classifyThrown(err: unknown): Classified {
  const name = err instanceof Error ? err.name : "";
  const msg = messageOf(err);
  if (
    name === "ComposioRequestCancelledError" ||
    name === "AbortError" ||
    name === "TimeoutError"
  ) {
    return { kind: "retry", reason: "timeout" };
  }
  if (name === "ComposioToolVersionRequiredError") {
    return { kind: "fatal", reason: "Composio tool version is not configured" };
  }
  if (name === "ComposioToolNotFoundError") {
    return { kind: "fatal", reason: "Composio tool not found" };
  }
  if (name === "ComposioConnectedAccountNotFoundError") {
    return { kind: "auth", reason: "account not connected" };
  }
  return classifyText(msg, msg === "" ? "unknown error" : msg);
}

/** Config bugs are the only failures that deserve a Sentry error; the rest are expected operations. */
export const isConfigBug = (err: unknown): boolean =>
  err instanceof Error &&
  (err.name === "ComposioToolVersionRequiredError" || err.name === "ComposioToolNotFoundError");
