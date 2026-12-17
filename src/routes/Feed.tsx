import { usePaginatedQuery, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useFreshRows } from "../lib/useFreshRows";
import { Link, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import { ChangeRow, ChangeRowSkeleton } from "../components/ChangeRow";
import { FilterBar } from "../components/FilterBar";
import { ListBoundary } from "../components/ListBoundary";
import { LandingSections } from "../components/landing/LandingSections";
import { LatestProof } from "../components/landing/LatestProof";
import { Masthead } from "../components/Masthead";
import { NumberTicker } from "../components/fx/NumberTicker";
import { ActivityBars, type DayBucket } from "../components/visual/Charts";
import { Banner, Button, EmptyState, Spinner } from "../components/ui";
import {
  dayKey,
  groupByDay,
  hasListFilters,
  isSearching,
  readFilters,
  writeFilters,
  type ChangeListItem,
  type FeedFilters,
} from "../lib/feedFilters";

const PAGE = 20;
const MIN_VISIBLE = 10;
const MAX_AUTO_LOADS = 3;
const SEARCH_CAP = 25;

type Sites = ReturnType<typeof useSiteList>;

function useSiteList(ownerKey: string) {
  return useQuery(api.sites.list, { ownerKey });
}

export function severityLabel(severity: string, provisional: boolean): string {
  const base = severity === "high" ? "HIGH" : severity === "medium" ? "MED" : "LOW";
  return provisional ? `${base}?` : base;
}

export function Feed({ ownerKey }: { ownerKey: string }) {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readFilters(params), [params]);
  const sites = useSiteList(ownerKey);
  const setFilters = useCallback(
    (next: FeedFilters) => setParams(writeFilters(next), { replace: true }),
    [setParams],
  );
  useFeedHotkeys();
  const listKey = writeFilters({ ...filters, text: filters.text.trim() }).toString();

  return (
    <section>
      <Masthead>
        <LatestProof ownerKey={ownerKey} />
      </Masthead>
      <LandingSections sites={Array.isArray(sites) ? sites : undefined} />
      <h2 id="log" className="log-heading">
        Timeline
      </h2>
      <FilterBar value={filters} onChange={setFilters} sites={sites} />
      <ListBoundary key={listKey}>
        <TimelineList ownerKey={ownerKey} filters={filters} sites={sites} setFilters={setFilters} />
      </ListBoundary>
    </section>
  );
}

