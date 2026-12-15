import { addedLines } from "./diffFilter";

const MAX_SEARCH_TEXT = 3_000;
const DIFF_CHARS = 1_000;

export function buildSearchText(c: {
  title: string;
  summary: string;
  items: Array<{ affectedApi?: string }>;
  diffText: string;
}): string {
  const apis = c.items.flatMap((i) => (i.affectedApi ? [i.affectedApi] : [])).join(" ");
  const added = addedLines(c.diffText).slice(0, DIFF_CHARS);
  return [c.title, c.summary, apis, added]
    .join("\n")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_SEARCH_TEXT);
}

/** Convex search limits: 16 terms of 32 characters. Extra terms are dropped. */
export function prepareSearchQuery(text: string): string | null {
  const terms = text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.slice(0, 32))
    .slice(0, 16);
  const joined = terms.join(" ");
  return joined.length < 2 ? null : joined;
}
