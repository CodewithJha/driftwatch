import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Diff } from "../components/Diff";
import { BeforeAfter } from "../components/visual/BeforeAfter";
import { SeverityRing } from "../components/visual/Charts";
import { KIND_ICON, KIND_PLAIN } from "../components/visual/kindIcons";
import { SiteMark } from "../components/visual/SiteMark";
import {
  Button,
  Chip,
  CopyButton,
  DemoChip,
  EmptyState,
  ExternalLink,
  KindChip,
  Mono,
  RelativeTime,
  SeverityMark,
  Skeleton,
  Spinner,
} from "../components/ui";
import { readError } from "../lib/errors";

const ALERT_WORDS: Record<string, string> = {
  sent: "sent",
  failed: "failed",
  pending: "pending",
  skipped: "skipped",
};

function hostPath(url: string): string {
  try {
    const u = new URL(url);
    return u.host + u.pathname;
  } catch {
    return url;
  }
}

export function ChangeDetail({ ownerKey }: { ownerKey: string }) {
  const params = useParams<{ changeId: string }>();
  const changeId = params.changeId;
  const detail = useQuery(
    api.changes.get,
    changeId ? { ownerKey, changeId: changeId as Id<"changes"> } : "skip",
  );
  const acknowledge = useMutation(api.changes.acknowledge);
  const setPageMuted = useMutation(api.sites.setPageMuted);
  const [error, setError] = useState<string | null>(null);

  if (!changeId) return <EmptyState title="Missing change address." />;
  if (detail === undefined) {
    return (
      <div aria-busy="true" aria-label="Loading change">
        <p>Loading change…</p>
        <Skeleton lines={5} height={28} />
      </div>
    );
  }
  if (detail === null) {
    return (
      <EmptyState
        title="Change not found."
        body="It may belong to another browser's private site."
        actions={
          <Link to="/" className="btn">
            Back to timeline
          </Link>
        }
      />
    );
  }

  const c = detail.change;
  const pending = c.extractionStatus === "pending";
  const quotes = c.items.map((i) => i.evidenceQuote);
  const guideEligible =
    c.kind === "removed" || c.items.some((i) => i.kind === "breaking" || i.kind === "deprecation");
  const shortId = changeId.slice(-7);

  const run = (p: Promise<unknown>) => {
    setError(null);
    p.catch((e: unknown) => setError(readError(e).message));
  };

  const jumpToEvidence = (n: number) => {
    const el = document.getElementById(`diff-evidence-${n}`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus();
  };

  const diffSection = (
    <section className="cd-diff" aria-labelledby="cd-diff-h">
      <h2 id="cd-diff-h" className="cd-h">
        Diff
      </h2>
      {c.diffTruncated ? (
        <p className="cd-note">
          Long diff, cut at the last full hunk.{" "}
          <ExternalLink href={c.pageUrl}>Open the page for the rest</ExternalLink>.
        </p>
      ) : null}
      {detail.diffExpired ? (
        <p className="cd-note">
          The stored diff has expired. Summary and extracted items are kept.
        </p>
      ) : detail.diffText === "" && (detail.diffJson === undefined || detail.diffJson === null) ? (
        <p className="cd-note">
          {c.kind === "removed"
            ? "No text diff for this change. The page was removed."
            : "No text diff for this change."}
        </p>
      ) : (
        <Diff
          diffText={detail.diffText}
          diffJson={detail.diffJson}
          pageUrl={c.pageUrl}
          evidenceQuotes={quotes}
        />
      )}
    </section>
  );

  return (
    <article className="cd">
      <p className="crumb">
        <Link to={detail.site.isOwner ? `/sites/${detail.site._id}` : "/"}>
          <span aria-hidden="true">{"\u2190"} </span>
          {detail.site.isOwner ? detail.site.name : "Timeline"}
        </Link>
      </p>
      <header className="cd-head">
        <div className="cd-hero">
          <SeverityRing severity={c.severity} size={84}>
            {(() => {
              const Icon = KIND_ICON[c.kind];
              return <Icon size={30} strokeWidth={2} />;
            })()}
          </SeverityRing>
          <div>
            <p className="cd-plain">{KIND_PLAIN[c.kind]}</p>
            <p className="cd-site">
              <SiteMark name={detail.site.name} size={24} /> {detail.site.name}
            </p>
          </div>
        </div>
        <p className="cd-id">
          <span className="id-tag">change {shortId}</span>{" "}
          <CopyButton text={window.location.href} label="Copy link" copiedLabel="Link copied" />
        </p>
        <h1>{c.title}</h1>
        <p className="cd-marks">
          <SeverityMark severity={c.severity} provisional={pending} />
          <KindChip kind={c.kind} />
          {detail.relevant ? <Chip tone="info">affects your stack</Chip> : null}
          {detail.acknowledged ? <Chip>acknowledged</Chip> : null}
          {detail.page.muted ? <Chip tone="warn">page muted</Chip> : null}
          {c.origin === "seed" ? <DemoChip /> : null}
        </p>
        <p className="cd-meta">
          <Link to={`/sites/${detail.site._id}`}>{detail.site.name}</Link>
          {detail.site.isOwner ? "" : " (shared)"} {"\u00B7 "}
          <ExternalLink href={c.pageUrl}>
            <Mono>{hostPath(c.pageUrl)}</Mono>
          </ExternalLink>{" "}
          {"\u00B7 detected "}
          <RelativeTime at={c.detectedAt} />
        </p>
        {pending ? (
          <p className="cd-summary">
            <Spinner label="Reading the diff" /> Reading the diff…
          </p>
        ) : c.summary ? (
          <p className="cd-summary">{c.summary}</p>
        ) : null}
        <div className="cd-actions">
          {!detail.acknowledged ? (
            <Button
              variant="primary"
              onClick={() => run(acknowledge({ ownerKey, changeId: changeId as Id<"changes"> }))}
            >
              Acknowledge
            </Button>
          ) : null}
          {detail.site.isOwner ? (
            <Button
              onClick={() =>
                run(
                  setPageMuted({
                    ownerKey,
                    pageId: detail.page._id,
                    muted: !detail.page.muted,
                  }),
                )
              }
            >
              {detail.page.muted ? "Unmute this page" : "Mute this page"}
            </Button>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
      </header>

      <div className="cd-grid">
        <div className="cd-side">
          <section aria-labelledby="cd-items-h">
            <h2 id="cd-items-h" className="cd-h">
              Breaking changes{c.items.length ? ` (${c.items.length})` : ""}
            </h2>
            {pending ? (
              <p className="cd-note">Reading the diff to find breaking changes…</p>
            ) : c.extractionStatus === "failed" ? (
              <p className="cd-note">
                Could not classify this change automatically. The severity shown comes from simple
                keyword rules. Read the diff.
              </p>
            ) : c.items.length === 0 ? (
              <p className="cd-note">
                {c.extractionStatus === "skipped"
                  ? `No analysis needed. ${c.summary}`
                  : "No specific breaking items were found. Read the diff."}
              </p>
            ) : (
              <ol className="items">
                {c.items.map((item, i) => (
                  <li key={i} className="item">
                    <p className="item-top">
                      <span className="item-icon" aria-hidden="true">
                        {(() => {
                          const Icon = KIND_ICON[item.kind];
                          return <Icon size={18} strokeWidth={2} />;
                        })()}
                      </span>
                      <SeverityMark severity={item.severity} size="sm" />
                      <KindChip kind={item.kind} />
                    </p>
                    <h3 className="item-title">{item.title}</h3>
                    {item.versionFrom || item.versionTo ? (
                      <p className="item-ver" aria-hidden="true">
                        <span>{item.versionFrom ?? "?"}</span>
                        <span className="item-ver-arrow" />
                        <span>{item.versionTo ?? "?"}</span>
                      </p>
                    ) : null}
                    <dl className="item-facts">
                      {item.affectedApi ? (
                        <>
                          <dt>API</dt>
                          <dd>
                            <Mono>{item.affectedApi}</Mono>
                          </dd>
                        </>
                      ) : null}
                      {item.versionFrom || item.versionTo ? (
                        <>
                          <dt>Version</dt>
                          <dd>
                            {item.versionFrom ?? "?"} <span aria-hidden="true">{"\u2192"}</span>
                            <span className="visually-hidden"> to </span> {item.versionTo ?? "?"}
                          </dd>
                        </>
                      ) : null}
                      {item.removalDate ? (
                        <>
                          <dt>Removal date (as written)</dt>
                          <dd>{item.removalDate}</dd>
                        </>
                      ) : null}
                    </dl>
                    <blockquote className="item-quote">{item.evidenceQuote}</blockquote>
                    {!detail.diffExpired ? (
                      <button
                        type="button"
                        className="btn btn--quiet btn--sm"
                        onClick={() => jumpToEvidence(i)}
                      >
                        Show in diff
                      </button>
                    ) : null}
                    {item.suggestedFix ? (
                      <p className="item-fix">
                        <strong>Suggested fix.</strong> {item.suggestedFix}{" "}
                        <span className="muted">Model-written. Check it against the page.</span>
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
            {c.droppedItems > 0 ? (
              <p className="cd-note">
                {c.droppedItems} further item(s) were dropped because their quotes were not found on
                the page.
              </p>
            ) : null}
          </section>

          {guideEligible || c.migrationLinks.length > 0 ? (
            <section aria-labelledby="cd-guides-h">
              <h2 id="cd-guides-h" className="cd-h">
                Migration guides
              </h2>
              {c.migrationLinks.length === 0 ? (
                <p className="cd-note">No migration links found.</p>
              ) : (
                <>
                  <ul className="guides">
                    {c.migrationLinks.map((link) => (
                      <li key={link.url}>
                        <ExternalLink href={link.url}>
                          {link.title ?? hostPath(link.url)}
                        </ExternalLink>
                        {link.description ? <p className="muted">{link.description}</p> : null}
                        <Mono wrap="anywhere">{hostPath(link.url)}</Mono>
                      </li>
                    ))}
                  </ul>
                  <p className="cd-note">
                    Found by search, not verified. Check that it matches your version.
                  </p>
                </>
              )}
            </section>
          ) : null}

          <section aria-labelledby="cd-alerts-h">
            <h2 id="cd-alerts-h" className="cd-h">
              Alerts
            </h2>
            {detail.alerts.length === 0 ? (
              <p className="cd-note">No alerts for this change.</p>
            ) : (
              <div
                className="table-scroll"
                role="region"
                aria-label="Alerts, scrollable"
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Channel</th>
                      <th scope="col">Target</th>
                      <th scope="col">Status</th>
                      <th scope="col">Tries</th>
                      <th scope="col">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.alerts.map((a) => (
                      <tr key={a._id}>
                        <td>{a.channelType}</td>
                        <td>
                          <Mono>{a.target}</Mono>
                        </td>
                        <td>
                          <span className={`alert-status alert-status--${a.status}`}>
                            {ALERT_WORDS[a.status] ?? a.status}
                          </span>
                        </td>
                        <td>{a.attempts}</td>
                        <td>
                          {a.externalUrl ? (
                            <ExternalLink href={a.externalUrl}>link</ExternalLink>
                          ) : (
                            (a.error ?? a.skipReason ?? "")
                          )}
                          {a.status === "failed" ? (
                            <>
                              {" "}
                              <Link to="/settings#alerts">Reconnect</Link>
                            </>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
        <div className="cd-main">
          {!detail.diffExpired && (detail.diffText !== "" || detail.diffJson) ? (
            <BeforeAfter diffText={detail.diffText} diffJson={detail.diffJson} />
          ) : null}
          {diffSection}
        </div>
      </div>
    </article>
  );
}
