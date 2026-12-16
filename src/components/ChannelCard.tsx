import { useAction, useMutation } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MAX_ALERTS_PER_DAY } from "../../convex/lib/constants";
import { readError } from "../lib/errors";
import { Button, Chip, ExternalLink, Mono } from "./ui";

export type ChannelRow = {
  _id: Id<"alertChannels">;
  type: "github" | "slack";
  target: string;
  connection: "none" | "pending" | "active" | "error";
  enabled: boolean;
  alertsToday: number;
  lastError?: string | undefined;
};

// Neutral stand-ins, not the vendors' marks: a branching node for GitHub, a hash for Slack.
function GitHubGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="square"
    >
      <circle cx="6" cy="5" r="2.5" />
      <circle cx="6" cy="19" r="2.5" />
      <circle cx="18" cy="9" r="2.5" />
      <path d="M6 7.5v9M18 11.5c0 4-6 2-11 6" />
    </svg>
  );
}
function SlackGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="square"
    >
      <path d="M9 3 7 21M17 3l-2 18M4 9h17M3 15h17" />
    </svg>
  );
}

const POLL_MS = 3_000;
const POLL_LIMIT = 40; // 2 minutes
const RESTART_AFTER_MS = 30_000;
const NAMES = { github: "GitHub", slack: "Slack" } as const;

type Override = { from: ChannelRow["connection"]; value: ChannelRow["connection"] };

/**
 * One alert channel. Connection state is the server's; the only polling in
 * the app lives here: while pending and the tab is visible, ask for the
 * state every 3 s for at most 2 minutes (UI 10.5).
 */
