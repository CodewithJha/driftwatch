import { useEffect, useState } from "react";

interface NavigatorHints {
  connection?: { saveData?: boolean };
}

function hasWebGL(): boolean {
  try {
    if (typeof WebGLRenderingContext === "undefined") return false;
    const canvas = document.createElement("canvas");
    // jsdom has no canvas implementation and logs when asked for a context.
    if (/jsdom/i.test(navigator.userAgent)) return false;
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

/** True when ambient animation should be replaced by a static frame. */
export function prefersStill(): boolean {
  if (typeof window === "undefined") return true;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return true;
  return Boolean((navigator as Navigator & NavigatorHints).connection?.saveData);
}

/** Static frame for reduced motion, Save-Data, or no WebGL. Reacts to the OS setting changing. */
export function useStillMode(): boolean {
  const [still, setStill] = useState(() => prefersStill() || !hasWebGL());
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const onChange = () => setStill(prefersStill() || !hasWebGL());
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return still;
}

/** False while the tab is hidden, so loops can pause. */
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}
