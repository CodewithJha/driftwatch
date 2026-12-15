import { RelativeTime } from "./ui";

export type RunRow = {
  _id: string;
  trigger: string;
  status: string;
  startedAt: number;
  counts: { new: number; same: number; changed: number; removed: number; error: number };
  creditsEstimated: number;
  creditsReported?: number | undefined;
  error?: string | undefined;
};

const TRIGGERS: Record<string, string> = {
  cron: "scheduled",
  manual: "manual",
  baseline: "first snapshot",
  seed: "demo seed",
};

/** Last runs as ruled ledger rows; credits sit in a right-aligned column (UI 7.2). */
export function RunHistory({ runs }: { runs: RunRow[] }) {
  return (
    <ol className="runs">
      {runs.map((r) => (
        <li key={r._id} className="run">
          <div className="run-main">
            <RelativeTime at={r.startedAt} />
            <span className="run-trigger">{TRIGGERS[r.trigger] ?? r.trigger}</span>
            <span className={`run-status run-status--${r.status}`}>{r.status}</span>
          </div>
          <p className="run-counts mono">
            new {r.counts.new}, same {r.counts.same}, changed {r.counts.changed}, removed{" "}
            {r.counts.removed}, error {r.counts.error}
          </p>
          <p className="run-credits mono">
            {r.creditsReported ?? r.creditsEstimated}
            {r.creditsReported === undefined ? " est." : ""} credits
          </p>
          {r.error ? <p className="run-error">{r.error}</p> : null}
        </li>
      ))}
    </ol>
  );
}
