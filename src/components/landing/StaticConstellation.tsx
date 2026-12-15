import { SKY_LINKS, SKY_NODES } from "./constellationData";

const VIEW = 400;

// A fixed oblique projection of the same layout the 3D scene orbits.
const PTS: Array<{ x: number; y: number; s: number }> = SKY_NODES.map((n) => {
  const [x, y, z] = n.home;
  const yaw = 0.7;
  const rx = x * Math.cos(yaw) + z * Math.sin(yaw);
  const rz = -x * Math.sin(yaw) + z * Math.cos(yaw);
  const s = 1 / (1 - rz * 0.18);
  return { x: VIEW / 2 + rx * 150 * s, y: VIEW / 2 + y * 150 * s, s };
});

/** Static frame of the constellation: reduced motion, no WebGL, and the loading state. */
export function StaticConstellation() {
  return (
    <svg
      className="sky-static"
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      aria-hidden="true"
      focusable="false"
    >
      {SKY_LINKS.map(([a, b]) => {
        const pa = PTS[a];
        const pb = PTS[b];
        if (!pa || !pb) return null;
        return (
          <line key={`${a}-${b}`} x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} className="sky-line" />
        );
      })}
      {SKY_NODES.map((n, i) => {
        const p = PTS[i];
        if (!p) return null;
        const r = 5 * p.s;
        const cls = n.drift ? `sky-dot sky-dot--${n.drift.severity}` : "sky-dot";
        return (
          <g key={n.id}>
            {n.drift ? <circle cx={p.x} cy={p.y} r={r * 3} className="sky-ring" /> : null}
            <rect x={p.x - r} y={p.y - r} width={r * 2} height={r * 2} className={cls} />
            {n.drift ? (
              <text x={p.x + r * 2} y={p.y + 4} className="sky-text">
                {n.label}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
