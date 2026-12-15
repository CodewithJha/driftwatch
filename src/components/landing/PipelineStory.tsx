import { motion, useInView, useReducedMotion, useScroll, useTransform } from "motion/react";
import { useRef, type ReactNode } from "react";
import { Bell, FileDiff, Map as MapIcon, Radar, ScanSearch } from "../fx/icons";
import {
  AlertIllustration,
  CrawlIllustration,
  ExtractIllustration,
  MapIllustration,
  WatchIllustration,
} from "./Illustrations";

interface Step {
  id: string;
  title: string;
  body: string;
  icon: ReactNode;
  art: ReactNode;
}

const STEPS: Step[] = [
  {
    id: "map",
    title: "Map",
    body: "Point Driftwatch at a docs site. It finds every page and you pick the ones that matter.",
    icon: <MapIcon size={22} />,
    art: <MapIllustration />,
  },
  {
    id: "crawl",
    title: "Crawl",
    body: "Each chosen page is fetched as clean markdown. That first copy is the baseline.",
    icon: <ScanSearch size={22} />,
    art: <CrawlIllustration />,
  },
  {
    id: "watch",
    title: "Watch",
    body: "On a schedule it fetches again and compares. Pages that did not change cost nothing to read.",
    icon: <Radar size={22} />,
    art: <WatchIllustration />,
  },
  {
    id: "extract",
    title: "Extract",
    body: "When a line changes, the raw diff is kept. A model reads it and names the affected API, always next to the quote.",
    icon: <FileDiff size={22} />,
    art: <ExtractIllustration />,
  },
  {
    id: "alert",
    title: "Alert",
    body: "The change is graded by how likely it is to break your code and sent to your channel.",
    icon: <Bell size={22} />,
    art: <AlertIllustration />,
  },
];

function StepBlock({ step, index }: { step: Step; index: number }) {
  const ref = useRef<HTMLLIElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -20% 0px" });
  const reduced = useReducedMotion();
  const on = inView || reduced;
  return (
    <li ref={ref} className={`story-step${on ? " is-in" : ""}`} data-step={step.id}>
      <motion.div
        className="story-copy"
        initial={reduced ? false : { opacity: 0, x: -28 }}
        animate={on ? { opacity: 1, x: 0 } : undefined}
        transition={{ duration: 0.5, ease: [0.2, 0, 0, 1] }}
      >
        <span className="story-num">{String(index + 1).padStart(2, "0")}</span>
        <h3 className="story-title">
          <span className="story-icon" aria-hidden="true">
            {step.icon}
          </span>
          {step.title}
        </h3>
        <p>{step.body}</p>
      </motion.div>
      <div className="story-art">{step.art}</div>
    </li>
  );
}

/** Map, crawl, watch, extract, alert: five beats that animate in as you scroll. */
export function PipelineStory() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 70%", "end 60%"] });
  const fill = useTransform(scrollYProgress, [0, 1], [0, 1]);
  return (
    <section ref={ref} className="story" aria-labelledby="story-h">
      <h2 id="story-h" className="sect-title">
        <span className="sect-kicker">How it works</span>
        From a docs URL to a graded alert
      </h2>
      <div className="story-rail" aria-hidden="true">
        <motion.span className="story-rail-fill" style={{ scaleY: fill }} />
      </div>
      <ol className="story-list">
        {STEPS.map((s, i) => (
          <StepBlock key={s.id} step={s} index={i} />
        ))}
      </ol>
    </section>
  );
}
