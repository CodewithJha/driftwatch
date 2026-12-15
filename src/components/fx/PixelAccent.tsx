// Adapted from 8bitcn (MIT, https://www.8bitcn.com): hard stepped corners, a
// hard offset shadow and a segmented progress bar. Rewritten as plain CSS.
import type { ReactNode } from "react";

export function PixelFrame({
  children,
  tone = "default",
  className = "",
}: {
  children: ReactNode;
  tone?: "default" | "signal" | "acid";
  className?: string;
}) {
  return <div className={`pixel-frame pixel-frame--${tone} ${className}`}>{children}</div>;
}

export function PixelBadge({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "signal" | "acid" | "tape";
}) {
  return <span className={`pixel-badge pixel-badge--${tone}`}>{children}</span>;
}

/** Segmented bar: `value` of `max` cells are lit. Exposes a progressbar role. */
export function PixelBar({
  value,
  max = 10,
  label,
}: {
  value: number;
  max?: number;
  label: string;
}) {
  const lit = Math.max(0, Math.min(max, Math.round(value)));
  return (
    <div
      className="pixel-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={lit}
    >
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={i < lit ? "pixel-bar-cell is-on" : "pixel-bar-cell"} />
      ))}
    </div>
  );
}
