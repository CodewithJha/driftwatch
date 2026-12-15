import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { PRESETS } from "../../convex/lib/presets";
import { readError, retryAfterSeconds } from "../lib/errors";

const PRESET_IDS = Object.keys(PRESETS);

export function Sites({ ownerKey }: { ownerKey: string }) {
  const sites = useQuery(api.sites.list, { ownerKey });
  return (
    <section>
      <h1>Sites</h1>
      <AddSiteForm ownerKey={ownerKey} />
      {sites === undefined ? (
        <p>Loading sites…</p>
      ) : sites.length === 0 ? (
        <p>No sites yet. Add one above to start watching it.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Status</th>
              <th>Pages</th>
              <th>Selected</th>
              <th>Credits</th>
              <th>Unread</th>
              <th>Last scan</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {sites.map((s) => (
              <SiteRow key={s._id} ownerKey={ownerKey} site={s} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

type SiteSummaryRow = {
  _id: Id<"sites">;
  name: string;
  status: string;
  isDemo: boolean;
  pageCount: number;
  selectedCount: number;
  creditsSpent: number;
  unreadChanges: number;
  lastScanAt?: number;
  lastScanStatus?: string;
  lastError?: string;
};

function SiteRow({ ownerKey, site }: { ownerKey: string; site: SiteSummaryRow }) {
  const rescan = useMutation(api.sites.requestRescan);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const onRescan = () => {
    setError(null);
    setStarted(false);
    rescan({ ownerKey, siteId: site._id })
      .then(() => setStarted(true))
      .catch((e: unknown) => {
        const err = readError(e);
        const wait = retryAfterSeconds(err.retryAfterMs);
        setError(wait ? `${err.message} Try again in ${wait}s.` : err.message);
      });
  };
  return (
    <tr>
      <td>
        <Link to={`/sites/${site._id}`}>{site.name}</Link>
        {site.isDemo ? " (demo)" : ""}
      </td>
      <td>{site.status}</td>
      <td>{site.pageCount}</td>
      <td>{site.selectedCount}</td>
      <td>{site.creditsSpent}</td>
      <td>{site.unreadChanges}</td>
      <td>
        {site.lastScanAt ? new Date(site.lastScanAt).toLocaleString() : "never"}
        {site.lastScanStatus ? ` (${site.lastScanStatus})` : ""}
        {site.lastError ? <span role="alert"> {site.lastError}</span> : null}
      </td>
      <td>
        <button
          type="button"
          onClick={onRescan}
          disabled={site.status !== "watching" && site.status !== "error"}
        >
          Rescan now
        </button>
        {started ? <span> scan scheduled</span> : null}
        {error ? <span role="alert"> {error}</span> : null}
      </td>
    </tr>
  );
}

function AddSiteForm({ ownerKey }: { ownerKey: string }) {
  const add = useMutation(api.sites.add);
  const [mode, setMode] = useState<"url" | "preset">("url");
  const [url, setUrl] = useState("");
  const [presetId, setPresetId] = useState(PRESET_IDS[0] ?? "");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setAdded(false);
    setBusy(true);
    const trimmedName = name.trim();
    const args =
      mode === "url"
        ? { ownerKey, url: url.trim(), ...(trimmedName ? { name: trimmedName } : {}) }
        : { ownerKey, presetId, ...(trimmedName ? { name: trimmedName } : {}) };
    add(args)
      .then(() => {
        setAdded(true);
        setUrl("");
        setName("");
      })
      .catch((err: unknown) => setError(readError(err).message))
      .finally(() => setBusy(false));
  };

  return (
    <form onSubmit={onSubmit} aria-label="Add site">
      <fieldset>
        <legend>Add a site</legend>
        <label>
          <input
            type="radio"
            name="add-mode"
            checked={mode === "url"}
            onChange={() => setMode("url")}
          />{" "}
          By URL (discovers pages with Firecrawl map, 1 credit)
        </label>{" "}
        <label>
          <input
            type="radio"
            name="add-mode"
            checked={mode === "preset"}
            onChange={() => setMode("preset")}
          />{" "}
          Preset (baseline starts immediately)
        </label>
        <br />
        {mode === "url" ? (
          <label>
            Site URL{" "}
            <input
              type="url"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://docs.example.com/"
            />
          </label>
        ) : (
          <label>
            Preset{" "}
            <select value={presetId} onChange={(e) => setPresetId(e.target.value)}>
              {PRESET_IDS.map((id) => (
                <option key={id} value={id}>
                  {PRESETS[id]?.name ?? id}
                </option>
              ))}
            </select>
          </label>
        )}{" "}
        <label>
          Name (optional){" "}
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
          />
        </label>{" "}
        <button type="submit" disabled={busy}>
          {busy ? "Adding…" : "Add site"}
        </button>
        {added ? <p role="status">Site added. Discovery or baseline is running.</p> : null}
        {error ? <p role="alert">{error}</p> : null}
      </fieldset>
    </form>
  );
}
