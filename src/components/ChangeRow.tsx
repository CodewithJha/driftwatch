import { Link } from "react-router";
import type { ChangeListItem } from "../lib/feedFilters";
import { DemoChip, KindChip, RelativeTime, SeverityMark, UrlText } from "./ui";

/**
 * One entry of the git-log style timeline (UI 2.2, 5.3). The whole row is one
 * link through a stretched pseudo-element on the title, so a screen reader
 * hears a single link; the site button sits above the overlay.
 */
export function ChangeRow({
  item,
  fresh = false,
  compact = false,
  onSite,
}: {
  item: ChangeListItem;
  fresh?: boolean;
  compact?: boolean;
  onSite?: (siteId: ChangeListItem["siteId"]) => void;
}) {
  const provisional = item.extractionStatus === "pending";
  const unread = item.relevant && !item.acknowledged && item.severity !== "low";
  const classes = ["log-row", `log-row--${item.severity}`];
  if (fresh) classes.push("log-row--new");
  if (unread) classes.push("log-row--unread");
  return (
    <li className={classes.join(" ")}>
      <span className="log-node" aria-hidden="true">
        <SeverityMark severity={item.severity} provisional={provisional} />
      </span>
      <div className="log-body">
        <div className="log-head">
          <code className="log-id">{item._id.slice(-7).toLowerCase()}</code>
          <h3 className="log-title">
            <Link className="log-link" to={`/c/${item._id}`}>
              {item.title}
            </Link>
          </h3>
          <span className="log-tags">
            <SeverityMark severity={item.severity} provisional={provisional} />
            <KindChip kind={item.kind} />
          </span>
        </div>
        <p className="log-meta">
          {onSite ? (
            <button
              type="button"
              className="log-site"
              onClick={() => onSite(item.siteId)}
              aria-label={`Only show ${item.siteName}`}
            >
              {item.siteName}
            </button>
          ) : (
            <span>{item.siteName}</span>
          )}
          <span aria-hidden="true"> · </span>
          <UrlText url={item.pageUrl} maxChars={48} />
          <span aria-hidden="true"> · </span>
          <RelativeTime at={item.detectedAt} />
        </p>
        {provisional ? (
          <p className="log-note">Reading the diff…</p>
        ) : item.extractionStatus === "failed" ? (
          <p className="log-note">Could not classify. Showing the raw diff.</p>
        ) : !compact && item.summary ? (
          <p className="log-summary">{item.summary}</p>
        ) : null}
        <p className="log-badges">
          {unread ? (
            <span className="log-unread">
              <span className="log-unread-mark" aria-hidden="true" />
              unread
            </span>
          ) : null}
          {item.relevant ? <span className="log-badge">affects your stack</span> : null}
          {item.alertState === "sent" ? <span className="log-badge">alert sent</span> : null}
          {item.alertState === "failed" ? <span className="log-badge">alert failed</span> : null}
          {item.origin === "seed" ? <DemoChip /> : null}
        </p>
      </div>
    </li>
  );
}

/** Static placeholder row; rail node and blocks only, no shimmer (UI 2.6). */
export function ChangeRowSkeleton() {
  return (
    <li className="log-row log-row--skeleton" aria-hidden="true">
      <span className="log-node">
        <span className="log-node-ph" />
      </span>
      <div className="log-body">
        <span className="skeleton-block" style={{ width: "70%" }} />
        <span className="skeleton-block" style={{ width: "45%" }} />
      </div>
    </li>
  );
}
