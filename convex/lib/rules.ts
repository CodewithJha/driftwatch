import type { Severity } from "./validators";

const ORDER: Record<Severity, number> = { low: 0, medium: 1, high: 2 };

export const mergeSeverity = (a: Severity, b: Severity): Severity => (ORDER[a] >= ORDER[b] ? a : b);

const HIGH = [
  "breaking change",
  "removed",
  "no longer supported",
  "no longer available",
  "must now",
];
const MEDIUM = ["deprecated", "renamed", "will be removed", "no longer"];

/** Added and removed lines of a unified diff. Plain text without diff markers is used whole. */
function changedText(diffText: string): string {
  const lines = diffText.split("\n");
  const changed = lines.filter(
    (l) =>
      (l.startsWith("+") && !l.startsWith("+++")) || (l.startsWith("-") && !l.startsWith("---")),
  );
  const hasMarkers = lines.some(
    (l) => l.startsWith("@@") || l.startsWith("+") || l.startsWith("-"),
  );
  return (hasMarkers ? changed : lines).join("\n").toLowerCase();
}

/** Provisional severity from keywords, FLOWS 7.2. "will be removed" announces a future removal, so it ranks medium. */
export function classify(diffText: string): Severity {
  const text = changedText(diffText);
  const present = text.replaceAll("will be removed", "");
  if (HIGH.some((k) => present.includes(k))) return "high";
  if (MEDIUM.some((k) => text.includes(k))) return "medium";
  return "low";
}

const SEVERITY_ORDER = ["high", "medium", "low"] as const;

/** Orders items by severity, highest first. Stable for equal severities. */
export function sortBySeverity<T extends { severity: Severity }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
  );
}

const KIND_PRIORITY = [
  "breaking",
  "deprecation",
  "behavior_change",
  "new_api",
  "docs_only",
] as const;

export type RankedItem = { kind: (typeof KIND_PRIORITY)[number]; severity: Severity };

/** Change-level severity and kind from validated items, BACKEND 7.1 (saveExtraction). */
export function rankItems<T extends RankedItem>(
  items: T[],
): { severity: Severity; top: T | undefined } {
  let top: T | undefined;
  for (const it of items) {
    if (!top) {
      top = it;
      continue;
    }
    const bySeverity = ORDER[it.severity] - ORDER[top.severity];
    if (
      bySeverity > 0 ||
      (bySeverity === 0 && KIND_PRIORITY.indexOf(it.kind) < KIND_PRIORITY.indexOf(top.kind))
    ) {
      top = it;
    }
  }
  const severity = items.reduce<Severity>((acc, it) => mergeSeverity(acc, it.severity), "low");
  return { severity, top };
}
