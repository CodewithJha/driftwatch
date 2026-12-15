import { useMutation, useQuery } from "convex/react";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { Diff } from "../components/Diff";
import { readError } from "../lib/errors";
import { severityLabel } from "./Feed";

const KIND_LABELS: Record<string, string> = {
  breaking: "breaking",
  deprecation: "deprecation",
  removed: "removed",
  behavior_change: "behavior",
  new_api: "new api",
  docs_only: "docs only",
  other: "other",
};

function ExternalLink({ url, children }: { url: string; children: ReactNode }) {
  if (!/^https?:\/\//.test(url)) return <code>{url}</code>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  );
}

export function ChangeDetail({ ownerKey }: { ownerKey: string }) {
  const params = useParams<{ changeId: string }>();
  const changeId = params.changeId;
  const detail = useQuery(
    api.changes.get,
    changeId ? { ownerKey, changeId: changeId as Id<"changes"> } : "skip",
  );
  const acknowledge = useMutation(api.changes.acknowledge);
  const [ackError, setAckError] = useState<string | null>(null);

  if (!changeId) return <p>Missing change id.</p>;
  if (detail === undefined) return <p>Loading change…</p>;
  if (detail === null) return <p>Change not found.</p>;

  const c = detail.change;
  const detectedIso = new Date(c.detectedAt).toISOString();

  const onAcknowledge = () => {
    setAckError(null);
    acknowledge({ ownerKey, changeId: changeId as Id<"changes"> }).catch((e: unknown) =>
      setAckError(readError(e).message),
    );
  };

  return (
    <article>
      <p>
        <Link to="/">← Timeline</Link>
      </p>
      <h1>{c.title}</h1>
      <p>
        <strong>{severityLabel(c.severity, c.extractionStatus === "pending")}</strong>{" "}
        <span>[{KIND_LABELS[c.kind] ?? c.kind}]</span>{" "}
        <span>
          {c.siteName} · <ExternalLink url={c.pageUrl}>{c.pageUrl}</ExternalLink>
        </span>{" "}
        <time dateTime={detectedIso} title={detectedIso}>
          {new Date(c.detectedAt).toLocaleString()}
        </time>{" "}
        <span>origin: {c.origin}</span>
      </p>
      <p>
        {detail.relevant ? <span>Relevant to your stack. </span> : null}
        {detail.acknowledged ? <span>Acknowledged. </span> : null}
        {detail.page.muted ? <span>Page is muted. </span> : null}
        <span>
          Site: <Link to={`/sites/${detail.site._id}`}>{detail.site.name}</Link>
          {detail.site.isOwner ? "" : " (shared)"}
        </span>
      </p>
      <p>{c.summary}</p>
      {!detail.acknowledged ? (
        <button type="button" onClick={onAcknowledge}>
          Acknowledge
        </button>
      ) : null}
      {ackError ? <p role="alert">{ackError}</p> : null}

      <section aria-label="Raw diff">
        <h2>Raw diff</h2>
        {detail.diffExpired ? (
          <p>The stored diff has expired. Re-run a scan to capture a fresh one.</p>
        ) : (
          <Diff diffText={detail.diffText} diffJson={detail.diffJson} />
        )}
      </section>

      <section aria-label="Extracted items">
        <h2>Extracted items</h2>
        {c.extractionStatus === "pending" ? (
          <p>Reading the diff…</p>
        ) : c.extractionStatus === "failed" ? (
          <p>Extraction failed. The raw diff above is the evidence.</p>
        ) : c.items.length === 0 ? (
          <p>No structured items were extracted.</p>
        ) : (
          <ul>
            {c.items.map((item, i) => (
              <li key={i}>
                <strong>{item.title}</strong>{" "}
                <span>
                  [{KIND_LABELS[item.kind] ?? item.kind}] {item.severity}
                </span>
                {item.affectedApi ? (
                  <span>
                    {" "}
                    API: <code>{item.affectedApi}</code>
                  </span>
                ) : null}
                {item.versionFrom || item.versionTo ? (
                  <span>
                    {" "}
                    {item.versionFrom ?? "?"} → {item.versionTo ?? "?"}
                  </span>
                ) : null}
                {item.removalDate ? <span> removes {item.removalDate}</span> : null}
                <blockquote>{item.evidenceQuote}</blockquote>
                {item.suggestedFix ? <p>Suggested fix: {item.suggestedFix}</p> : null}
              </li>
            ))}
          </ul>
        )}
        {c.droppedItems > 0 ? <p>{c.droppedItems} further item(s) were dropped as noise.</p> : null}
      </section>

      <section aria-label="Migration guides">
        <h2>Migration guides</h2>
        {c.migrationLinks.length === 0 ? (
          <p>No migration links found.</p>
        ) : (
          <ul>
            {c.migrationLinks.map((link) => (
              <li key={link.url}>
                <ExternalLink url={link.url}>{link.title ?? link.url}</ExternalLink>
                {link.description ? ` — ${link.description}` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Alert history">
        <h2>Alert history</h2>
        {detail.alerts.length === 0 ? (
          <p>No alerts for this change.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Channel</th>
                <th>Target</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {detail.alerts.map((a) => (
                <tr key={a._id}>
                  <td>{a.channelType}</td>
                  <td>
                    <code>{a.target}</code>
                  </td>
                  <td>{a.status}</td>
                  <td>{a.attempts}</td>
                  <td>
                    {a.externalUrl ? (
                      <ExternalLink url={a.externalUrl}>link</ExternalLink>
                    ) : (
                      (a.error ?? a.skipReason ?? "")
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </article>
  );
}
