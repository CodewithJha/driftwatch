# Driftwatch: Data Model

Status: draft v1 · Companion to [PRD.md](./PRD.md), [ARCHITECTURE.md](./ARCHITECTURE.md) and [BACKEND.md](./BACKEND.md). Table and field names match ARCHITECTURE.md section 4.1. Every place where this file adds to or changes that section is listed in section 2 ("Amendments") so nothing is silently different.

Legend: **[V]** verified against official docs on 2026-12-15. **[U]** unverified, re-check before relying on it.

---

## 1. Conventions and platform limits

### 1.1 Conventions
- File: `convex/schema.ts` (default runtime). `defineSchema({...})` with `schemaValidation` left on (default).
- Every document has `_id` and `_creationTime` (added by Convex, not declared). Both are indexed implicitly: each index gets `_creationTime` appended as its last field [V].
- Timestamps are epoch milliseconds (`v.number()`), set by the server (`Date.now()` inside mutations). The only exceptions are `snapshots.previousScrapeAt` and `pages`/`changes` fields copied verbatim from Firecrawl (ISO strings), kept as `v.string()` so the original value is preserved.
- Day buckets (`quotaDay`, `searchDay`) are `YYYY-MM-DD` in UTC, produced by `utcDay(ms)` in `convex/lib/time.ts`.
- `ownerKey` is a UUID v4 string (lowercase, 36 chars). The literal `"system"` marks rows owned by the app (preset and demo sites). A user can never hold the key `"system"`: `owners.ensure` rejects anything that does not match the UUID v4 regex.
- Enumerations are `v.union(v.literal(...), ...)`, defined once in `convex/lib/validators.ts` and imported by `schema.ts` and by every function that takes or returns them. Section 3 shows them.
- Optional fields use `v.optional(...)`. A field is optional only when the lifecycle makes it absent (for example `lastScanAt` before the first scan). Never use `null` as a second "absent" value: Convex has `v.null()` but this schema does not use it in documents.
- Ids are typed `v.id("table")`. Convex does not enforce referential integrity, so every delete path in section 6 removes children explicitly.
- No table stores full page markdown (FR-BASE-4). Firecrawl is the system of record for page snapshots (persistent, no expiry [V]).

### 1.2 Platform limits that shape the model (checked on the Convex limits and text search pages, 2026-12-15)

| Limit | Value | Consequence here |
|---|---|---|
| Document size | 1 MiB [V] | `changeDiffs.diffJson` is size-capped (150,000 serialized bytes) and dropped above the cap. `changes.items` is capped at 20 entries. |
| Document nesting depth | 16 [V] | `diffJson` is Firecrawl's `{files:[{chunks:[{changes:[...]}]}]}`, depth about 6. Fine. |
| Indexes per table | 32, 16 fields per index [V] | Largest table (`changes`) uses 6 indexes. |
| Search indexes per table | 4 [V] | One (`search_text`) on `changes`. |
| Search index: filter fields | up to 16 per index, up to 8 filter expressions per query [V] | Three filter fields. |
| Search query | up to 16 terms, 32 characters per term, scans at most 1,024 results from the index [V] | `changes.search` always uses `take(25)` and never tries to page. |
| Search behaviour | last term is a prefix match, other terms exact, no typo tolerance [V] | The UI tells users that the last word matches as a prefix. |
| Transaction: documents written | 16,000, data written 16 MiB, documents scanned 32,000 [V] | Prune and rollup jobs work in batches of 500 and reschedule themselves. |
| Scheduled functions per mutation | 1,000 [V] | A scan creates at most 12 changes, so at most 12 scheduled extractions per run. |
| Scheduled function argument size | 4 MiB [V] | Only ids are passed to scheduled functions, never diffs. |
| Node action argument size | 5 MiB [V] | `scan.applyPageResult` receives one page at a time. |
| Storage (database) | Free: 0.5 GB total [V] | Estimated usage under 20 MB (section 7). |
| Database I/O | Free: 1 GB per month, counts document and index data moved between function and database [V] | This is the limit that drove amendment A-1 (`changeDiffs`). |
| Search storage | Free: 0.5 GB shared with vector indexes [V] | `searchText` is capped at 3,000 characters per row. |
| Function calls | Free: 1,000,000 per month [V] | See BACKEND.md section 11. |

Search index and normal index names are limited to 64 characters and must not start with an underscore [V]. Top-level document field names cannot start with `_` [V].

---

## 2. Amendments to ARCHITECTURE.md section 4.1

These are additive unless marked "changed". ARCHITECTURE.md should be updated to match in the next docs pass (this file wins until then, same rule as PRD.md for names).

| # | Where | Amendment | Reason |
|---|---|---|---|
| A-1 | new table `changeDiffs` | `diffText` and `diffJson` move out of `changes` into `changeDiffs {changeId, diffText, diffJson?}`. `changes` keeps `diffTruncated` and gains `diffPreview` (first 600 characters). **Changed.** | The feed is a reactive paginated query that re-runs on every new change. Reading 20 rows with 20 KB diffs each moves about 400 KB per re-run, which burns the 1 GB per month database I/O allowance [V limit]. The list query now reads only small rows. |
| A-2 | `changes` | New fields `ownerKey`, `extractionAttempts`, `extractionClaimedAt`, `pageUrl`, `siteName`. New indexes `by_owner_detected`, `by_extraction`. | Feed visibility filter without joins (section 4.5), stalled-extraction sweeper, and denormalized display fields so the feed needs no per-row site and page reads. |
| A-3 | `sites` | New fields `activeRunId`, `lastScanStatus`. | Scan lock is bound to a run (BACKEND.md section 5.1). |
| A-4 | `pages` | New field `lastContentLength`. | F4 heuristic (truncated scrape) needs the previous length. |
| A-5 | `scanRuns` | `trigger` gains `"baseline"`. New fields `jobKind`, `pagesTotal`, `pollDeadline`, `nextPollAt`, `appliedCount`, `ledgerId`, `settled`. New index `by_status_started`. | Resumable polling and stale-run recovery. |
| A-6 | `alerts` | New fields `lastAttemptAt`, `claimedAt`. New index `by_status_next`. | Retry sweeper and crash detection. |
| A-7 | `settings` | New fields `scrapeWindowStart`, `scrapeWindowCount`, `lastRollupAt`. | Shared Firecrawl rate-limit window (10 scrapes per minute on Free [V]). |
| A-9 | `owners` | New field `lastSeenAt`. | Idle-owner retention. |
| A-10 | `alertChannels` | New field `patchedAt`. | `channelForConnect.patchedAt` backs the `startConnect` 30 second guard (API 3.7). |
| A-8 | `creditLedger` | New fields `state` and `ref`. New index `by_run`. | Reserve then settle accounting. |

