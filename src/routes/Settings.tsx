import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import { ChannelCard } from "../components/ChannelCard";
import { ListBoundary } from "../components/ListBoundary";
import { Banner, Button, EmptyState, Skeleton, TextInput } from "../components/ui";
import { readError } from "../lib/errors";
import { isStorageBlocked } from "../lib/owner";

export function Settings({ ownerKey }: { ownerKey: string }) {
  const budget = useQuery(api.budget.status, {});
  return (
    <section>
      <h1>Settings</h1>
      <nav className="jump" aria-label="Jump to">
        <a href="#alerts">Alerts and integrations</a>
        <a href="#budget">Budget and usage</a>
      </nav>
      {isStorageBlocked() ? (
        <Banner tone="warn" title="This browser blocks storage.">
          Your stack and channels will be lost when you close the tab.
        </Banner>
      ) : null}
      <div className="settings-grid">
        <section aria-labelledby="alerts-h" id="alerts" className="settings-col">
          <h2 id="alerts-h" className="section-title">
            Alerts and integrations
          </h2>
          <p className="muted">
            High severity changes file a GitHub issue or post a Slack message on your own accounts.
            Connected through Composio. Without a channel, changes still appear in your log.
          </p>
          <ListBoundary what="your channels">
            <Channels ownerKey={ownerKey} />
          </ListBoundary>
        </section>

        <section aria-labelledby="budget-h" id="budget" className="settings-col">
          <h2 id="budget-h" className="section-title">
            Budget and usage
          </h2>
          {budget === undefined ? (
            <Skeleton lines={4} />
          ) : (
            <dl className="kv">
              <dt>Credits used</dt>
              <dd>
                {budget.used} / {budget.cap} (reserve {budget.reserve}, spendable {budget.spendable}
                )
              </dd>
              <dt>State</dt>
              <dd>{budget.state}</dd>
              <dt>Today ({budget.dayKey})</dt>
              <dd>
                {budget.creditsToday} credits, {budget.dailyRemaining} of {budget.dailyCap} daily
                remaining
              </dd>
            </dl>
          )}
        </section>
      </div>
    </section>
  );
}

function Channels({ ownerKey }: { ownerKey: string }) {
  const channels = useQuery(api.notify.channels, { ownerKey });
  const [params, setParams] = useSearchParams();
  const returning = params.get("channel");
  const stripped = useRef(false);
  useEffect(() => {
    if (returning && !stripped.current) {
      stripped.current = true;
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.delete("channel");
          return next;
        },
        { replace: true },
      );
    }
  }, [returning, setParams]);
  // Kept after the param is stripped so the card still runs its one check.
  const [refreshId] = useState(returning);

  if (channels === undefined) {
    return (
      <div aria-busy="true" aria-label="Loading channels">
        <Skeleton lines={2} height={96} />
      </div>
    );
  }
  return (
    <>
      {channels.length === 0 ? (
        <EmptyState
          glyph="plug"
          title="No alert channels."
          body="Connect GitHub to get an issue for each high severity change that affects your stack. Slack is optional."
        />
      ) : (
        <ul className="channels">
          {channels.map((c) => (
            <ChannelCard
              key={c._id}
              ownerKey={ownerKey}
              channel={c}
              refreshOnLoad={refreshId === c._id}
            />
          ))}
        </ul>
      )}
      <AddChannelForm ownerKey={ownerKey} />
      <p className="muted">Channels only get alerts for changes detected after they connect.</p>
    </>
  );
}

function AddChannelForm({ ownerKey }: { ownerKey: string }) {
  const saveChannel = useMutation(api.notify.saveChannel);
  const [type, setType] = useState<"github" | "slack">("github");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setAdded(false);
    setBusy(true);
    saveChannel({ ownerKey, type, target: target.trim() })
      .then(() => {
        setAdded(true);
        setTarget("");
      })
      .catch((err: unknown) => setError(readError(err).message))
      .finally(() => setBusy(false));
  };

  return (
    <form onSubmit={onSubmit} aria-label="Add channel" className="add-channel">
      <h3 className="add-channel-title">Add a channel</h3>
      <div className="add-channel-row">
        <label className="field">
          <span className="field-label">Type</span>
          <select
            className="input"
            value={type}
            onChange={(e) => setType(e.target.value as "github" | "slack")}
          >
            <option value="github">GitHub</option>
            <option value="slack">Slack</option>
          </select>
        </label>
        <TextInput
          label="Target"
          required
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder={type === "github" ? "owner/repo" : "#channel or channel id"}
          help={
            type === "github"
              ? "The repository that receives issues."
              : "The channel that receives messages."
          }
          autoComplete="off"
          spellCheck={false}
        />
        <Button type="submit" variant="primary" busy={busy}>
          Add channel
        </Button>
      </div>
      {added ? <p role="status">Channel saved. Connect it to start alerts.</p> : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
