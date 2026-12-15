import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { ChangeKind, Severity } from "../../convex/lib/validators";

export type ChangeListItem = FunctionReturnType<typeof api.changes.search>[number];

export type FeedFilters = {
  siteId?: Id<"sites">;
  severity?: Severity;
  kind?: ChangeKind;
  stackOnly: boolean;
  text: string;
};

export const SEVERITIES: Severity[] = ["high", "medium", "low"];
export const KINDS: ChangeKind[] = [
  "breaking",
  "deprecation",
  "removed",
  "behavior_change",
  "new_api",
  "docs_only",
  "other",
];

// Search index limits (API 3.5): 16 terms, 32 characters per term.
export const MAX_TERMS = 16;
export const MAX_TERM_CHARS = 32;

/** Trims every word to 32 characters and refuses a 17th word. Keeps a trailing space so typing stays natural. */
export function clampSearch(raw: string): string {
  const parts = raw.split(/\s+/);
  const trailing = /\s$/.test(raw);
  const words = parts.filter((w) => w.length > 0).map((w) => w.slice(0, MAX_TERM_CHARS));
  const kept = words.slice(0, MAX_TERMS);
  const text = kept.join(" ");
  return trailing && words.length < MAX_TERMS ? text + " " : text;
}

export function readFilters(params: URLSearchParams): FeedFilters {
  const severity = params.get("sev");
  const kind = params.get("kind");
  const site = params.get("site");
  return {
    siteId: site ? (site as Id<"sites">) : undefined,
    severity: SEVERITIES.find((s) => s === severity),
    kind: KINDS.find((k) => k === kind),
    stackOnly: params.get("stack") === "1" || params.get("unread") === "1",
    text: params.get("q") ?? "",
  };
}

/** Writes filters back to the query string; empty values are dropped. */
export function writeFilters(f: FeedFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.siteId) p.set("site", f.siteId);
  if (f.severity) p.set("sev", f.severity);
  if (f.kind) p.set("kind", f.kind);
  if (f.stackOnly) p.set("stack", "1");
  if (f.text) p.set("q", f.text);
  return p;
}

export function isSearching(f: FeedFilters): boolean {
  return f.text.trim().length >= 2;
}

export function hasListFilters(f: FeedFilters): boolean {
  return Boolean(f.siteId || f.severity || f.stackOnly);
}

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export function dayKey(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function dayLabel(at: number): string {
  return DAY.format(new Date(at));
}

/** Groups rows (already newest first) by local calendar day, keeping order. */
export function groupByDay<T extends { detectedAt: number }>(
  rows: T[],
): Array<{ key: string; label: string; rows: T[] }> {
  const groups: Array<{ key: string; label: string; rows: T[] }> = [];
  for (const row of rows) {
    const key = dayKey(row.detectedAt);
    const last = groups.at(-1);
    if (last && last.key === key) last.rows.push(row);
    else groups.push({ key, label: dayLabel(row.detectedAt), rows: [row] });
  }
  return groups;
}