---

## 3. Shared validators (`convex/lib/validators.ts`)

```ts
import { v, Infer } from "convex/values";

export const severity = v.union(v.literal("high"), v.literal("medium"), v.literal("low"));

export const itemKind = v.union(
  v.literal("breaking"), v.literal("deprecation"), v.literal("new_api"),
  v.literal("behavior_change"), v.literal("docs_only"),
);

// changes.kind is itemKind plus kinds that only the scanner can produce.
export const changeKind = v.union(
  v.literal("breaking"), v.literal("deprecation"), v.literal("new_api"),
  v.literal("behavior_change"), v.literal("docs_only"),
  v.literal("removed"), v.literal("other"),
);

export const changeItem = v.object({
  kind: itemKind,
  severity,
  title: v.string(),
  affectedApi: v.optional(v.string()),
  versionFrom: v.optional(v.string()),
  versionTo: v.optional(v.string()),
  removalDate: v.optional(v.string()),      // ISO date as stated on the page, not parsed
  evidenceQuote: v.string(),
  suggestedFix: v.optional(v.string()),
});

export const siteStatus = v.union(
  v.literal("discovering"), v.literal("needs_selection"), v.literal("baselining"),
  v.literal("watching"), v.literal("paused_budget"), v.literal("error"),
);

export const changeStatus = v.union(
  v.literal("new"), v.literal("same"), v.literal("changed"), v.literal("removed"),
);

export type ChangeItem = Infer<typeof changeItem>;
```

Notes:
- `itemKind` is exactly the `kind` enum of `BREAKING_CHANGE_SCHEMA` in PRD FR-EXTRACT-4. `changeKind` adds `removed` (page gone) and `other` (extraction failed or only noise).
- PRD FR-EXTRACT-1 says "every new `changes` row with `kind: "modified"`". There is no such kind. The intended meaning, used here, is "every new `changes` row created from a `changeStatus: "changed"` result".
- `changeItem` has no `additionalProperties` concept in Convex: `v.object` rejects unknown fields on write. The extraction validator therefore strips unknown keys before validating (BACKEND.md section 7.2).

---

## 4. Tables

Dependency overview:

```mermaid
erDiagram
    owners ||--o{ alertChannels : "ownerKey"
    owners ||--o| stacks : "ownerKey"
    owners ||--o{ acks : "ownerKey"
    sites ||--o{ pages : "siteId"
    sites ||--o{ scanRuns : "siteId"
    sites ||--o{ changes : "siteId"
    pages ||--o{ snapshots : "pageId"
    pages ||--o{ changes : "pageId"
    scanRuns ||--o{ snapshots : "runId"
    scanRuns ||--o{ changes : "runId"
    scanRuns ||--o{ creditLedger : "runId"
    changes ||--|| changeDiffs : "changeId"
    changes ||--o{ alerts : "changeId"
    changes ||--o{ acks : "changeId"
    alertChannels ||--o{ alerts : "channelId"
    stacks }o--o{ sites : "items[].siteId"
    demoPages ||--|| sites : "slug (by convention, preset:demo)"
```

### 4.1 `owners`

Purpose: registry of anonymous owner keys and per-key daily quotas (FR-AUTH-2).

```ts
owners: defineTable({
  ownerKey: v.string(),           // UUID v4
  createdAt: v.number(),
  lastSeenAt: v.number(),         // updated by owners.ensure, at most once per hour
  addsToday: v.number(),          // quota counter, resets when quotaDay changes
  rescansToday: v.number(),
  quotaDay: v.string(),           // YYYY-MM-DD UTC the counters belong to
}).index("by_key", ["ownerKey"]),
```

Note: `lastSeenAt` is an addition to ARCHITECTURE.md's field list (amendment A-9), used only by retention (section 6).

- Indexes: `by_key` (lookup, unique by construction in `owners.ensure`, which reads then inserts in one mutation, so serializable).
- Relationships: referenced by `ownerKey` from `sites`, `stacks`, `alertChannels`, `acks`, `changes`.
- Invariants: `0 <= addsToday <= 5`, `0 <= rescansToday <= 20` (limits live in `convex/lib/constants.ts`). A write path that sees `quotaDay !== utcDay(now)` resets both counters to 0 first, then applies.
- Retention: delete when `lastSeenAt` is older than 90 days AND the owner has no `stacks` row, no `alertChannels` row and owns no sites. Weekly prune.
- Example:
```json
{ "_id": "k57f...a1", "ownerKey": "9f1c2e4a-6b7d-4a3e-9c10-5d2f8e7a1b34", "createdAt": 1797321600000,
  "lastSeenAt": 1797408000000, "addsToday": 2, "rescansToday": 1, "quotaDay": "2026-12-16" }
```