export function ChannelCard({
  ownerKey,
  channel,
  refreshOnLoad = false,
}: {
  ownerKey: string;
  channel: ChannelRow;
  refreshOnLoad?: boolean;
}) {
  const setEnabled = useMutation(api.notify.setEnabled);
  const startConnect = useAction(api.notifyActions.startConnect);
  const refreshConnection = useAction(api.notifyActions.refreshConnection);
  const [error, setError] = useState<string | null>(null);
  const [consentUrl, setConsentUrl] = useState<string | null>(null);
  const [override, setOverride] = useState<Override | null>(null);
  const [busy, setBusy] = useState<"connect" | "refresh" | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [canRestart, setCanRestart] = useState(false);
  const ticks = useRef(0);
  const inFlight = useRef(false);

  const connection =
    override && override.from === channel.connection ? override.value : channel.connection;
  const name = NAMES[channel.type];
  const id = channel._id;

  const refresh = useCallback(
    (manual: boolean) => {
      if (inFlight.current) return;
      inFlight.current = true;
      if (manual) {
        setBusy("refresh");
        setError(null);
        setGaveUp(false);
        ticks.current = 0;
      }
      refreshConnection({ ownerKey, channelId: id })
        .then((r) => setOverride({ from: channel.connection, value: r.connection }))
        .catch((e: unknown) => {
          if (manual) setError(readError(e).message);
        })
        .finally(() => {
          inFlight.current = false;
          if (manual) setBusy(null);
        });
    },
    [refreshConnection, ownerKey, id, channel.connection],
  );

  // The consent tab redirects back with ?channel=<id>; ask the server once.
  const asked = useRef(false);
  useEffect(() => {
    if (refreshOnLoad && !asked.current) {
      asked.current = true;
      refresh(true);
    }
  }, [refreshOnLoad, refresh]);

  const pending = connection === "pending";
  useEffect(() => {
    if (!pending) return;
    const start = Date.now();
    const allowRestart = setTimeout(() => setCanRestart(true), RESTART_AFTER_MS);
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (ticks.current >= POLL_LIMIT) {
        clearInterval(timer);
        setGaveUp(true);
        return;
      }
      ticks.current += 1;
      refresh(false);
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - start > POLL_MS) refresh(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(allowRestart);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pending, refresh]);

  const onConnect = () => {
    setError(null);
    setConsentUrl(null);
    setBusy("connect");
    setCanRestart(false);
    startConnect({ ownerKey, channelId: id })
      .then((r) => {
        if (r.redirectUrl === null) return;
        if (!/^https:\/\//i.test(r.redirectUrl)) {
          setError("Could not start the connection. Try again in a moment.");
          return;
        }
        setConsentUrl(r.redirectUrl);
        setGaveUp(false);
        ticks.current = 0;
        window.open(r.redirectUrl, "_blank", "noopener");
      })
      .catch((e: unknown) => {
        const err = readError(e);
        setError(
          err.code === "STATE_CONFLICT"
            ? "A connection is already starting. Wait a few seconds."
            : err.code === "UPSTREAM_FAILED"
              ? "Could not start the connection. Try again in a moment."
              : err.message,
        );
      })
      .finally(() => setBusy(null));
  };
  const onToggle = (enabled: boolean) => {
    setError(null);
    setEnabled({ ownerKey, channelId: id, enabled }).catch((e: unknown) =>
      setError(readError(e).message),
    );
  };

  const connectLabel = connection === "error" ? "Reconnect" : `Connect ${name}`;
  const full = channel.alertsToday >= MAX_ALERTS_PER_DAY;
  const canEnable = connection === "active" || channel.enabled;

  return (
    <li className={`channel channel--${connection}`} data-channel={id}>
      <div className="channel-head">
        <span className={`logo-tile logo-tile--${channel.type}`} aria-hidden="true">
          {channel.type === "github" ? <GitHubGlyph /> : <SlackGlyph />}
          <i className={`led led--${connection}`} />
        </span>
        <h3 className="channel-name">{name}</h3>
        <Mono wrap="anywhere">{channel.target}</Mono>
        <ConnectionStatus connection={connection} />
      </div>

      {connection === "pending" ? (
        <p className="muted">
          {gaveUp
            ? "Still waiting. Connection requests expire after about 10 minutes. Press Start over to get a new link."
            : "Approve access in the tab that opened. This page checks every few seconds."}
        </p>
      ) : null}
      {channel.lastError && connection === "error" ? (
        <p className="channel-error">{channel.lastError}</p>
      ) : null}

      <div className="channel-actions">
        {connection === "none" || connection === "error" ? (
          <Button variant="primary" busy={busy === "connect"} onClick={onConnect}>
            {connectLabel}
          </Button>
        ) : null}
        {connection === "pending" ? (
          <>
            <Button busy={busy === "refresh"} onClick={() => refresh(true)}>
              Check again
            </Button>
            {canRestart || gaveUp ? (
              <Button variant="quiet" busy={busy === "connect"} onClick={onConnect}>
                Start over
              </Button>
            ) : null}
          </>
        ) : null}
        {connection === "active" ? (
          <Button variant="quiet" busy={busy === "refresh"} onClick={() => refresh(true)}>
            Refresh
          </Button>
        ) : null}
        {consentUrl ? <ExternalLink href={consentUrl}>Open the approval page</ExternalLink> : null}
      </div>

      <div className="channel-foot">
        <label className={`switch${canEnable ? "" : " switch--off"}`}>
          <input
            type="checkbox"
            aria-label={`Enabled: ${channel.type} ${channel.target}`}
            checked={channel.enabled}
            disabled={!canEnable}
            onChange={(e) => onToggle(e.target.checked)}
          />
          <span>Enabled</span>
        </label>
        {!canEnable ? <span className="btn-hint">Connect first.</span> : null}
        <span className="mono channel-quota">
          {full
            ? "Alerts paused today. More resume at 00:00 UTC."
            : `Alerts today: ${channel.alertsToday} of ${MAX_ALERTS_PER_DAY}`}
        </span>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}

function ConnectionStatus({ connection }: { connection: ChannelRow["connection"] }) {
  const map = {
    none: ["Not connected", "neutral"],
    pending: ["Waiting for you to approve access…", "info"],
    active: ["Connected", "neutral"],
    error: ["Needs reconnecting", "warn"],
  } as const;
  const [text, tone] = map[connection];
  return (
    <Chip tone={tone}>
      <span className="visually-hidden">Connection: </span>
      {text}
    </Chip>
  );
}
