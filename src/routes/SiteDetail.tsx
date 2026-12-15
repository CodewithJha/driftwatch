import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { readError, retryAfterSeconds } from "../lib/errors";

export function SiteDetail({ ownerKey }: { ownerKey: string }) {
  const params = useParams<{ siteId: string }>();
  const siteId = params.siteId as Id<"sites"> | undefined;
  const site = useQuery(api.sites.get, siteId ? { ownerKey, siteId } : "skip");
  const pages = useQuery(api.sites.listPages, siteId ? { ownerKey, siteId } : "skip");
  const runs = useQuery(api.sites.recentRuns, siteId ? { ownerKey, siteId } : "skip");

  if (!siteId) return <p>Missing site id.</p>;
  if (site === undefined || pages === undefined) return <p>Loading site…</p>;
  if (site === null) return <p>Site not found.</p>;

  return (
    <article>
      <p>
        <Link to="/sites">← Sites</Link>
      </p>
      <h1>{site.name}</h1>
      <p>
        <code>{site.rootUrl}</code> · status: {site.status} · credits spent: {site.creditsSpent} ·
        interval: every {site.scanIntervalHours}h{site.isDemo ? " · demo" : ""}
      </p>
      {site.lastError ? <p role="alert">Last error: {site.lastError}</p> : null}
      {site.activeRun ? (
        <p role="status">
          Scan running: {site.activeRun.pagesTotal} pages, {site.activeRun.appliedCount} applied.
        </p>
      ) : null}
      <RescanButton ownerKey={ownerKey} siteId={siteId} status={site.status} />
      <PageSelection ownerKey={ownerKey} siteId={siteId} pages={pages} status={site.status} />

      <section aria-label="Recent runs">
        <h2>Recent runs</h2>
        {runs === undefined ? (
          <p>Loading runs…</p>
        ) : runs.length === 0 ? (
          <p>No runs yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Started</th>
                <th>Trigger</th>
                <th>Status</th>
                <th>Counts</th>
                <th>Credits (est.)</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r._id}>
                  <td>{new Date(r.startedAt).toLocaleString()}</td>
                  <td>{r.trigger}</td>
                  <td>{r.status}</td>
                  <td>
                    new {r.counts.new}, same {r.counts.same}, changed {r.counts.changed}, removed{" "}
                    {r.counts.removed}, error {r.counts.error}
                  </td>
                  <td>{r.creditsEstimated}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </article>
  );
}

function RescanButton({
  ownerKey,
  siteId,
  status,
}: {
  ownerKey: string;
  siteId: Id<"sites">;
  status: string;
}) {
  const rescan = useMutation(api.sites.requestRescan);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onRescan = () => {
    setMessage(null);
    setError(null);
    rescan({ ownerKey, siteId })
      .then(() => setMessage("Scan scheduled."))
      .catch((e: unknown) => {
        const err = readError(e);
        const wait = retryAfterSeconds(err.retryAfterMs);
        setError(wait ? `${err.message} Try again in ${wait}s.` : err.message);
      });
  };
  return (
    <p>
      <button
        type="button"
        onClick={onRescan}
        disabled={status !== "watching" && status !== "error"}
      >
        Rescan now
      </button>{" "}
      costs 1 credit per watched page
      {message ? <span role="status"> {message}</span> : null}
      {error ? <span role="alert"> {error}</span> : null}
    </p>
  );
}

type PageRow = {
  _id: Id<"pages">;
  url: string;
  title?: string;
  source: string;
  rankScore: number;
  selected: boolean;
  muted: boolean;
  pageStatus: string;
  lastChangedAt?: number;
  suppressedChanges: number;
  lastError?: string;
};

function PageSelection({
  ownerKey,
  siteId,
  pages,
  status,
}: {
  ownerKey: string;
  siteId: Id<"sites">;
  pages: PageRow[];
  status: string;
}) {
  const selectPages = useMutation(api.sites.selectPages);
  const setPageMuted = useMutation(api.sites.setPageMuted);
  // Until the user first edits a checkbox, the selection mirrors the server.
  const [edited, setEdited] = useState<Record<string, boolean> | null>(null);
  const [extraUrls, setExtraUrls] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selected = edited ?? Object.fromEntries(pages.map((p) => [p._id, p.selected]));
  const onSave = () => {
    setMessage(null);
    setError(null);
    const extras = extraUrls
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter((u) => u.length > 0);
    selectPages({
      ownerKey,
      siteId,
      pageIds: Object.entries(selected)
        .filter(([, v]) => v)
        .map(([k]) => k as Id<"pages">),
      ...(extras.length > 0 ? { extraUrls: extras } : {}),
    })
      .then((r) =>
        setMessage(
          `Selection saved: ${r.selectedCount} page(s).` +
            (r.newBaselines > 0 ? ` Baselining ${r.newBaselines} new page(s) now.` : ""),
        ),
      )
      .catch((e: unknown) => setError(readError(e).message));
  };
  const onMute = (pageId: Id<"pages">, muted: boolean) => {
    setPageMuted({ ownerKey, pageId, muted }).catch((e: unknown) => setError(readError(e).message));
  };

  return (
    <section aria-label="Pages">
      <h2>Pages</h2>
      {status === "discovering" ? <p role="status">Discovering pages with Firecrawl map…</p> : null}
      {pages.length === 0 ? (
        <p>No pages discovered yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Watch</th>
              <th>URL</th>
              <th>Source</th>
              <th>Rank</th>
              <th>Status</th>
              <th>Muted</th>
            </tr>
          </thead>
          <tbody>
            {pages.map((p) => (
              <tr key={p._id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`watch ${p.url}`}
                    checked={selected[p._id] ?? false}
                    onChange={(e) => setEdited({ ...selected, [p._id]: e.target.checked })}
                  />
                </td>
                <td>
                  <code>{p.url}</code>
                  {p.title ? ` — ${p.title}` : ""}
                  {p.lastError ? <span role="alert"> {p.lastError}</span> : null}
                </td>
                <td>{p.source}</td>
                <td>{p.rankScore}</td>
                <td>{p.pageStatus}</td>
                <td>
                  <button type="button" onClick={() => onMute(p._id, !p.muted)}>
                    {p.muted ? "Unmute" : "Mute"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <label>
        Extra URLs (one per line)
        <br />
        <textarea
          rows={3}
          cols={60}
          value={extraUrls}
          onChange={(e) => setExtraUrls(e.target.value)}
        />
      </label>
      <br />
      <button type="button" onClick={onSave}>
        Save selection
      </button>{" "}
      baselining a newly selected page costs 1 credit each
      {message ? <p role="status">{message}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}