### 4.2 `sites`

Purpose: one watched documentation property (FR-SITE).

```ts
sites: defineTable({
  ownerKey: v.string(),                 // creator, or "system" for presets and demo
  name: v.string(),                     // 1 to 80 chars, trimmed
  rootUrl: v.string(),                  // normalized (lib/normalizeUrl.ts)
  host: v.string(),                     // registrable domain, used for same-site checks
  presetId: v.optional(v.string()),     // key into lib/presets.ts, or "seed-<id>" for seeded demo rows
  status: siteStatus,
  discoveryNote: v.optional(v.string()),
  ignorePatterns: v.array(v.string()),  // regex sources, max 20, each max 120 chars
  alertAll: v.boolean(),
  scanIntervalHours: v.number(),        // 12 default; budget guard doubles the effective value
  nextScanAt: v.number(),
  lastScanAt: v.optional(v.number()),
  scanLockUntil: v.optional(v.number()),
  activeRunId: v.optional(v.id("scanRuns")),                         // A-3
  lastScanStatus: v.optional(v.union(                                // A-3
    v.literal("done"), v.literal("partial"), v.literal("failed"))),
  changeTag: v.string(),                // "driftwatch-prod" | "driftwatch-dev" | "driftwatch-demo"
  isDemo: v.boolean(),                  // seeded or controllable demo site, never in the cron
  lastError: v.optional(v.string()),    // max 500 chars
})
  .index("by_owner", ["ownerKey"])
  .index("by_due", ["status", "nextScanAt"])
  .index("by_root", ["rootUrl"]),
```

- Indexes: `by_owner` (list), `by_due` (cron: `status == "watching"`, `nextScanAt <= now`), `by_root` (duplicate check on add).
- Relationships: parent of `pages`, `scanRuns`, `changes`. Referenced from `stacks.items[].siteId`.
- State machine:

```
discovering ──markDiscovered──► needs_selection ──selectPages──► baselining ──baseline ok──► watching
     │                                                                │                        │  ▲
     └──────── discovery fails (3 tries) ──────► error ◄── baseline fails (all pages) ─────────┘  │
watching ──budget guard trips──► paused_budget ──budget recovered (rollup or operator)──────────────┘
```
  Presets skip `discovering` and `needs_selection` (their pages arrive selected). `error` is recoverable by the owner through `sites.requestRescan` (which re-runs baseline if no page has a baseline).
- Invariants: at most 12 `pages` with `selected: true` per site; `scanLockUntil` set implies `activeRunId` set and that run has `status: "running"`; `isDemo` rows have `ownerKey: "system"`; `changeTag` is fixed at creation and never edited (a tag change would reset diff history on the Firecrawl side [V tags keep separate histories]).
- Uniqueness: `(ownerKey, rootUrl)` for user sites. Preset sites (`ownerKey: "system"`, `isDemo: false`) are unique by `rootUrl`. Enforced inside `sites.add` (read `by_root`, then insert in the same mutation).
- Retention: never pruned automatically. Owner deletion of a site is out of MVP (no `sites.remove`). If added, it must cascade (section 6).
- Example:
```json
{ "_id": "j97...c3", "ownerKey": "system", "name": "Convex", "rootUrl": "https://docs.convex.dev",
  "host": "convex.dev", "presetId": "convex", "status": "watching",
  "ignorePatterns": ["last updated", "©\\s*\\d{4}", "Edit this page"], "alertAll": false,
  "scanIntervalHours": 12, "nextScanAt": 1797451200000, "lastScanAt": 1797408000000,
  "changeTag": "driftwatch-prod", "isDemo": false, "lastScanStatus": "done" }
```

### 4.3 `pages`

Purpose: candidate and watched URLs of a site.

```ts
pages: defineTable({
  siteId: v.id("sites"),
  url: v.string(),                         // normalized, unique per site
  canonicalUrl: v.optional(v.string()),    // final URL after redirects, if different
  title: v.optional(v.string()),
  source: v.union(v.literal("map"), v.literal("preset"), v.literal("manual")),
  rankScore: v.number(),                   // FR-RANK score, 0 for preset and manual
  selected: v.boolean(),
  muted: v.boolean(),
  pageStatus: v.union(v.literal("pending"), v.literal("ok"), v.literal("removed"), v.literal("error")),
  visibility: v.optional(v.union(v.literal("visible"), v.literal("hidden"))),
  lastContentHash: v.optional(v.string()),     // sha256 hex of markdown
  lastContentLength: v.optional(v.number()),   // A-4, characters of markdown
  lastCheckedAt: v.optional(v.number()),
  lastChangedAt: v.optional(v.number()),
  suppressedChanges: v.number(),
  consecutiveErrors: v.number(),
  lastError: v.optional(v.string()),
})
  .index("by_site", ["siteId"])
  .index("by_site_url", ["siteId", "url"])
  .index("by_site_selected", ["siteId", "selected"]),
```

- Scan targets are `by_site_selected` with `selected == true`, then filtered to `muted == false` and `pageStatus != "removed"`.
- `pageStatus` transitions: `pending` (no baseline yet) → `ok` (baseline or later scan succeeded) ↔ `error` (3 consecutive failures keep it `error`; status 404 or 410 three times in a row, or Firecrawl `changeStatus: "removed"`, makes it `removed`). `removed` pages are skipped by scans until re-selected manually (`selectPages` resets to `pending`).
- `consecutiveErrors` resets to 0 on any successful scrape.
- Candidate pages that are not selected keep `pageStatus: "pending"` forever and cost nothing.
- Invariants: `(siteId, url)` unique (enforced by `sites.markDiscovered` and `sites.selectPages`, which read `by_site_url` before insert). `selected` count per site at most 12.
- Retention: kept with the site. Unselected candidates older than 30 days are deleted by prune when the site is `watching` (they only matter during selection).
- Example:
```json
{ "_id": "jd7...e2", "siteId": "j97...c3", "url": "https://docs.convex.dev/production/state/limits",
  "title": "Limits", "source": "preset", "rankScore": 0, "selected": true, "muted": false,
  "pageStatus": "ok", "visibility": "visible",
  "lastContentHash": "3b1f...09ac", "lastContentLength": 14820,
  "lastCheckedAt": 1797408120000, "lastChangedAt": 1797321900000,
  "suppressedChanges": 1, "consecutiveErrors": 0 }
```