function TimelineList({
  ownerKey,
  filters,
  sites,
  setFilters,
}: {
  ownerKey: string;
  filters: FeedFilters;
  sites: Sites;
  setFilters: (next: FeedFilters) => void;
}) {
  const searching = isSearching(filters);
  const trimmed = filters.text.trim();
  const [openedAt] = useState(() => Date.now());

  const { results, status, loadMore } = usePaginatedQuery(
    api.changes.list,
    {
      ownerKey,
      ...(filters.siteId ? { siteId: filters.siteId } : {}),
      ...(filters.severity ? { severity: filters.severity } : {}),
      ...(filters.stackOnly ? { stackOnly: true } : {}),
    },
    { initialNumItems: PAGE },
  );
  const hits = useQuery(
    api.changes.search,
    searching
      ? {
          ownerKey,
          text: trimmed,
          ...(filters.siteId ? { siteId: filters.siteId } : {}),
          ...(filters.severity ? { severity: filters.severity } : {}),
          ...(filters.kind ? { kind: filters.kind } : {}),
        }
      : "skip",
  );

  // changes.list may return short pages when it filters by visibility or
  // stack (API 3.5), so keep loading a few times before giving up.
  const [autoLoads, setAutoLoads] = useState(0);
  useEffect(() => {
    if (searching) return;
    if (status === "CanLoadMore" && results.length < MIN_VISIBLE && autoLoads < MAX_AUTO_LOADS) {
      // Loading is an external action; the count only decides when to stop.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAutoLoads((n) => n + 1);
      loadMore(PAGE);
    }
  }, [searching, status, results.length, autoLoads, loadMore]);

  const rows: ChangeListItem[] | undefined = searching ? hits : results;
  const fresh = useFreshRows(searching ? undefined : results);
  const onSite = useCallback(
    (siteId: ChangeListItem["siteId"]) => setFilters({ ...filters, siteId }),
    [filters, setFilters],
  );

  const loading = searching ? hits === undefined : status === "LoadingFirstPage";
  const looking =
    !searching &&
    results.length === 0 &&
    (status === "LoadingMore" || (status === "CanLoadMore" && autoLoads < MAX_AUTO_LOADS));

  if (loading) {
    return (
      <ol className="log" aria-busy="true" aria-label="Loading changes">
        {Array.from({ length: 6 }, (_, i) => (
          <ChangeRowSkeleton key={i} />
        ))}
        <li className="visually-hidden">
          <Spinner label="Loading changes" />
        </li>
      </ol>
    );
  }
  if (looking) {
    return (
      <p className="log-looking">
        <Spinner label="Looking further back" />
        Looking further back…
      </p>
    );
  }

  if (!rows || rows.length === 0) {
    return (
      <EmptyView
        searching={searching}
        text={trimmed}
        filters={filters}
        sites={sites}
        canLoadMore={!searching && status === "CanLoadMore"}
        onLoadMore={() => loadMore(PAGE)}
        clear={() => setFilters({ stackOnly: false, text: "" })}
        showEverything={() => setFilters({ ...filters, stackOnly: false })}
      />
    );
  }

  const allSeed = rows.every((r) => r.origin === "seed");
  const today = rows.filter((r) => dayKey(r.detectedAt) === dayKey(openedAt));

  return (
    <div className="log-wrap">
      {allSeed ? (
        <Banner tone="info" title="You are looking at demo data." dismissKey="feed-demo">
          Add a real site to start your own log.
        </Banner>
      ) : null}
      {!searching && today.length > 0 ? <SummaryStrip rows={today} /> : null}
      {!searching ? <FeedStats rows={rows} /> : null}
      <FreshPill count={fresh.count} announce={fresh.announce} onShow={fresh.show} />
      {searching ? (
        <>
          <h2 className="visually-hidden">Search results</h2>
          <ol className="log" aria-label={`${rows.length} matches`}>
            {rows.map((r) => (
              <ChangeRow key={r._id} item={r} compact onSite={onSite} />
            ))}
          </ol>
          {rows.length >= SEARCH_CAP ? (
            <p className="log-foot">
              Showing the {SEARCH_CAP} best matches. Narrow with a site or severity filter.
            </p>
          ) : null}
        </>
      ) : (
        groupByDay(rows).map((g) => (
          <section key={g.key} className="log-day" aria-labelledby={`day-${g.key}`}>
            <h2 className="log-day-label" id={`day-${g.key}`}>
              <span>{g.label}</span>
            </h2>
            <ol className="log">
              {g.rows.map((r) => (
                <ChangeRow key={r._id} item={r} fresh={fresh.isFresh(r)} onSite={onSite} />
              ))}
            </ol>
          </section>
        ))
      )}
      {!searching && status === "CanLoadMore" ? (
        <div className="log-more">
          <Button onClick={() => loadMore(PAGE)}>Load more</Button>
        </div>
      ) : null}
      {!searching && status === "LoadingMore" ? (
        <p className="log-looking">
          <Spinner label="Loading older changes" />
          Loading older changes…
        </p>
      ) : null}
    </div>
  );
}

function SummaryStrip({ rows }: { rows: ChangeListItem[] }) {
  const high = rows.filter((r) => r.severity === "high").length;
  const mine = rows.filter((r) => r.relevant).length;
  return (
    <p className="log-strip">
      {rows.length} {rows.length === 1 ? "change" : "changes"} today
      <span aria-hidden="true"> · </span>
      {high} high
      <span aria-hidden="true"> · </span>
      {mine} affect your stack
    </p>
  );
}

function daysOf(rows: ChangeListItem[]): DayBucket[] {
  const day = 86_400_000;
  const start = new Date().setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, i) => {
    const from = start - (6 - i) * day;
    const inDay = rows.filter((r) => r.detectedAt >= from && r.detectedAt < from + day);
    return {
      label: new Date(from).toLocaleDateString("en-US", { weekday: "short" }),
      high: inDay.filter((r) => r.severity === "high").length,
      medium: inDay.filter((r) => r.severity === "medium").length,
      low: inDay.filter((r) => r.severity === "low").length,
    };
  });
}

/** Stat tiles with counters and a seven day activity chart. Decorative: the text strip carries the same numbers. */
function FeedStats({ rows }: { rows: ChangeListItem[] }) {
  const high = rows.filter((r) => r.severity === "high").length;
  const mine = rows.filter((r) => r.relevant && !r.acknowledged).length;
  const sites = new Set(rows.map((r) => r.siteId)).size;
  return (
    <div className="stats" aria-hidden="true">
      <div className="stat stat--hot">
        <NumberTicker value={high} className="stat-num" />
        <span className="stat-label">high severity</span>
      </div>
      <div className="stat">
        <NumberTicker value={mine} className="stat-num" />
        <span className="stat-label">hit your stack</span>
      </div>
      <div className="stat">
        <NumberTicker value={sites} className="stat-num" />
        <span className="stat-label">sites drifting</span>
      </div>
      <div className="stat stat--chart">
        <ActivityBars days={daysOf(rows)} caption="Changes in the last 7 days" />
        <span className="stat-label">last 7 days</span>
      </div>
    </div>
  );
}

