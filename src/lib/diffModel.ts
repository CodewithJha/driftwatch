export type DiffLine = {
  kind: "add" | "del" | "ctx";
  oldNo?: number;
  newNo?: number;
  text: string;
};

export type DiffHunk = { id: string; header: string; lines: DiffLine[] };

export type Segment =
  { type: "lines"; lines: DiffLine[] } | { type: "fold"; id: string; lines: DiffLine[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);

/** Strips one leading diff marker character when present. */
function stripMarker(content: string, marker: string): string {
  return content.startsWith(marker) ? content.slice(1) : content;
}

/**
 * Reads Firecrawl's {files:[{chunks:[{content, changes:[...]}]}]} shape.
 * Returns null when the value does not match, so callers can fall back to text.
 * Unknown change types render as context.
 */
export function parseDiffJson(json: unknown): DiffHunk[] | null {
  if (!isObj(json) || !Array.isArray(json.files)) return null;
  const hunks: DiffHunk[] = [];
  for (const file of json.files) {
    if (!isObj(file) || !Array.isArray(file.chunks)) return null;
    for (const chunk of file.chunks) {
      if (!isObj(chunk) || !Array.isArray(chunk.changes)) return null;
      const lines: DiffLine[] = [];
      for (const ch of chunk.changes) {
        if (!isObj(ch) || typeof ch.content !== "string") return null;
        if (ch.type === "add") {
          lines.push({ kind: "add", newNo: num(ch.ln), text: stripMarker(ch.content, "+") });
        } else if (ch.type === "del") {
          lines.push({ kind: "del", oldNo: num(ch.ln), text: stripMarker(ch.content, "-") });
        } else {
          lines.push({
            kind: "ctx",
            oldNo: num(ch.ln1) ?? num(ch.ln),
            newNo: num(ch.ln2) ?? num(ch.ln),
            text: stripMarker(ch.content, " "),
          });
        }
      }
      hunks.push({
        id: `hunk-${hunks.length}`,
        header: typeof chunk.content === "string" ? chunk.content : "",
        lines,
      });
    }
  }
  return hunks;
}

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Parses unified diff text. Never throws; text without hunks becomes one context block. */
export function parseUnifiedDiff(text: string): DiffHunk[] {
  const hunks: DiffHunk[] = [];
  let cur: DiffHunk | undefined;
  let oldNo: number | undefined;
  let newNo: number | undefined;
  const start = (header: string): DiffHunk => {
    const h: DiffHunk = { id: `hunk-${hunks.length}`, header, lines: [] };
    hunks.push(h);
    cur = h;
    return h;
  };
  for (const raw of text.split("\n")) {
    if (/^(---|\+\+\+) /.test(raw) && !cur) continue;
    if (raw.startsWith("@@")) {
      start(raw);
      const m = HUNK_RE.exec(raw);
      oldNo = m ? Number(m[1]) : undefined;
      newNo = m ? Number(m[2]) : undefined;
      continue;
    }
    const c = cur ?? start("");
    const first = raw.charAt(0);
    if (first === "+") {
      c.lines.push({ kind: "add", newNo, text: raw.slice(1) });
      if (newNo !== undefined) newNo++;
    } else if (first === "-") {
      c.lines.push({ kind: "del", oldNo, text: raw.slice(1) });
      if (oldNo !== undefined) oldNo++;
    } else {
      c.lines.push({ kind: "ctx", oldNo, newNo, text: first === " " ? raw.slice(1) : raw });
      if (oldNo !== undefined) oldNo++;
      if (newNo !== undefined) newNo++;
    }
  }
  const only = hunks.length === 1 ? hunks[0] : undefined;
  const last = only?.lines.at(-1);
  if (only && last?.kind === "ctx" && last.text === "") only.lines.pop();
  return hunks.filter((h) => h.lines.length > 0);
}

/** Replaces control characters and bidi overrides with visible symbols. */
export function sanitizeLine(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex -- matching control characters is the purpose
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "\u2426")
      .replace(/[\u202A-\u202E\u2066-\u2069]/g, (ch) => {
        const hex = ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
        return `<U+${hex}>`;
      })
  );
}

export const CONTEXT_FOLD_MIN = 7;
const EDGE = 3;

/**
 * Splits a hunk into visible lines and folds. A run of more than 6 context
 * lines folds, keeping 3 lines of context beside each neighbouring change.
 */
export function segmentHunk(hunk: DiffHunk): Segment[] {
  const out: Segment[] = [];
  const runs: Array<{ ctx: boolean; lines: DiffLine[] }> = [];
  for (const line of hunk.lines) {
    const ctx = line.kind === "ctx";
    const prev = runs.at(-1);
    if (prev && prev.ctx === ctx) prev.lines.push(line);
    else runs.push({ ctx, lines: [line] });
  }
  let pending: DiffLine[] = [];
  const flush = () => {
    if (pending.length) out.push({ type: "lines", lines: pending });
    pending = [];
  };
  let offset = 0;
  runs.forEach((run, idx) => {
    if (!run.ctx || run.lines.length < CONTEXT_FOLD_MIN) {
      pending.push(...run.lines);
    } else {
      const head = idx === 0 ? 0 : EDGE;
      const tail = idx === runs.length - 1 ? 0 : EDGE;
      pending.push(...run.lines.slice(0, head));
      flush();
      out.push({
        type: "fold",
        id: `${hunk.id}-${offset}`,
        lines: run.lines.slice(head, run.lines.length - tail),
      });
      pending.push(...run.lines.slice(run.lines.length - tail));
    }
    offset += run.lines.length;
  });
  flush();
  return out;
}

export type SplitRow = { left?: DiffLine; right?: DiffLine };

/** Pairs a run of deletions with the additions that follow it. */
export function pairLines(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let dels: DiffLine[] = [];
  let adds: DiffLine[] = [];
  const flush = () => {
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) {
      rows.push({ left: dels[k], right: adds[k] });
    }
    dels = [];
    adds = [];
  };
  for (const l of lines) {
    if (l.kind === "ctx") {
      flush();
      rows.push({ left: l, right: l });
    } else if (l.kind === "del") {
      if (adds.length) flush();
      dels.push(l);
    } else {
      adds.push(l);
    }
  }
  flush();
  return rows;
}

export function toUnifiedText(hunks: DiffHunk[]): string {
  return hunks
    .flatMap((h) => [
      ...(h.header ? [h.header] : []),
      ...h.lines.map((l) => (l.kind === "add" ? "+" : l.kind === "del" ? "-" : " ") + l.text),
    ])
    .join("\n");
}

export const normalizeWs = (s: string) => s.replace(/\s+/g, " ").trim();
