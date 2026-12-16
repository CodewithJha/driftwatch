import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { spendBlockedReason } from "../lib/budgetGate";
import { readError } from "../lib/errors";
import { Button } from "./ui";

/**
 * Rescan with every disabled reason spelled out (UI 7.5): budget, running
 * scan, cooldown countdown and the daily quota.
 */
export function RescanButton({
  ownerKey,
  siteId,
  status,
  selectedCount,
  running = false,
  compact = false,
  onStarted,
}: {
  ownerKey: string;
  siteId: Id<"sites">;
  status: string;
  selectedCount: number;
  running?: boolean;
  compact?: boolean;
  onStarted?: () => void;
}) {
  const rescan = useMutation(api.sites.requestRescan);
  const budget = useQuery(api.budget.status, {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [restarted, setRestarted] = useState<"discovery" | "baseline" | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [quota, setQuota] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (status !== "watching" && status !== "error" && status !== "paused_budget") return null;

  const blocked =
    spendBlockedReason(budget) ?? (status === "paused_budget" ? "Credits are used up." : null);
  const reason = running
    ? "Scan in progress"
    : quota
      ? "Daily rescan limit reached. Resets at 00:00 UTC."
      : cooldown > 0
        ? `Rescan available in ${cooldown} s`
        : blocked;

  const onClick = () => {
    setBusy(true);
    setError(null);
    setStarted(false);
    rescan({ ownerKey, siteId })
      .then((r) => {
        setRestarted(r.restarted ?? null);
        setStarted(true);
        onStarted?.();
      })
      .catch((e: unknown) => {
        const err = readError(e);
        if (err.code === "COOLDOWN" && err.retryAfterMs) {
          setCooldown(Math.max(1, Math.ceil(err.retryAfterMs / 1000)));
        } else if (err.code === "QUOTA_EXCEEDED") {
          setQuota(true);
        } else {
          setError(err.message);
        }
      })
      .finally(() => setBusy(false));
  };

  return (
    <span className="rescan">
      <Button
        variant={compact ? "secondary" : "primary"}
        busy={busy}
        disabled={Boolean(reason)}
        onClick={onClick}
        className={compact ? "btn--sm" : ""}
      >
        {running ? "Scan in progress" : "Rescan now"}
      </Button>
      {!compact && !reason ? <span className="btn-hint">about {selectedCount} credits</span> : null}
      {reason && !running ? <span className="btn-hint">{reason}</span> : null}
      {started ? (
        <span role="status" className="btn-hint">
          {restarted === "discovery"
            ? "looking for pages again"
            : restarted === "baseline"
              ? "taking the first snapshot again"
              : "scan scheduled"}
        </span>
      ) : null}
      {error ? (
        <span role="alert" className="btn-hint btn-hint--error">
          {error}
        </span>
      ) : null}
    </span>
  );
}
