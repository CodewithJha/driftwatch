import type { Severity } from "../../../convex/lib/validators";

const LABELS: Record<Severity, string> = { high: "HIGH", medium: "MED", low: "LOW" };
const NAMES: Record<Severity, string> = { high: "High", medium: "Medium", low: "Low" };

/**
 * Severity as shape plus text (UI 2.3): high is a filled circle with a heavy
 * ring, medium a filled circle, low a hollow circle. A dashed outer ring
 * marks a provisional classification (extraction still pending). The shape
 * carries the meaning in grayscale; the label carries it for assistive tech.
 */
export function SeverityMark({
  severity,
  provisional = false,
  size = "md",
}: {
  severity: Severity;
  provisional?: boolean;
  size?: "sm" | "md";
}) {
  const label = LABELS[severity] + (provisional ? "?" : "");
  const name = `${NAMES[severity]} severity${provisional ? ", provisional" : ""}`;
  return (
    <span className={`severity severity--${severity} severity--${size}`} aria-label={name}>
      <svg
        className="severity-node"
        viewBox="0 0 16 16"
        width={size === "sm" ? 12 : 16}
        height={size === "sm" ? 12 : 16}
        aria-hidden="true"
        focusable="false"
      >
        {severity === "high" ? (
          <>
            <circle cx="8" cy="8" r="4.25" fill="currentColor" />
            <circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" strokeWidth="1.75" />
          </>
        ) : severity === "medium" ? (
          <circle cx="8" cy="8" r="5" fill="currentColor" />
        ) : (
          <circle cx="8" cy="8" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
        )}
        {provisional ? (
          <circle
            cx="8"
            cy="8"
            r="7.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.1"
            strokeDasharray="2.5 2.25"
          />
        ) : null}
      </svg>
      <span className="severity-label" aria-hidden="true">
        {label}
      </span>
    </span>
  );
}
