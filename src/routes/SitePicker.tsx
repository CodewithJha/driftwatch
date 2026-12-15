import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MAX_PAGES_PER_SITE } from "../../convex/lib/constants";
import { registrableDomain } from "../../convex/lib/normalizeUrl";
import { DiscoveryFailed, DiscoveryProgress } from "../components/DiscoveryProgress";
import { FlowSteps } from "../components/FlowSteps";
import { PageMap } from "../components/visual/PageMap";
import {
  Banner,
  Button,
  EmptyState,
  ExternalLink,
  Skeleton,
  TextInput,
  UrlText,
} from "../components/ui";
import { scanCadenceHours, spendBlockedReason } from "../lib/budgetGate";
import { readError } from "../lib/errors";
import { checkUrl } from "../lib/urlCheck";

const PRESELECT = 5;

export function SitePicker({ ownerKey }: { ownerKey: string }) {
  const params = useParams<{ siteId: string }>();
  const siteId = params.siteId as Id<"sites"> | undefined;
  const site = useQuery(api.sites.get, siteId ? { ownerKey, siteId } : "skip");
  const pages = useQuery(api.sites.listPages, siteId ? { ownerKey, siteId } : "skip");

  if (!siteId) return <EmptyState glyph="site" title="Missing site address." />;
  if (site === undefined || pages === undefined) {
    return (
      <section className="flow" aria-busy="true" aria-label="Loading site">
        <FlowSteps current={2} />
        <Skeleton lines={4} height={44} />
      </section>
    );
  }
  if (site === null) {
    return (
      <EmptyState
        glyph="site"
        title="Site not found."
        actions={<Link to="/sites">Back to sites</Link>}
      />
    );
  }
  const stuck = site.status === "error" && pages.length > 0;
  const inFlow = site.status === "needs_selection" || site.status === "discovering";
  if (site.isDemo || site.presetId || stuck || (!inFlow && site.status !== "error")) {
    return <Navigate to={`/sites/${siteId}`} replace />;
  }
  if (site.status === "discovering") {
    return (
      <section className="flow">
        <FlowSteps current={2} />
        <h1>{site.name}</h1>
        <DiscoveryProgress host={site.host} />
      </section>
    );
  }
  if (site.status === "error") {
    return (
      <section className="flow">
        <FlowSteps current={2} />
        <h1>{site.name}</h1>
        <DiscoveryFailed ownerKey={ownerKey} siteId={siteId} reason={site.lastError} />
      </section>
    );
  }
  return (
    <PagePicker
      ownerKey={ownerKey}
      siteId={siteId}
      host={site.host}
      name={site.name}
      note={site.discoveryNote}
      intervalHours={site.scanIntervalHours}
      pages={pages}
    />
  );
}

type Candidate = {
  _id: Id<"pages">;
  url: string;
  title?: string | undefined;
  rankScore: number;
  source: string;
};

