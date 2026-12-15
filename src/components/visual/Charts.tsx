import { animate, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useId, useRef } from "react";
import type { Severity } from "../../../convex/lib/validators";

const SEV_FILL: Record<Severity, number> = { low: 0.34, medium: 0.67, high: 1 };

/** Radial severity meter for cards: an arc that draws to a third, two thirds or full. */
export function SeverityRing({
  severity,
  size = 56,
  children,
}: {
  severity: Severity;
  size?: number;
  children?: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const r = 24;
  return (
    <span
      className={`sring sring--${severity}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 56 56" focusable="false">
        <circle className="sring-track" cx="28" cy="28" r={r} />
        <motion.circle
          className="sring-arc"
          cx="28"
          cy="28"
          r={r}
          transform="rotate(-90 28 28)"
          initial={{ pathLength: reduced ? SEV_FILL[severity] : 0 }}
          animate={{ pathLength: SEV_FILL[severity] }}
          transition={{ duration: reduced ? 0 : 0.9, ease: [0.2, 0, 0, 1] }}
        />
      </svg>
      <span className="sring-icon">{children}</span>
    </span>
  );
}

/** Tiny trend line. Draws itself once when it enters the viewport. */
export function Sparkline({
  values,
  width = 120,
  height = 32,
  label,
}: {
  values: number[];
  width?: number;
  height?: number;
  label: string;
}) {
  const reduced = useReducedMotion();
  const ref = useRef<SVGSVGElement>(null);
  const inView = useInView(ref, { once: true });
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const pts = values.map((v, i) => [i * step, height - 3 - (v / max) * (height - 8)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg
      ref={ref}
      className="spark"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={label}
    >
      <path d={`${line} L${width} ${height} L0 ${height} Z`} className="spark-fill" />
      <motion.path
        d={line}
        className="spark-line"
        initial={{ pathLength: reduced ? 1 : 0 }}
        animate={{ pathLength: inView || reduced ? 1 : 0 }}
        transition={{ duration: 1, ease: [0.2, 0, 0, 1] }}
      />
      {last ? <circle className="spark-dot" cx={last[0]} cy={last[1]} r="2.5" /> : null}
    </svg>
  );
}

export type DayBucket = { label: string; high: number; medium: number; low: number };

/** Stacked bars of changes per day, severity coloured, growing up from the baseline. */
export function ActivityBars({ days, caption }: { days: DayBucket[]; caption: string }) {
  const reduced = useReducedMotion();
  const max = Math.max(1, ...days.map((d) => d.high + d.medium + d.low));
  const summary = days.map((d) => `${d.label}: ${d.high + d.medium + d.low}`).join(", ");
  return (
    <figure className="bars" aria-label={`${caption}. ${summary}`}>
      <div className="bars-plot" aria-hidden="true">
        {days.map((d, i) => {
          const total = d.high + d.medium + d.low;
          return (
            <div key={d.label} className="bars-col" title={`${d.label}: ${total}`}>
              <motion.div
                className="bars-stack"
                style={{ height: `${(total / max) * 100}%`, transformOrigin: "bottom" }}
                initial={{ scaleY: reduced ? 1 : 0 }}
                whileInView={{ scaleY: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.6, delay: reduced ? 0 : i * 0.05, ease: [0.2, 0, 0, 1] }}
              >
                {(["high", "medium", "low"] as const).map((s) =>
                  d[s] > 0 ? (
                    <span
                      key={s}
                      className={`bars-seg bars-seg--${s}`}
                      style={{ flexGrow: d[s] }}
                    />
                  ) : null,
                )}
              </motion.div>
              <span className="bars-label">{d.label}</span>
            </div>
          );
        })}
      </div>
      <figcaption className="visually-hidden">{caption}</figcaption>
    </figure>
  );
}

/** Donut with a centre value, for "watched pages of discovered". */
export function Donut({
  value,
  max,
  label,
  size = 84,
}: {
  value: number;
  max: number;
  label: string;
  size?: number;
}) {
  const reduced = useReducedMotion();
  const id = useId();
  const frac = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <span
      className="donut"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
      id={id}
    >
      <svg viewBox="0 0 56 56" aria-hidden="true" focusable="false">
        <circle className="sring-track" cx="28" cy="28" r="24" />
        <motion.circle
          className="donut-arc"
          cx="28"
          cy="28"
          r="24"
          transform="rotate(-90 28 28)"
          initial={{ pathLength: reduced ? frac : 0 }}
          whileInView={{ pathLength: frac }}
          viewport={{ once: true }}
          transition={{ duration: 1, ease: [0.2, 0, 0, 1] }}
        />
      </svg>
      <span className="donut-num" aria-hidden="true">
        {value}
      </span>
    </span>
  );
}

/** Eases a number toward its target; used by gauges that show a live figure. */
export function useAnimatedNumber(target: number, onUpdate: (v: number) => void, enabled = true) {
  const cb = useRef(onUpdate);
  useEffect(() => {
    cb.current = onUpdate;
  });
  useEffect(() => {
    if (!enabled) {
      cb.current(target);
      return;
    }
    const c = animate(0, target, {
      duration: 1.2,
      ease: [0.2, 0, 0, 1],
      onUpdate: (v) => cb.current(v),
    });
    return () => c.stop();
  }, [target, enabled]);
}
