import type { ReactNode } from "react";

/**
 * Animated line illustrations for empty, loading and error states. All motion
 * is CSS (stopped by the global reduced-motion rule), all shapes are SVG.
 */
const SCENES: Record<string, ReactNode> = {
  log: (
    <>
      <rect className="ill-ink" x="14" y="16" width="132" height="88" />
      <path className="ill-line" d="M14 36h132" />
      <g className="ill-rows">
        <rect className="ill-bar" x="24" y="46" width="70" height="6" />
        <rect className="ill-bar" x="24" y="62" width="104" height="6" />
        <rect className="ill-bar" x="24" y="78" width="52" height="6" />
      </g>
      <rect className="ill-hot ill-blink" x="24" y="90" width="38" height="6" />
      <circle className="ill-dot" cx="24" cy="26" r="3" />
      <circle className="ill-dot" cx="35" cy="26" r="3" />
    </>
  ),
  search: (
    <>
      <g className="ill-bars">
        <rect className="ill-bar" x="18" y="30" width="110" height="6" />
        <rect className="ill-bar" x="18" y="48" width="84" height="6" />
        <rect className="ill-bar" x="18" y="66" width="120" height="6" />
        <rect className="ill-bar" x="18" y="84" width="64" height="6" />
      </g>
      <g className="ill-lens">
        <circle className="ill-hot-stroke" cx="62" cy="52" r="26" />
        <path className="ill-hot-stroke" d="M82 72 106 98" />
      </g>
    </>
  ),
  site: (
    <>
      <rect className="ill-ink" x="22" y="18" width="116" height="84" />
      <path className="ill-line" d="M22 34h116" />
      <circle className="ill-dot" cx="32" cy="26" r="3" />
      <g className="ill-nodes">
        <rect className="ill-hot ill-pop" x="36" y="50" width="10" height="10" />
        <rect
          className="ill-node ill-pop"
          x="70"
          y="46"
          width="10"
          height="10"
          style={{ animationDelay: "200ms" }}
        />
        <rect
          className="ill-node ill-pop"
          x="104"
          y="58"
          width="10"
          height="10"
          style={{ animationDelay: "400ms" }}
        />
        <rect
          className="ill-node ill-pop"
          x="62"
          y="78"
          width="10"
          height="10"
          style={{ animationDelay: "600ms" }}
        />
        <path className="ill-line" d="M46 55 70 51 104 63 67 83 46 55" />
      </g>
    </>
  ),
  plug: (
    <>
      <g className="ill-plug-l">
        <rect className="ill-ink" x="14" y="46" width="44" height="28" />
        <path className="ill-line" d="M58 54h14M58 66h14" />
      </g>
      <g className="ill-plug-r">
        <rect className="ill-ink" x="102" y="46" width="44" height="28" />
        <path className="ill-line" d="M88 54h14M88 66h14" />
      </g>
      <path className="ill-hot-stroke ill-blink" d="M80 20v18M72 30h16" />
    </>
  ),
  error: (
    <>
      <path className="ill-ink" d="M80 14 148 100H12Z" />
      <path className="ill-hot-stroke ill-blink" d="M80 44v26" />
      <circle className="ill-hot ill-blink" cx="80" cy="84" r="4" />
    </>
  ),
};

export function Illustration({ scene }: { scene: keyof typeof SCENES }) {
  return (
    <svg
      className="ill"
      viewBox="0 0 160 120"
      width="160"
      height="120"
      aria-hidden="true"
      focusable="false"
    >
      {SCENES[scene]}
    </svg>
  );
}
