import { useAction, useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { isStorageBlocked } from "../lib/owner";
import { readError } from "../lib/errors";

type ChannelRow = {
  _id: Id<"alertChannels">;
  type: "github" | "slack";
  target: string;
  connection: "none" | "pending" | "active" | "error";
  enabled: boolean;
  alertsToday: number;
  lastError?: string;
};

export function Settings({ ownerKey }: { ownerKey: string }) {
  const channels = useQuery(api.notify.channels, { ownerKey });
  const budget = useQuery(api.budget.status, {});
  return (
    <section>
      <h1>Settings</h1>
      {isStorageBlocked() ? (
        <p role="alert">
          This browser blocks storage. Your stack and channels will be lost when you close the tab.
        </p>
      ) : null}

      <section aria-label="Alert channels">
        <h2>Alert channels</h2>
        <p>
          High severity changes file a GitHub issue or post a Slack message on your own accounts
          through Composio. Connect an account, then enable the channel.
        </p>
        <AddChannelForm ownerKey={ownerKey} />
        {channels === undefined ? (
          <p>Loading channels…</p>
        ) : channels.length === 0 ? (
          <p>No channels yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Target</th>
                <th>Connection</th>
                <th>Enabled</th>
                <th>Alerts today</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {channels.map((c) => (
                <ChannelRowView key={c._id} ownerKey={ownerKey} channel={c} />
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-label="Budget" id="budget">
        <h2>Budget and usage</h2>
        {budget === undefined ? (
          <p>Loading budget…</p>
        ) : (
          <dl>
            <dt>Credits used</dt>
            <dd>
              {budget.used} / {budget.cap} (reserve {budget.reserve}, spendable {budget.spendable})
            </dd>
            <dt>State</dt>
            <dd>
              {budget.state}
              {budget.overSoftTarget ? ` — over the soft target of ${budget.softTarget}` : ""}
            </dd>
            <dt>Today ({budget.dayKey})</dt>
            <dd>
              {budget.creditsToday} credits, {budget.dailyRemaining} of {budget.dailyCap} daily
              remaining, {budget.extractsToday} extractions
            </dd>
            <dt>Searches today</dt>
            <dd>
              {budget.searchesToday} / {budget.searchCap}
            </dd>
            {budget.lastRollupAt ? (
              <>
                <dt>Last rollup</dt>
                <dd>{new Date(budget.lastRollupAt).toLocaleString()}</dd>
              </>
            ) : null}
          </dl>
        )}
      </section>
    </section>
  );
}

function AddChannelForm({ ownerKey }: { ownerKey: string }) {
  const saveChannel = useMutation(api.notify.saveChannel);
  const [type, setType] = useState<"github" | "slack">("github");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setAdded(false);
    saveChannel({ ownerKey, type, target })
      .then(() => {
        setAdded(true);
        setTarget("");
      })
      .catch((err: unknown) => setError(readError(err).message));
  };

  return (
    <form onSubmit={onSubmit} aria-label="Add channel">
      <label>
        Type{" "}
        <select value={type} onChange={(e) => setType(e.target.value as "github" | "slack")}>
          <option value="github">GitHub</option>
          <option value="slack">Slack</option>
        </select>
      </label>{" "}
      <label>
        Target{" "}
        <input
          type="text"
          required
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder={type === "github" ? "owner/repo" : "#channel or channel id"}
        />
      </label>{" "}
      <button type="submit">Add channel</button>
      {added ? <span role="status"> channel saved</span> : null}
      {error ? <span role="alert"> {error}</span> : null}
    </form>
  );
}

function ChannelRowView({ ownerKey, channel }: { ownerKey: string; channel: ChannelRow }) {
  const setEnabled = useMutation(api.notify.setEnabled);
  const startConnect = useAction(api.notifyActions.startConnect);
  const refreshConnection = useAction(api.notifyActions.refreshConnection);
  const [error, setError] = useState<string | null>(null);
  const [connectUrl, setConnectUrl] = useState<string | null>(null);
  const [connection, setConnection] = useState<string | null>(null);

  const onToggle = (enabled: boolean) => {
    setError(null);
    setEnabled({ ownerKey, channelId: channel._id, enabled }).catch((e: unknown) =>
      setError(readError(e).message),
    );
  };
  const onConnect = () => {
    setError(null);
    setConnectUrl(null);
    startConnect({ ownerKey, channelId: channel._id })
      .then((r) => setConnectUrl(r.redirectUrl))
      .catch((e: unknown) => setError(readError(e).message));
  };
  const onRefresh = () => {
    setError(null);
    refreshConnection({ ownerKey, channelId: channel._id })
      .then((r) => setConnection(r.connection))
      .catch((e: unknown) => setError(readError(e).message));
  };

  return (
    <tr>
      <td>{channel.type}</td>
      <td>
        <code>{channel.target}</code>
      </td>
      <td>
        {connection ?? channel.connection}
        {channel.lastError ? <span role="alert"> {channel.lastError}</span> : null}
      </td>
      <td>
        <input
          type="checkbox"
          aria-label={`enable ${channel.type} ${channel.target}`}
          checked={channel.enabled}
          disabled={channel.connection !== "active" && !channel.enabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
      </td>
      <td>{channel.alertsToday}</td>
      <td>
        <button type="button" onClick={onConnect}>
          Connect
        </button>{" "}
        <button type="button" onClick={onRefresh}>
          Refresh
        </button>
        {connectUrl ? (
          <>
            {" "}
            <a href={connectUrl} target="_blank" rel="noopener noreferrer">
              open consent
            </a>
          </>
        ) : null}
        {error ? <span role="alert"> {error}</span> : null}
      </td>
    </tr>
  );
}
