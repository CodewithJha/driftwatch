import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../../convex/_generated/api";
import { PRESETS } from "../../convex/lib/presets";
import { FlowSteps } from "../components/FlowSteps";
import { Banner, Button, Mono, TextInput, UrlText } from "../components/ui";
import { PageMap } from "../components/visual/PageMap";
import { SiteMark } from "../components/visual/SiteMark";
import { spendBlockedReason } from "../lib/budgetGate";
import { readError } from "../lib/errors";
import { checkUrl } from "../lib/urlCheck";

const PRESET_IDS = Object.keys(PRESETS);

export function AddSite({ ownerKey }: { ownerKey: string }) {
  const navigate = useNavigate();
  const add = useMutation(api.sites.add);
  const sites = useQuery(api.sites.list, { ownerKey });
  const budget = useQuery(api.budget.status, {});
  const quota = useQuery(api.owners.quota, { ownerKey });
  const spendBlocked = spendBlockedReason(budget);
  const limits = budget?.limits;
  const globalFull = limits !== undefined && limits.globalAddsToday >= limits.globalAddsPerDay;
  const ownerFull = quota !== undefined && quota.addsLeft <= 0;
  const blocked =
    spendBlocked ??
    (globalFull ? "All visitors together have used today's new-site limit." : null) ??
    (ownerFull ? "You have used today's new-site limit." : null);

  const [url, setUrl] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);

  const watchedPresets = new Set((sites ?? []).filter((s) => s.presetId).map((s) => s.presetId));
  const check = checkUrl(url);
  const showCheck = touched && url.trim() !== "";

  const run = (
    key: string,
    args: { url: string } | { presetId: string },
    onDone: (id: string, existing: boolean) => void,
  ) => {
    setError(null);
    setBusy(key);
    add({ ownerKey, ...args })
      .then((r) => onDone(r.siteId, r.existing))
      .catch((e: unknown) => {
        const err = readError(e);
        if (err.code === "QUOTA_EXCEEDED") setLocked(true);
        setError(err.message);
      })
      .finally(() => setBusy(null));
  };

  const onPreset = (id: string) =>
    run(id, { presetId: id }, (siteId) => void navigate(`/sites/${siteId}`));
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!check.ok) return;
    run(
      "url",
      { url: check.normalized },
      (siteId, existing) =>
        void navigate(existing ? `/sites/${siteId}` : `/sites/${siteId}/select`),
    );
  };

  return (
    <section className="flow">
      <p className="crumb">
        <Link to="/sites">← Sites</Link>
      </p>
      <div className="flow-hero">
        <div>
          <h1>Watch a docs site</h1>
          <p className="flow-lede">
            Point Driftwatch at a docs or changelog address. It maps the site, you pick the pages
            that matter, and every change after that shows up as a diff.
          </p>
        </div>
        <PageMap
          host={check.ok ? check.normalized.replace(/^https?:\/\//, "") : "docs.example.com"}
          count={url.trim() ? 20 : 14}
          active={busy !== null}
        />
      </div>
      <FlowSteps current={1} />
      {blocked ? (
        <Banner tone="error" title="Adding sites is off">
          {blocked} You can still read everything already in the log.
        </Banner>
      ) : null}

      <section className="entry" aria-labelledby="presets-h">
        <h2 id="presets-h" className="entry-title">
          <span className="entry-num" aria-hidden="true">
            1a.
          </span>{" "}
          Start from a preset
        </h2>
        <p className="entry-lede">Skips discovery. The first snapshot starts right away.</p>
        {sites === undefined ? (
          <p aria-busy="true" className="muted">
            Checking which presets are already watched…
          </p>
        ) : null}
        <ul className="preset-grid">
          {PRESET_IDS.map((id) => {
            const p = PRESETS[id]!;
            const watched = watchedPresets.has(id);
            return (
              <li key={id} className="preset">
                <SiteMark name={p.name} size={44} />
                <h3 className="preset-name">{p.name}</h3>
                <UrlText url={p.rootUrl} />
                <p className="preset-meta">
                  {watched ? "Already watched" : "About 1 credit per page"}
                </p>
                <Button
                  variant={watched ? "secondary" : "primary"}
                  busy={busy === id}
                  disabled={(!watched && Boolean(blocked)) || busy !== null || locked}
                  aria-label={`${watched ? "Open" : "Watch"} ${p.name}`}
                  onClick={() => onPreset(id)}
                >
                  {watched ? "Open" : "Watch"}
                </Button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="entry" aria-labelledby="url-h">
        <h2 id="url-h" className="entry-title">
          <span className="entry-num" aria-hidden="true">
            1b.
          </span>{" "}
          Any docs site
        </h2>
        <form onSubmit={onSubmit} aria-label="Add site by address" noValidate className="url-form">
          <TextInput
            label="Docs or changelog address"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://docs.example.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => setTouched(true)}
            {...(showCheck && !check.ok ? { error: check.message } : {})}
            {...(!(showCheck && !check.ok)
              ? {
                  // Always reserve the line: a help line appearing on blur moves the submit
                  // button between mousedown and mouseup and swallows the click.
                  help: showCheck && check.ok ? `Will watch ${check.normalized}` : "\u00a0",
                }
              : {})}
          />
          <Button
            type="submit"
            variant="primary"
            busy={busy === "url"}
            disabled={busy !== null || locked || Boolean(blocked)}
            {...(blocked ? { disabledReason: blocked } : {})}
          >
            Find pages
          </Button>
        </form>
        {limits ? (
          <p className="cost-line">
            Limits on this public demo: {quota?.addsPerDay ?? limits.ownerAddsPerDay} new sites per
            visitor a day ({quota ? `${quota.addsLeft} left for you` : "…"}),{" "}
            {limits.globalAddsPerDay} across all visitors ({limits.globalAddsToday} used today), up
            to {limits.maxPagesPerSite} pages per site, and {limits.maxWatchedPages} watched pages
            in total ({limits.watchedPages} used). Everything resets at 00:00 UTC.
          </p>
        ) : null}
        <p className="cost-line">
          Adding a site costs about 1 credit to discover pages and 1 credit per watched page for the
          first snapshot.
        </p>
        {error ? (
          <p className="form-error" role="alert">
            {error}
            {locked ? " Adding is off until the daily limit resets at 00:00 UTC." : ""}
          </p>
        ) : null}
        <p className="muted">
          Use <Mono>https://</Mono> or just the host. Private addresses and credentials are refused.
        </p>
      </section>
    </section>
  );
}