function FreshPill({
  count,
  announce,
  onShow,
}: {
  count: number;
  announce: number;
  onShow: () => void;
}) {
  return (
    <>
      <div className="visually-hidden" role="status" aria-live="polite">
        {announce > 0 ? `${announce} new ${announce === 1 ? "change" : "changes"}` : ""}
      </div>
      {count > 0 ? (
        <button type="button" className="log-pill" onClick={onShow}>
          {count} new {count === 1 ? "change" : "changes"}
        </button>
      ) : null}
    </>
  );
}

function EmptyView({
  searching,
  text,
  filters,
  sites,
  canLoadMore,
  onLoadMore,
  clear,
  showEverything,
}: {
  searching: boolean;
  text: string;
  filters: FeedFilters;
  sites: Sites;
  canLoadMore: boolean;
  onLoadMore: () => void;
  clear: () => void;
  showEverything: () => void;
}) {
  if (searching) {
    return (
      <EmptyState
        glyph="search"
        title={`No matches for "${text}".`}
        body={
          <>
            <p>
              Search needs whole words, except the last word, which matches the start of a word.
              There is no typo tolerance.
            </p>
            <p>Try "deprecat" to match "deprecated" and "deprecation".</p>
          </>
        }
        actions={<Button onClick={clear}>Clear filters</Button>}
      />
    );
  }
  if (canLoadMore) {
    return (
      <EmptyState
        glyph="log"
        title="Nothing in the latest changes."
        body="Older changes may match. Load more to keep looking."
        actions={<Button onClick={onLoadMore}>Load more</Button>}
      />
    );
  }
  if (hasListFilters(filters)) {
    return (
      <EmptyState
        glyph="search"
        title="No changes match these filters."
        body={filters.stackOnly ? "No changes affect your stack." : undefined}
        actions={
          <>
            {filters.stackOnly ? <Button onClick={showEverything}>Show everything</Button> : null}
            <Button onClick={clear}>Clear filters</Button>
          </>
        }
      />
    );
  }
  if (sites !== undefined && sites.length === 0) {
    return (
      <EmptyState
        glyph="log"
        title="Nothing on the log yet"
        body="Driftwatch watches the docs and changelogs you depend on and shows every change as a diff."
        actions={
          <Link className="btn btn--primary" to="/sites/new">
            Add a site
          </Link>
        }
      />
    );
  }
  const preparing = sites?.filter((s) =>
    ["discovering", "needs_selection", "baselining"].includes(s.status),
  );
  if (preparing && preparing.length > 0) {
    return (
      <EmptyState
        glyph="site"
        title="First snapshots are being captured."
        body={
          <>
            <p>The log starts when a watched page changes.</p>
            <ul className="empty-list">
              {preparing.map((s) => (
                <li key={s._id}>
                  <Link to={`/sites/${s._id}`}>{s.name}</Link> <small>({s.status})</small>
                </li>
              ))}
            </ul>
          </>
        }
      />
    );
  }
  const next = sites && sites.length > 0 ? Math.min(...sites.map((s) => s.nextScanAt)) : undefined;
  return (
    <EmptyState
      glyph="log"
      title="No changes detected yet."
      body={
        next !== undefined ? (
          <>
            Next scan around{" "}
            <time dateTime={new Date(next).toISOString()}>
              {new Date(next).toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })}
            </time>
            .
          </>
        ) : undefined
      }
    />
  );
}

/** "/" focuses the search box; "j" and "k" move between rows. Inactive while typing (UI 15). */
function useFeedHotkeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName))) return;
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "/") {
        const box = document.getElementById("feed-search");
        if (box) {
          e.preventDefault();
          box.focus();
        }
        return;
      }
      if (e.key !== "j" && e.key !== "k") return;
      const links = Array.from(document.querySelectorAll<HTMLElement>(".log-link"));
      if (links.length === 0) return;
      const at = links.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "j" ? Math.min(at + 1, links.length - 1) : Math.max(at - 1, 0);
      links[at === -1 ? 0 : next]?.focus();
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
