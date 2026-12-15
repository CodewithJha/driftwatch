import { useMutation } from "convex/react";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { readError } from "../lib/errors";

/**
 * Registers the anonymous owner once per page load (UI 3.3). Children render
 * immediately; a failure shows a retryable notice instead of blocking the app.
 */
export function OwnerGate({ ownerKey, children }: { ownerKey: string; children: ReactNode }) {
  const ensure = useMutation(api.owners.ensure);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    ensure({ ownerKey }).catch((e: unknown) => {
      if (!cancelled) setError(readError(e).message);
    });
    return () => {
      cancelled = true;
    };
  }, [ensure, ownerKey, attempt]);
  return (
    <>
      {error ? (
        <p role="alert">
          Could not register this browser: {error}{" "}
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAttempt((a) => a + 1);
            }}
          >
            Try again
          </button>
        </p>
      ) : null}
      {children}
    </>
  );
}
