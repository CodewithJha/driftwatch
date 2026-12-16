import {
  COL_X,
  CRACK_Y,
  DRIFT_ROW,
  HEADING,
  NEW_VALUE,
  PAGE_ROWS,
  ROW_STEP,
  ROW_TOP,
  SUBHEAD,
} from "./pageLayout";

const S = 400;
const P0 = S * 0.05;
const PW = S * 0.9;
const px = (f: number) => P0 + PW * f;
const crackY = px(CRACK_Y);

/** Fixed jagged edge so the frame is identical on every render. */
const JAG = [0, 5, -3, 7, -4, 2, 8, -2, 4, -6, 3, 6, -3, 1, 5, -5, 2, 7, -2, 4, -4, 6, -1, 3, 0, 5];
function edge(offset: number, bias: number): Array<[number, number]> {
  const n = JAG.length - 1;
  return JAG.map((j, i) => [P0 + (PW * i) / n, crackY + offset + (j + bias * (i % 3)) * 0.9]);
}
const pts = (a: Array<[number, number]>) => a.map(([x, y]) => x + "," + y).join(" ");

const GAP = 13;
const topEdge = edge(-8 - GAP, 0);
const botEdge = edge(8 + GAP, 1.5);
const topShape = pts([[P0, P0], [P0 + PW, P0], ...topEdge.slice().reverse()]);
const botShape = pts([...botEdge, [P0 + PW, P0 + PW], [P0, P0 + PW]]);
const crackShape = pts([...topEdge, ...botEdge.slice().reverse()]);
const SPARKS: ReadonlyArray<readonly [number, number, number]> = [
  [70, -22, 1.6],
  [118, -36, 1.2],
  [172, 24, 1.8],
  [236, -28, 1.4],
  [290, 32, 1.2],
  [334, -18, 1.8],
  [210, -46, 1.1],
];

function PageContent() {
  return (
    <>
      <rect x={P0} y={P0} width={PW} height={PW} className="tp-paper" />
      <rect x={P0} y={P0} width={PW} height={PW * 0.012} className="tp-ink" />
      <text x={px(COL_X[0])} y={px(0.12)} className="tp-head">
        {HEADING}
      </text>
      <text x={px(COL_X[0])} y={px(0.195)} className="tp-sub">
        {SUBHEAD}
      </text>
      {PAGE_ROWS.map((row, i) =>
        i === DRIFT_ROW ? null : (
          <g key={row[0]}>
            {row.map((cell, c) => (
              <text
                key={c}
                x={px(COL_X[c]!)}
                y={px(ROW_TOP + ROW_STEP * i)}
                className={c === 0 ? "tp-name" : "tp-cell"}
              >
                {cell}
              </text>
            ))}
          </g>
        ),
      )}
    </>
  );
}

/** Rest pose of the torn page: reduced motion, no WebGL, and the loading state. */
export function StaticTornPage() {
  return (
    <svg
      className="sky-static"
      viewBox={`0 0 ${S} ${S}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id="tp-haze" cx="50%" cy="55%" r="55%">
          <stop offset="0%" className="tp-haze-in" />
          <stop offset="100%" className="tp-haze-out" />
        </radialGradient>
        <filter id="tp-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="10" dy="14" stdDeviation="9" floodColor="#000" floodOpacity="0.85" />
        </filter>
        <filter id="tp-glow" x="-10%" y="-60%" width="120%" height="220%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <clipPath id="tp-clip-top">
          <polygon points={topShape} />
        </clipPath>
        <clipPath id="tp-clip-bot">
          <polygon points={botShape} />
        </clipPath>
      </defs>
      <rect width={S} height={S} className="tp-ink" />
      <rect width={S} height={S} fill="url(#tp-haze)" />
      <polygon points={crackShape} className="tp-glow" filter="url(#tp-glow)" />
      <g className="tp-top" filter="url(#tp-shadow)">
        <g
          clipPath="url(#tp-clip-top)"
          transform={`translate(0 -3) rotate(-0.8 ${S / 2} ${crackY})`}
        >
          <PageContent />
        </g>
        <polyline points={pts(topEdge)} className="tp-lip" />
      </g>
      <g className="tp-bot" filter="url(#tp-shadow)">
        <g clipPath="url(#tp-clip-bot)" transform={`translate(0 3) rotate(0.8 ${S / 2} ${crackY})`}>
          <PageContent />
        </g>
        <polyline points={pts(botEdge)} className="tp-lip" />
      </g>
      <g className="tp-gap">
        <polygon points={crackShape} className="tp-crack" />
        <text x={px(COL_X[0])} y={crackY} className="tp-name">
          {PAGE_ROWS[DRIFT_ROW]![0]}
        </text>
        <text x={px(COL_X[1])} y={crackY} className="tp-cell">
          {PAGE_ROWS[DRIFT_ROW]![1]}
        </text>
        <text x={px(COL_X[2])} y={crackY} className="tp-old">
          {PAGE_ROWS[DRIFT_ROW]![2]}
        </text>
        <text x={px(COL_X[2]) + 40} y={crackY} className="tp-new">
          {NEW_VALUE}
        </text>
        {SPARKS.map(([x, dy, r]) => (
          <circle key={x} cx={x} cy={crackY + dy} r={r} className="tp-spark" />
        ))}
      </g>
    </svg>
  );
}
