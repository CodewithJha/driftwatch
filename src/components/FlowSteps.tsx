const STEPS = ["Source", "Discover", "Pick pages", "Baseline"] as const;

/** The four add-site steps as a plain ordered list, not a stepper (UI 6). */
export function FlowSteps({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="flow-steps" aria-label="Add a site, steps">
      {STEPS.map((label, i) => (
        <li
          key={label}
          className="flow-step"
          aria-current={i + 1 === current ? "step" : undefined}
          data-done={i + 1 < current || undefined}
        >
          <span className="flow-step-num" aria-hidden="true">
            {i + 1}.
          </span>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}
