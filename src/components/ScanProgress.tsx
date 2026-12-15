import { useEffect, useState } from "react";
import { Progress } from "./ui";

/** Live run progress from sites.get.activeRun (UI 6.5, 7.5). */
export function ScanProgress({
  trigger,
  total,
  applied,
  startedAt,
}: {
  trigger: "baseline" | "scan";
  total: number;
  applied: number;
  startedAt: number;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  const slow = now - startedAt > 180_000;
  const label =
    trigger === "baseline"
      ? `Taking the first snapshot: ${applied} of ${total} pages`
      : `Checking ${applied} of ${total} pages. This usually takes about a minute.`;
  return (
    <div className="scan-progress" role="status">
      <Progress value={applied} max={Math.max(total, 1)} label={label} />
      {slow ? (
        <p className="muted">
          Taking longer than usual. Results will appear in the log when ready.
        </p>
      ) : null}
    </div>
  );
}
