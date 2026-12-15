import { useRef } from "react";
import { AnimatedBeam } from "../fx";
import { ConvexLogo, FlameGlyph, HexGlyph } from "./logos";

/** Firecrawl to Convex to Composio, with a pulse travelling along each link. */
export function StackStrip() {
  const box = useRef<HTMLDivElement>(null);
  const a = useRef<HTMLDivElement>(null);
  const b = useRef<HTMLDivElement>(null);
  const c = useRef<HTMLDivElement>(null);
  return (
    <section className="stack" aria-labelledby="stack-h">
      <h2 id="stack-h" className="sect-title">
        <span className="sect-kicker">The wiring</span>
        Three services, one loop
      </h2>
      <div ref={box} className="stack-box">
        <div ref={a} className="stack-tile">
          <FlameGlyph size={44} />
          <strong>Firecrawl</strong>
          <span>Maps, crawls and diffs pages</span>
        </div>
        <div ref={b} className="stack-tile stack-tile--mid">
          <ConvexLogo size={44} />
          <strong>Convex</strong>
          <span>Stores, schedules, reacts live</span>
        </div>
        <div ref={c} className="stack-tile">
          <HexGlyph size={44} />
          <strong>Composio</strong>
          <span>Sends the alert where you work</span>
        </div>
        <AnimatedBeam containerRef={box} fromRef={a} toRef={b} curvature={26} />
        <AnimatedBeam
          containerRef={box}
          fromRef={b}
          toRef={c}
          curvature={-26}
          delay={1.2}
          color="var(--acid)"
        />
      </div>
    </section>
  );
}
