// Adapted from Magic UI "Marquee" (MIT, https://magicui.design).
// CSS-only track: the children render twice and the track slides by half its width.
import type { ReactNode } from "react";

interface MarqueeProps {
  children: ReactNode;
  reverse?: boolean;
  /** Seconds for one full loop. */
  duration?: number;
  label?: string;
}

export function Marquee({ children, reverse = false, duration = 40, label }: MarqueeProps) {
  return (
    <div
      className={`marquee${reverse ? " marquee--reverse" : ""}`}
      style={{ ["--marquee-duration" as string]: `${duration}s` }}
      role="group"
      aria-label={label}
    >
      <div className="marquee-track">
        <div className="marquee-set">{children}</div>
        <div className="marquee-set" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  );
}
