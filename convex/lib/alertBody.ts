import type { Id } from "../_generated/dataModel";
import { redactTokens } from "./redact";
import type { ChangeItem, Severity } from "./validators";

export type AlertChannelType = "github" | "slack";

export type AlertContext = {
  attempt: number;
  change: {
    _id: Id<"changes">;
    siteName: string;
    pageUrl: string;
    severity: Severity;
    title: string;
    summary: string;
    detectedAt: number;
  };
  items: ChangeItem[];
  diffPreview: string;
  migrationLinks: Array<{ url: string; title?: string; description?: string }>;
  channel: {
    type: AlertChannelType;
    target: string;
    composioUserId: string;
    connectedAccountId?: string;
  };
  changeUrl: string;
};

export const GITHUB_TITLE_MAX = 120;
export const GITHUB_BODY_MAX = 6_000;
export const SLACK_TEXT_MAX = 2_000;
export const DIFF_LINES_MAX = 40;
export const GITHUB_LABELS = ["driftwatch", "breaking-change"];

const SUMMARY_MAX = 1_000;
const QUOTE_MAX = 500;
const FIX_MAX = 500;
const LINK_TEXT_MAX = 120;
const MAX_LINKS = 3;
const ZWSP = "\u200b";

/** Drops control characters except newline and tab. */
export function stripControl(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if (c === 0x0a || c === 0x09 || (c >= 0x20 && c !== 0x7f && !(c >= 0x80 && c <= 0x9f))) {
      out += ch;
    }
  }
  return out;
}

const oneLine = (s: string) => stripControl(s).replace(/\s+/g, " ").trim();

export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 1)).trimEnd() + "\u2026";
}

/** Removes Slack control sequences and broadcast mentions that scraped text could use to ping people. */
export function stripSlackControl(s: string): string {
  return s
    .replace(/<![^>]*>/g, "")
    .replace(/<![A-Za-z]*/g, "")
    .replace(/@(channel|here|everyone)\b/gi, "$1");
}

/** Text that came from a scraped page, made inert for Markdown: no HTML, no mentions. */
export function inertText(s: string): string {
  return stripSlackControl(stripControl(s))
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/@(?=[A-Za-z0-9_])/g, "@" + ZWSP)
    .replace(/[`*_[\]|]/g, (m) => "\\" + m);
}

export { redactTokens };

/** http(s) only, and safe to place inside a Markdown link destination. */
export function safeUrl(raw: string): string | undefined {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return undefined;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
  return u.href.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/[<>`]/g, encodeURIComponent);
}