### 4.4 `snapshots`

Purpose: bounded evidence that a page was baselined or changed (FR-BASE-4). Not a content store.

```ts
snapshots: defineTable({
  pageId: v.id("pages"),
  siteId: v.id("sites"),
  kind: v.union(v.literal("baseline"), v.literal("scan")),
  contentHash: v.string(),
  excerpt: v.string(),                         // first 2000 chars of markdown
  previousScrapeAt: v.optional(v.string()),    // Firecrawl value, ISO string, null mapped to absent
  changeStatus: changeStatus,
  statusCode: v.optional(v.number()),
  scannedAt: v.number(),
  runId: v.optional(v.id("scanRuns")),
}).index("by_page", ["pageId", "scannedAt"]),
```

- Written when: baseline (`kind: "baseline"`, any `changeStatus`), or a scan result that is `changed`, `new` (page had no baseline) or `removed`. NOT written for `same` and NOT for suppressed (noise) changes (F5).
- `excerpt` is the evidence fallback for `evidenceQuote` validation when the diff is empty or truncated.
- Invariants: at most one `baseline` row per page (checked via `by_page` latest-first scan, `take(20)`, before inserting). Idempotency for `scan` rows: `(pageId, contentHash)` pair, checked against the latest 5 rows.
- Retention: keep the latest 20 per page (prune). Size per row about 2.4 KB.
- Example:
```json
{ "_id": "jn2...77", "pageId": "jd7...e2", "siteId": "j97...c3", "kind": "scan",
  "contentHash": "a41c...e0d7", "excerpt": "# Limits\nThis page describes ...", "previousScrapeAt": "2026-12-16T09:00:04.311+00:00",
  "changeStatus": "changed", "statusCode": 200, "scannedAt": 1797408120000, "runId": "jh4...b8" }
```

### 4.5 `changes`

Purpose: one detected change on one page, the central record of the product.

```ts
changes: defineTable({
  siteId: v.id("sites"),
  pageId: v.id("pages"),
  runId: v.optional(v.id("scanRuns")),
  ownerKey: v.string(),                      // A-2, copy of sites.ownerKey ("system" for presets, demo, seed)
  siteName: v.string(),                      // A-2 denormalized
  pageUrl: v.string(),                       // A-2 denormalized
  dedupeKey: v.string(),                     // sha256 hex of pageId + ":" + newContentHash
  origin: v.union(v.literal("scan"), v.literal("seed"), v.literal("demo")),
  kind: changeKind,
  severity,
  title: v.string(),                         // max 160 chars
  summary: v.string(),                       // max 300 chars
  items: v.array(changeItem),                // max 20
  droppedItems: v.number(),
  extractionStatus: v.union(v.literal("pending"), v.literal("ok"), v.literal("failed"), v.literal("skipped")),
  extractionAttempts: v.number(),            // A-2
  extractionClaimedAt: v.optional(v.number()), // A-2, set while an extraction runs, TTL 5 min
  diffPreview: v.string(),                   // A-1, first 600 chars of diffText
  diffTruncated: v.boolean(),
  migrationLinks: v.array(v.object({
    url: v.string(), title: v.optional(v.string()), description: v.optional(v.string()) })),  // max 3
  searchText: v.string(),                    // max 3000 chars
  detectedAt: v.number(),
})
  .index("by_detected", ["detectedAt"])
  .index("by_site_detected", ["siteId", "detectedAt"])
  .index("by_dedupe", ["dedupeKey"])
  .index("by_severity_detected", ["severity", "detectedAt"])
  .index("by_owner_detected", ["ownerKey", "detectedAt"])
  .index("by_extraction", ["extractionStatus", "detectedAt"])
  .searchIndex("search_text", {
    searchField: "searchText",
    filterFields: ["siteId", "severity", "kind"],
  }),
```

- `diffText`, `diffJson` and `diffTruncated`: see A-1 (`diffTruncated` stays here).
- Creation states:
  - From a `changed` result: `extractionStatus: "pending"`, `kind: "other"`, `severity` from `rules.classify(diff)` (so the feed has a provisional severity before extraction), `title: "Content changed on <path>"`, `summary: ""` until extraction fills it.
  - From `removed`: `kind: "removed"`, `severity: "high"`, `extractionStatus: "skipped"`, `title: "Page removed: <path>"`.
  - From `visibility: "hidden"`: `kind: "other"`, `severity: "low"`, `extractionStatus: "skipped"`, `summary: "Page is no longer linked from the site"`.
  - Seed rows: `origin: "seed"`, `extractionStatus: "ok"`, fully filled, `runId` absent.
