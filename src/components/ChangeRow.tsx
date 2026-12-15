import { Link } from "react-router";
import type { ChangeListItem } from "../lib/feedFilters";
import { DemoChip, KindChip, RelativeTime, SeverityMark, UrlText } from "./ui";
import { SeverityRing } from "./visual/Charts";
import { KIND_ICON, KIND_PLAIN } from "./visual/kindIcons";
import { SiteMark } from "./visual/SiteMark";

/**
 * One change as a card: severity ring with a kind icon, site icon, a plain
 * title and summary first, and the technical facts (id, page address, kind)
 * folded under "Details". The whole card is one link through a stretched
 * pseudo-element on the title, so a screen reader hears a single link; the
 * site button and the details toggle sit above the overlay.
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
  const Icon = KIND_ICON[item.kind];
  return (
    <li className={classes.join(" ")}>
      <span className="log-node">
        <SeverityRing severity={item.severity}>
          <Icon size={20} strokeWidth={2} />
        </SeverityRing>
      </span>
      <div className="log-body">
        <p className="log-meta">
          <SiteMark name={item.siteName} size={22} />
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
            <span className="log-site-name">{item.siteName}</span>
          )}
          <span aria-hidden="true">·</span>
          <RelativeTime at={item.detectedAt} />
          <span className="log-tags">
            <SeverityMark severity={item.severity} provisional={provisional} />
            <KindChip kind={item.kind} />
          </span>
        </p>
        <h3 className="log-title">
          <Link className="log-link" to={`/c/${item._id}`}>
            {item.title}
          </Link>
        </h3>
        {provisional ? (
          <p className="log-note">Reading the diff…</p>
        ) : item.extractionStatus === "failed" ? (
          <p className="log-note">Could not classify. Showing the raw diff.</p>
        ) : !compact && item.summary ? (
          <p className="log-summary">{item.summary}</p>
        ) : null}
        <p className="log-badges">
          <span className="log-plain">{KIND_PLAIN[item.kind]}</span>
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
        <details className="log-tech">
          <summary>Details</summary>
          <div className="log-tech-body">
            <code className="log-id">{item._id.slice(-7).toLowerCase()}</code>
            <UrlText url={item.pageUrl} maxChars={64} />
          </div>
        </details>
      </div>
    </li>
  );
}

/** Placeholder card: ring and bars, no shimmer. */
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
