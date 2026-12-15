import { useEffect, useRef } from "react";
import { useLocation } from "react-router";

const SITE = "driftwatch";

/**
 * Single-page navigation does not move focus or change the tab title by
 * itself. After each route change this sets the title from the page's h1 and
 * moves focus to the main landmark, so screen reader and keyboard users start
 * at the top of the new screen. The first load is left alone.
 */
export function RouteAnnouncer() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    const skip = first.current;
    first.current = false;
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector("main h1")?.textContent?.trim();
      document.title = heading ? `${heading} · ${SITE}` : SITE;
      if (!skip) document.getElementById("main")?.focus({ preventScroll: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
  return null;
}