- `saveExtraction` is the only writer of `items`, `summary`, `kind` (from the top item), `severity` (max over items; if none valid, rules severity), `searchText`, `extractionStatus`.
- Idempotency: `by_dedupe` lookup (latest first) before insert. A match is a duplicate only if `detectedAt` is within the last 24 hours, so a page that changes A to B, back to A, then to B again days later still produces a new row. Convex has no unique constraint; the check and insert run in one mutation, so concurrent scans cannot both pass it [V mutations are serializable transactions].
- `searchText` build rule (`lib/searchText.ts`): `title + "\n" + summary + "\n" + affectedApi values joined by space + "\n" + added lines of diff (first 1000 chars)`, whitespace collapsed, truncated to 3,000 chars. Rebuilt whenever title, summary or items change.
- Indexes: `by_detected` (global feed), `by_site_detected` (site filter), `by_severity_detected` (severity filter), `by_owner_detected` (reserved for per-owner feeds), `by_dedupe` (idempotency), `by_extraction` (sweeper for `pending`).
- Read visibility: a change is visible to caller K when `ownerKey === "system" || ownerKey === K`. This is enforced in every public query (BACKEND.md section 4.2).
- Retention: never pruned in MVP (about 8 KB per row with small diffs, 500 rows under 5 MB). `changeDiffs` rows for changes older than 120 days with `origin: "scan"` may be deleted by prune, leaving `diffPreview` and `items`; the UI then shows "Full diff expired".
- Example:
```json
{ "_id": "jp3...91", "siteId": "j97...c3", "pageId": "jd7...e2", "runId": "jh4...b8", "ownerKey": "system",
  "siteName": "Convex", "pageUrl": "https://docs.convex.dev/production/state/limits",
  "dedupeKey": "c0a8...5f12", "origin": "scan", "kind": "deprecation", "severity": "high",
  "title": "Scheduled function argument limit lowered", "summary": "The argument size for scheduled functions drops from 8 MiB to 4 MiB.",
  "items": [{ "kind": "deprecation", "severity": "high", "title": "Scheduled argument size lowered",
    "affectedApi": "ctx.scheduler.runAfter", "versionFrom": "8 MiB", "versionTo": "4 MiB",
    "evidenceQuote": "Scheduled function argument size | 4 MiB", "suggestedFix": "Pass ids and read data inside the function." }],
  "droppedItems": 0, "extractionStatus": "ok", "extractionAttempts": 1,
  "diffPreview": "@@ -40,3 +40,3 @@\n-| Scheduled function argument size | 8 MiB |\n+| Scheduled function argument size | 4 MiB |",
  "diffTruncated": false,
  "migrationLinks": [{ "url": "https://docs.convex.dev/scheduling/scheduled-functions", "title": "Scheduled Functions" }],
  "searchText": "Scheduled function argument limit lowered ... ctx.scheduler.runAfter ...", "detectedAt": 1797408190000 }
```
The example values are illustrative, not a real diff.

### 4.6 `changeDiffs` (new, A-1)

```ts
changeDiffs: defineTable({
  changeId: v.id("changes"),
  diffText: v.string(),            // unified diff after noise filtering, at most 20,000 chars
  diffJson: v.optional(v.any()),   // Firecrawl changeTracking.diff.json, filtered the same way, at most 150,000 serialized bytes
}).index("by_change", ["changeId"]),
```

- `v.any()` because the shape belongs to Firecrawl. The documented shape is `{ files: [{ from, to, chunks: [{ content, changes: [{ type: "add" | "del" | "normal", ln?, ln1?, ln2?, content }] }] }] }` [V]. `Diff.tsx` validates it at read time with a small type guard and falls back to `diffText` when the guard fails. Never render it as HTML.
- Exactly one row per change, inserted in the same mutation as its `changes` row. `diffJson` is omitted when it exceeds the byte cap.
- Truncation: `lib/diffFilter.ts` cuts `diffText` at the last hunk boundary (`@@`) at or below 20,000 characters, sets `changes.diffTruncated = true`, and drops `diffJson` chunks beyond the cut.
- Retention: see `changes`.
- Example:
```json
{ "_id": "jq8...20", "changeId": "jp3...91",
  "diffText": "@@ -40,3 +40,3 @@\n context\n-| Scheduled function argument size | 8 MiB |\n+| Scheduled function argument size | 4 MiB |",
  "diffJson": { "files": [{ "from": null, "to": null, "chunks": [{ "content": "@@ -40,3 +40,3 @@",
    "changes": [{ "type": "del", "ln": 41, "content": "| Scheduled function argument size | 8 MiB |" },
                { "type": "add", "ln": 41, "content": "| Scheduled function argument size | 4 MiB |" }] }] }] } }
```

### 4.7 `acks`

```ts
acks: defineTable({
  ownerKey: v.string(),
  changeId: v.id("changes"),
  at: v.number(),
}).index("by_owner_change", ["ownerKey", "changeId"]),
```
- One row per (owner, change), written by `changes.acknowledge`, which reads first and no-ops when present (idempotent). Un-acknowledge is not in MVP.
- Used by `changes.list` for the unread flag and by the unread count in the header.
- Retention: deleted with the owner and when the change is deleted. Example: `{ "ownerKey": "9f1c...", "changeId": "jp3...91", "at": 1797410000000 }`.

### 4.8 `stacks`

