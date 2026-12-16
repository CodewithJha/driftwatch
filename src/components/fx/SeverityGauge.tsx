import { motion, useReducedMotion } from "motion/react";
import type { Severity } from "../../../convex/lib/validators";

const NAMES: Record<Severity, string> = { low: "Low", medium: "Medium", high: "High" };
// Needle angle in degrees from straight up: low sits left, high sits right.
const ANGLE: Record<Severity, number> = { low: -60, medium: 0, high: 60 };

function arc(a0: number, a1: number, r: number): string {
  const p = (a: number) => {
    const t = ((a - 90) * Math.PI) / 180;
    return `${(60 + r * Math.cos(t)).toFixed(2)} ${(60 + r * Math.sin(t)).toFixed(2)}`;
  };
  return `M ${p(a0)} A ${r} ${r} 0 0 1 ${p(a1)}`;
}

/**
 * Half-dial severity meter. Three zones (low, medium, high) and a needle that
 * swings to the level. The text label always accompanies it, so colour is
 * never the only channel.
 */
export function SeverityGauge({ severity, size = 120 }: { severity: Severity; size?: number }) {
  const reduced = useReducedMotion();
  return (
    <figure
      className={`gauge gauge--${severity}`}
      style={{ width: size }}
      aria-label={`${NAMES[severity]} severity`}
    >
      <svg viewBox="0 0 120 72" role="img" aria-hidden="true" focusable="false">
        <path d={arc(-90, -32, 46)} className="gauge-zone gauge-zone--low" />
        <path d={arc(-28, 28, 46)} className="gauge-zone gauge-zone--medium" />
        <path d={arc(32, 90, 46)} className="gauge-zone gauge-zone--high" />
        <motion.g
          style={{ transformBox: "view-box", originX: "50%", originY: "83.333%" }}
          initial={{ rotate: reduced ? ANGLE[severity] : -90 }}
          animate={{ rotate: ANGLE[severity] }}
          transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 90, damping: 9 }}
        >
          <path d="M 60 60 L 60 22" className="gauge-needle" />
          <circle cx="60" cy="60" r="5" className="gauge-hub" />
        </motion.g>
      </svg>
      <figcaption className="gauge-label">{NAMES[severity]}</figcaption>
    </figure>
  );
}
