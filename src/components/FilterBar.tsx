import type { Id } from "../../convex/_generated/dataModel";
import {
  KINDS,
  MAX_TERMS,
  SEVERITIES,
  clampSearch,
  hasListFilters,
  isSearching,
  type FeedFilters,
} from "../lib/feedFilters";
import { Button } from "./ui";

const KIND_LABEL: Record<string, string> = {
  breaking: "breaking",
  deprecation: "deprecation",
  removed: "removed",
  behavior_change: "behavior",
  new_api: "new api",
  docs_only: "docs only",
  other: "other",
};

export function FilterBar({
  value,
  onChange,
  sites,
}: {
  value: FeedFilters;
  onChange: (next: FeedFilters) => void;
  sites: Array<{ _id: Id<"sites">; name: string }> | undefined;
}) {
  const searching = isSearching(value);
  const trimmed = value.text.trim();
  const termCount = trimmed ? trimmed.split(/\s+/).length : 0;
  const active = hasListFilters(value) || Boolean(value.kind) || value.text !== "";
  return (
    <form
      className="filters"
      role="search"
      aria-label="Search and filter the timeline"
      onSubmit={(e) => e.preventDefault()}
    >
      <div className="filters-search">
        <label className="field-label" htmlFor="feed-search">
          Search changes
        </label>
        <input
          id="feed-search"
          type="search"
          className="input"
          autoComplete="off"
          placeholder="e.g. deprecated, rate limit"
          value={value.text}
          aria-describedby="feed-search-hint"
          onChange={(e) => onChange({ ...value, text: clampSearch(e.target.value) })}
        />
        <span className="field-help" id="feed-search-hint">
          {trimmed.length === 1
            ? "Type at least 2 characters to search."
            : termCount >= MAX_TERMS
              ? `Up to ${MAX_TERMS} words. Long words are cut at 32 characters.`
              : "The last word matches as a prefix. Other words must match exactly."}
        </span>
      </div>
      <div className="filters-row">
        <label className="filter">
          <span className="field-label">Site</span>
          <select
            className="input"
            value={value.siteId ?? ""}
            disabled={sites === undefined}
            onChange={(e) =>
              onChange({ ...value, siteId: (e.target.value || undefined) as FeedFilters["siteId"] })
            }
          >
            <option value="">All sites</option>
            {sites?.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="filter">
          <span className="field-label">Severity</span>
          <select
            className="input"
            value={value.severity ?? ""}
            onChange={(e) =>
              onChange({
                ...value,
                severity: (e.target.value || undefined) as FeedFilters["severity"],
              })
            }
          >
            <option value="">All</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {s === "medium" ? "Medium" : s === "high" ? "High" : "Low"}
              </option>
            ))}
          </select>
        </label>
        <label className="filter">
          <span className="field-label">Kind</span>
          <select
            className="input"
            value={value.kind ?? ""}
            disabled={!searching}
            aria-describedby="feed-kind-hint"
            onChange={(e) =>
              onChange({ ...value, kind: (e.target.value || undefined) as FeedFilters["kind"] })
            }
          >
            <option value="">All</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="filter filter--check">
          <input
            type="checkbox"
            checked={value.stackOnly}
            onChange={(e) => onChange({ ...value, stackOnly: e.target.checked })}
          />
          <span>Only my stack</span>
        </label>
        {active ? (
          <Button variant="quiet" onClick={() => onChange({ stackOnly: false, text: "" })}>
            Clear filters
          </Button>
        ) : null}
      </div>
      {!searching ? (
        <span className="field-help" id="feed-kind-hint">
          Kind filtering works with search. Type at least 2 characters.
        </span>
      ) : null}
    </form>
  );
}