```ts
stacks: defineTable({
  ownerKey: v.string(),
  items: v.array(v.object({
    siteId: v.id("sites"),
    versionRange: v.optional(v.string()),      // free text, display only (for example "^1.30"), never parsed
    keywords: v.array(v.string()),             // lowercase, trimmed, max 10 items, each 2 to 40 chars
  })),
  updatedAt: v.number(),
}).index("by_owner", ["ownerKey"]),
```
- One row per owner (`stacks.upsert` reads `by_owner` and patches or inserts). At most 15 items, no duplicate `siteId`.
- Relevance (FR-STACK-1, computed, never stored): site in `items` and (`keywords` empty, or any keyword is a case-insensitive substring of any item's `title`, `affectedApi`, or of `diffPreview`/`searchText`). BACKEND.md section 4.2 gives the exact function (`lib/relevance.ts`). Matching `searchText` instead of the full diff keeps the check free of extra reads; the cost is that keywords appearing only after the first 1000 diff characters are missed. This is a known limit, listed in BACKEND.md section 13.
- A stale `siteId` (site deleted) is ignored by readers and removed on the next `upsert`.
- Example: `{ "ownerKey": "9f1c...", "items": [{ "siteId": "j97...c3", "keywords": ["scheduler", "cron"] }], "updatedAt": 1797400000000 }`.

### 4.9 `alertChannels`

```ts
alertChannels: defineTable({
  ownerKey: v.string(),
  type: v.union(v.literal("github"), v.literal("slack")),
  target: v.string(),                    // "owner/repo" or Slack channel id or name
  composioUserId: v.string(),            // "dw_" + ownerKey, stable per owner
  connectedAccountId: v.optional(v.string()),
  connection: v.union(v.literal("none"), v.literal("pending"), v.literal("active"), v.literal("error")),
  enabled: v.boolean(),
  alertsToday: v.number(),
  quotaDay: v.string(),
  lastError: v.optional(v.string()),     // max 300 chars, never contains tokens
  patchedAt: v.optional(v.number()),     // A-10, last connection or enabled change; `startConnect` 30 s guard, falls back to _creationTime
}).index("by_owner", ["ownerKey"]),
```
- Uniqueness: one row per `(ownerKey, type, target)`, enforced in `notify.saveChannel`. Max 4 rows per owner.
- Validation of `target` (server-side): GitHub `^[A-Za-z0-9_.-]{1,39}/[A-Za-z0-9_.-]{1,100}$`; Slack either `^[CG][A-Z0-9]{8,}$` (id) or `^#?[a-z0-9._-]{1,80}$` (name). **[U]** which form the Composio Slack send-message action accepts.
- `connection` state machine: `none → pending` (`startConnect`) `→ active` (`refreshConnection` sees an active account) `→ error` (send failed with an auth or permission error, or Composio reports the account expired). `error → pending` through `startConnect` again.
- `alertsToday` resets when `quotaDay !== utcDay(now)`. Cap `MAX_ALERTS_PER_DAY = 10` (FR-ALERT-7).
- The `composioUserId` is derived, not secret, but it still never leaves the server in a query result (queries return `connection`, `target`, `enabled`, `lastError`, `alertsToday`).
- Retention: removed with the owner. Example:
```json
{ "ownerKey": "9f1c...", "type": "github", "target": "maya-dev/shop-api", "composioUserId": "dw_9f1c2e4a-6b7d-4a3e-9c10-5d2f8e7a1b34",
  "connectedAccountId": "ca_abc123", "connection": "active", "enabled": true, "alertsToday": 1, "quotaDay": "2026-12-16" }
```
`ca_abc123` is a placeholder, not a real id.

### 4.10 `alerts`

```ts
alerts: defineTable({
  changeId: v.id("changes"),
  channelId: v.id("alertChannels"),
  status: v.union(v.literal("pending"), v.literal("sent"), v.literal("failed"), v.literal("skipped")),
  attempts: v.number(),
  nextAttemptAt: v.optional(v.number()),
  lastAttemptAt: v.optional(v.number()),        // A-6
  claimedAt: v.optional(v.number()),            // A-6, set when an attempt starts, cleared when it ends
  externalUrl: v.optional(v.string()),
  skipReason: v.optional(v.union(v.literal("rate_limited"), v.literal("channel_disabled"),
                                 v.literal("not_connected"), v.literal("not_relevant"))),
  error: v.optional(v.string()),
  sentAt: v.optional(v.number()),
  createdAt: v.number(),
})
  .index("by_change_channel", ["changeId", "channelId"])
  .index("by_change", ["changeId"])
  .index("by_status_next", ["status", "nextAttemptAt"]),     // A-6
```
- Status machine: `pending` → `sent` (terminal) | `pending` (retry, `attempts` 1 or 2, `nextAttemptAt` set) | `failed` (terminal after attempt 3) | `skipped` (terminal, with `skipReason`).
- Uniqueness `(changeId, channelId)` is enforced by `notify.createAlertIfNeeded` (read `by_change_channel`, insert if absent, one mutation) [V serializable].
- Backoff schedule (FR-ALERT-6): after attempt 1 failure `nextAttemptAt = now + 1 min`, after attempt 2 `+ 5 min`, after attempt 3 `failed`. PRD FR-ALERT-6 and ARCHITECTURE F12 list three delays (1, 5, 30 min) but also say "up to 3 attempts". Three delays would mean four sends, so the decision is `MAX_ALERT_ATTEMPTS = 3` with delays of 1 min and 5 min between them; the 30 min delay is unused. Flagged in BACKEND.md section 14 item 8.
- `externalUrl` is the GitHub issue URL or a Slack message permalink **[U]** whether the Composio Slack action returns a permalink. When absent the UI shows "Sent".
- Retention: kept with the change.
- Example:
```json
{ "changeId": "jp3...91", "channelId": "jr1...4c", "status": "sent", "attempts": 1,
  "externalUrl": "https://github.com/maya-dev/shop-api/issues/42", "sentAt": 1797408230000, "createdAt": 1797408195000 }
```

### 4.11 `scanRuns`

```ts
scanRuns: defineTable({
  siteId: v.id("sites"),
  trigger: v.union(v.literal("cron"), v.literal("manual"), v.literal("seed"), v.literal("baseline")),  // A-5 adds "baseline"
  status: v.union(v.literal("running"), v.literal("done"), v.literal("partial"), v.literal("failed")),
  startedAt: v.number(),
  finishedAt: v.optional(v.number()),
  batchId: v.optional(v.string()),            // Firecrawl batch or crawl job id
  jobKind: v.optional(v.union(v.literal("batch"), v.literal("crawl"), v.literal("single"))),   // A-5
  pagesTotal: v.number(),                     // A-5
  appliedCount: v.number(),                   // A-5, pages whose result has been applied
  pollDeadline: v.optional(v.number()),       // A-5, startedAt + 30 min
  nextPollAt: v.optional(v.number()),         // A-5
  counts: v.object({ new: v.number(), same: v.number(), changed: v.number(), removed: v.number(), error: v.number() }),
  creditsEstimated: v.number(),
  creditsReported: v.optional(v.number()),
  ledgerId: v.optional(v.id("creditLedger")),  // A-5, the reservation row for this job
  settled: v.optional(v.boolean()),            // A-5, true once the ledger row is reconciled
  error: v.optional(v.string()),
}).index("by_site_started", ["siteId", "startedAt"])
  .index("by_status_started", ["status", "startedAt"]),    // A-5
```
- `status` meaning: `running` (lock held), `done` (all pages applied, no page errors), `partial` (some pages errored or the poll window ended with pages missing), `failed` (batch lost, budget refused, or unrecoverable error).
- Invariant: `counts.new + same + changed + removed + error <= pagesTotal`; `appliedCount` equals that sum.
- `by_status_started` finds stale runs: `status == "running"` and `startedAt < now - 20 min`.
- Retention: latest 50 per site (prune).
- Example:
```json
{ "siteId": "j97...c3", "trigger": "cron", "status": "done", "startedAt": 1797408000000, "finishedAt": 1797408140000,
  "batchId": "0192-batch-id", "jobKind": "batch", "pagesTotal": 8, "appliedCount": 8,
  "counts": { "new": 0, "same": 7, "changed": 1, "removed": 0, "error": 0 },
  "creditsEstimated": 8, "creditsReported": 8, "settled": true }
```

### 4.12 `creditLedger`

```ts
creditLedger: defineTable({
  op: v.union(v.literal("map"), v.literal("crawl"), v.literal("scrape"), v.literal("batchScrape"),
              v.literal("jsonExtract"), v.literal("search")),
  credits: v.number(),                 // estimate at reservation time
  reportedCredits: v.optional(v.number()),   // authoritative value when Firecrawl reports one, 0 for a refund
  state: v.union(v.literal("reserved"), v.literal("settled")),     // A-8
  siteId: v.optional(v.id("sites")),
  runId: v.optional(v.id("scanRuns")),
  ref: v.optional(v.string()),         // A-8, changeId or url for traceability, max 200 chars
  at: v.number(),
  note: v.optional(v.string()),
}).index("by_at", ["at"])
  .index("by_run", ["runId"]),         // A-8
```
- Effective spend of a row = `reportedCredits ?? credits`. `settings.creditsUsed` is the running sum, corrected daily by `budget.rollup`.
- Rows in `reserved` older than 2 hours are settled by the rollup at their estimate (an action crashed before `record`).
- Retention: never deleted (bounded by the credit cap, about 600 to 1,000 rows over the whole event).
- Example: `{ "op": "jsonExtract", "credits": 5, "reportedCredits": 5, "state": "settled", "siteId": "j97...c3", "ref": "jp3...91", "at": 1797408160000 }`.

### 4.13 `settings`

```ts
settings: defineTable({
  key: v.string(),                     // always "global"
  creditCap: v.number(),               // 1000
  creditReserve: v.number(),           // 150
  creditsUsed: v.number(),
  searchesToday: v.number(),
  searchDay: v.string(),
  dayKey: v.string(),                  // UTC day the daily counters belong to (CREDIT_BUDGET 6)
  creditsToday: v.number(),            // estimates reserved today, net of same-day refunds
  extractsToday: v.number(),           // jsonExtract reservations today (cap MAX_EXTRACTS_PER_DAY)
  dailyCapOverride: v.optional(v.number()), // operator edit in the dashboard; unset means DAILY_CREDIT_CAP
  paused: v.boolean(),                 // operator kill switch
  scrapeWindowStart: v.number(),       // A-7
  scrapeWindowCount: v.number(),       // A-7
  lastRollupAt: v.optional(v.number()),// A-7
}).index("by_key", ["key"]),
```
- Exactly one row. Created by `budget.init` (internal mutation run once with `npx convex run budget:init`) and lazily by `getOrCreateSettings(ctx)` inside any mutation that needs it. Queries never create it and fall back to the constants.
- Hot row: every Firecrawl call reads and patches it. Volume is under 200 writes per day, so optimistic-concurrency conflicts are rare, and Convex retries a conflicting mutation automatically **[U]** retry count. Do not store anything high-frequency here.
- Example: `{ "key": "global", "creditCap": 1000, "creditReserve": 150, "creditsUsed": 312, "searchesToday": 2, "searchDay": "2026-12-17", "dayKey": "2026-12-17", "creditsToday": 105, "extractsToday": 3, "paused": false, "scrapeWindowStart": 1797408100000, "scrapeWindowCount": 6 }`.

### 4.14 `demoPages`

```ts
demoPages: defineTable({
  slug: v.string(),                    // "changelog"
  html: v.string(),                    // max 60,000 chars, generated from templates, never user input
  version: v.number(),
  updatedAt: v.number(),
}).index("by_slug", ["slug"]),
```
- One row per slug, patched in place (`version` increments). Served by `GET /demo/changelog` (BACKEND.md section 9). There is no history: Firecrawl holds the previous snapshot under tag `driftwatch-demo`.
- `html` is produced only by `seed.simulateBreakingChange` from fixed templates, so it contains no user-controlled markup.
- Example: `{ "slug": "changelog", "html": "<!doctype html><html>...</html>", "version": 3, "updatedAt": 1797405000000 }`.

---

## 5. Index and query map

Every database read in BACKEND.md uses one of these indexes. No full-table scans except where marked.

| Query purpose | Table.index | Range | Order |
|---|---|---|---|
| Owner lookup | `owners.by_key` | `ownerKey == k` | n/a |
| List my sites | `sites.by_owner` | `ownerKey == k` and `== "system"` (two reads) | asc |
| Due sites (cron) | `sites.by_due` | `status == "watching"`, `nextScanAt <= now` | asc |
| Duplicate root | `sites.by_root` | `rootUrl == u` | n/a |
| Pages of a site | `pages.by_site` | `siteId == s` | asc |
| Page by URL | `pages.by_site_url` | `siteId == s`, `url == u` | n/a |
| Scan targets | `pages.by_site_selected` | `siteId == s`, `selected == true` | asc |
| Latest snapshots | `snapshots.by_page` | `pageId == p` | desc, take(5) to take(20) |
| Global feed | `changes.by_detected` | all, then filter on `ownerKey` | desc, paginate |
| Site feed | `changes.by_site_detected` | `siteId == s` | desc, paginate |
| Severity feed | `changes.by_severity_detected` | `severity == x` | desc, paginate |
| Dedupe | `changes.by_dedupe` | `dedupeKey == d` | desc, take(1) |
| Stalled extraction | `changes.by_extraction` | `extractionStatus == "pending"`, `detectedAt < now - 30 min` | asc, take(20) |
| History search | `changes.search_text` | `searchText` terms, `eq` on `siteId`, `severity`, `kind` | relevance, take(100) then 25 |
| Diff of a change | `changeDiffs.by_change` | `changeId == c` | n/a |
| Ack lookup | `acks.by_owner_change` | `ownerKey == k`, `changeId == c` | n/a |
| Stack | `stacks.by_owner` | `ownerKey == k` | n/a |
| Channels | `alertChannels.by_owner` | `ownerKey == k` | asc |
| Alerts of a change | `alerts.by_change` | `changeId == c` | asc |
| Alert uniqueness | `alerts.by_change_channel` | both equal | n/a |
| Alert retry sweep | `alerts.by_status_next` | `status == "pending"`, `nextAttemptAt <= now` | asc, take(20) |
| Runs of a site | `scanRuns.by_site_started` | `siteId == s` | desc |
| Stale runs | `scanRuns.by_status_started` | `status == "running"`, `startedAt < now - 20 min` | asc, take(20) |
| Ledger sum | `creditLedger.by_at` | all (rollup, paginated, bounded by credit cap) | asc |
| Ledger of a run | `creditLedger.by_run` | `runId == r` | asc |
| Settings | `settings.by_key` | `"global"` | n/a |
| Demo page | `demoPages.by_slug` | `slug == "changelog"` | n/a |

Rule from the Convex docs [V]: always put filters into the index range or the search filter expression, because `filter` still counts scanned documents toward the 32,000 limit. The one deliberate exception is `ownerKey` visibility on `changes.by_detected`, which scans at most a few hundred rows in this app.

---

## 6. Retention and cleanup

`internal.maintenance.prune` runs daily (cron, BACKEND.md section 10). Each pass processes at most 500 documents per table and reschedules itself with `runAfter(0, ...)` while any table still has work, so one transaction never nears the 16,000-document write limit [V].

| Table | Rule |
|---|---|
| `snapshots` | Keep the latest 20 per page. Delete older rows. |
| `scanRuns` | Keep the latest 50 per site. Never delete a `running` row. |
| `pages` | Delete unselected, never-baselined candidates older than 30 days on `watching` sites. |
| `changeDiffs` | For `origin: "scan"` changes older than 120 days, delete the row. |
| `changes`, `alerts`, `acks` | Kept. If a change is ever deleted, delete its `changeDiffs`, `alerts` and `acks` in the same pass. |
| `owners` | Delete after 90 days idle with no stack, no channel and no sites. Delete that owner's `acks` too. |
| `creditLedger` | Kept (bounded). |
| `settings`, `demoPages` | Singletons, never pruned. |

## 7. Size estimate (event week, 5 sites, 40 watched pages)

| Table | Rows | Average size | Total |
|---|---|---|---|
| `sites` | 10 | 0.6 KB | 6 KB |
| `pages` | 120 | 0.6 KB | 72 KB |
| `snapshots` | 40 baselines + about 80 scans | 2.5 KB | 300 KB |
| `changes` | 30 to 60 (plus 20 seed) | 3 KB | 250 KB |
| `changeDiffs` | same count | 4 KB typical, 40 KB worst | 400 KB typical |
| `alerts`, `acks`, `scanRuns`, `creditLedger` | about 800 | 0.4 KB | 320 KB |
| Search index on `searchText` | about 80 | 3 KB | under 1 MB |

Total under 3 MB against 0.5 GB [V limit]. Database I/O is the tighter limit (1 GB per month [V]). Rough budget **[U] estimate**: a feed page read is about 20 changes x 3 KB = 60 KB, so even 10,000 feed re-runs in a month cost under 1 GB with amendment A-1, while without it (20 KB diffs inline) the same traffic would be about 4 GB.

## 8. Migration and seeding notes

- `schema.ts` ships complete on day 1. Convex validates existing data against the schema on push, so adding required fields later needs a default or a widened validator first. All fields added after the first deploy must be `v.optional(...)` or the whole table must be empty.
- `seed.loadDemo` inserts only valid-shaped rows (same validators), marks `origin: "seed"`, and never inserts `alerts`. See BACKEND.md section 9.
- Local `dev` and `prod` use separate Convex deployments, so there is no cross-environment migration. The only per-environment data are `settings` and `demoPages`.
