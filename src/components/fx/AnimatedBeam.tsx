// Adapted from Magic UI "Animated Beam" (MIT, https://magicui.design).
// Same idea (measure two element refs, draw an SVG path between them);
// rewritten without Tailwind, with a travelling pulse instead of a gradient.
import { useEffect, useId, useState, type RefObject } from "react";
import { useReducedMotion } from "motion/react";

interface BeamProps {
  containerRef: RefObject<HTMLElement | null>;
  fromRef: RefObject<HTMLElement | null>;
  toRef: RefObject<HTMLElement | null>;
  /** Vertical bend of the curve in px; 0 is a straight line. */
  curvature?: number;
  /** Seconds for one pulse to travel the path. */
  duration?: number;
  delay?: number;
  reverse?: boolean;
  color?: string;
}

/** Draws a link between two elements with a pulse running along it. Decorative. */
export function AnimatedBeam({
  containerRef,
  fromRef,
  toRef,
  curvature = 0,
  duration = 2.6,
  delay = 0,
  reverse = false,
  color = "var(--signal)",
}: BeamProps) {
  const id = useId();
  const reduced = useReducedMotion();
  const [geo, setGeo] = useState<{ d: string; w: number; h: number } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => {
      const from = fromRef.current;
      const to = toRef.current;
      if (!from || !to) return;
      const c = container.getBoundingClientRect();
      const a = from.getBoundingClientRect();
      const b = to.getBoundingClientRect();
      const x1 = a.left - c.left + a.width / 2;
      const y1 = a.top - c.top + a.height / 2;
      const x2 = b.left - c.left + b.width / 2;
      const y2 = b.top - c.top + b.height / 2;
      const cy = (y1 + y2) / 2 - curvature;
      setGeo({ d: `M ${x1},${y1} Q ${(x1 + x2) / 2},${cy} ${x2},${y2}`, w: c.width, h: c.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    return () => ro.disconnect();
  }, [containerRef, fromRef, toRef, curvature]);

  if (!geo) return null;
  const pulse = reduced ? null : (
    <path
      d={geo.d}
      pathLength={1}
      className="beam-pulse"
      style={{
        stroke: color,
        animationDuration: `${duration}s`,
        animationDelay: `${delay}s`,
        animationDirection: reverse ? "reverse" : "normal",
      }}
    />
  );
  return (
    <svg
      className="beam"
      width={geo.w}
      height={geo.h}
      viewBox={`0 0 ${geo.w} ${geo.h}`}
      aria-hidden="true"
      focusable="false"
      data-beam={id}
    >
      <path d={geo.d} className="beam-track" />
      {pulse}
    </svg>
  );
}
