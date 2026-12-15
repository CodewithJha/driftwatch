import { Fragment, useMemo, useState } from "react";
import {
  pairLines,
  parseDiffJson,
  parseUnifiedDiff,
  sanitizeLine,
  segmentHunk,
  toUnifiedText,
  normalizeWs,
  type DiffHunk,
  type DiffLine,
} from "../lib/diffModel";
import { CopyButton, SegmentedControl } from "./ui";

export type DiffMode = "unified" | "split";

const MODE_KEY = "driftwatch.diff.mode";
const WRAP_KEY = "driftwatch.diff.wrap";
const RENDER_CAP = 400;
const RENDER_FIRST = 200;

function readStore(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStore(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage can be blocked; the choice then lasts for this visit only */
  }
}

function defaultMode(): DiffMode {
  const saved = readStore(MODE_KEY);
  if (saved === "unified" || saved === "split") return saved;
  const wide = typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1100px)");
  return wide && wide.matches ? "split" : "unified";
}

const MARK: Record<DiffLine["kind"], string> = { add: "+", del: "\u2212", ctx: "" };
const SR: Record<DiffLine["kind"], string> = { add: "added ", del: "removed ", ctx: "" };

function Cell({ line, evidence, lineId }: { line?: DiffLine; evidence?: number; lineId?: string }) {
  if (!line) return <td className="dl-text dl-text--empty" />;
  return (
    <td className={`dl-text dl--${line.kind}`} id={lineId} tabIndex={lineId ? -1 : undefined}>
      <span className="dl-mark" aria-hidden="true">
        {MARK[line.kind]}
      </span>
      <span className="visually-hidden">{SR[line.kind]}</span>
      {evidence !== undefined ? (
        <>
          <span className="dl-evidence" aria-hidden="true">
            {"\u25C6"}
          </span>
          <span className="visually-hidden">evidence for item {evidence + 1}: </span>
        </>
      ) : null}
      <code>{sanitizeLine(line.text) || "\u00A0"}</code>
    </td>
  );
}

/**
 * Unified and side-by-side diff. Data comes from diffJson when it has the
 * expected shape, otherwise from diffText. Every line is a React text child;
 * nothing is ever injected as HTML (UI 19).
 */
