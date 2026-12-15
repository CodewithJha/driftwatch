import { EXTRACT_PROMPT_DIFF_CHARS, MAX_ITEMS_PER_CHANGE } from "./constants";
import { sortBySeverity } from "./rules";
import type { ChangeItem, ItemKind, Severity } from "./validators";

const KINDS: readonly ItemKind[] = [
  "breaking",
  "deprecation",
  "new_api",
  "behavior_change",
  "docs_only",
];
const SEVERITIES: readonly Severity[] = ["high", "medium", "low"];
const MAX_TITLE = 160;
const MAX_SUMMARY = 300;
const MAX_FIELD = 300;

const str = (maxLength?: number) => ({ type: "string", ...(maxLength ? { maxLength } : {}) });

export const BREAKING_CHANGE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "items"],
  properties: {
    summary: str(MAX_SUMMARY),
    items: {
      type: "array",
      maxItems: MAX_ITEMS_PER_CHANGE,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "severity", "title", "evidenceQuote"],
        properties: {
          kind: { type: "string", enum: [...KINDS] },
          severity: { type: "string", enum: [...SEVERITIES] },
          title: str(MAX_TITLE),
          affectedApi: str(MAX_FIELD),
          versionFrom: str(MAX_FIELD),
          versionTo: str(MAX_FIELD),
          removalDate: str(MAX_FIELD),
          evidenceQuote: str(1000),
          suggestedFix: str(MAX_FIELD),
        },
      },
    },
  },
} as const;

const INSTRUCTIONS = [
  "List every breaking change, deprecation, new API, behavior change or documentation-only change on this page that matches the diff below.",
  "Use severity high only for changes that break existing code or remove something, medium for deprecations and behavior changes, low otherwise.",
  "evidenceQuote must be text copied exactly from the page or the diff. Never invent quotes.",
  "If nothing relevant changed, return an empty items array.",
].join("\n");

export function buildPrompt(diffText: string): string {
  return `${INSTRUCTIONS}\n\nDiff:\n${diffText.slice(0, EXTRACT_PROMPT_DIFF_CHARS)}`;
}

export const normalizeWs = (s: string): string => s.replace(/\s+/g, " ").trim();

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function optionalString(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim().slice(0, MAX_FIELD);
  return t === "" ? undefined : t;
}

/** Validates one raw item. Returns null when it must be dropped. */
function validateItem(raw: unknown, haystack: string): ChangeItem | null {
  if (!isObj(raw)) return null;
  const { kind, severity, title, evidenceQuote } = raw;
  if (typeof kind !== "string" || !KINDS.includes(kind as ItemKind)) return null;
  if (typeof severity !== "string" || !SEVERITIES.includes(severity as Severity)) return null;
  if (typeof title !== "string" || title.trim() === "") return null;
  if (typeof evidenceQuote !== "string") return null;
  const quote = normalizeWs(evidenceQuote);
  // A quote the page never showed is invented, so the whole item goes.
  if (quote === "" || !haystack.includes(quote)) return null;
  const item: ChangeItem = {
    kind: kind as ItemKind,
    severity: kind === "docs_only" ? "low" : (severity as Severity),
    title: title.trim().slice(0, MAX_TITLE),
    evidenceQuote: quote.slice(0, 1000),
  };
  for (const key of [
    "affectedApi",
    "versionFrom",
    "versionTo",
    "removalDate",
    "suggestedFix",
  ] as const) {
    const value = optionalString(raw[key]);
    if (value !== undefined) item[key] = value;
  }
  return item;
}

export type Extraction = { summary: string; items: ChangeItem[]; dropped: number };

/** Strips unknown keys, checks enums and requires quotes to appear in the diff or excerpt. */
export function validateExtraction(
  raw: unknown,
  sources: { diffText: string; excerpt: string },
): Extraction {
  if (!isObj(raw)) return { summary: "", items: [], dropped: 0 };
  const summary =
    typeof raw.summary === "string" ? normalizeWs(raw.summary).slice(0, MAX_SUMMARY) : "";
  const rawItems = Array.isArray(raw.items) ? (raw.items as unknown[]) : [];
  const haystack = normalizeWs(sources.diffText) + " " + normalizeWs(sources.excerpt);
  const valid = rawItems.flatMap((r) => {
    const item = validateItem(r, haystack);
    return item ? [item] : [];
  });
  const kept = sortBySeverity(valid).slice(0, MAX_ITEMS_PER_CHANGE);
  return { summary, items: kept, dropped: rawItems.length - kept.length };
}
