import { Check, Globe, ListChecks, Map as MapIcon, Radar } from "lucide-react";

const STEPS = [
  { label: "Source", icon: Globe },
  { label: "Discover", icon: MapIcon },
  { label: "Pick pages", icon: ListChecks },
  { label: "Baseline", icon: Radar },
] as const;

/** The four add-site steps as an ordered list with a progress rail. */
export function FlowSteps({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <ol
      className="flow-steps"
      aria-label="Add a site, steps"
      style={{ "--done": (current - 1) / (STEPS.length - 1) } as React.CSSProperties}
    >
      {STEPS.map(({ label, icon: Icon }, i) => {
        const done = i + 1 < current;
        return (
          <li
            key={label}
            className="flow-step"
            aria-current={i + 1 === current ? "step" : undefined}
            data-done={done || undefined}
          >
            <span className="flow-step-num" aria-hidden="true">
              {done ? <Check size={16} strokeWidth={3} /> : <Icon size={16} strokeWidth={2.2} />}
            </span>
            <span className="flow-step-label">
              <span className="flow-step-count" aria-hidden="true">
                {i + 1}.
              </span>{" "}
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
