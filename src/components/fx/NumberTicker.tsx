// Adapted from Magic UI "Number Ticker" (MIT, https://magicui.design).
// The final value is always rendered; the count-up is an enhancement that
// replays from `from` once the number scrolls into view. Reduced motion skips it.
import { animate, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

interface NumberTickerProps {
  value: number;
  from?: number;
  decimals?: number;
  duration?: number;
  className?: string;
}

export function NumberTicker({
  value,
  from = 0,
  decimals = 0,
  duration = 1.4,
  className,
}: NumberTickerProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  const reduced = useReducedMotion();
  const final = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
  // null means "show the final value"; a string is a mid-animation frame.
  const [frame, setFrame] = useState<string | null>(null);

  useEffect(() => {
    if (reduced || !inView) return;
    const fmt = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    const controls = animate(from, value, {
      duration,
      ease: [0.2, 0, 0, 1],
      onUpdate: (v) => setFrame(fmt.format(v)),
      onComplete: () => setFrame(null),
      onStop: () => setFrame(null),
    });
    return () => controls.stop();
  }, [inView, reduced, value, from, duration, decimals]);

  return (
    <span className={`ticker ${className ?? ""}`} aria-label={final}>
      <span ref={ref} aria-hidden="true">
        {reduced ? final : (frame ?? final)}
      </span>
    </span>
  );
}
