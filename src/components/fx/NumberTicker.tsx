// Adapted from Magic UI "Number Ticker" (MIT, https://magicui.design).
// Counts up once when scrolled into view; reduced motion shows the final value.
import { animate, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";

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
  const fmt = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const final = fmt.format(value);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced || !inView) {
      el.textContent = reduced || inView ? final : fmt.format(from);
      return;
    }
    const controls = animate(from, value, {
      duration,
      ease: [0.2, 0, 0, 1],
      onUpdate: (v) => {
        el.textContent = fmt.format(v);
      },
    });
    return () => controls.stop();
    // fmt is rebuilt each render from `decimals`, which is already a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, reduced, value, from, duration, decimals]);

  return (
    <span className={`ticker ${className ?? ""}`} aria-label={final}>
      <span ref={ref} aria-hidden="true">
        {final}
      </span>
    </span>
  );
}