function PagePicker({
  ownerKey,
  siteId,
  host,
  name,
  note,
  intervalHours,
  pages,
}: {
  ownerKey: string;
  siteId: Id<"sites">;
  host: string;
  name: string;
  note?: string | undefined;
  intervalHours: number;
  pages: Candidate[];
}) {
  const navigate = useNavigate();
  const selectPages = useMutation(api.sites.selectPages);
  const budget = useQuery(api.budget.status, {});
  const blocked = spendBlockedReason(budget);

  const topScored = pages.filter((p) => p.rankScore > 0).slice(0, PRESELECT);
  const [edited, setEdited] = useState<Set<string> | null>(null);
  const selected = edited ?? new Set<string>(topScored.map((p) => p._id));
  const [manual, setManual] = useState<string[]>([]);
  const [manualInput, setManualInput] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const count = selected.size + manual.length;
  const full = count >= MAX_PAGES_PER_SITE;
  const known = new Set(pages.map((p) => p.url));

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setEdited(next);
  };

  const onAddManual = (e: FormEvent) => {
    e.preventDefault();
    setManualError(null);
    const c = checkUrl(manualInput);
    if (!c.ok) return setManualError(c.message);
    if (registrableDomain(new URL(c.normalized).hostname) !== host) {
      return setManualError("That address is not on this site.");
    }
    if (known.has(c.normalized) || manual.includes(c.normalized)) {
      return setManualError("That page is already in the list.");
    }
    if (full) return setManualError("Limit reached. Unselect a page first.");
    setManual([...manual, c.normalized]);
    setManualInput("");
  };

  const onSubmit = () => {
    setBusy(true);
    setError(null);
    selectPages({
      ownerKey,
      siteId,
      pageIds: [...selected] as Id<"pages">[],
      ...(manual.length > 0 ? { extraUrls: manual } : {}),
    })
      .then(() => void navigate(`/sites/${siteId}`))
      .catch((e: unknown) => {
        const err = readError(e);
        if (err.code === "STATE_CONFLICT") return void navigate(`/sites/${siteId}`);
        setError(err.message);
      })
      .finally(() => setBusy(false));
  };

  const reason = blocked
    ? `${blocked} Picked pages are not saved.`
    : count === 0
      ? "Pick at least one page."
      : undefined;
  const every = scanCadenceHours(intervalHours, budget);

  return (
    <section className="flow picker">
      <FlowSteps current={3} />
      <div className="flow-hero">
        <h1>Pick the pages to watch on {name}</h1>
        <PageMap host={host} count={pages.length} hot={Math.min(count, pages.length)} />
      </div>
      <div className="picker-head">
        <p className="muted">
          {pages.length === 0
            ? "No candidate pages were found."
            : `We found ${pages.length} likely page${pages.length === 1 ? "" : "s"}. Pick up to ${MAX_PAGES_PER_SITE}.`}
        </p>
        <p className="id-tag" aria-live="polite">
          Selected {count} / {MAX_PAGES_PER_SITE}
        </p>
      </div>
      {note ? (
        <Banner tone="info" title="About the page search">
          {note}
        </Banner>
      ) : null}
      {topScored.length === 0 && pages.length > 0 ? (
        <p className="muted">Nothing stood out. Pick pages that list releases or migrations.</p>
      ) : null}
      <div className="picker-tools">
        <Button
          variant="quiet"
          onClick={() => setEdited(new Set(topScored.map((p) => p._id)))}
          disabled={topScored.length === 0}
        >
          Select top {PRESELECT}
        </Button>
        <Button variant="quiet" onClick={() => setEdited(new Set())}>
          Clear
        </Button>
      </div>
      <ul className="candidates">
        {pages.map((p) => {
          const checked = selected.has(p._id);
          const locked = !checked && full;
          return (
            <li key={p._id} className="candidate">
              <label className="candidate-main">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={locked}
                  onChange={() => toggle(p._id)}
                />
                <span className="candidate-text">
                  <UrlText url={p.url} showHost={false} maxChars={64} />
                  {p.title ? <span className="candidate-title">{p.title}</span> : null}
                  {locked ? (
                    <span className="candidate-title">Limit reached. Unselect a page first.</span>
                  ) : null}
                </span>
                <span className="mono candidate-score">score {p.rankScore}</span>
              </label>
              <ExternalLink href={p.url}>
                <span className="visually-hidden">Open </span>view
              </ExternalLink>
            </li>
          );
        })}
        {manual.map((u) => (
          <li key={u} className="candidate">
            <span className="candidate-main">
              <span className="candidate-text">
                <UrlText url={u} showHost={false} maxChars={64} />
                <span className="candidate-title">added by you</span>
              </span>
            </span>
            <Button variant="quiet" onClick={() => setManual(manual.filter((m) => m !== u))}>
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <form className="manual" onSubmit={onAddManual} aria-label="Add a page address" noValidate>
        <TextInput
          label="Add a page address manually"
          placeholder={`https://${host}/changelog`}
          value={manualInput}
          onChange={(e) => setManualInput(e.target.value)}
          spellCheck={false}
          autoComplete="off"
          {...(manualError ? { error: manualError } : {})}
        />
        <Button type="submit" disabled={full}>
          Add
        </Button>
      </form>
      <footer className="picker-foot">
        <p className="cost-line">
          About {count} credit{count === 1 ? "" : "s"} now, then about {count} per scan. Rescanned
          every {every} hours{every !== intervalHours ? " while credits are low" : ""}.
          {full ? ` Most pages you can watch: ${MAX_PAGES_PER_SITE}.` : ""}
        </p>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <Button
          variant="primary"
          busy={busy}
          disabled={count === 0 || Boolean(blocked)}
          {...(reason ? { disabledReason: reason } : {})}
          onClick={onSubmit}
        >
          Start watching
        </Button>
      </footer>
    </section>
  );
}
