import { animate, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { parseDiffJson, parseUnifiedDiff, sanitizeLine, type DiffLine } from "../../lib/diffModel";

const MAX_ROWS = 14;

function pickRows(diffText: string, diffJson: unknown): DiffLine[] {
  const fromJson = parseDiffJson(diffJson);
  const hunks =
    fromJson && fromJson.some((h) => h.lines.length > 0) ? fromJson : parseUnifiedDiff(diffText);
  const lines = hunks.flatMap((h) => h.lines);
  const changed = lines.map((l) => l.kind !== "ctx");
  const keep = lines.filter((_, i) => changed[i] || changed[i - 1] || changed[i + 1]);
  return keep.slice(0, MAX_ROWS);
}

/**
 * The same text before and after, as one column. Removed lines fade and get
 * struck through while added lines grow in, driven by one slider so it can be
 * scrubbed with a pointer or the arrow keys. It plays once when it first appears.
 */
export function BeforeAfter({ diffText, diffJson }: { diffText: string; diffJson?: unknown }) {
  const reduced = useReducedMotion();
  const rows = useMemo(() => pickRows(diffText, diffJson), [diffText, diffJson]);
  const [p, setP] = useState(reduced ? 1 : 0);
  const playing = useRef<ReturnType<typeof animate> | null>(null);

  const play = () => {
    playing.current?.stop();
    if (reduced) return setP(1);
    playing.current = animate(0, 1, { duration: 1.6, ease: [0.4, 0, 0.2, 1], onUpdate: setP });
  };
  useEffect(() => {
    if (reduced) return;
    const t = setTimeout(play, 500);
    return () => {
      clearTimeout(t);
      playing.current?.stop();
    };
    // play only reads refs and the reduced flag
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  if (rows.length === 0) return null;
  const phase = p < 0.15 ? "Before" : p > 0.85 ? "After" : "Changing";
  return (
    <section className="ba" aria-labelledby="ba-h">
      <div className="ba-bar">
        <h2 id="ba-h" className="cd-h">
          Before and after
        </h2>
        <span className="ba-phase" aria-hidden="true">
          {phase}
        </span>
      </div>
      <div className="ba-stage" style={{ "--p": p } as React.CSSProperties}>
        {rows.map((l, i) => (
          <p key={i} className={`ba-line ba-line--${l.kind}`}>
            <code>{sanitizeLine(l.text) || "\u00A0"}</code>
          </p>
        ))}
      </div>
      <div className="ba-ctl">
        <span aria-hidden="true">Before</span>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(p * 100)}
          aria-label="Scrub from before to after"
          onChange={(e) => {
            playing.current?.stop();
            setP(Number(e.target.value) / 100);
          }}
        />
        <span aria-hidden="true">After</span>
        <button type="button" className="btn btn--quiet btn--sm" onClick={play}>
          Replay
        </button>
      </div>
    </section>
  );
}
