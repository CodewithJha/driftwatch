import { usePaginatedQuery, useQuery } from "convex/react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import { Masthead } from "../components/Masthead";

type SeverityFilter = "" | "high" | "medium" | "low";

const KIND_LABELS: Record<string, string> = {
  breaking: "breaking",
  deprecation: "deprecation",
  removed: "removed",
  behavior_change: "behavior",
  new_api: "new api",
  docs_only: "docs only",
  other: "other",
};

export function severityLabel(severity: string, provisional: boolean): string {
  const base = severity === "high" ? "HIGH" : severity === "medium" ? "MED" : "LOW";
  return provisional ? `${base}?` : base;
}

export function Feed({ ownerKey }: { ownerKey: string }) {
  const [params] = useSearchParams();
  const [severity, setSeverity] = useState<SeverityFilter>("");
  const [stackOnly, setStackOnly] = useState(params.get("unread") === "1");
  const [searchText, setSearchText] = useState("");
  const trimmed = searchText.trim();
  const searching = trimmed.length >= 2;

  const { results, status, loadMore } = usePaginatedQuery(
    api.changes.list,
    {
      ownerKey,
      ...(severity ? { severity } : {}),
      ...(stackOnly ? { stackOnly: true } : {}),
    },
    { initialNumItems: 20 },
  );
  const hits = useQuery(
    api.changes.search,
    searching ? { ownerKey, text: trimmed, ...(severity ? { severity } : {}) } : "skip",
  );

  return (
    <section>
      <Masthead />
      <h2 id="log">Timeline</h2>
      <form
        onSubmit={(e) => e.preventDefault()}
        aria-label="Timeline filters"
        style={{ marginBottom: "1rem" }}
      >
        <label>
          Search{" "}
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="at least 2 characters"
          />
        </label>{" "}
        <label>
          Severity{" "}
          <select value={severity} onChange={(e) => setSeverity(e.target.value as SeverityFilter)}>
            <option value="">all</option>
            <option value="high">high</option>
            <option value="medium">medium</option>
            <option value="low">low</option>
          </select>
        </label>{" "}
        <label>
          <input
            type="checkbox"
            checked={stackOnly}
            onChange={(e) => setStackOnly(e.target.checked)}
          />{" "}
          Only my stack
        </label>
      </form>

      {searching ? (
        hits === undefined ? (
          <p>Searching…</p>
        ) : hits.length === 0 ? (
          <p>No matches.</p>
        ) : (
          <ul>
            {hits.map((c) => (
              <ChangeRow key={c._id} item={c} />
            ))}
          </ul>
        )
      ) : status === "LoadingFirstPage" ? (
        <p>Loading changes…</p>
      ) : results.length === 0 ? (
        <p>No changes detected yet. Add a site to start watching it.</p>
      ) : (
        <>
          <ul>
            {results.map((c) => (
              <ChangeRow key={c._id} item={c} />
            ))}
          </ul>
          {status === "CanLoadMore" ? (
            <button type="button" onClick={() => loadMore(20)}>
              Load more
            </button>
          ) : null}
          {status === "LoadingMore" ? <p>Loading…</p> : null}
        </>
      )}
    </section>
  );
}

type ListItem = {
  _id: string;
  siteName: string;
  pageUrl: string;
  kind: string;
  severity: string;
  title: string;
  extractionStatus: string;
  detectedAt: number;
  relevant: boolean;
  acknowledged: boolean;
  alertState: string;
};

function ChangeRow({ item }: { item: ListItem }) {
  const iso = new Date(item.detectedAt).toISOString();
  return (
    <li>
      <code>{item._id.slice(-7).toLowerCase()}</code>{" "}
      <Link to={`/c/${item._id}`}>{item.title}</Link>{" "}
      <strong>{severityLabel(item.severity, item.extractionStatus === "pending")}</strong>{" "}
      <span>[{KIND_LABELS[item.kind] ?? item.kind}]</span>{" "}
      <span>
        {item.siteName} · <code>{item.pageUrl}</code>
      </span>{" "}
      <time dateTime={iso} title={iso}>
        {new Date(item.detectedAt).toLocaleString()}
      </time>{" "}
      {item.relevant ? <span>matches your stack</span> : null}{" "}
      {item.acknowledged ? <span>acknowledged</span> : null}{" "}
      {item.alertState === "sent" ? <span>alert sent</span> : null}
    </li>
  );
}
