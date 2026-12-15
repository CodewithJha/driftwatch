import { useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";
import { SeverityGauge } from "../fx";

/* Five animated illustrations for the pipeline story. Each one is drawn in SVG
   and animated with CSS keyed off .is-in on the step; reduced motion shows the end state. */

export function MapIllustration() {
  const kids: Array<[number, number]> = [
    [60, 120],
    [130, 150],
    [200, 130],
    [250, 160],
    [95, 190],
    [175, 200],
  ];
  return (
    <svg viewBox="0 0 320 240" className="ill" aria-hidden="true" focusable="false">
      {kids.map(([x, y], i) => (
        <line
          key={i}
          x1="160"
          y1="50"
          x2={x}
          y2={y}
          className="ill-draw"
          style={{ ["--i" as string]: i }}
        />
      ))}
      <rect x="140" y="30" width="40" height="40" className="ill-root" />
      {kids.map(([x, y], i) => (
        <rect
          key={i}
          x={x - 12}
          y={y - 12}
          width="24"
          height="24"
          className="ill-pop"
          style={{ ["--i" as string]: i }}
        />
      ))}
      <text x="160" y="226" textAnchor="middle" className="ill-label">
        42 pages found
      </text>
    </svg>
  );
}

export function CrawlIllustration() {
  return (
    <svg viewBox="0 0 320 240" className="ill" aria-hidden="true" focusable="false">
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${40 + i * 22} ${28 + i * 16})`}>
          <rect width="170" height="130" className="ill-page" />
          <rect x="14" y="16" width="70" height="8" className="ill-ink" />
          {[0, 1, 2, 3, 4].map((l) => (
            <rect
              key={l}
              x="14"
              y={38 + l * 16}
              width={140 - ((l * 37) % 50)}
              height="6"
              className="ill-line"
            />
          ))}
        </g>
      ))}
      <rect x="62" y="44" width="170" height="3" className="ill-scan" />
      <text x="160" y="226" textAnchor="middle" className="ill-label">
        markdown snapshot
      </text>
    </svg>
  );
}

export function WatchIllustration() {
  return (
    <svg viewBox="0 0 320 240" className="ill" aria-hidden="true" focusable="false">
      <g transform="translate(160 110)">
        {[90, 60, 30].map((r) => (
          <circle key={r} r={r} className="ill-ring" />
        ))}
        <line x1="-90" x2="90" className="ill-cross" />
        <line y1="-90" y2="90" className="ill-cross" />
        <g className="ill-sweep">
          <path d="M0 0 L90 0 A90 90 0 0 0 63.6 -63.6 Z" className="ill-wedge" />
          <line x1="0" y1="0" x2="90" y2="0" className="ill-hand" />
        </g>
        <rect x="38" y="-40" width="9" height="9" className="ill-blip" />
        <rect x="-52" y="22" width="9" height="9" className="ill-blip ill-blip--b" />
      </g>
      <text x="160" y="226" textAnchor="middle" className="ill-label">
        re-scan every 6 hours
      </text>
    </svg>
  );
}

const BEFORE = "timeout = 30s";
const AFTER = "timeout = 10s";

/** Before and after of one doc line; the changed token morphs on a loop. */
export function ExtractIllustration() {
  const reduced = useReducedMotion();
  const [after, setAfter] = useState(true);
  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => setAfter((v) => !v), 2600);
    return () => clearInterval(id);
  }, [reduced]);
  const shown = reduced || after ? AFTER : BEFORE;
  return (
    <div className="ill ill-extract" aria-hidden="true">
      <div className="ill-doc">
        <span className="ill-doc-del">- {BEFORE}</span>
        <span className="ill-doc-add">+ {AFTER}</span>
      </div>
      <div className="ill-morph">
        <span className="ill-morph-tag">LIVE DOC</span>
        <code
          key={shown}
          className={`ill-morph-line ${shown === AFTER ? "is-after" : "is-before"}`}
        >
          {shown}
        </code>
      </div>
      <div className="ill-chips">
        <span className="ill-chip">breaking</span>
        <span className="ill-chip">timeout</span>
        <span className="ill-chip">30s to 10s</span>
      </div>
    </div>
  );
}

export function AlertIllustration() {
  return (
    <div className="ill ill-alert" aria-hidden="true">
      <SeverityGauge severity="high" size={170} />
      <div className="ill-ping">
        <span className="ill-ping-dot" />
        <span className="ill-ping-text">Alert sent to your channel</span>
      </div>
    </div>
  );
}