/** A fence longer than the longest backtick run inside the content, so the content cannot close it. */
export function fenceFor(content: string): string {
  const longest = Math.max(0, ...(content.match(/`+/g) ?? []).map((m) => m.length));
  return "`".repeat(Math.max(3, longest + 1));
}

function fenced(content: string, lang: string): string {
  const fence = fenceFor(content);
  return `${fence}${lang}\n${content}\n${fence}`;
}

const SEVERITY_LABEL: Record<Severity, string> = { high: "High", medium: "Medium", low: "Low" };

export function githubTitle(ctx: AlertContext): string {
  const site = oneLine(ctx.change.siteName);
  const title = oneLine(ctx.change.title);
  return truncate(`[Driftwatch] ${site}: ${title}`, GITHUB_TITLE_MAX);
}

function diffBlock(diffPreview: string, budget: number): string {
  const lines = stripControl(diffPreview).split("\n").slice(0, DIFF_LINES_MAX);
  while (lines.length > 0) {
    const text = lines.join("\n");
    const block = fenced(text, "diff");
    if (block.length + 2 <= budget) return block;
    lines.pop();
  }
  return "";
}

export function githubBody(ctx: AlertContext): string {
  const { change } = ctx;
  const head: string[] = [
    `**Severity:** ${SEVERITY_LABEL[change.severity]}`,
    `**Page:** ${safeUrl(change.pageUrl) ?? "(unavailable)"}`,
    `**Detected:** ${new Date(change.detectedAt).toISOString()}`,
  ];
  if (change.summary.trim() !== "") {
    head.push("", inertText(truncate(change.summary, SUMMARY_MAX)));
  }
  const top = ctx.items[0];
  const tail: string[] = [];
  if (top?.evidenceQuote) {
    tail.push(
      "**Evidence**",
      truncate(top.evidenceQuote, QUOTE_MAX)
        .split("\n")
        .map((l) => "> " + inertText(l))
        .join("\n"),
    );
  }
  if (top?.suggestedFix) {
    tail.push("**Suggested fix**", inertText(truncate(top.suggestedFix, FIX_MAX)));
  }
  const links = ctx.migrationLinks.slice(0, MAX_LINKS).flatMap((l) => {
    const url = safeUrl(l.url);
    if (!url) return [];
    return [`- [${inertText(truncate(oneLine(l.title ?? l.url), LINK_TEXT_MAX))}](${url})`];
  });
  if (links.length > 0) tail.push("**Migration guides**", links.join("\n"));
  const changeLink = safeUrl(ctx.changeUrl);
  const footer = [
    ...(changeLink ? [`[View in Driftwatch](${changeLink})`] : []),
    `<!-- driftwatch:${change._id} -->`,
  ].join("\n");

  const fixed = [...head, "", ...tail.flatMap((t) => [t, ""]), footer].join("\n\n");
  const diff = diffBlock(ctx.diffPreview, GITHUB_BODY_MAX - fixed.length - 2);
  const parts = [head.join("\n"), diff, tail.join("\n\n"), footer].filter((p) => p !== "");
  return truncate(parts.join("\n\n"), GITHUB_BODY_MAX);
}

const SLACK_DIFF_LINES = 8;
const SLACK_DIFF_CHARS = 700;

/** Sent as markdown_text (standard Markdown, not mrkdwn), so links are [text](url). */
export function slackText(ctx: AlertContext): string {
  const { change } = ctx;
  const link = safeUrl(ctx.changeUrl);
  const pageUrl = safeUrl(change.pageUrl);
  const diffLines = stripControl(ctx.diffPreview)
    .split("\n")
    .filter((l) => l.trim() !== "")
    .slice(0, SLACK_DIFF_LINES);
  const diff = truncate(diffLines.join("\n"), SLACK_DIFF_CHARS);
  const body = [
    `**${inertText(oneLine(change.title))}**`,
    `${inertText(oneLine(change.siteName))} \u00b7 Severity: ${SEVERITY_LABEL[change.severity]}`,
    `Page: ${pageUrl ?? "(unavailable)"}`,
    change.summary.trim() === "" ? "" : inertText(truncate(change.summary, SUMMARY_MAX)),
  ];
  const tail = link ? [`[View in Driftwatch](${link})`] : [];
  const fixed = [...body, ...tail].filter((p) => p !== "").join("\n\n");
  const room = SLACK_TEXT_MAX - fixed.length - 2;
  const block = diff === "" ? "" : fenced(diff, "diff");
  const parts = [...body, block.length <= room ? block : "", ...tail].filter((p) => p !== "");
  return truncate(parts.join("\n\n"), SLACK_TEXT_MAX);
}

/** Maps "#name" or "name" to a channel id through SLACK_CHANNEL_IDS ("name=C123,other=C456"); ids pass through. */
export function slackChannel(target: string, idMap = ""): string {
  const name = target.replace(/^#/, "");
  for (const pair of idMap.split(",")) {
    const [key, id] = pair.split("=").map((s) => s.trim());
    if (key && id && key.replace(/^#/, "") === name) return id;
  }
  return name;
}

export function splitRepo(target: string): { owner: string; repo: string } {
  const i = target.indexOf("/");
  return { owner: target.slice(0, i), repo: target.slice(i + 1) };
}
