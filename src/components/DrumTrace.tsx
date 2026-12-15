import { useEffect, useState } from "react";

// One hand-authored seismograph line (UI 2.7). Spike heights echo the
// severity shapes: tall red = high, medium bump, small tick = low.
const BASE =
  "M0 80 L90 80 L110 78 L130 82 L170 80 L250 80 L262 70 L274 88 L286 80 L420 80 L430 60 L440 94 L452 80 L560 80 L600 79 L640 81 L700 80 L760 80 L771 52 L780 100 L790 28 L801 108 L812 62 L822 80 L960 80 L972 72 L984 86 L996 80 L1200 80";
const SPIKE = "M760 80 L771 52 L780 100 L790 28 L801 108 L812 62 L822 80";

interface NavigatorHints {
  connection?: { saveData?: boolean };
  deviceMemory?: number;
}

/** True on devices that should get the still, fully drawn trace. */
export function prefersStillTrace(): boolean {
  if (typeof window === "undefined") return true;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return true;
  const nav = navigator as Navigator & NavigatorHints;
  if (nav.connection?.saveData) return true;
  if (nav.deviceMemory !== undefined && nav.deviceMemory <= 2) return true;
  return navigator.hardwareConcurrency !== undefined && navigator.hardwareConcurrency <= 2;
}

/**
 * Signature background: the trace draws once with a dash-offset animation
 * (compositor friendly, no canvas, no rAF) and then sits still. Reduced
 * motion and low-power devices get it fully drawn with no animation.
 */
export default function DrumTrace() {
  const [still, setStill] = useState(prefersStillTrace);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const onChange = () => setStill(prefersStillTrace());
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return (
    <div
      className={`drum${still ? "" : " drum--draw"}`}
      data-testid="drum-trace"
      aria-hidden="true"
    >
      <svg viewBox="0 0 1200 120" preserveAspectRatio="none" focusable="false">
        <path className="drum-path" d={BASE} pathLength={1} />
        <path className="drum-path drum-path--hi" d={SPIKE} pathLength={1} />
      </svg>
    </div>
  );
}
