import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { readError } from "../lib/errors";
import { Button, EmptyState, ExternalLink, RelativeTime, UrlText } from "./ui";

export type PageRow = {
  _id: Id<"pages">;
  url: string;
  title?: string | undefined;
  source: string;
  rankScore: number;
  selected: boolean;
  muted: boolean;
  pageStatus: string;
  visibility?: string | undefined;
  lastCheckedAt?: number | undefined;
  lastChangedAt?: number | undefined;
  suppressedChanges: number;
  lastError?: string | undefined;
};

const STATUS_TEXT: Record<string, string> = {
  pending: "waiting for first snapshot",
  ok: "ok",
  removed: "removed (not scanned)",
  error: "error, will retry",
};

/**
 * Pages of one site: ruled rows with a watch box and a mute switch.
 * Shared sites (presets, demo) are read-only (UI 7.3).
 */
export function PagesPanel({
  ownerKey,
  siteId,
  pages,
  readOnly,
}: {
  ownerKey: string;
  siteId: Id<"sites">;
  pages: PageRow[];
  readOnly: boolean;
}) {
  const selectPages = useMutation(api.sites.selectPages);
  const setPageMuted = useMutation(api.sites.setPageMuted);
  // Until the user first edits a checkbox, the selection mirrors the server.
  const [edited, setEdited] = useState<Record<string, boolean> | null>(null);
  const [extraUrls, setExtraUrls] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selected = edited ?? Object.fromEntries(pages.map((p) => [p._id, p.selected]));
  const reason = readOnly ? "Shared sites are read-only." : undefined;

  const onSave = () => {
    setMessage(null);
    setError(null);
    setBusy(true);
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
      .then((r) => {
        setEdited(null);
        setExtraUrls("");
        setMessage(
          `Selection saved: ${r.selectedCount} page${r.selectedCount === 1 ? "" : "s"}.` +
            (r.newBaselines > 0
              ? ` Taking the first snapshot of ${r.newBaselines} new page${r.newBaselines === 1 ? "" : "s"} now.`
              : ""),
        );
      })
      .catch((e: unknown) => setError(readError(e).message))
      .finally(() => setBusy(false));
  };
  const onMute = (pageId: Id<"pages">, muted: boolean) => {
    setError(null);
    setPageMuted({ ownerKey, pageId, muted }).catch((e: unknown) => setError(readError(e).message));
  };

  if (pages.length === 0) {
    return (
      <EmptyState
        glyph="search"
        title="No pages yet."
        body="Pages appear here once discovery finishes."
      />
    );
  }
  const watched = Object.values(selected).filter(Boolean).length;

  return (
    <div className="pages-panel">
      <p className="id-tag" aria-live="polite">
        Watching {watched} of {pages.length}
      </p>
      {reason ? <p className="muted">{reason}</p> : null}
      <ul className="page-list">
        {pages.map((p) => (
          <li key={p._id} className="page-row">
            <label className="page-watch">
              <input
                type="checkbox"
                aria-label={`watch ${p.url}`}
                checked={selected[p._id] ?? false}
                disabled={readOnly}
                onChange={(e) => setEdited({ ...selected, [p._id]: e.target.checked })}
              />
            </label>
            <div className="page-body">
              <ExternalLink href={p.url}>
                <UrlText url={p.url} showHost={false} maxChars={72} />
              </ExternalLink>
              {p.title ? <span className="page-title">{p.title}</span> : null}
              <p className="page-meta">
                <span>
                  {p.selected ? (STATUS_TEXT[p.pageStatus] ?? p.pageStatus) : "not watched"}
                </span>
                {p.visibility === "hidden" ? <span>no longer linked from the site</span> : null}
                <span>
                  checked {p.lastCheckedAt ? <RelativeTime at={p.lastCheckedAt} /> : "never"}
                </span>
                {p.lastChangedAt ? (
                  <span>
                    changed <RelativeTime at={p.lastChangedAt} />
                  </span>
                ) : null}
                {p.suppressedChanges > 0 ? (
                  <span>
                    {p.suppressedChanges} trivial edit{p.suppressedChanges === 1 ? "" : "s"} ignored
                  </span>
                ) : null}
                {p.muted ? <span>muted</span> : null}
              </p>
              {p.lastError ? <p className="page-error">{p.lastError.slice(0, 200)}</p> : null}
            </div>
            <Button
              variant="quiet"
              className="btn--sm"
              disabled={readOnly}
              aria-label={`${p.muted ? "Unmute" : "Mute"} ${p.url}`}
              onClick={() => onMute(p._id, !p.muted)}
            >
              {p.muted ? "Unmute" : "Mute"}
            </Button>
          </li>
        ))}
      </ul>
      {readOnly ? null : (
        <div className="pages-save">
          <label className="field">
            <span className="field-label">Extra page addresses (one per line)</span>
            <textarea
              className="input"
              rows={3}
              value={extraUrls}
              onChange={(e) => setExtraUrls(e.target.value)}
              spellCheck={false}
            />
          </label>
          <p className="cost-line">
            Taking the first snapshot of a newly watched page costs 1 credit.
          </p>
          <Button variant="primary" busy={busy} onClick={onSave}>
            Save selection
          </Button>
        </div>
      )}
      {message ? <p role="status">{message}</p> : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
