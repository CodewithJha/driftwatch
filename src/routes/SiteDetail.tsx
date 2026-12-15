import { usePaginatedQuery, useQuery } from "convex/react";
import { Link, useParams, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ChangeRow, ChangeRowSkeleton } from "../components/ChangeRow";
import { DiscoveryFailed, DiscoveryProgress } from "../components/DiscoveryProgress";
import { ActivityBars, Donut, Sparkline, type DayBucket } from "../components/visual/Charts";
import { SiteMark } from "../components/visual/SiteMark";
import { PagesPanel } from "../components/PagesPanel";
import { RescanButton } from "../components/RescanButton";
import { RunHistory, type RunRow } from "../components/RunHistory";
import { ScanProgress } from "../components/ScanProgress";
import { SiteStatusChip } from "../components/SiteStatusChip";
import {
  Banner,
  Button,
  DemoChip,
  EmptyState,
  Mono,
  RelativeTime,
  Skeleton,
  UrlText,
} from "../components/ui";

const TABS = [
  { id: "changes", label: "Changes" },
  { id: "pages", label: "Pages" },
  { id: "scans", label: "Scans" },
  { id: "settings", label: "Settings" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const isTab = (v: string | null): v is TabId => TABS.some((t) => t.id === v);

export function SiteDetail({ ownerKey }: { ownerKey: string }) {
  const params = useParams<{ siteId: string }>();
  const [search] = useSearchParams();
  const siteId = params.siteId as Id<"sites"> | undefined;
  const site = useQuery(api.sites.get, siteId ? { ownerKey, siteId } : "skip");
  const pages = useQuery(api.sites.listPages, siteId ? { ownerKey, siteId } : "skip");
  const runs = useQuery(api.sites.recentRuns, siteId ? { ownerKey, siteId } : "skip");
  const budget = useQuery(api.budget.status, {});

  const requested = search.get("tab");
  const tab: TabId = isTab(requested) ? requested : "changes";

  if (!siteId) return <EmptyState glyph="site" title="Missing site address." />;
  if (site === undefined || pages === undefined) {
    return (
      <div aria-busy="true" aria-label="Loading site">
        <Skeleton lines={4} height={40} />
      </div>
    );
  }
  if (site === null) {
    return (
      <EmptyState
        glyph="site"
        title="Site not found."
        body="It may have been removed, or the address is wrong."
        actions={
          <Link to="/sites" className="btn">
            Back to sites
          </Link>
        }
      />
    );
  }

  const shared = site.isDemo || Boolean(site.presetId);
  const run = site.activeRun?.status === "running" ? site.activeRun : undefined;
  const running =
    Boolean(run) || (site.scanLockUntil !== undefined && site.status === "baselining");
  const automaticStopped =
    budget?.state === "manual_only" || budget?.state === "exhausted" || budget?.state === "paused";

  return (
    <article className="site-detail">
      <p className="crumb">
        <Link to="/sites">← Sites</Link>
      </p>
      <header className="detail-head">
        <SiteMark name={site.name} size={56} />
        <h1>{site.name}</h1>
        <div className="detail-chips">
          {site.isDemo ? <DemoChip /> : null}
          <SiteStatusChip status={site.status} />
        </div>
      </header>
      <p className="detail-sub">
        <UrlText url={site.rootUrl} showHost />
        <span aria-hidden="true"> · </span>
        <span>every {site.scanIntervalHours} h</span>
        <span aria-hidden="true"> · </span>
        <span>alert on all changes: {site.alertAll ? "on" : "off"}</span>
      </p>
      <p className="detail-sub">
        <StatusDetail
          status={site.status}
          nextScanAt={site.nextScanAt}
          lastScanAt={site.lastScanAt}
          lastScanStatus={site.lastScanStatus}
          automaticStopped={automaticStopped}
        />
      </p>

      {site.status === "needs_selection" && !shared ? (
        <Banner tone="info" title="Pick the pages to watch.">
          <Link to={`/sites/${siteId}/select`} className="btn btn--primary">
            Choose pages
          </Link>
        </Banner>
      ) : null}
      {site.status === "discovering" ? <DiscoveryProgress host={site.host} /> : null}
      {site.status === "error" && pages.length === 0 ? (
        <DiscoveryFailed ownerKey={ownerKey} siteId={siteId} reason={site.lastError} />
      ) : site.lastError ? (
        <Banner tone="warn" title="We couldn't finish the last scan.">
          {site.lastError}
        </Banner>
      ) : null}
      {site.status === "paused_budget" ? (
        <Banner tone="warn" title="Paused: credits.">
          Credits are used up. Scans resume when credits recover.
        </Banner>
      ) : null}
      {run ? (
        <ScanProgress
          trigger={site.status === "baselining" ? "baseline" : "scan"}
          total={run.pagesTotal}
          applied={run.appliedCount}
          startedAt={run.startedAt}
        />
      ) : null}

      <div className="detail-actions">
        <RescanButton
          ownerKey={ownerKey}
          siteId={siteId}
          status={site.status}
          selectedCount={site.selectedCount}
          running={running}
        />
        <dl className="detail-figures">
          <div>
            <dt>Credits spent</dt>
            <dd className="mono">{site.creditsSpent}</dd>
          </div>
          <div className="figure-donut">
            <dt>Watched</dt>
            <dd className="mono">
              <Donut
                value={site.selectedCount}
                max={site.pageCount}
                label={`${site.selectedCount} of ${site.pageCount} pages watched`}
                size={56}
              />
              <span>
                {site.selectedCount} of {site.pageCount}
              </span>
            </dd>
          </div>
        </dl>
      </div>

      <nav className="tabs" aria-label="Site sections">
        <ul>
          {TABS.map((t) => (
            <li key={t.id}>
              <Link
                to={t.id === "changes" ? `/sites/${siteId}` : `/sites/${siteId}?tab=${t.id}`}
                replace
                aria-current={t.id === tab ? "page" : undefined}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="tab-panel">
        {tab === "changes" ? (
          <SiteChanges ownerKey={ownerKey} siteId={siteId} status={site.status} />
        ) : null}
        {tab === "pages" ? (
          <PagesPanel ownerKey={ownerKey} siteId={siteId} pages={pages} readOnly={shared} />
        ) : null}
        {tab === "scans" ? <ScansTab runs={runs} /> : null}
        {tab === "settings" ? (
          <SettingsTab
            interval={site.scanIntervalHours}
            patterns={site.ignorePatterns}
            alertAll={site.alertAll}
            note={site.discoveryNote}
          />
        ) : null}
      </div>
    </article>
  );
}

function StatusDetail({
  status,
  nextScanAt,
  lastScanAt,
  lastScanStatus,
  automaticStopped,
}: {
  status: string;
  nextScanAt: number;
  lastScanAt?: number | undefined;
  lastScanStatus?: string | undefined;
  automaticStopped: boolean;
}) {
  if (status !== "watching") return <span className="muted">{STATUS_LINES[status] ?? ""}</span>;
  return (
    <>
      {automaticStopped ? (
        <span>Automatic scans stopped</span>
      ) : (
        <span>
          Next scan <RelativeTime at={nextScanAt} />
        </span>
      )}
      <span aria-hidden="true"> · </span>
      <span>
        last scan {lastScanAt ? <RelativeTime at={lastScanAt} /> : "never"}
        {lastScanStatus === "partial"
          ? ", incomplete"
          : lastScanStatus === "failed"
            ? ", failed"
            : lastScanStatus
              ? `, ${lastScanStatus}`
              : ""}
      </span>
    </>
  );
}

const STATUS_LINES: Record<string, string> = {
  discovering: "Looking for changelog and migration pages.",
  needs_selection: "Choose what to watch.",
  baselining: "Taking the first snapshot.",
  paused_budget: "Credits are used up. Scans resume when credits recover.",
  error: "Something needs attention.",
};

function SiteChanges({
  ownerKey,
  siteId,
  status,
}: {
  ownerKey: string;
  siteId: Id<"sites">;
  status: string;
}) {
  const {
    results,
    status: loadStatus,
    loadMore,
  } = usePaginatedQuery(api.changes.list, { ownerKey, siteId }, { initialNumItems: 20 });
  if (loadStatus === "LoadingFirstPage") {
    return (
      <ol className="log" aria-busy="true" aria-label="Loading changes">
        {Array.from({ length: 3 }, (_, i) => (
          <ChangeRowSkeleton key={i} />
        ))}
      </ol>
    );
  }
  if (results.length === 0) {
    return (
      <EmptyState
        glyph="log"
        title="No changes logged for this site."
        body={
          status === "watching" || status === "baselining"
            ? "The first snapshot does not create entries. The log starts when a watched page changes."
            : "Changes show up here once pages are being watched."
        }
      />
    );
  }
  const day = 86_400_000;
  const start = new Date().setHours(0, 0, 0, 0);
  const days: DayBucket[] = Array.from({ length: 14 }, (_, i) => {
    const from = start - (13 - i) * day;
    const inDay = results.filter((r) => r.detectedAt >= from && r.detectedAt < from + day);
    return {
      label: new Date(from).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      high: inDay.filter((r) => r.severity === "high").length,
      medium: inDay.filter((r) => r.severity === "medium").length,
      low: inDay.filter((r) => r.severity === "low").length,
    };
  });
  return (
    <>
      <div className="site-chart">
        <h2 className="cd-h">Changes per day, last 14 days</h2>
        <ActivityBars days={days} caption="Changes per day for this site" />
        <Sparkline
          values={days.map((x) => x.high + x.medium + x.low)}
          label="Trend of changes per day"
          width={160}
        />
      </div>
      <ol className="log">
        {results.map((r) => (
          <ChangeRow key={r._id} item={r} compact />
        ))}
      </ol>
      {loadStatus === "CanLoadMore" ? (
        <div className="log-more">
          <Button onClick={() => loadMore(20)}>Load more</Button>
        </div>
      ) : null}
    </>
  );
}

function ScansTab({ runs }: { runs: RunRow[] | undefined }) {
  if (runs === undefined) return <Skeleton lines={3} height={40} />;
  if (runs.length === 0) {
    return <EmptyState glyph="log" title="No runs yet." body="Scan runs are listed here." />;
  }
  return <RunHistory runs={runs} />;
}

function SettingsTab({
  interval,
  patterns,
  alertAll,
  note,
}: {
  interval: number;
  patterns: string[];
  alertAll: boolean;
  note?: string | undefined;
}) {
  return (
    <div className="settings-read">
      <p className="muted">These are set when the site is added.</p>
      <dl className="kv">
        <dt>Scan interval</dt>
        <dd>every {interval} hours</dd>
        <dt>Alert on all changes</dt>
        <dd>{alertAll ? "on" : "off"}</dd>
        {note ? (
          <>
            <dt>Discovery note</dt>
            <dd>{note}</dd>
          </>
        ) : null}
        <dt>Ignored text patterns</dt>
        <dd>
          {patterns.length === 0 ? (
            "none"
          ) : (
            <ul className="pattern-list">
              {patterns.map((p) => (
                <li key={p}>
                  <Mono wrap="anywhere">{p}</Mono>
                </li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
    </div>
  );
}
