/** Labelled progress bar — text plus bar, never colour alone (UI 17). */
export function Progress({
  value,
  max,
  label,
  tone = "normal",
}: {
  value: number;
  max: number;
  label: string;
  tone?: "normal" | "warn" | "error";
}) {
  return (
    <span className={`progress progress--${tone}`}>
      <span className="progress-label">{label}</span>
      <progress className="progress-bar" value={value} max={max}>
        {value} of {max}
      </progress>
      <span className="progress-value mono">
        {value}/{max}
      </span>
    </span>
  );
}
