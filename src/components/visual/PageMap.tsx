import { useMemo } from "react";

const MAX_NODES = 28;

/**
 * Animated map of discovered pages: the site root in the middle, pages fanning
 * out on a spiral. While `active` a radar sweep runs and nodes keep blinking;
 * hot pages (changelogs, migration guides) are orange. Pure SVG and CSS, so it
 * costs nothing when idle and stops under reduced motion.
 */
export function PageMap({
  host,
  count,
  hot = 4,
  active = false,
}: {
  host: string;
  count: number;
  hot?: number;
  active?: boolean;
}) {
  const nodes = useMemo(() => {
    const n = Math.min(MAX_NODES, Math.max(count, 0));
    return Array.from({ length: n }, (_, i) => {
      const angle = i * 2.399963 + 0.6;
      const radius = 34 + 88 * Math.sqrt((i + 0.5) / Math.max(n, 1));
      return {
        x: 200 + Math.cos(angle) * radius * 1.45,
        y: 120 + Math.sin(angle) * radius * 0.82,
        hot: i < hot,
        delay: i * 70,
      };
    });
  }, [count, hot]);
  return (
    <figure className={`pmap${active ? " pmap--active" : ""}`}>
      <svg viewBox="0 0 400 240" role="img" aria-label={`Map of ${count} pages found on ${host}`}>
        <g className="pmap-rings" fill="none">
          <ellipse cx="200" cy="120" rx="70" ry="40" />
          <ellipse cx="200" cy="120" rx="135" ry="78" />
          <ellipse cx="200" cy="120" rx="195" ry="112" />
        </g>
        {active ? (
          <g className="pmap-sweep">
            <path d="M200 120 L395 120 A195 112 0 0 0 360 55 Z" />
          </g>
        ) : null}
        {nodes.map((p, i) => (
          <line
            key={`l${i}`}
            className={`pmap-edge${p.hot ? " pmap-edge--hot" : ""}`}
            x1="200"
            y1="120"
            x2={p.x}
            y2={p.y}
            style={{ animationDelay: `${p.delay}ms` }}
          />
        ))}
        {nodes.map((p, i) => (
          <rect
            key={`n${i}`}
            className={`pmap-node${p.hot ? " pmap-node--hot" : ""}`}
            x={p.x - 4}
            y={p.y - 4}
            width="8"
            height="8"
            style={{ animationDelay: `${p.delay}ms`, transformOrigin: `${p.x}px ${p.y}px` }}
          />
        ))}
        <rect className="pmap-root" x="188" y="108" width="24" height="24" />
        <text className="pmap-host" x="200" y="150" textAnchor="middle">
          {host.length > 26 ? host.slice(0, 25) + "…" : host}
        </text>
      </svg>
      <figcaption className="pmap-cap">
        {active ? (
          "Scanning for changelogs and migration guides"
        ) : (
          <>
            <strong>{count}</strong> pages mapped
            {hot > 0 ? `, ${Math.min(hot, count)} look like changelogs` : ""}
          </>
        )}
      </figcaption>
    </figure>
  );
}
