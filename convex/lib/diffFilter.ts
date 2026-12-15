import { MAX_DIFF_CHARS, MAX_DIFF_JSON_BYTES, MIN_DIFF_CHARS } from "./constants";

export type FilteredDiff = {
  diffText: string;
  diffJson?: unknown;
  /** Characters on added or removed lines that survived the noise filter. */
  changedChars: number;
  truncated: boolean;
  /** True when too little real change is left to report (FR-SCAN-5). */
  suppressed: boolean;
};

function compile(patterns: string[]): RegExp[] {
  return patterns.flatMap((p) => {
    try {
      return [new RegExp(p, "i")];
    } catch {
      return [];
    }
  });
}

const isChange = (l: string) =>
  (l.startsWith("+") && !l.startsWith("+++")) || (l.startsWith("-") && !l.startsWith("---"));

/** Content of the changed lines that are not noise and not blank. */
function realChanges(lines: string[], noise: RegExp[]): string[] {
  return lines
    .filter(isChange)
    .map((l) => l.slice(1).trim())
    .filter((c) => c !== "" && !noise.some((re) => re.test(c)));
}

function splitHunks(text: string): { header: string[]; hunks: string[][] } {
  const header: string[] = [];
  const hunks: string[][] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("@@")) hunks.push([line]);
    else (hunks.length > 0 ? hunks[hunks.length - 1]! : header).push(line);
  }
  return { header, hunks };
}

type JsonChange = { type?: unknown; content?: unknown };
type JsonChunk = { changes?: unknown };

function chunkIsReal(chunk: unknown, noise: RegExp[]): boolean {
  const changes = (chunk as JsonChunk | null)?.changes;
  if (!Array.isArray(changes)) return false;
  return changes.some((c: JsonChange) => {
    if (c?.type !== "add" && c?.type !== "del") return false;
    const content = typeof c.content === "string" ? c.content.replace(/^[+-]/, "").trim() : "";
    return content !== "" && !noise.some((re) => re.test(content));
  });
}

function filterJson(json: unknown, noise: RegExp[], keepChunks: number): unknown {
  const files = (json as { files?: unknown } | null)?.files;
  if (!Array.isArray(files)) return undefined;
  let budget = keepChunks;
  const kept = files.flatMap((f: { chunks?: unknown }) => {
    const chunks = Array.isArray(f?.chunks) ? f.chunks : [];
    const real = chunks.filter((c) => chunkIsReal(c, noise)).slice(0, Math.max(budget, 0));
    budget -= real.length;
    return real.length > 0 ? [{ ...f, chunks: real }] : [];
  });
  const out = { ...(json as object), files: kept };
  return JSON.stringify(out).length > MAX_DIFF_JSON_BYTES ? undefined : out;
}

/**
 * Drops hunks that only touch lines matching `ignorePatterns`, truncates at a hunk boundary at or
 * below MAX_DIFF_CHARS, and caps the JSON form. Pure, safe for the default runtime.
 */
export function filterDiff(
  diffText: string,
  diffJson: unknown,
  ignorePatterns: string[],
): FilteredDiff {
  const noise = compile(ignorePatterns);
  const { header, hunks } = splitHunks(diffText);
  const units = hunks.length > 0 ? hunks : [diffText.split("\n")];
  const real = units.filter((h) => realChanges(h, noise).length > 0);
  const changedChars = real.reduce(
    (n, h) => n + realChanges(h, noise).reduce((m, c) => m + c.length, 0),
    0,
  );
  const suppressed = changedChars < MIN_DIFF_CHARS;

  const head = hunks.length > 0 ? header.join("\n") : "";
  const kept: string[] = [];
  let length = head.length;
  let truncated = false;
  for (const h of real) {
    const piece = h.join("\n");
    if (length + piece.length + 1 > MAX_DIFF_CHARS) {
      truncated = true;
      break;
    }
    kept.push(piece);
    length += piece.length + 1;
  }
  let text = [head, ...kept].filter((s) => s !== "").join("\n");
  if (kept.length === 0 && real.length > 0) {
    // A single hunk larger than the cap: cut inside it rather than return nothing.
    text = [head, real[0]!.join("\n")]
      .filter((s) => s !== "")
      .join("\n")
      .slice(0, MAX_DIFF_CHARS);
    truncated = true;
  }
  const json =
    diffJson === undefined ? undefined : filterJson(diffJson, noise, Math.max(kept.length, 1));
  return {
    diffText: text,
    ...(json === undefined ? {} : { diffJson: json }),
    changedChars,
    truncated,
    suppressed,
  };
}

/** Added lines of a unified diff, joined by newline. */
export const addedLines = (diffText: string): string =>
  diffText
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1))
    .join("\n");