export function Diff({
  diffText,
  diffJson,
  pageUrl,
  evidenceQuotes = [],
}: {
  diffText: string;
  diffJson?: unknown;
  pageUrl?: string;
  evidenceQuotes?: string[];
}) {
  const [mode, setMode] = useState<DiffMode>(defaultMode);
  const [wrap, setWrap] = useState(() => readStore(WRAP_KEY) === "1");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);

  const hunks: DiffHunk[] = useMemo(() => {
    const fromJson = parseDiffJson(diffJson);
    if (fromJson && fromJson.some((h) => h.lines.length > 0)) return fromJson;
    return parseUnifiedDiff(diffText);
  }, [diffText, diffJson]);

  const quotes = useMemo(() => evidenceQuotes.map(normalizeWs), [evidenceQuotes]);

  const totals = useMemo(() => {
    let add = 0;
    let del = 0;
    for (const h of hunks)
      for (const l of h.lines) {
        if (l.kind === "add") add++;
        else if (l.kind === "del") del++;
      }
    return { add, del };
  }, [hunks]);

  const totalLines = hunks.reduce((n, h) => n + h.lines.length, 0);
  const capped = totalLines > RENDER_CAP && !showAll;
  const visible = useMemo(() => {
    if (!capped) return hunks;
    let left = RENDER_FIRST;
    const out: DiffHunk[] = [];
    for (const h of hunks) {
      if (left <= 0) break;
      out.push({ ...h, lines: h.lines.slice(0, left) });
      left -= h.lines.length;
    }
    return out;
  }, [hunks, capped]);
  if (totalLines === 0) return <p className="diff-empty">No diff text stored.</p>;

  const claimed = new Set<number>();
  const colSpan = mode === "split" ? 4 : 3;

  const evidenceOf = (line?: DiffLine): { n?: number; id?: string } => {
    if (!line || line.kind === "del") return {};
    const t = normalizeWs(line.text);
    const n = quotes.findIndex((q) => q && t.includes(q));
    if (n < 0) return {};
    if (claimed.has(n)) return { n };
    claimed.add(n);
    return { n, id: `diff-evidence-${n}` };
  };

  const copyText = (pageUrl ? `# ${pageUrl}\n` : "") + (diffText || toUnifiedText(hunks));

  const renderLines = (lines: DiffLine[], key: string) => {
    const shown = lines;
    if (mode === "unified") {
      return shown.map((l, i) => {
        const ev = evidenceOf(l);
        return (
          <tr key={`${key}-${i}`} className="dl">
            <td className="dl-no" aria-hidden="true">
              {l.oldNo ?? ""}
            </td>
            <td className="dl-no" aria-hidden="true">
              {l.newNo ?? ""}
            </td>
            <Cell line={l} evidence={ev.n} lineId={ev.id} />
          </tr>
        );
      });
    }
    return pairLines(shown).map((r, i) => {
      const ev = evidenceOf(r.right);
      return (
        <tr key={`${key}-${i}`} className="dl">
          <td className={`dl-no dl--${r.left?.kind ?? "none"}`} aria-hidden="true">
            {r.left?.oldNo ?? ""}
          </td>
          <Cell line={r.left} />
          <td className={`dl-no dl--${r.right?.kind ?? "none"}`} aria-hidden="true">
            {r.right?.newNo ?? ""}
          </td>
          <Cell line={r.right} evidence={ev.n} lineId={ev.id} />
        </tr>
      );
    });
  };

  return (
    <div className="diff" data-testid="diff">
      <div className="diff-bar">
        <p className="diff-stats">
          <span className="diff-stat diff-stat--add">+{totals.add}</span>{" "}
          <span className="diff-stat diff-stat--del">
            {"\u2212"}
            {totals.del}
          </span>{" "}
          <span className="muted">
            lines in {hunks.length} {hunks.length === 1 ? "hunk" : "hunks"}
          </span>
        </p>
        <div className="diff-tools">
          <SegmentedControl<DiffMode>
            ariaLabel="Diff layout"
            value={mode}
            onChange={(m) => {
              setMode(m);
              writeStore(MODE_KEY, m);
            }}
            options={[
              { value: "unified", label: "Unified" },
              { value: "split", label: "Split" },
            ]}
          />
          <button
            type="button"
            className="btn btn--quiet btn--sm"
            aria-pressed={wrap}
            onClick={() => {
              setWrap(!wrap);
              writeStore(WRAP_KEY, wrap ? "0" : "1");
            }}
          >
            Wrap lines
          </button>
          <CopyButton text={copyText} label="Copy diff" copiedLabel="Diff copied" />
        </div>
      </div>
      <div
        className={`diff-scroll${wrap ? " diff-scroll--wrap" : ""}`}
        role="region"
        aria-label="Diff lines, scrollable"
        tabIndex={0}
      >
        <table className={`diff-table diff-table--${mode}`}>
          <caption className="visually-hidden">
            {mode === "split"
              ? "Side-by-side diff, old on the left and new on the right"
              : "Unified diff"}
          </caption>
          <colgroup>
            {mode === "split" ? (
              <>
                <col className="dl-col-no" />
                <col />
                <col className="dl-col-no" />
                <col />
              </>
            ) : (
              <>
                <col className="dl-col-no" />
                <col className="dl-col-no" />
                <col />
              </>
            )}
          </colgroup>
          <tbody>
            {visible.map((h) => (
              <Fragment key={h.id}>
                {h.header ? (
                  <tr className="dl-hunk" id={h.id}>
                    <td colSpan={colSpan}>
                      <code>{sanitizeLine(h.header)}</code>
                    </td>
                  </tr>
                ) : null}
                {segmentHunk(h).map((seg, si) => {
                  if (seg.type === "lines") return renderLines(seg.lines, `${h.id}-${si}`);
                  const isOpen = open[seg.id] === true;
                  return (
                    <Fragment key={seg.id}>
                      <tr className="dl-fold">
                        <td colSpan={colSpan}>
                          <button
                            type="button"
                            className="dl-fold-btn"
                            aria-expanded={isOpen}
                            onClick={() => setOpen({ ...open, [seg.id]: !isOpen })}
                          >
                            {isOpen ? "Hide" : "Show"} {seg.lines.length} unchanged{" "}
                            {seg.lines.length === 1 ? "line" : "lines"}
                          </button>
                        </td>
                      </tr>
                      {isOpen ? renderLines(seg.lines, seg.id) : null}
                    </Fragment>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {capped ? (
        <p className="diff-more">
          <button type="button" className="btn btn--sm" onClick={() => setShowAll(true)}>
            Show {totalLines - RENDER_FIRST} more lines
          </button>
        </p>
      ) : null}
    </div>
  );
}
