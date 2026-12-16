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

/** Rest pose of the torn page: reduced motion, no WebGL, and the loading state. */
export function StaticTornPage() {
  const crackH = ROW_STEP * S * 0.8;
  const crackY = CRACK_Y * S;
  return (
    <svg
      className="sky-static"
      viewBox={`0 0 ${S} ${S}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <rect width={S} height={S} className="tp-ink" />
      <rect x={S * 0.04} y={S * 0.04} width={S * 0.92} height={S * 0.92} className="tp-paper" />
      <text x={S * COL_X[0]} y={S * 0.12} className="tp-head">
        {HEADING}
      </text>
      <text x={S * COL_X[0]} y={S * 0.195} className="tp-sub">
        {SUBHEAD}
      </text>
      {PAGE_ROWS.map((row, i) =>
        i === DRIFT_ROW ? null : (
          <g key={row[0]}>
            {row.map((cell, c) => (
              <text
                key={c}
                x={S * COL_X[c]!}
                y={S * (ROW_TOP + ROW_STEP * i)}
                className={c === 0 ? "tp-name" : "tp-cell"}
              >
                {cell}
              </text>
            ))}
          </g>
        ),
      )}
      <g transform={`translate(0 ${S * (ROW_TOP + ROW_STEP * DRIFT_ROW) - crackY})`}>
        <polygon
          className="tp-crack"
          points={`${S * 0.04},${crackY - crackH / 2} ${S * 0.3},${crackY - crackH / 2 + 4} ${S * 0.62},${crackY - crackH / 2 - 3} ${S * 0.96},${crackY - crackH / 2 + 2} ${S * 0.96},${crackY + crackH / 2 + 2} ${S * 0.6},${crackY + crackH / 2 - 3} ${S * 0.28},${crackY + crackH / 2 + 3} ${S * 0.04},${crackY + crackH / 2}`}
        />
        <text x={S * COL_X[0]} y={crackY} className="tp-name">
          {PAGE_ROWS[DRIFT_ROW]![0]}
        </text>
        <text x={S * COL_X[1]} y={crackY} className="tp-cell">
          {PAGE_ROWS[DRIFT_ROW]![1]}
        </text>
        <text x={S * COL_X[2]} y={crackY} className="tp-old">
          {PAGE_ROWS[DRIFT_ROW]![2]}
        </text>
        <text x={S * COL_X[2] + 40} y={crackY} className="tp-new">
          {NEW_VALUE}
        </text>
      </g>
    </svg>
  );
}
