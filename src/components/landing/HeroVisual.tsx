import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { usePageVisible, useStillMode } from "../fx/useStillMode";
import { SKY_NODES, SEVERITY_WORD } from "./constellationData";
import { StaticTornPage } from "./StaticTornPage";

// The WebGL code stays out of the first paint bundle.
const TornPage = lazy(() => import("./TornPage"));

/** True while the element is at least partly in the viewport. */
function useOnScreen(ref: React.RefObject<Element | null>): boolean {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => setOn(entries.some((e) => e.isIntersecting)), {
      threshold: 0,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return on;
}

/** Becomes true once the browser is idle, so the live canvas never competes with the headline. */
function useIdle(skip: boolean): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (skip) return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      cancelIdleCallback?: (h: number) => void;
    };
    if (w.requestIdleCallback) {
      const h = w.requestIdleCallback(() => setIdle(true), { timeout: 1500 });
      return () => w.cancelIdleCallback?.(h);
    }
    const h = window.setTimeout(() => setIdle(true), 300);
    return () => window.clearTimeout(h);
  }, [skip]);
  return idle;
}

/**
 * Hero centerpiece: a docs page that tears where a breaking change lands. The
 * static SVG is always the first paint and the fallback for reduced motion,
 * Save-Data, no WebGL or a lost context; the live canvas fades in over it.
 */
export function HeroVisual() {
  const stillMode = useStillMode();
  const visible = usePageVisible();
  const box = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(box);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const still = stillMode || failed;
  const idle = useIdle(still);
  const drifting = SKY_NODES.filter((n) => n.drift);

  return (
    <div className="sky">
      <div
        ref={box}
        className="sky-stage"
        data-still={still ? "true" : "false"}
        data-live={ready && !still ? "true" : "false"}
        role="img"
        aria-label="A documentation page tearing open where a breaking change lands: timeout default changes from 30s to 10s."
      >
        <StaticTornPage />
        {still || !idle ? null : (
          <Suspense fallback={null}>
            <TornPage
              running={visible && onScreen}
              onReady={() => setReady(true)}
              onFail={() => setFailed(true)}
            />
          </Suspense>
        )}
        {still ? null : (
          <p className="sky-hint">Move over the page to pull the tear open. Click to break it.</p>
        )}
      </div>
      <ul className="sky-legend" aria-label="Sites that drifted in this sample">
        {drifting.map((n) => (
          <li key={n.id}>
            <Link to={n.to} className={`sky-chip sky-chip--${n.drift!.severity}`}>
              <span className="sky-chip-sev">{SEVERITY_WORD[n.drift!.severity]}</span>
              <span className="sky-chip-name">{n.label}</span>
              <span className="sky-chip-line">{n.drift!.line}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
