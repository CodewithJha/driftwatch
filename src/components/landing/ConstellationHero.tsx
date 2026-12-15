import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { usePageVisible, useStillMode } from "../fx/useStillMode";
import { SKY_NODES, SEVERITY_WORD } from "./constellationData";
import { StaticConstellation } from "./StaticConstellation";

// three and react-three-fiber stay out of the first paint bundle.
const Constellation3D = lazy(() => import("./Constellation3D"));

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

/**
 * Centerpiece. The static SVG frame is always the first paint and the fallback
 * for reduced motion, Save-Data or no WebGL; the live scene replaces it only
 * when it can run, and stops rendering offscreen or in a hidden tab.
 */
export function ConstellationHero() {
  const still = useStillMode();
  const visible = usePageVisible();
  const box = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(box);
  const [ready, setReady] = useState(false);
  const navigate = useNavigate();
  const drifting = SKY_NODES.filter((n) => n.drift);

  return (
    <div className="sky">
      <div
        ref={box}
        className="sky-stage"
        data-still={still ? "true" : "false"}
        role="img"
        aria-label="Constellation of watched documentation sites. Three of them have drifted."
      >
        {still || !ready ? <StaticConstellation /> : null}
        {still ? null : (
          <Suspense fallback={null}>
            <Constellation3D
              running={visible && onScreen}
              onOpen={(n) => void navigate(n.to)}
              onReady={() => setReady(true)}
            />
          </Suspense>
        )}
        {still ? null : <p className="sky-hint">Drag a node. Click anywhere.</p>}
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
