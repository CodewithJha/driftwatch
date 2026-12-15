import { useQuery } from "convex/react";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { RescanButton } from "../components/RescanButton";
import { SiteStatusChip } from "../components/SiteStatusChip";
import { SiteMark } from "../components/visual/SiteMark";
import { DemoChip, EmptyState, RelativeTime, Skeleton, UrlText } from "../components/ui";

type SiteSummaryRow = {
  _id: Id<"sites">;
  name: string;
  rootUrl: string;
  status: string;
  isDemo: boolean;
  presetId?: string | undefined;
  pageCount: number;
  selectedCount: number;
  creditsSpent: number;
  unreadChanges: number;
  nextScanAt: number;
  scanLockUntil?: number | undefined;
  lastScanAt?: number | undefined;
  lastScanStatus?: string | undefined;
  lastError?: string | undefined;
};

const byAttention = (a: SiteSummaryRow, b: SiteSummaryRow) =>
  b.unreadChanges - a.unreadChanges || (b.lastScanAt ?? 0) - (a.lastScanAt ?? 0);

export function Sites({ ownerKey }: { ownerKey: string }) {
  const sites = useQuery(api.sites.list, { ownerKey });
  const shared = (s: SiteSummaryRow) => s.isDemo || Boolean(s.presetId);
  const mine = sites?.filter((s) => !shared(s)).sort(byAttention) ?? [];
  const common = sites?.filter(shared).sort(byAttention) ?? [];

  return (
    <section>
      <header className="page-head">
        <h1>Sites</h1>
        <Link to="/sites/new" className="btn btn--primary">
          Add a site
        </Link>
      </header>
      {sites === undefined ? (
        <div aria-busy="true" aria-label="Loading sites">
          <Skeleton lines={3} height={72} />
        </div>
      ) : sites.length === 0 ? (
        <EmptyState
          glyph="site"
          title="No sites yet."
          body="Add a docs site to start watching it, or start from a preset."
          actions={
            <Link to="/sites/new" className="btn btn--primary">
              Add a site
            </Link>
          }
        />
      ) : (
        <>
          <SiteGroup
            title="Yours"
            empty="You have not added a site yet."
            ownerKey={ownerKey}
            sites={mine}
          />
          <SiteGroup title="Shared" ownerKey={ownerKey} sites={common} />
        </>
      )}
    </section>
  );
}

function SiteGroup({
  title,
  empty,
  ownerKey,
  sites,
}: {
  title: string;
  empty?: string;
  ownerKey: string;
  sites: SiteSummaryRow[];
}) {
  if (sites.length === 0 && !empty) return null;
  return (
    <section className="site-group" aria-label={title}>
      <h2 className="group-title">{title}</h2>
      {sites.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="site-list">
          {sites.map((s) => (
            <SiteRow key={s._id} ownerKey={ownerKey} site={s} />
          ))}
        </ul>
      )}
    </section>
  );
}

function SiteRow({ ownerKey, site }: { ownerKey: string; site: SiteSummaryRow }) {
  const [openedAt] = useState(() => Date.now());
  const running = site.scanLockUntil !== undefined && site.scanLockUntil > openedAt;
  return (
    <li className="site-row">
      <SiteMark name={site.name} size={48} />
      <div className="site-id">
        <Link to={`/sites/${site._id}`} className="site-name">
          {site.name}
        </Link>
        {site.isDemo ? <DemoChip /> : null}
        <SiteStatusChip status={site.status} />
        <UrlText url={site.rootUrl} />
      </div>
      <dl className="site-meta">
        <div>
          <dt>Pages</dt>
          <dd className="mono">
            {site.selectedCount} watched of {site.pageCount}
          </dd>
        </div>
        <div>
          <dt>Last scan</dt>
          <dd>
            {site.lastScanAt ? <RelativeTime at={site.lastScanAt} /> : "never"}
            {site.lastScanStatus ? `, ${site.lastScanStatus}` : ""}
          </dd>
        </div>
        <div className="site-meta-num">
          <dt>Credits</dt>
          <dd className="mono">{site.creditsSpent}</dd>
        </div>
        <div className="site-meta-num">
          <dt>Unread</dt>
          <dd className="mono">
            {site.unreadChanges > 0 ? (
              <Link to={`/?site=${site._id}`} aria-label={`${site.unreadChanges} unread changes`}>
                {site.unreadChanges}
              </Link>
            ) : (
              0
            )}
          </dd>
        </div>
      </dl>
      {site.lastError ? (
        <p className="site-error" role="alert">
          {site.lastError}
        </p>
      ) : null}
      <div className="site-actions">
        {site.status === "needs_selection" && !site.isDemo && !site.presetId ? (
          <Link to={`/sites/${site._id}/select`} className="btn btn--sm">
            Pick pages
          </Link>
        ) : (
          <RescanButton
            ownerKey={ownerKey}
            siteId={site._id}
            status={site.status}
            selectedCount={site.selectedCount}
            running={running}
            compact
          />
        )}
      </div>
    </li>
  );
}
