import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { readError } from "../lib/errors";
import { Button, InlineError, Spinner } from "./ui";
import { PageMap } from "./visual/PageMap";

/** Step 2: one map call is running on the server; leaving the page is safe (UI 6.3). */
export function DiscoveryProgress({ host }: { host: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  // Page count is not known until the server finishes, so the map fills as time passes.
  const guess = Math.min(24, 3 + Math.floor(seconds * 1.4));
  return (
    <div className="progress-card progress-card--map" aria-live="polite">
      <PageMap host={host} count={guess} active />
      <Spinner label="Discovering pages" />
      <div>
        <p className="progress-title">Finding changelog and migration pages on {host}</p>
        <p className="muted">
          <span className="mono">{seconds}s</span> elapsed. You can leave this page. Discovery keeps
          going.
        </p>
        {seconds >= 30 ? <p className="muted">Still working. Large sites take longer.</p> : null}
        {seconds >= 90 ? (
          <p className="muted">If this doesn't finish, the scan will stop and you can retry.</p>
        ) : null}
      </div>
    </div>
  );
}

/** Failed first step: show the stored reason and offer a retry (UI 6.3). */
export function DiscoveryFailed({
  ownerKey,
  siteId,
  reason,
}: {
  ownerKey: string;
  siteId: Id<"sites">;
  reason?: string | undefined;
}) {
  const rescan = useMutation(api.sites.requestRescan);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const onRetry = () => {
    setBusy(true);
    setError(null);
    rescan({ ownerKey, siteId })
      .then(() => setStarted(true))
      .catch((e: unknown) => setError(readError(e).message))
      .finally(() => setBusy(false));
  };
  return (
    <div className="progress-card progress-card--error">
      <div>
        <p className="progress-title">We couldn't take the first step.</p>
        {reason ? <p className="muted">{reason}</p> : null}
        <p className="muted">Retrying costs another credit.</p>
        <Button variant="primary" busy={busy} disabled={started} onClick={onRetry}>
          {started ? "Retry started" : "Try again"}
        </Button>
        {error ? <InlineError id="discovery-retry-error">{error}</InlineError> : null}
      </div>
    </div>
  );
}
