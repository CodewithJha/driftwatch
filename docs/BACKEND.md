# Driftwatch: Backend Specification (Convex)

Status: draft v1 · Companion to [PRD.md](./PRD.md), [ARCHITECTURE.md](./ARCHITECTURE.md) and [DATA_MODEL.md](./DATA_MODEL.md). Function, table and field names match those files. Where this file refines or departs from ARCHITECTURE.md, the change is listed in section 14 so nothing is silent. Table amendments (A-1 to A-8) are in DATA_MODEL.md section 2.

Legend: **[V]** verified against official docs on 2026-12-15 (Convex scheduling, actions, cron, limits and text search pages; Firecrawl change tracking and batch scrape pages; Composio direct execution page). **[U]** unverified, re-check before relying on it.

---

## 1. Ground rules

### 1.1 Runtime and function kinds
- Queries and mutations run in the default Convex runtime. Actions that need Node packages (`@mendable/firecrawl-js`, `@composio/core`, `@sentry/node`, `node:crypto`) live in files that start with `"use node"`. A `"use node"` file can define only actions [V]. Node actions time out after 10 minutes [V] and get 512 MiB, argument size is limited to 5 MiB for Node actions [V].
- An action cannot touch the database directly. It calls `ctx.runQuery` or `ctx.runMutation` with `internal.*` references [V]. Each call is its own transaction, so an action must never assume two reads see the same snapshot [V guidance: prefer one call that does the whole job].
- `ctx.scheduler.runAfter(ms, fn, args)` from a mutation is atomic with that mutation and the scheduled mutation runs exactly once. Scheduled actions run at most once and are never retried by Convex [V]. Therefore: every action in this spec is safe to re-run, and every important action has a recovery path through the sweeper cron (section 10).
- A mutation can schedule up to 1,000 functions with 16 MiB of total arguments, and one scheduled function argument is capped at 4 MiB [V]. Scheduled functions here receive only ids.
- Free plan concurrency: 16 queries, 16 mutations, 64 Node actions, 8 scheduled jobs at once (S16 tier) [V]. The scan fan-out is staggered (section 5.2), so it stays far below these.

### 1.2 Function conventions
- Every function declares `args` and `returns` validators. Public functions never return Firecrawl or Composio raw payloads.
- Public functions take `ownerKey: v.string()` as an explicit argument. There is no authentication provider in MVP (FR-AUTH-1), so the key is a bearer secret. `requireOwner(ctx, ownerKey)` (`lib/auth.ts`) validates the UUID v4 shape and loads the `owners` row; unknown key throws `UNAUTHORIZED`. Queries use `readOwner(ctx, ownerKey)` which returns `null` instead of throwing, so an unknown key sees only the `"system"` rows.
- Visibility rule `canSee(row.ownerKey, k) = row.ownerKey === "system" || row.ownerKey === k`. Applies to sites, pages, changes, runs. Stacks, channels, acks and alert rows are strictly owner-scoped.
- No public function returns `ownerKey` of another owner, `composioUserId`, `connectedAccountId`, `batchId`, or any env value.
- Internal functions use `internalQuery`, `internalMutation`, `internalAction` and are referenced as `internal.<file>.<name>`. They are not callable from a browser.
- Business errors are `ConvexError` with a typed `data` payload `{ code, message, retryAfterMs? }` (section 3). In production Convex redacts the message of any other error type before it reaches the client **[U]** verify on the error handling page; this is why expected failures must be `ConvexError`.

### 1.3 Shared constants (`convex/lib/constants.ts`)
```ts
export const MAX_PAGES_PER_SITE = 12;
export const MIN_DIFF_CHARS = 20;
export const MAX_DIFF_CHARS = 20_000;
export const MAX_DIFF_JSON_BYTES = 150_000;
export const EXCERPT_CHARS = 2_000;
export const EXTRACT_PROMPT_DIFF_CHARS = 6_000;
export const MAX_ALERTS_PER_DAY = 10;
export const MAX_ALERT_ATTEMPTS = 3;
export const MAX_SEARCHES_PER_DAY = 6;
export const ADDS_PER_DAY = 5;
export const RESCANS_PER_DAY = 20;
export const RESCAN_COOLDOWN_MS = 60_000;
export const SCAN_LOCK_TTL_MS = 15 * 60_000;
export const RUN_STALE_MS = 20 * 60_000;
export const POLL_INTERVAL_MS = 10_000;
export const POLL_WINDOW_MS = 4 * 60_000;      // one action invocation, under the 10 minute ceiling
export const POLL_RESCHEDULE_MS = 60_000;
export const RUN_DEADLINE_MS = 30 * 60_000;    // batch results expire 24 h after completion [V]; this is our own give-up
export const SITE_STAGGER_MS = 35_000;        // crawl starts are limited to 2 per minute on Free [V]
export const EXTRACT_STAGGER_MS = 7_000;       // 10 scrapes per minute on Free [V]
export const CREDIT_CAP = 1_000;
export const CREDIT_RESERVE = 150;
export const SOFT_TARGET = 600;                // NFR-1, informational
export const DAILY_CREDIT_CAP = 180;           // UTC day, CREDIT_BUDGET 6
export const MAX_EXTRACTS_PER_DAY = 15;        // 75 credits
export const PRIORITY_SHARE = { essential: 1.0, standard: 0.8, optional: 0.5 } as const;
export const SCRAPES_PER_MINUTE = 10;          // Firecrawl Free rate limit [V per ARCHITECTURE section 3.3 and rate-limits page]
export const MAX_ITEMS_PER_CHANGE = 20;
export const MAX_MIGRATION_LINKS = 3;
```

### 1.4 Where errors go (Sentry)
- Every `internalAction` and public action is wrapped by `withSentry(name, handler)` (`lib/withSentry.ts`, plain module used only from `"use node"` files). The wrapper calls `initSentry()` once per isolate, runs the handler, and on any thrown error: `captureAction(err, { tags: { op: name, siteId, runId }, extra: { code } })`, `await flush(2000)` inside its own try/catch, then rethrows. Sentry code never throws (F20). **[U]** that `@sentry/node` initializes and flushes cleanly in a Convex Node action, and whether it needs `node.externalPackages` in `convex.json`; test on day 1.
- Expected business errors (`BUDGET_EXCEEDED`, `RATE_LIMITED` after retries are exhausted, `INVALID_URL`) are NOT captured as errors. They are added as Sentry breadcrumbs, and budget trips additionally send one `captureMessage` at level `warning` per site per day (dedupe in memory is not reliable across isolates, so the action checks `sites.lastError` before sending).
- Mutations and queries cannot call `@sentry/node`. Their unexpected errors surface in the browser, where `@sentry/react` captures them. Convex's own exception-reporting integration is Pro-only [V per ARCHITECTURE section 5].

---

## 2. File layout under `convex/`

```
convex/
  schema.ts                  tables, validators, indexes (DATA_MODEL.md)
  crons.ts                   4 cron jobs (section 10)
  http.ts                    httpRouter, GET /demo/changelog
  owners.ts                  ensure
  sites.ts                   add, list, get, listPages, selectPages, requestRescan, setPageMuted, recentRuns
                             internal: markDiscovered, markDiscoveryFailed, markWatching, markBaselineFailed,
                                       scanTargets, acquireScanLock, extendScanLock, releaseScanLock
  scan.ts                    internal: enqueueDueSites, recoverStaleRuns, patchRun, applyPageResult, finishRun,
                                       getRun
  changes.ts                 list, get, search, relevantFor, acknowledge, unreadCount
                             internal: getForExtraction, saveExtraction, markExtractionFailed, saveMigrationLinks
  stacks.ts                  get, upsert
  budget.ts                  status, rollup
                             internal: init, reserve, record, claimSlot
  notify.ts                  channels, alertsForChange, saveChannel, setEnabled
                             internal: channelForConnect, setConnection, dispatchAlerts, createAlertIfNeeded,
                                       beginAlertAttempt, markAlert, getAlertContext, sweepStalled
  seed.ts                    loadDemo, simulateBreakingChange
  maintenance.ts             internal: prune
  discoveryActions.ts        "use node"  internal: discoverSite, captureBaseline
  scanActions.ts             "use node"  internal: runSite, pollBatch
  extractActions.ts          "use node"  internal: extractChange, findMigrationGuides
  notifyActions.ts           "use node"  public: startConnect, refreshConnection  internal: sendAlert
  firecrawlClient.ts         plain module, the only importer of @mendable/firecrawl-js
  composioClient.ts          plain module, the only importer of @composio/core
  lib/
    constants.ts  validators.ts  errors.ts  auth.ts  time.ts  hash.ts
    normalizeUrl.ts  diffFilter.ts  rules.ts  extractSchema.ts  searchText.ts
    relevance.ts  presets.ts  retry.ts  alertBody.ts  demoTemplates.ts
    withSentry.ts  sentryNode.ts  redact.ts  composioResult.ts
  _generated/                generated by convex, committed
```

Rules enforced by this layout:
1. `firecrawlClient.ts`, `lib/sentryNode.ts`, `lib/withSentry.ts` and `lib/alertBody.ts` are imported only by `"use node"` files (and by tests). They must not be imported from queries or mutations, because they pull Node-only packages.
2. `lib/hash.ts` uses `node:crypto` and is Node-only. Mutations never hash; actions pass finished hashes and `dedupeKey` strings to mutations.
3. `lib/normalizeUrl.ts`, `diffFilter.ts`, `rules.ts`, `relevance.ts`, `searchText.ts`, `errors.ts`, `time.ts`, `validators.ts` are pure TypeScript with no Node imports, so both runtimes can import them and Vitest can test them directly.
4. The string `/extract` as an API path must not appear anywhere in `convex/` or `src/` (F23, `scripts/check-no-extract.sh`).

Convex function reference names used below, for example `internal.scanActions.runSite`, follow the file and export names in this tree.

---

## 3. Error model (`lib/errors.ts`)

```ts
export type ErrorCode =
  | "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "INVALID_ARGUMENT" | "INVALID_URL"
  | "PAGE_LIMIT" | "QUOTA_EXCEEDED" | "COOLDOWN" | "BUDGET_EXCEEDED" | "BUSY"
  | "RATE_LIMITED" | "DEMO_DISABLED" | "STATE_CONFLICT" | "UPSTREAM_FAILED";
export const fail = (code: ErrorCode, message: string, extra?: { retryAfterMs?: number }) =>
  new ConvexError({ code, message, ...extra });
```

| Code | Thrown by | Meaning | Client behaviour |
|---|---|---|---|
| `UNAUTHORIZED` | any public function | Missing or malformed `ownerKey`, or no `owners` row | Call `owners.ensure`, retry once |
| `FORBIDDEN` | `sites.setPageMuted`, `selectPages`, `requestRescan` | Row not owned by caller (system rows are read-only except rescan) | Toast |
| `NOT_FOUND` | getters, mutations | Id does not exist or is not visible | Route to empty state |
| `INVALID_ARGUMENT` | validators beyond types | Out of range, bad target format | Inline form error |
| `INVALID_URL` | `sites.add`, `selectPages` | Scheme, host or SSRF guard rejects (FR-SITE-6, NFR-9) | Inline form error, no credits spent |
| `PAGE_LIMIT` | `selectPages` | More than 12 selected (FR-SITE-4) | Show the limit |
| `QUOTA_EXCEEDED` | `sites.add`, `requestRescan` | 5 adds or 20 rescans per owner per UTC day | Show reset time (next UTC midnight) |
| `COOLDOWN` | `requestRescan` | Less than 60 s since the last run on this site. `retryAfterMs` set | Disable button with countdown |
| `BUDGET_EXCEEDED` | `requestRescan`, `budget.reserve`, `extractChange`, `discoverSite` | Credit guard or daily search cap refused | Budget banner |
| `BUSY` | `requestRescan` | Scan lock held and not expired | Show "Scan in progress" |
| `RATE_LIMITED` | `firecrawlClient` (internal) | HTTP 429 after all retries | Internal only, mapped to page error |
| `DEMO_DISABLED` | `seed.*` | `DEMO_ENABLED !== "true"` | Hide demo controls |
| `STATE_CONFLICT` | `selectPages` and others | Site is not in a state that allows the operation | Refresh |
| `UPSTREAM_FAILED` | public actions (`startConnect`) | Composio call failed | Toast with generic text |

---

## 4. Public API

### 4.1 `owners.ts`

**`owners.ensure`** (mutation, public)
- Args: `{ ownerKey: string }`. Returns `{ created: boolean }`.
- Auth: none (this function creates identities). Rejects keys that do not match the UUID v4 regex or equal `"system"` (`INVALID_ARGUMENT`).
- Behaviour: read `owners.by_key`. If absent insert with zero counters and `quotaDay = utcDay(now)`. If present, patch `lastSeenAt` only when the stored value is older than 1 hour (avoids a write per page load, which would invalidate no subscriptions but costs function time).
- Idempotent. Concurrent calls from two tabs serialize; the second sees the first row.
- Abuse: a script can mint unlimited keys, each with a fresh quota. The global credit guard is the backstop (FR-AUTH-2). Optional hardening, not in MVP: a global cap on `owners` inserts per hour checked by counting `by_key` is deliberately not done, because it needs a scan.

### 4.2 `sites.ts` (public)

**`sites.add`** (mutation)
- Args: `{ ownerKey: string, url?: string, presetId?: string, name?: string }`. Exactly one of `url` or `presetId` (`INVALID_ARGUMENT` otherwise). Returns `{ siteId: Id<"sites">, existing: boolean }`.
- Steps, all in one transaction:
  1. `requireOwner`. Reset quota counters when `quotaDay` is not today.
  2. Preset path: look up `presets[presetId]` (`NOT_FOUND` if unknown). Find a non-demo site with the same `rootUrl` via `by_root`; if found return `{ existing: true }` without charging quota (presets are shared, one watch per preset).
  3. URL path: `normalizeUrl(url)` (section 6.1) throws `INVALID_URL`. Find an existing site by `by_root` with the same `ownerKey` and return it with `existing: true` (no quota charge).
  4. Quota: `addsToday >= ADDS_PER_DAY` throws `QUOTA_EXCEEDED`. Increment.
  5. Budget precheck (cheap, advisory): if `settings.paused` or spendable credits below 1 throw `BUDGET_EXCEEDED`.
  6. Insert the site. URL path: `status: "discovering"`, `ownerKey` = caller, `changeTag` from env `CHANGE_TAG`, `ignorePatterns` = defaults from `lib/presets.ts` (`DEFAULT_IGNORE_PATTERNS`), `nextScanAt = now + 12 h`. Preset path: `ownerKey: "system"`, `presetId`, pages inserted from the preset's seed URLs with `source: "preset"`, `selected: true`, `pageStatus: "pending"`, `status: "baselining"`.
  7. Schedule: URL path `runAfter(0, internal.discoveryActions.discoverSite, { siteId })`. Preset path `runAfter(0, internal.discoveryActions.captureBaseline, { siteId })`.
- Errors: `UNAUTHORIZED`, `INVALID_ARGUMENT`, `INVALID_URL`, `QUOTA_EXCEEDED`, `BUDGET_EXCEEDED`, `NOT_FOUND` (unknown preset).
- Idempotency: double submit returns the same site (`existing: true`). The quota is charged once because the second call finds the first site before step 4.
- Budget: this function spends nothing itself. It schedules a 1-credit map (URL path) that goes through `budget.reserve`.

**`sites.list`** (query)
- Args: `{ ownerKey: string }`. Returns `Array<{ _id, name, rootUrl, host, status, isDemo, presetId?, pageCount, selectedCount, lastScanAt?, nextScanAt, scanLockUntil?, lastScanStatus?, lastError?, creditsSpent, unreadChanges }>`.
- Reads `sites.by_owner` twice (`ownerKey` and `"system"`), then per site `pages.by_site` (count only the fields it needs) and the latest runs for `creditsSpent` (sum of `creditsReported ?? creditsEstimated` over the latest 50 runs). Bounded by about 12 sites x 60 rows.
- Reactive: updates when a scan lock, status or run changes, which drives the live progress UI.

**`sites.get`** (query)
- Args: `{ ownerKey, siteId }`. Returns the same shape as one `sites.list` element plus `ignorePatterns`, `discoveryNote`, `alertAll`, `scanIntervalHours`, `activeRun?: { _id, status, startedAt, pagesTotal, appliedCount, counts }`. `null` when not visible.

**`sites.listPages`** (query)
- Args: `{ ownerKey, siteId }`. Returns `Array<{ _id, url, title?, source, rankScore, selected, muted, pageStatus, visibility?, lastCheckedAt?, lastChangedAt?, suppressedChanges, lastError? }>` sorted by `rankScore` desc then `url`. Used by the selection step (candidates) and the site detail.

**`sites.selectPages`** (mutation)
- Args: `{ ownerKey, siteId, pageIds: Id<"pages">[], extraUrls?: string[] }`. Returns `{ selectedCount: number, newBaselines: number }`.
- Auth: caller must own the site. System sites are not editable (`FORBIDDEN`).
- State: site `status` must be `needs_selection` or `watching` (`STATE_CONFLICT` otherwise).
- Steps: validate every `pageId` belongs to the site; normalize each `extraUrl` (`INVALID_URL`; must match the site's registrable `host`, else `INVALID_URL`); upsert manual pages (`source: "manual"`, dedupe by `by_site_url`); compute the final selected set = `pageIds` plus manual pages. If `size > MAX_PAGES_PER_SITE` throw `PAGE_LIMIT` before any write. If `size == 0` throw `INVALID_ARGUMENT`. Patch `selected` for every page of the site (true for the set, false for the rest). Pages whose `pageStatus` is `removed` or `error` and that are newly selected reset to `pending`.
- Then: if any selected page is `pending` (no baseline), set `status: "baselining"` and schedule `internal.discoveryActions.captureBaseline` with `{ siteId }`. Otherwise leave status `watching`.
- Idempotent: the final selection is derived from the arguments, not from the previous state. A repeat call with the same ids schedules at most one more baseline, which finds no `pending` pages and exits.
- Budget: baseline spend is guarded in `captureBaseline` (section 5.4).

**`sites.requestRescan`** (mutation)
- Args: `{ ownerKey, siteId }`. Returns `{ runId: Id<"scanRuns"> }`.
- Auth: any owner may rescan a visible site (system sites included), subject to quota.
- Steps: `requireOwner`; site visible else `NOT_FOUND`; site `status` must be `watching` or `error`. An `error` site with no pages re-runs `discoverSite`, and an `error` site whose selected pages have no baseline runs `captureBaseline` (section 14 item 10); `paused_budget` throws `BUDGET_EXCEEDED`. Cooldown: latest run by `by_site_started` desc `take(1)`, if `startedAt > now - RESCAN_COOLDOWN_MS` throw `COOLDOWN` with `retryAfterMs`. Quota `rescansToday >= RESCANS_PER_DAY` throws `QUOTA_EXCEEDED`. Budget precheck via the shared helper `budgetAllows(ctx, selectedCount)` (same arithmetic as `budget.reserve` without writing) else `BUDGET_EXCEEDED`. Then `acquireScanLockHelper(ctx, siteId, "manual")` (section 5.1) which throws `BUSY` when a live lock exists. Increment `rescansToday`. Schedule `internal.scanActions.runSite` with `{ siteId, runId }`.
- Idempotent in effect: a second click within 60 s gets `COOLDOWN` or `BUSY`.
- Demo site (`isDemo`) uses the same path, which is the intended manual-only trigger (FR-DEMO-3).

**`sites.setPageMuted`** (mutation)
- Args: `{ ownerKey, pageId, muted: boolean }`. Returns `null`. Caller must own the site (`FORBIDDEN` for system sites: a shared page cannot be muted by one anonymous user; the UI offers "acknowledge" instead). Patch only if the value differs. A muted page is excluded from `scanTargets`, which also reduces credit use.

**`sites.recentRuns`** (query)
- Args: `{ ownerKey, siteId, limit?: number }` (default 10, max 25). Returns runs without internal fields (`batchId`, `ledgerId` omitted): `{ _id, trigger, status, startedAt, finishedAt?, counts, creditsEstimated, creditsReported?, error? }`.

### 4.3 `sites.ts` (internal)

| Function | Kind | Args | Returns | Notes |
|---|---|---|---|---|
| `markDiscovered` | internalMutation | `{ siteId, pages: Array<{ url, title?, rankScore }>, note?: string }` | `{ inserted: number }` | Inserts candidates with `source: "map"`, `selected: false`, `pageStatus: "pending"`, skipping existing `(siteId, url)`. Sets `status: "needs_selection"`, `discoveryNote`. No-op unless status is `discovering` (replay safe). |
| `markDiscoveryFailed` | internalMutation | `{ siteId, error }` | `null` | `status: "error"`, `lastError` (truncate 500). |
| `markWatching` | internalMutation | `{ siteId }` | `null` | Sets `status: "watching"`, `nextScanAt = now + effectiveIntervalMs(site, settings)`. |
| `markBaselineFailed` | internalMutation | `{ siteId, error }` | `null` | `status: "error"` if no page has a baseline, otherwise `watching` with `lastError`. |
| `scanTargets` | internalQuery | `{ siteId }` | `{ site, pages: Array<{ _id, url, lastContentLength? }> }` | `by_site_selected`, `selected && !muted && pageStatus != "removed"`, max 12. |
| `acquireScanLock` | internalMutation | `{ siteId, trigger }` | `{ runId } \| { busy: true }` | Wraps the helper below. Used by `enqueueDueSites` and tests. |
| `extendScanLock` | internalMutation | `{ siteId, runId }` | `boolean` | If `activeRunId === runId`, sets `scanLockUntil = now + SCAN_LOCK_TTL_MS` and returns true; false means the run was superseded or finished and the caller must stop. |
| `releaseScanLock` | internalMutation | `{ siteId, runId }` | `null` | Clears `scanLockUntil` and `activeRunId` only if `activeRunId === runId`. |

Lock helper `acquireScanLockHelper(ctx, siteId, trigger)` (plain function in `sites.ts`, callable from any mutation):
1. Load site. If `scanLockUntil > now` and `activeRunId` is set, return busy.
2. If `scanLockUntil <= now` but `activeRunId` points at a `running` run, mark that run `failed` with `error: "lock expired"` unless it has a `batchId` (those are recovered by `recoverStaleRuns`, section 5.3; in that case return busy).
3. Insert `scanRuns { trigger, status: "running", startedAt: now, pagesTotal: 0, appliedCount: 0, counts: zeros, creditsEstimated: 0 }`.
4. Patch the site: `scanLockUntil = now + SCAN_LOCK_TTL_MS`, `activeRunId = runId`.
5. Return `{ runId }`.

### 4.4 `changes.ts` (public)

Shared projection `ChangeListItem`:
```ts
{ _id, siteId, siteName, pageUrl, origin, kind, severity, title, summary, extractionStatus,
  detectedAt, relevant: boolean, acknowledged: boolean,
  alertState: "none" | "pending" | "sent" | "failed" | "skipped" }
```
It never includes `items`, `diffPreview` or diffs, which keeps feed reads small (DATA_MODEL A-1).

**`changes.list`** (query)
- Args: `{ ownerKey: string, siteId?: Id<"sites">, severity?: "high"|"medium"|"low", stackOnly?: boolean, paginationOpts: PaginationOptsValidator }`. Returns `PaginationResult<ChangeListItem>`.
- Index choice (first match wins): `siteId` → `by_site_detected`; `severity` → `by_severity_detected`; else `by_detected`. Always `order("desc")`. When both `siteId` and `severity` are given, use the site index and `.filter` on severity (small range).
- Visibility: `.filter(q => q.or(q.eq(q.field("ownerKey"), "system"), q.eq(q.field("ownerKey"), ownerKey)))`. This scans non-visible rows, which counts toward the 32,000 scanned documents limit [V] but stays small here. When `stackOnly` is true, the DB filter also requires `siteId` to be one of the stack's site ids (at most 15, built as an `or`), and the keyword rule (section 4.5) is applied after the page is read, so a page can come back shorter than `numItems`. `usePaginatedQuery` handles this (it keeps loading while `status === "CanLoadMore"`). The UI must not treat a short page as the end of data.
- Extras per row (one indexed read each, at most 20 rows per page): `acks.by_owner_change`, `alerts.by_change` plus the owner's channel ids to compute `alertState` (worst of the owner's alerts for this change: failed > pending > sent > skipped > none).
- Auth: `readOwner`; unknown key behaves as anonymous (system rows only, `relevant` false, `acknowledged` false).
- Reactive: yes. A new row at the top re-pushes only the first page.

**`changes.search`** (query)
- Args: `{ ownerKey, text: string, siteId?, severity?, kind? }`. Returns `Array<ChangeListItem>` (max 25).
- Behaviour: trim `text`; if shorter than 2 characters return `[]` (UI falls back to `changes.list`, FR-SEARCH-3). Collapse whitespace and cap at 16 terms of 32 characters (Convex search limits [V]); extra terms are dropped, not an error.
- Query: `withSearchIndex("search_text", q => { let s = q.search("searchText", text); if (siteId) s = s.eq("siteId", siteId); ...; return s; }).take(100)`, then filter by `canSee`, then `slice(0, 25)`. The over-fetch to 100 exists because visibility cannot be a filter field without changing the index (ARCHITECTURE keeps three filter fields). Results are relevance ordered by the engine, not by date; the UI offers "Sort by date" as a client-side sort of at most 25 rows.
- Edge cases: punctuation is ignored by the tokenizer, the last term is a prefix match [V], no typo tolerance [V]. Results are capped by the engine at 1,024 scanned matches [V], and 100 here.

**`changes.get`** (query)
- Args: `{ ownerKey, changeId }`. Returns `null` when missing or not visible, else
```ts
{ change: { ...all change fields except dedupeKey, runId }, diffText: string, diffJson?: unknown,
  diffExpired: boolean, page: { _id, url, title?, muted, pageStatus }, site: { _id, name, rootUrl, ownerKey === caller },
  relevant: boolean, acknowledged: boolean,
  alerts: Array<{ _id, channelType, target, status, attempts, externalUrl?, skipReason?, error?, sentAt? }> }
```
- `alerts` contains only rows for the caller's channels. `diffExpired` is true when no `changeDiffs` row exists (retention) and the UI shows the preview.

**`changes.relevantFor`** (query)
- Args: `{ ownerKey, changeIds: Id<"changes">[] }` (max 50). Returns `Record<Id, boolean>`. Used by the detail page and by tests. Implementation shares `lib/relevance.ts`.

**`changes.unreadCount`** (query)
- Args: `{ ownerKey }`. Returns `number`: relevant and not acknowledged changes in the latest 100 visible rows with severity `high` or `medium` (bounded, never a full count). Capped display "99+" in the UI.

**`changes.acknowledge`** (mutation)
- Args: `{ ownerKey, changeId }`. Returns `null`. Visible change required (`NOT_FOUND`). Reads `acks.by_owner_change`; inserts if absent. Idempotent.

#### 4.5 Relevance (`lib/relevance.ts`)
```ts
relevant(change, stack, text = change.searchText + " " + change.diffPreview): boolean
```
1. No stack row, or `change.siteId` not in `stack.items` → false.
2. Entry has no keywords → true.
3. Else true when any keyword (lowercased) is a substring of lowercased `change.title`, any `items[].affectedApi`, or `text`.
Pure function, shared by `changes.list`, `changes.get`, `changes.relevantFor` and the alert eligibility check (`notify.dispatchAlerts`), so the badge and the alert never disagree.

### 4.6 `stacks.ts`

**`stacks.get`** (query): `{ ownerKey }` → `{ items: Array<{ siteId, siteName, versionRange?, keywords }>, updatedAt } | null`. Stale site ids are dropped from the result.

**`stacks.upsert`** (mutation): `{ ownerKey, items: Array<{ siteId, versionRange?, keywords }> }` → `null`. Validation: max 15 items, no duplicate `siteId`, every site visible to the caller (`NOT_FOUND`), `versionRange` max 40 chars, keywords trimmed, lowercased, deduplicated, 2 to 40 chars, max 10 (`INVALID_ARGUMENT`). Replaces the whole `items` array (last write wins). Idempotent. Reactive effect: `changes.list` with `stackOnly` re-runs and the relevance badges update immediately (FR-STACK-2).

### 4.7 `notify.ts` (public)

**`notify.channels`** (query): `{ ownerKey }` → `Array<{ _id, type, target, connection, enabled, alertsToday, lastError? }>`. Owner scoped. Applies day rollover at read time (`quotaDay !== today` reports `alertsToday: 0`).

**`notify.alertsForChange`** (query): `{ ownerKey, changeId }` → `Array<{ _id, channelId, channelType, target, status, attempts, nextAttemptAt?, externalUrl?, skipReason?, error?, sentAt? }>`.

**`notify.saveChannel`** (mutation): `{ ownerKey, type, target }` → `{ channelId }`. Validates `target` against the patterns in DATA_MODEL 4.9 (`INVALID_ARGUMENT`). Max 4 channels per owner. Upsert by `(ownerKey, type, target)`. New rows: `connection: "none"`, `enabled: false`, `composioUserId = "dw_" + ownerKey`. The user enables a channel only after it is `active` (see `setEnabled`).

**`notify.setEnabled`** (mutation): `{ ownerKey, channelId, enabled }` → `null`. Enabling requires `connection === "active"` (`STATE_CONFLICT` otherwise). Disabling never cancels pending alerts; `sendAlert` re-checks `enabled` and records `skipped / channel_disabled`.

### 4.8 `notifyActions.ts` (public actions)

**`notifyActions.startConnect`** (action, wrapped with `withSentry`)
- Args: `{ ownerKey, channelId }`. Returns `{ redirectUrl: string }`.
- Steps: `ctx.runQuery(internal.notify.channelForConnect, { ownerKey, channelId })` (validates ownership, returns type and `composioUserId`; `NOT_FOUND` or `FORBIDDEN` as a `ConvexError`). Instantiate `new Composio({ apiKey: process.env.COMPOSIO_API_KEY })` and request a connect link for the toolkit (`github` or `slack`) and `composioUserId`. **[U]** exact call. The PRD records that `connectedAccounts.link()` is the documented managed-OAuth path in TypeScript and the session API is the recommended path for new apps. Day 3 decides one. Whichever is used must (a) pass a stable user id, (b) use an auth config id from env (`COMPOSIO_GITHUB_AUTH_CONFIG_ID`, `COMPOSIO_SLACK_AUTH_CONFIG_ID`, **[U]** name and whether managed auth needs it), (c) set a callback URL back to the app's `/settings` route.
- Then `ctx.runMutation(internal.notify.setConnection, { channelId, connection: "pending", connectedAccountId? })`.
- Timeout: `AbortSignal.timeout(15_000)` (NFR-5). The SDK accepts an `AbortSignal` as a trailing request option and throws `ComposioRequestCancelledError` on abort [V].
- Errors: any Composio failure maps to `UPSTREAM_FAILED` with a generic message; the detail goes to Sentry, never to the client.
- Rate guard: no stored counter. A cheap UX guard rejects the call when `connection === "pending"` and the channel was patched less than 30 seconds ago (`STATE_CONFLICT`). The Composio free plan allows 10,000 tool calls per month [V per ARCHITECTURE], so this is a UX guard, not a budget guard.

**`notifyActions.refreshConnection`** (action)
- Args: `{ ownerKey, channelId }`. Returns `{ connection: "none"|"pending"|"active"|"error" }`.
- Looks up the connected account for `composioUserId` and toolkit in Composio, **[U]** call path (list connected accounts filtered by user id and toolkit slug, status field `ACTIVE`). Maps an active account to `connection: "active"` and stores `connectedAccountId`; an initiated or pending account stays `pending`; failed or expired maps to `error` with `lastError`. The UI polls this every 3 seconds while the status is `pending`, for at most 2 minutes, then stops and shows "Check the pop-up or retry".
- Idempotent and read-only on Composio.

---

## 5. Scan pipeline

### 5.1 Lifecycle in one picture
```
cron (12 h) ─► scan.enqueueDueSites ─► [acquire lock + insert run] ─► scheduler.runAfter(i x 30 s, scanActions.runSite)
manual     ─► sites.requestRescan   ─► [acquire lock + insert run] ─► scheduler.runAfter(0,        scanActions.runSite)
runSite  : verify lock → targets → budget.reserve → startBatchScrape → patchRun(batchId) → runAfter(0, pollBatch)
pollBatch: loop(10 s) getBatchScrapeStatus → on completed: applyPageResult x N → finishRun → schedule extractChange
sweeper (15 min): stale runs with a batchId → pollBatch again; stalled extractions and alerts → reschedule
```
The lock is taken by the mutation that schedules the action (PRD FR-SCAN-6: "set in a mutation before the action starts"), not inside the action. This closes the window where two scheduled `runSite` calls for one site both pass a read-then-lock check.

### 5.2 `scan.ts` (internal)

**`scan.enqueueDueSites`** (internalMutation, cron target)
- Args: `{}`. Returns `{ enqueued: number, skipped: number }`.
- Steps:
  1. `getOrCreateSettings`. If `paused`, return zeros.
  2. Compute `state = budgetState(settings)` (section 11.2). `exhausted` → flip every due non-demo `watching` site to `paused_budget` and return. `manual_only` → leave statuses alone, enqueue nothing, return.
  3. Read `sites.by_due` with `status == "watching"` and `nextScanAt <= now + 5 min` (the 5-minute slop makes a 12-hour cron that drifts by a few seconds still catch a site that is due "now"), `take(50)`. Skip `isDemo`.
  4. For each site, in order `i`: `acquireScanLockHelper(ctx, site._id, "cron")`; if busy, count as skipped. Else patch `nextScanAt = now + effectiveIntervalMs` immediately (so a second cron tick cannot double-enqueue) and `scheduler.runAfter(i * SITE_STAGGER_MS, internal.scanActions.runSite, { siteId, runId })`.
  5. Call `recoverStaleRuns` logic (section 5.3) in the same mutation.
- `effectiveIntervalMs`: `site.scanIntervalHours` hours, doubled when `state === "slow"` (FR-BUDGET-4).
- Idempotent: running it twice back to back enqueues nothing the second time (locks held, `nextScanAt` advanced).
- Stagger arithmetic: 5 sites x 30 s = last site starts 2 minutes after the cron tick; each run holds its own 15-minute lock refreshed by heartbeats, so the delay never expires a lock.

**`scan.getRun`** (internalQuery): `{ runId }` → run or `null`.

**`scan.patchRun`** (internalMutation): `{ runId, patch: { batchId?, jobKind?, pagesTotal?, creditsEstimated?, ledgerId?, pollDeadline?, nextPollAt? } }` → `null`. Whitelisted fields only. Ignored when the run is not `running`.

**`scan.applyPageResult`** (internalMutation), one page per call so one bad page cannot roll back the others (NFR-7)
```ts
args: {
  runId: Id<"scanRuns">, pageId: Id<"pages">, mode: "scan" | "baseline",
  result:
    | { ok: true, changeStatus: "new"|"same"|"changed"|"removed", visibility?: "visible"|"hidden",
        previousScrapeAt?: string, statusCode?: number, finalUrl?: string, title?: string,
        contentHash: string, contentLength: number, excerpt: string, dedupeKey: string,
        diffText?: string, diffJson?: any }
    | { ok: false, statusCode?: number, error: string }
}
returns: { outcome: "baseline" | "same" | "changed" | "removed" | "hidden" | "suppressed" | "duplicate" | "suspect" | "error",
           changeId?: Id<"changes">, needsExtraction: boolean }
```
Decision table (evaluated top to bottom; every branch updates `scanRuns.counts` and `appliedCount` exactly once per `(runId, pageId)`, guarded by checking whether the page's `lastCheckedAt >= run.startedAt` for a replay):

| Condition | Page writes | Other writes | Outcome |
|---|---|---|---|
| Run is not `running` | none | none | return `outcome: "error"`, no-op |
| `ok: false` | `consecutiveErrors++`, `lastError`, `pageStatus: "error"` when it reaches 3. If `statusCode` is 404 or 410 and `consecutiveErrors` reaches 3, `pageStatus: "removed"` plus a `removed` change (below) | `counts.error++` | `error` |
| `mode: "baseline"` (any `changeStatus` except hard failure) | `pageStatus: "ok"`, hash, length, `lastCheckedAt`, `visibility`, `canonicalUrl` if `finalUrl` differs, `title` if empty | insert `snapshots` `kind: "baseline"` unless one exists | `baseline` (never a change, FR-BASE-2) |
| `changeStatus: "new"` (scan mode) | as baseline | `snapshots` `kind: "baseline"` if none exists; `counts.new++` | `baseline` |
| `changeStatus: "same"` | `lastCheckedAt`, `consecutiveErrors: 0`, `pageStatus: "ok"` | `counts.same++` | `same` |
| `changeStatus: "removed"` | `pageStatus: "removed"`, `lastCheckedAt` | insert `removed` change + `changeDiffs` (empty diff) + `snapshots` `kind: "scan"`; `counts.removed++` | `removed`, `needsExtraction: false` |
| `changed` and heuristic suspect (`contentLength < 0.3 x page.lastContentLength` and `statusCode` 200 [U heuristic, F4]) | `lastError: "suspect: short content"`, `lastCheckedAt`, hash NOT updated | none; `counts.error++` | `suspect` |
| `changed`, noise filter leaves fewer than `MIN_DIFF_CHARS` changed characters | `suppressedChanges++`, hash and length updated, `lastCheckedAt` | `counts.same++` | `suppressed` |
| `changed`, an existing change with the same `dedupeKey` was detected within 24 hours | `lastCheckedAt` | `counts.changed++` | `duplicate`, `changeId` = existing, `needsExtraction` = existing `extractionStatus === "pending"` |
| `changed` (normal) | hash, length, `lastChangedAt`, `lastCheckedAt`, `pageStatus: "ok"`, `consecutiveErrors: 0` | insert `changes` (provisional values, `extractionStatus: "pending"`), `changeDiffs`, `snapshots` `kind: "scan"`; `counts.changed++` | `changed`, `needsExtraction: true` |

Additional rules inside the mutation:
- `visibility === "hidden"` while the page was `visible` (or unset): patch `pages.visibility`, and insert a `low` change `Page is no longer linked from the site` (`extractionStatus: "skipped"`, `dedupeKey = sha256("hidden:" + pageId + ":" + runId)` supplied by the caller as `dedupeKey`-derived suffix). Outcome `hidden` unless the same result is also `changed`, in which case both rows are created (two rows, one `needsExtraction`). `visibility` back to `visible` patches the page silently.
- The noise filter (`lib/diffFilter.ts`) runs here on `diffText` and `diffJson` with `site.ignorePatterns` (it is pure, so it is allowed in the default runtime). Truncation at 20,000 characters and the 150,000-byte `diffJson` cap are applied here too.
- Provisional severity from `rules.classify(diffText)` (FR-EXTRACT-6) so the feed never shows an unrated row.
- Replays: calling this twice for the same `(runId, pageId)` after a crash is safe. The `same` branch is naturally idempotent. The `changed` branch hits the duplicate rule. The baseline branch checks for an existing baseline. Counter double-counting is prevented by the replay guard described above.
- Writes per call: at most 1 page patch, 1 run patch, up to 3 inserts. Well under limits.
- Auth: internal only. Returns `needsExtraction` so the caller schedules extraction (section 5.5).

**`scan.finishRun`** (internalMutation)
- Args: `{ runId, status: "done"|"partial"|"failed", creditsReported?: number, error?: string }`. Returns `null`.
- Steps: if the run is not `running`, return (idempotent). Patch `status`, `finishedAt`, `creditsReported`, `error`. Release the site lock (`activeRunId` match). Set `site.lastScanAt`, `lastScanStatus`, `lastError` (on failure). For `trigger` `cron` or `manual`, `nextScanAt` stays as already set. For a `baseline` trigger with `status` not failed, call the `markWatching` logic.
- Does not touch credits: `budget.record` is called by the action just before this mutation.

### 5.3 Stale run recovery (`recoverStaleRuns`, plain helper called from `enqueueDueSites` and `sweepStalled`)
- Query `scanRuns.by_status_started` with `status == "running"`, `startedAt < now - RUN_STALE_MS`, `take(20)`.
- For each run:
  - `batchId` present and `now < startedAt + RUN_DEADLINE_MS` → `scheduler.runAfter(0, internal.scanActions.pollBatch, { runId, attempt: 0 })`, and extend the site lock. Applying results is idempotent, so a half-applied run resumes safely. This is the fix for a gap in ARCHITECTURE F11: if the action dies after Firecrawl completed the batch, Firecrawl's stored snapshot has already advanced, so a fresh batch would report `same` and the change would be lost. Resuming the same batch (results live 24 hours [V]) recovers it.
  - otherwise → `finishRun(status: "failed", error: "stale run")` and refund an unsettled reservation via `budget.record(reportedCredits: 0)` when no batch ever started.

### 5.4 `scanActions.ts` (`"use node"`)

**`scanActions.runSite`** (internalAction, `withSentry`)
- Args: `{ siteId: Id<"sites">, runId: Id<"scanRuns"> }`. Returns `null`.
- Steps:
  1. `internal.sites.extendScanLock`. If false, return (superseded).
  2. `internal.sites.scanTargets`. Zero targets → `finishRun(done)`.
  3. `internal.budget.reserve({ op: "batchScrape", estimate: targets.length, siteId, runId })`. `{ ok: false }` → `sites` status `paused_budget` if the reason is `exhausted`, Sentry breadcrumb, `finishRun(failed, error: "BUDGET_EXCEEDED")`, return. Store `ledgerId` and `creditsEstimated` with `patchRun`.
  4. `internal.budget.claimSlot({ n: min(targets.length, 10) })` → sleep `retryAfterMs` if told (max 60 s) then retry once.
  5. `firecrawlClient.startBatchTracking(urls, { tag: site.changeTag })` (section 6) with `withBackoff` (section 11.1). Failure after retries → `budget.record(ledgerId, 0)` (refund), `finishRun(failed)`, set `sites.lastError`.
  6. `patchRun({ batchId, jobKind: "batch", pagesTotal, pollDeadline: now + RUN_DEADLINE_MS })`.
  7. `ctx.scheduler.runAfter(0, internal.scanActions.pollBatch, { runId, attempt: 0 })`.
- Idempotency: if a retry or a sweeper schedules `runSite` for a run that already has `batchId`, step 1 passes but a guard at the top (`run.batchId` set) jumps straight to step 7 instead of starting a second batch (which would double-charge).
- Cost: reservation equals the page count (1 credit per page, `git-diff` adds none [V]).

**`scanActions.pollBatch`** (internalAction, `withSentry`)
- Args: `{ runId, attempt: number }`. Returns `null`. Handles both `jobKind: "batch"` and `"crawl"` (the ARCHITECTURE name is kept).
- Steps:
  1. Load run; if not `running`, return.
  2. Heartbeat: `extendScanLock`. False → return.
  3. Loop until `POLL_WINDOW_MS` elapsed: `getBatchScrapeStatus(batchId)` (or crawl status). Statuses used: `scraping` (keep waiting), `completed`, `failed`, `cancelled` (map to failed). Between polls sleep `POLL_INTERVAL_MS`. A transient HTTP error counts as one poll failure; 3 consecutive failures end this invocation (reschedule below, not a run failure). A 404 means the job expired or never existed: `finishRun(failed, "batch lost")` (F11), and resume is not possible.
  4. If still not complete and `now < pollDeadline`: `scheduler.runAfter(POLL_RESCHEDULE_MS, internal.scanActions.pollBatch, { runId, attempt: attempt + 1 })` and return. If past the deadline: apply whatever pages have arrived, then finish as `partial`.
  5. On `completed`: collect all pages. When the response carries a `next` URL, follow it until exhausted (Firecrawl paginates large responses [V]; **[U]** whether SDK v4 auto-paginates through an option, to be confirmed on day 1). Each result has `markdown`, `metadata.{statusCode, sourceURL, url, title}` and `changeTracking` (fields [V]).
  6. For each result, in a `for` loop with try/catch around each page: match to a target page by normalized `metadata.sourceURL`; fall back to `metadata.url` (redirect case, store as `finalUrl`). Unmatched results are logged and skipped. Compute `contentHash = sha256(markdown)`, `excerpt = markdown.slice(0, 2000)`, `dedupeKey = sha256(pageId + ":" + contentHash)`. Missing result for a target → `{ ok: false, error: "missing from batch" }`. HTTP status >= 400 or empty markdown → `{ ok: false, statusCode, error }`. Call `applyPageResult`.
  7. Collect returned `changeId` where `needsExtraction`. After the loop: `budget.record(ledgerId, status.creditsUsed)` (the batch status reports `creditsUsed` [V]) and `finishRun(status)` where `status = counts.error > 0 or missing pages ? "partial" : "done"`.
  8. Schedule extraction: for `k`-th pending change, `scheduler.runAfter(k * EXTRACT_STAGGER_MS, internal.extractActions.extractChange, { changeId })`. For a `removed` outcome (and for `hidden`, no) schedule `findMigrationGuides` after the extraction queue, `runAfter(k * EXTRACT_STAGGER_MS)`, then `dispatchAlerts` runs after it (section 7.3).
- Idempotency: the whole function can run again for the same run (sweeper). Step 6 is replay safe (section 5.2). Step 7 `record` ignores an already settled ledger row. `finishRun` ignores a finished run. Step 8 only schedules changes still `pending`, and `extractChange` itself no-ops unless `extractionStatus === "pending"`.
- Memory: a 12-page batch with markdown of about 50 KB each is under 1 MB. No page body is kept after hashing.
- Time: one invocation is at most about 4.2 minutes of polling plus apply time, under the 10-minute ceiling [V].

### 5.5 `discoveryActions.ts` (`"use node"`)

**`discoveryActions.discoverSite`** (internalAction, `withSentry`)
- Args: `{ siteId }`. Returns `null`.
- Steps: load site (via `sites.get`-style internal query); if `status !== "discovering"` return (replay safe). `budget.reserve({ op: "map", estimate: 1 })`; refusal → `markDiscoveryFailed(BUDGET_EXCEEDED)`. `claimSlot` is not used (map has its own limit; **[U]** Firecrawl map rate limit on Free, check the rate-limits page). `firecrawlClient.mapSite(rootUrl, { search: "changelog release notes migration deprecation breaking changes", limit: 200, sitemap: "include" })` with backoff. Record `reportedCredits` 1.
- Processing: normalize every link; drop duplicates; keep links whose registrable domain equals `site.host` or is in the preset allowlist (FR-SITE-6); score with `lib/normalizeUrl.rank` per FR-RANK-1; keep the top 12 by score, ties broken by shorter path; call `sites.markDiscovered`.
- Edge cases: zero links or all scores at or below 0 → fall back to the root URL as the only candidate and set `discoveryNote: "No changelog pages found automatically. Add URLs manually."` (F17). Map links with different hosts only → same fallback. Redirect: if the map response root differs from `rootUrl`, the first scrape later stores `canonicalUrl` (F16).
- Failure: 3 backoff attempts, then `markDiscoveryFailed(error)`, site `status: "error"`, user can delete and re-add (or request rescan, which re-runs discovery when no page exists, see `sites.requestRescan`, section 14 item 10). Credit refund through `record(reportedCredits: 0)` when the call never reached Firecrawl (network error), none when a 5xx or timeout leaves it ambiguous.

**`discoveryActions.captureBaseline`** (internalAction, `withSentry`)
- Args: `{ siteId }`. Returns `null`.
- Targets: selected, unmuted pages with `pageStatus` `pending` (or `error`). None → `markWatching`, return.
- Lock: acquire through `internal.sites.acquireScanLock({ siteId, trigger: "baseline" })`; busy → reschedule itself in 60 s (once) and return. Heartbeat as in `runSite`.
- Reserve: `budget.reserve({ op, estimate: n })`, where `op` is `"scrape"` for 1 to 3 pages and `"crawl"` for more.
- 1 to 3 pages: sequential `firecrawlClient.scrapeWithTracking(url, { tag })`, each preceded by `claimSlot({ n: 1 })`, each with backoff, each result into `applyPageResult({ mode: "baseline" })`. `jobKind: "single"`.
- More than 3 pages: `firecrawlClient.crawlBaseline(rootUrl, { includePaths, limit: n, tag })` where `includePaths` are regex-escaped paths of the selected URLs. **[U]** exact option shape in SDK v4 (`scrapeOptions.formats` with the `changeTracking` object, `includePaths`, `limit`) and whether the crawl follows links to reach all selected pages. The crawl may miss selected pages that are not linked from the root within its depth. Fallback (decided here): after the crawl completes, any selected page with no result is scraped through `startBatchTracking` for the remainder (1 credit each, reserved up front as part of the estimate), so every selected page ends up baselined. Free crawl rate limit is 2 per minute [V per ARCHITECTURE]; only one crawl per site is started. `jobKind: "crawl"` with `pollBatch` polling `getCrawlStatus`.
- Every result is applied with `mode: "baseline"` (a `changed` result under an existing tag still records only a baseline: history for this URL and tag already existed in Firecrawl, but Driftwatch never saw it).
- Finish: `budget.record`, `finishRun`, `markWatching` (next scan after one full interval), or `markBaselineFailed` when no page was baselined.
- Demo: the demo site baseline uses tag `driftwatch-demo` and `maxAge: 0` **[U]** option name for bypassing Firecrawl's page cache (F24).

---

## 6. `firecrawlClient.ts` (plain module)

The only file importing `@mendable/firecrawl-js` (partner proof file, section 9.1 of the PRD). Everything below returns typed, narrowed objects and throws `FirecrawlError` with `kind`.

```ts
export type FcErrorKind = "rate_limited" | "payment_required" | "timeout" | "server" | "bad_request" | "not_found" | "network";
export class FirecrawlError extends Error { kind: FcErrorKind; status?: number; retryAfterMs?: number }

mapSite(rootUrl, opts): Promise<{ links: Array<{ url: string; title?: string; description?: string }> }>
scrapeWithTracking(url, { tag, maxAge? }): Promise<PageResult>
crawlBaseline(rootUrl, { includePaths, limit, tag }): Promise<{ id: string }>
getCrawl(id): Promise<{ status: "scraping"|"completed"|"failed"|"cancelled"; completed: number; total: number; creditsUsed?: number; pages: PageResult[]; next?: string }>
startBatchTracking(urls, { tag }): Promise<{ id: string }>
getBatch(id): Promise<same shape as getCrawl>
scrapeJson(url, { schema, prompt }): Promise<{ json: unknown; statusCode?: number }>
searchGuides(query, { limit, includeDomains? }): Promise<Array<{ url: string; title?: string; description?: string }>>

type PageResult =
  | { ok: true; url: string; finalUrl?: string; statusCode?: number; title?: string; markdown: string;
      changeTracking: { previousScrapeAt: string | null; changeStatus: ChangeStatus; visibility: "visible"|"hidden";
                        diff?: { text: string; json: unknown } } }
  | { ok: false; url: string; statusCode?: number; error: string }
```
- Implemented in `convex/firecrawlClient.ts` as `createFirecrawlClient({ sdk?, limiter?, sleep?, random? })` plus module-level functions with the names above. Additions: `cancelCrawl(id)`, `cancelBatch(id)`, `startBatchTracking` also returns `invalidUrls?`; `crawlBaseline` and `startBatchTracking` send `maxAge: 0` in their scrape options. `scrapeWithTracking` and `scrapeJson` default `maxAge` to 0.
- Input guards before any call (no credits spent): http(s) only, `.pdf` URLs refused (`bad_request`), crawl `limit` 1 to `MAX_PAGES_PER_SITE`, batch of 1 to `MAX_PAGES_PER_SITE` unique URLs, `scrapeJson` prompt at most 8,000 characters.
- Client-side rate limiter (`lib/rateLimiter.ts`, per isolate, sliding 60 s window): scrape 10, map 10, crawl 2, search 10, status 500. It complements `budget.claimSlot`, which counts per team across isolates.
- Status polling (`getCrawl`, `getBatch`, cancels) does not retry; every other call retries 5, 15, 45 s (`lib/retry.ts`).
- `convex/tsconfig.json` now lists `node` in `types` so `process.env` type-checks.
- Constructed once per isolate: `new Firecrawl({ apiKey: process.env.FIRECRAWL_API_KEY })` (the SDK also reads this env name by default [V]). **[U]** v4 export name and options; confirm after install.
- Runtime shape checks: each wrapper validates the fields it relies on (`changeStatus` in the four-value set, string markdown). A malformed page becomes `{ ok: false, error: "unexpected response shape" }` for that page only (F22).
- Error mapping: 429 → `rate_limited` (reads `Retry-After` when present), 402 → `payment_required` (maps to budget exhausted, F2), 408 or client abort at 60 s (scrape) or 120 s (crawl poll window) → `timeout` (NFR-5), 5xx → `server`, 4xx other → `bad_request`/`not_found`, fetch failures → `network`.
- No wrapper calls the removed structured-extraction endpoint. The only structured extraction is `scrapeJson` (`/v2/scrape` with a `json` format).
- Pinned SDK version in `package.json` (no caret).
- Request shapes: see ARCHITECTURE section 3.3. The `changeTracking` format object is `{ type: "changeTracking", modes: ["git-diff"], tag }` [V]. Modes `json` is never requested (5 credits on every scrape [V per ARCHITECTURE]).

---

## 7. Extraction and migration search

### 7.1 `extractActions.extractChange` (internalAction, `withSentry`)
- Args: `{ changeId }`. Returns `null`.
- Preconditions (all re-checked, replay safe): change exists; `extractionStatus === "pending"`; `extractionAttempts < 3`. Otherwise return. This implements FR-EXTRACT-2: extraction never runs for `new`, `same` or suppressed results because those never create a `pending` row.
- Steps:
  1. `internal.changes.getForExtraction({ changeId })` → `{ change, diffText, excerpt, site, page }`. Increment `extractionAttempts` in the same read mutation variant (`beginExtraction`: patch and return), so a crash cannot loop forever.
  2. `budget.reserve({ op: "jsonExtract", estimate: 5, siteId, ref: changeId })`. Refused → `markExtractionFailed({ reason: "budget" })` with rules classification kept; no retry until budget recovers (the sweeper skips changes when `state !== "ok"`). Returns.
  3. `claimSlot({ n: 1 })`, sleep if told.
  4. `firecrawlClient.scrapeJson(page.url, { schema: BREAKING_CHANGE_SCHEMA, prompt })`, with backoff and a 60 s timeout. Prompt (`buildPrompt`): fixed instruction text + the first 6,000 characters of `diffText` + a rule to quote only text that appears on the page. Total under 8,000 characters (FR-EXTRACT-3). No `changeTracking` format in this call, so the tracked snapshot is not advanced **[U]** confirm, see ARCHITECTURE section 5 item 3. `maxAge` is left at its default for this call **[U]** whether a cached page could serve stale content for the demo site; if so pass `maxAge: 0` for `isDemo` sites.
  5. Validate (`lib/extractSchema.ts`): response must be an object with string `summary` (trim to 300 chars) and an `items` array. For each item: strip unknown keys, check enums and required strings with the Convex validator `changeItem` (via `validateItem`, which wraps a manual check because validators are not callable at runtime outside functions), trim `title` to 160, require `evidenceQuote` to be a substring of `normalizeWs(diffText) + " " + normalizeWs(excerpt)` (case-sensitive after whitespace collapse). Failures increment `droppedItems`. Keep at most `MAX_ITEMS_PER_CHANGE`, highest severity first.
  6. `budget.record(ledgerId, 5)` (Firecrawl does not report credits on single scrape **[U]**; the estimate stands).
  7. `internal.changes.saveExtraction({ changeId, summary, items, droppedItems })`:
     - Derives `severity = max(items.severity)`; `kind` = kind of the highest-severity item (ties: `breaking` > `deprecation` > `behavior_change` > `new_api` > `docs_only`); `title` = top item's title; rebuilds `searchText`; sets `extractionStatus: "ok"`.
     - Zero valid items: `kind: "other"`, `severity` = `mergeSeverity(rules.classify(diffText), "low")`, `extractionStatus: "failed"` (FR-EXTRACT-6), summary from the model if any else a fixed sentence.
     - Then schedules the next step in the same transaction: if any item has kind `deprecation` or `breaking` and `affectedApi`, `runAfter(0, internal.extractActions.findMigrationGuides, { changeId })`; else `runAfter(0, internal.notify.dispatchAlerts, { changeId })`.
- Failure handling: transient `FirecrawlError` kinds (`rate_limited`, `timeout`, `server`, `network`) are retried in-action (5 s, 15 s, 45 s with jitter, section 11.1). When retries are exhausted: `markExtractionFailed({ changeId, reason })` keeps `extractionStatus: "pending"` if `extractionAttempts < 3` and sets `nextRetry` via the sweeper (it re-runs `extractChange` for rows pending longer than 30 minutes), else `failed` with rules severity. A failed extraction still calls `dispatchAlerts`, so a rules-classified `high` change can alert without a model summary (the alert body says "Auto-summary unavailable").
- Concurrency: two `extractChange` for one change cannot both pass step 1 because the attempt counter patch is in the same mutation as the status check; the second sees `extractionAttempts` incremented and `extractionStatus` unchanged, so `extractionClaimedAt` (set in the same mutation, TTL 5 minutes) is also checked. Both live in `changes.beginExtraction`.

### 7.2 `lib/extractSchema.ts`
- Exports `BREAKING_CHANGE_SCHEMA` (JSON Schema from PRD FR-EXTRACT-4, `additionalProperties: false` on every object), `validateExtraction(raw, sources): { summary, items, dropped }`, and `buildPrompt(diffText)`.
- Never trusts the model for `severity` alone: when `kind` is `docs_only`, the stored severity is forced to `low`.

### 7.3 `extractActions.findMigrationGuides` (internalAction, `withSentry`)
- Args: `{ changeId }`. Returns `null`.
- Preconditions: change visible, `migrationLinks.length === 0` (one search per change, FR-MIGRATE-2), item with `affectedApi` or `kind: "removed"`.
- Steps: `budget.reserve({ op: "search", estimate: 2 })`. The reserve also enforces `MAX_SEARCHES_PER_DAY = 6` using `settings.searchesToday` and `searchDay` and returns `{ ok: false, reason: "search_cap" }` when exceeded. Refused → skip search, go to alerts. Query: `"<site.name> <affectedApi> migration guide"` (for `removed`: `"<site.name> <page path> migration"`), `limit: 5`, `includeDomains: [site.host]` first. If that returns nothing, do NOT run a second search (cap), so the fallback is an empty list. Keep at most 3 results, `url` must be `http(s)`, strip control characters from `title` and `description`, truncate to 200 chars.
- Write: `changes.saveMigrationLinks({ changeId, links })` then (same mutation) `runAfter(0, internal.notify.dispatchAlerts, { changeId })`.
- Failure: any error → `saveMigrationLinks` with `[]` so alerts still go out. A search failure never blocks an alert. Credits: 2 per 10 results, rounded up [V per ARCHITECTURE]; with `limit: 5` the estimate is 2 **[U]** confirm the delta on the first call and adjust `record`.
- Idempotent: second call finds links present (or `searchesToday` incremented) and only re-schedules `dispatchAlerts`, which is itself idempotent.

### 7.4 `changes.ts` (internal)

| Function | Args | Returns | Notes |
|---|---|---|---|
| `getForExtraction` | `{ changeId }` | `{ change, diffText, excerpt, site, page } \| null` | Reads `changes`, `changeDiffs.by_change`, newest `snapshots` row for the excerpt, `sites`, `pages`. One round trip. |
| `beginExtraction` | `{ changeId }` | `{ proceed: boolean }` | Atomic check and claim described above. |
| `saveExtraction` | see 7.1 | `null` | Only writer of classification fields. No-op if `extractionStatus` is already `ok`. |
| `markExtractionFailed` | `{ changeId, reason: "budget"\|"upstream"\|"invalid", final: boolean }` | `null` | Final failure sets `failed` and rules severity, then schedules `dispatchAlerts`. |
| `saveMigrationLinks` | `{ changeId, links }` | `null` | Replaces links, rebuilds nothing else, schedules `dispatchAlerts`. |

---

## 8. Alerts (`notify.ts` internal and `notifyActions.sendAlert`)

### 8.1 Eligibility and creation

**`notify.dispatchAlerts`** (internalMutation): `{ changeId }` → `{ created: number, skipped: number }`.
1. Load change. Alert only when `severity === "high"` (FR-ALERT-1) and `origin` is `scan` or `demo` (seeded rows never alert).
2. Candidate channels: all `alertChannels` rows (take 200) with `enabled`. For each owner, load their `stacks` row. A channel is eligible when `relevant(change, stack)` (section 4.5) is true, OR `site.alertAll` is true, OR the site is owned by that channel's owner (the creator always hears about their own site). Otherwise no row is created.
3. For each eligible channel, `ensureAlert(ctx, changeId, channel)`:
   - Existing `by_change_channel` row → leave it alone (never reset a `sent` row).
   - `connection !== "active"` → insert `skipped / not_connected`.
   - Rolled-over `quotaDay`; `alertsToday >= MAX_ALERTS_PER_DAY` → insert `skipped / rate_limited` (F14). Else increment `alertsToday` and insert `pending` with `attempts: 0`, `nextAttemptAt: now`.
   - Schedule `internal.notifyActions.sendAlert({ alertId })` for each `pending` row.
4. Idempotent: a repeated call finds existing rows and schedules nothing new, except that a still-`pending` row with no scheduled attempt is picked up by the sweeper.

**`notify.createAlertIfNeeded`** (internalMutation): `{ changeId, channelId }` → `{ alertId, created: boolean }`. Same helper, single channel. Used by the demo path and tests.

### 8.2 `notifyActions.sendAlert` (internalAction, `withSentry`)
- Args: `{ alertId }`. Returns `null`.
- Steps:
  1. `internal.notify.beginAlertAttempt({ alertId })` (one mutation): returns `{ proceed: false }` when status is not `pending`, the channel is disabled (also writes `skipped / channel_disabled`), or `claimedAt` is set and younger than 2 minutes (another attempt is running). Otherwise sets `claimedAt = now`, `lastAttemptAt = now`, `attempts += 1`, and returns the context `{ attempt, change, items, diffPreview, migrationLinks, channel: { type, target, composioUserId, connectedAccountId }, changeUrl }`.
  2. Build content (`lib/alertBody.ts`): GitHub title `[Driftwatch] <siteName>: <top item title>` (max 120 chars); body per FR-ALERT-4 (severity, page URL, detected time, summary, first 40 lines of diff in a fenced block, evidence quote, suggested fix, migration links, footer with change URL and `dedupeKey` marker `<!-- driftwatch:<changeId> -->`). Sanitization (ARCHITECTURE section 8): strip control characters (keep `\n` and `\t`), cap body at 6,000 chars, fence longer than the longest backtick run in content, no HTML pass-through of scraped text outside the fence. Slack text uses a short variant (title, severity, page URL, summary, link) under 2,000 chars.
  3. Execute through `@composio/core` with a 15 s `AbortSignal`: GitHub create-issue tool with `{ owner, repo, title, body, labels: ["driftwatch", "breaking-change"] }`, Slack send-message tool with `{ channel, markdown_text }` (API 5.6; `text` is not the parameter name [V]), slugs `GITHUB_CREATE_AN_ISSUE` and `SLACK_SEND_MESSAGE`; re-check slugs and parameter names on Day 0 (API 8). Direct execution requires a toolkit version: calling execute without one raises `ToolVersionRequiredError`, `"latest"` alone is rejected, and the two options are a pinned dated `version` (recommended because this code parses the output) or `dangerouslySkipVersionCheck: true` [V]. Decision: pin a dated version per toolkit in env (`COMPOSIO_GITHUB_TOOL_VERSION`, `COMPOSIO_SLACK_TOOL_VERSION`), read from the Composio toolkit pages on day 3. Pass `connectedAccountId` and `userId` explicitly [V: user id is checked on projects with 2FA enabled]. **[U]** whether `tools.execute` takes `userId` and `connectedAccountId` at the top level or inside an options object in `@composio/core` v0.35.0.
  4. Result handling (`successful` flag **[U]** exact field name):
     - Success: parse issue URL (`data.html_url` or equivalent **[U]**) → `notify.markAlert({ alertId, status: "sent", externalUrl, sentAt })`, clear `claimedAt`.
     - Label failure (GitHub 422 on labels, F13): retry the same call once without `labels` inside the same attempt, then continue as above.
     - Auth or permission errors (401, 403, "Not Found" on repo, "account not connected", revoked token): `markAlert({ status: "failed", error })` (terminal, no retry) and `setConnection(error, lastError)`. This yields the "Reconnect" banner (F12).
     - Transient (timeout, 429, 5xx, network): if `attempt < MAX_ALERT_ATTEMPTS`, `markAlert({ status: "pending", nextAttemptAt: now + delay(attempt) })` with `delay = [1 min, 5 min][attempt - 1]`, and `scheduler.runAfter(delay, internal.notifyActions.sendAlert, { alertId })`. At the third failure: `failed`.
- Duplicate protection (F15): the Composio call and `markAlert` are not atomic. If the action dies between them, the row stays `pending` with a `claimedAt` older than 2 minutes, and the sweeper reschedules it. The retry sends a second issue. Mitigation, in order of preference: (1) before sending on any attempt greater than 1 search the repo for an open issue containing the body marker through a Composio GitHub search tool **[U]** slug; (2) otherwise accept a rare duplicate and mention it in the UI via `attempts > 1`. Decision for MVP: ship (2), implement (1) only if time remains on day 3.
- `notify.markAlert` (internalMutation): `{ alertId, status, attempts?, nextAttemptAt?, externalUrl?, error?, sentAt?, skipReason? }` → `null`. No-op when current status is `sent` (a `sent` row never regresses) or `skipped`. Clears `claimedAt`. Truncates `error` to 300 chars and removes anything that looks like a token (`/(ghp_|xox[abp]-|Bearer\s+)\S+/` replaced by `[redacted]`).

### 8.3 `notify.sweepStalled` (internalMutation, cron target every 15 minutes)
Returns `{ extractions: number, alerts: number, runs: number }`.
1. Alerts: `alerts.by_status_next` with `status == "pending"`, `nextAttemptAt <= now - 1 min`, `take(20)`. For each, if `claimedAt` is absent or older than 2 minutes, `scheduler.runAfter(i * 2 s, sendAlert, { alertId })`. A row stuck at `attempts >= 3` is set to `failed`.
2. Extractions: `changes.by_extraction` with `extractionStatus == "pending"`, `detectedAt < now - 30 min`, `take(20)`. Skip when `budgetState !== "ok"` or `extractionAttempts >= 3`; for attempts at 3 mark `failed` with rules severity and schedule `dispatchAlerts`. Else `runAfter(i * EXTRACT_STAGGER_MS, extractChange)`.
3. Runs: `recoverStaleRuns` (section 5.3).
4. Clears `claimedAt` older than 10 minutes on any scan (defensive).
Every branch is idempotent. At most 60 scheduled calls per tick.

---

## 9. Budget (`budget.ts`)

### 9.1 `budget.reserve` (internalMutation)
- Args: `{ op, estimate: number, priority: "essential" | "standard" | "optional", siteId?, runId?, ref? }`. Returns `{ ok: true, ledgerId } | { ok: false, reason: "paused" | "exhausted" | "search_cap" | "daily_cap" | "extract_cap", retryAfterMs? }`. Priority classes and the daily check are specified in CREDIT_BUDGET 6.3 and 6.4 (without the `operator` class, which is stretch).
- Steps: `getOrCreateSettings`; day rollover for `searchesToday`; `paused` → refuse. Guard (FR-BUDGET-2): `creditsUsed + estimate + creditReserve <= creditCap`, else `exhausted`. Daily check: `creditsToday + estimate <= floor(dailyCap * PRIORITY_SHARE[priority])` where `dailyCap = settings.dailyCapOverride ?? DAILY_CREDIT_CAP`, else `daily_cap`. For `op === "search"` also `searchesToday < MAX_SEARCHES_PER_DAY`, else `search_cap`; for `op === "jsonExtract"` `extractsToday < MAX_EXTRACTS_PER_DAY`, else `extract_cap`. On success insert `creditLedger { state: "reserved", credits: estimate }`, increment `creditsUsed` and `creditsToday` by `estimate`, increment `searchesToday` or `extractsToday` for those ops. When `settings.dayKey !== utcDay(now)` the day counters reset first, inside this same mutation.
- Atomic: check and increment are in one transaction, so two concurrent reserves cannot both squeeze through the last credits [V mutations are serializable].
- Estimates (FR-BUDGET-3): map 1; scrape 1 per page; batchScrape 1 per page; crawl 1 per page up to `limit`; jsonExtract 5; search 2.

### 9.2 `budget.record` (internalMutation)
- Args: `{ ledgerId, reportedCredits?: number }`. Returns `null`. Settles a reservation: `reportedCredits` replaces the estimate in `creditsUsed` (`delta = reported - credits`). Omitted value keeps the estimate. `reportedCredits: 0` is a refund. Already `settled` rows are ignored (idempotent). `scanRuns.settled` is patched when the ledger row belongs to a run.

### 9.3 `budget.claimSlot` (internalMutation) — rate limit
- Args: `{ n: number }` (1 to 10). Returns `{ ok: true } | { ok: false, retryAfterMs: number }`.
- Fixed 60-second window in `settings` (`scrapeWindowStart`, `scrapeWindowCount`). If `now - scrapeWindowStart >= 60_000` reset the window. If `count + n <= SCRAPES_PER_MINUTE` take `n` and return ok, else return `retryAfterMs = windowStart + 60_000 - now`. Callers sleep that long (capped at 60 s) and call once more; a second refusal is treated as `rate_limited` and goes into the normal backoff.
- Best effort: batch pages drain over a minute after the claim, so concurrent single scrapes can still produce a Firecrawl 429. That is what the backoff in section 11.1 is for. The limit value is **[V]** per ARCHITECTURE section 3.3 and 6.1 (Free: 10 scrapes per minute); re-read the rate-limits page on day 1.

### 9.4 Public `budget.status` (query)
- Args: `{}`. Returns `{ cap, reserve, used, spendable, state: "ok"|"slow"|"manual_only"|"exhausted"|"paused", softTarget: 600, overSoftTarget: boolean, searchesToday, searchCap: 6, dailyCap, creditsToday, dayKey, dailyRemaining, extractsToday, lastRollupAt? }`. No ownerKey required (it exposes no private data). Reactive; drives the settings meter and the banner.

### 9.5 `budget.rollup` (internalMutation, daily cron)
- Recomputes `creditsUsed = sum(reportedCredits ?? credits)` over `creditLedger.by_at` in pages of 500 (the ledger is bounded by the cap, so one or two pages), writes it if different and logs the drift. Settles `reserved` rows older than 2 hours at their estimate. Resets `searchesToday`, `creditsToday` and `extractsToday` and sets `dayKey` when the UTC day changed. Reactivates `paused_budget` sites when `state` is `ok` or `slow` again, resetting their `nextScanAt` to `now + 1 min`. Sets `lastRollupAt`.
- If the ledger exceeds 500 rows it reschedules itself with a cursor argument `{ cursor?: string, runningSum?: number }`.

### 9.6 `budget.init` (internalMutation): inserts the settings row if absent, returns `{ created }`.

### 9.7 State function (`budgetState`, plain helper)
See section 11.2 for the arithmetic and the one deliberate interpretation of PRD FR-BUDGET-4.

---

## 10. HTTP route, seed and cron

### 10.1 `convex/http.ts`
- `GET /demo/changelog`: reads `demoPages.by_slug("changelog")` through `ctx.runQuery(internal.seed.getDemoPage)`; returns `200` with `Content-Type: text/html; charset=utf-8`, `Cache-Control: no-store`, `X-Robots-Tag: noindex`. No row → `404` with a plain text body. Only `GET` is routed (other methods get Convex's default 405/404 for an unrouted method). The page contains no user input.
- Response limit is 100 MiB [V], the page is under 60 KB.
- The Firecrawl fetch comes from Firecrawl's network, so this URL must be the deployed `.convex.site` URL (`DEMO_BASE_URL`), **[U]** exact URL form.

### 10.2 `seed.ts` (public, guarded)
- Guard: `process.env.DEMO_ENABLED === "true"` else `DEMO_DISABLED`. Both functions call `requireOwner`.
- **`seed.loadDemo`** (mutation): `{ ownerKey }` → `{ created: boolean, sites: number, changes: number }`. Idempotent: if any site with `presetId` starting `seed-` exists, return `created: false`. Inserts 4 sites (`isDemo: true`, `ownerKey: "system"`, `status: "watching"`, `nextScanAt` one year ahead so they cannot be due), about 30 pages (`pageStatus: "ok"`, hashes absent), 12 to 20 `changes` (`origin: "seed"`, `extractionStatus: "ok"`, realistic `items` with real-looking evidence quotes, `changeDiffs` rows, spread over the previous 30 days), and the `preset:demo` site pointing at `DEMO_BASE_URL + "/demo/changelog"` (`isDemo: true`, `changeTag: "driftwatch-demo"`) plus its `demoPages` row at `version: 1`. At most 100 documents written. The seeded content must be labelled in the UI as demo data (FR-DEMO-1) and must not be represented as real upstream changes: the rows describe invented, clearly generic examples, not quotes attributed to a real vendor page. A later real scan of such a seeded real-URL site returns `new` (nothing stored under the tag), so it baselines silently.
- **`seed.simulateBreakingChange`** (mutation): `{ ownerKey, scenario: "deprecation"|"removal"|"rename"|"new_api"|"noise" }` → `{ version: number, url: string }`. Renders the next page from fixed templates in `lib/demoTemplates.ts` (the `noise` scenario only changes a date line, to demonstrate suppression), patches `demoPages.version`, `updatedAt`. No separate rate limit: a simulated edit costs no credits until someone rescans, and rescans are limited by the demo site's quota (20 per owner per day). After this call the user presses "Rescan" on the demo site, which runs the normal path end to end.
- **`seed.getDemoPage`** (internalQuery): `{ slug }` → `{ html } | null`.

### 10.3 `crons.ts`
```ts
const crons = cronJobs();
crons.interval("scan watched sites", { hours: 12 }, internal.scan.enqueueDueSites, {});
crons.daily("budget rollup", { hourUTC: 6, minuteUTC: 17 }, internal.budget.rollup, {});
crons.daily("prune old rows", { hourUTC: 7, minuteUTC: 43 }, internal.maintenance.prune, {});
crons.interval("sweep stalled work", { minutes: 15 }, internal.notify.sweepStalled, {});
export default crons;
```
| Job | Target | Kind | Schedule | Purpose |
|---|---|---|---|---|
| `scan watched sites` | `scan.enqueueDueSites` | mutation | every 12 h | Section 5.2. |
| `budget rollup` | `budget.rollup` | mutation | daily 06:17 UTC | Section 9.5. |
| `prune old rows` | `maintenance.prune` | mutation | daily 07:43 UTC | DATA_MODEL section 6. |
| `sweep stalled work` | `notify.sweepStalled` | mutation | every 15 min | Section 8.3. |

Facts [V]: cron functions must be mutations or actions; times in cron syntax are UTC; `crons.daily`/`interval` exist alongside `crons.cron`; avoid the top of the hour and let load spread (the minutes here are off-peak); a run can be skipped when the previous run of the same job is still executing, and the skip is logged. All targets are fast (well under a minute) so skipping is unlikely, and every target is idempotent so a missed run only delays work. **[U]** the exact first-run timing of `crons.interval` after a deploy: the page says the first run happens right after the schedule is pushed or after one interval; the design does not depend on which, because `enqueueDueSites` is driven by `nextScanAt`, not by when the cron fires.

Cost of the 15-minute sweeper: 96 mutations per day, about 2,900 per month against the 1,000,000 call limit [V]. Total cron calls are about 3,500 per month.

### 10.4 `maintenance.prune` (internalMutation)
Applies the retention table in DATA_MODEL section 6, at most 500 documents per table per run, `scheduler.runAfter(0, internal.maintenance.prune, {})` again while work remains. Never touches `running` runs. Returns `{ deleted: Record<string, number>, more: boolean }`.

---

## 11. Retries, rate limits, budget guard (summary)

### 11.1 Retry policy (`lib/retry.ts`)
```ts
withBackoff<T>(fn: (attempt: number) => Promise<T>, opts: {
  delaysMs: number[]; jitter: number; retryOn: (e: unknown) => boolean; label: string }): Promise<T>
```
| Call | Delays | Retried on | Not retried on |
|---|---|---|---|
| Firecrawl scrape, batch start, crawl start, map, search, json scrape | 5 s, 15 s, 45 s (ARCHITECTURE F1), jitter ±20%, honour `Retry-After` when it is longer | `rate_limited`, `timeout`, `server`, `network` | `payment_required` (F2, budget state set instead), `bad_request`, `not_found` |
| Firecrawl status polling | no backoff, polls every 10 s, 3 consecutive failures end the invocation | transient errors | 404 (batch lost, F11) |
| Composio send | scheduler based: attempt 1 now, retry after 1 min, retry after 5 min, then `failed` | timeout, 429, 5xx, network | auth, permission, validation errors |
| Composio connect | none (user retries) | none | all |
| Extraction | in-action 5, 15 s; then up to 2 more invocations through the sweeper after 30 min | as Firecrawl | schema invalid (counts as `failed`, no retry) |
| Scan run | none automatic. Next cron or sweeper resumes (section 5.3) | n/a | n/a |

In-action sleeping is bounded: the total backoff for one call is at most 65 s plus jitter, well inside the 10-minute ceiling [V]. Delays longer than about 1 minute use the scheduler instead of sleeping, so a retry does not hold an action open. Convex never retries actions on its own [V]; it does retry internal infrastructure errors for mutations.

### 11.2 Budget guard arithmetic
```
spendable = creditCap - creditsUsed - creditReserve        // 1000 - used - 150
state:
  paused                         if settings.paused
  exhausted                      if spendable < 1
  manual_only                    if spendable < 150          (used > 700)
  slow                           if spendable < 300          (used > 550)
  ok                             otherwise
```
- `reserve` refuses when `creditsUsed + estimate + creditReserve > creditCap`, so the hard stop is 850 used (NFR-1).
- PRD FR-BUDGET-4 says "remaining credits below 300 doubles the cadence, below 150 manual only". Read literally with `remaining = cap - used`, "below 150" equals the hard stop (used above 850) and the manual-only band would be empty. This spec reads "remaining" as spendable credits (`cap - used - reserve`), which makes both bands real. Called out in section 14.
- `slow`: `effectiveIntervalMs` doubles for non-demo sites. `manual_only`: `enqueueDueSites` enqueues nothing; `requestRescan`, extraction and baseline still pass through `reserve`. `exhausted`: new discovery and rescans are refused (`BUDGET_EXCEEDED`), sites are flipped to `paused_budget`, extraction is skipped with rules severity, alerts for already-created changes still send (they cost no credits).
- Order of defence for a Firecrawl call: owner quota (mutation) → `budgetAllows` precheck (mutation) → `budget.reserve` (action, atomic) → `claimSlot` → request with backoff → `record`.

### 11.3 Credit costs referenced [V on 2026-12-15 via change tracking and batch scrape pages; the rest per ARCHITECTURE section 3.3]
`git-diff` tracking has no extra credit cost, `json` tracking mode costs extra per page, batch status returns `creditsUsed`, snapshots persist and do not expire, tags separate histories, results of a batch are available for 24 hours.

---

## 12. Idempotency matrix

| Function | Replay hazard | Guard |
|---|---|---|
| `sites.add` | double submit | lookup by `by_root` before quota and insert |
| `sites.selectPages` | repeat call | selection derived from args, baseline action no-ops when nothing is `pending` |
| `sites.requestRescan` | double click | cooldown, lock |
| `scan.enqueueDueSites` | cron tick twice | lock, `nextScanAt` advanced in the same mutation |
| `runSite` | scheduled twice | `extendScanLock` returns false for a stale run, `run.batchId` guard prevents a second batch |
| `pollBatch` | resumed after crash | run status, `applyPageResult` replay rules, settled ledger, `finishRun` no-op |
| `applyPageResult` | same page twice | decision table, `dedupeKey` window, baseline existence check, counter replay guard |
| `extractChange` | scheduled twice | `extractionStatus === "pending"`, `beginExtraction` claim, attempt counter |
| `saveExtraction` | duplicate write | no-op if already `ok` |
| `findMigrationGuides` | rerun | links present or search cap |
| `dispatchAlerts` | rerun | `by_change_channel` read before insert |
| `sendAlert` | rerun | `beginAlertAttempt` status and `claimedAt` check, `markAlert` never regresses `sent` |
| `budget.reserve` | rerun after a crash | each call makes a new reservation: callers store `ledgerId` in the run (`patchRun`) before spending, and the rollup settles orphaned reservations |
| `budget.record` | rerun | settled rows ignored |
| `seed.loadDemo` | repeat | existing `seed-` sites short circuit |
| `maintenance.prune` | rerun | deletions are naturally idempotent |
| `owners.ensure`, `changes.acknowledge`, `stacks.upsert` | repeat | read-before-write, last-write-wins |

Known non-idempotent corner: a crash between the Composio call and `markAlert` (section 8.2).

---

## 13. Edge cases and known limits

1. A suspect (truncated) scrape still advances Firecrawl's stored snapshot, so the next scan may report a `changed` that is really the page being restored. The suspect rule does not create a change but cannot undo the provider-side snapshot. Mitigation: when a page is `suspect`, the next scan's `changed` result compares `contentHash` with `pages.lastContentHash` (which was NOT updated for the suspect result); if equal, treat it as `same`.
2. Pages that redirect to a different host: `finalUrl` is stored as `canonicalUrl`, matching of later batch results uses `metadata.sourceURL` first (the URL we submitted), so a redirect does not orphan the page.
3. Two scans overlapping on different sites share the 10 scrapes per minute limit; stagger plus `claimSlot` plus backoff handle it. A cron tick with 5 sites of 8 pages is 40 scrapes and takes at least 4 minutes of Firecrawl time.
4. Relevance keywords are matched against `searchText` and `diffPreview` (about 1,000 diff characters), not the whole diff. A keyword that appears later in a long diff is missed. Raising the cap costs search storage.
5. `changes.search` ranks by relevance and over-fetches 100 before the visibility filter. If more than 75 hits belong to other owners' private sites the caller sees fewer than 25. Acceptable at demo scale.
6. Anonymous keys: anyone with a key can read that owner's channels (targets only, never tokens) and burn that owner's quota. Alerts are always sent to the owner's own connected accounts, so a stolen key cannot redirect them elsewhere without completing OAuth.
7. Clock: all time comparisons use server `Date.now()` inside Convex functions. UTC day rollover for quotas is computed with `utcDay`. Cron schedules are UTC [V].
8. A site whose pages all become `removed` stays `watching` with zero targets; `runSite` finishes with `done` and `pagesTotal: 0` and costs nothing.
9. Timezone and clock skew between Firecrawl's `previousScrapeAt` and our `scannedAt` are not compared; the former is stored as an opaque string.
10. If `CHANGE_TAG` is unset the code refuses to scan (`INVALID_ARGUMENT` at startup of any Firecrawl call) rather than writing to the default untagged history.
11. `diffJson` from a page with more than about 3,000 changed lines exceeds the 150,000-byte cap and is dropped. The UI falls back to `diffText`, which is truncated at 20,000 characters.
12. A change detected while the owner has no channel yet creates no alert row. Connecting a channel later does not backfill alerts (stated in the UI).

---

## 14. Decisions that differ from or refine ARCHITECTURE.md and PRD.md

| # | Topic | This spec | Source text |
|---|---|---|---|
| 1 | Lock acquisition | Taken in the scheduling mutation (`enqueueDueSites`, `requestRescan`) together with the run row, passed to `runSite` as `runId` | ARCHITECTURE sequence 3.2 shows `runSite` calling `acquireScanLock`. PRD FR-SCAN-6 already says "set in a mutation before the action starts", so this follows the PRD. |
| 2 | `discoverSite` visibility | `internalAction`, not a public action | ARCHITECTURE section 2.2 lists it as "action". A public action would let any client spend credits without the quota mutation. |
| 3 | Polling | `runSite` starts the job and schedules `pollBatch`; `pollBatch` polls inline for 4 minutes at 10 s, then reschedules at 60 s up to a 30-minute deadline | ARCHITECTURE F8 says "up to 5 min". 4 minutes leaves room for the apply phase inside 10 minutes [V]. |
| 4 | Lost batch recovery | Stale runs with a `batchId` are resumed, not abandoned | ARCHITECTURE F11 says the Firecrawl snapshot is unchanged so nothing is lost. That is only true if the batch never ran. If it completed and results were not applied, a new batch would return `same`. |
| 5 | Extraction trigger wording | Rows created from `changeStatus: "changed"` | PRD FR-EXTRACT-1 says `kind: "modified"`, which is not a defined kind. |
| 6 | `record` semantics | `reserve` appends the ledger row, `record` settles it | ARCHITECTURE section 2.2 says `record` "appends ledger row". |
| 7 | Adaptive cadence thresholds | Applied to spendable credits (`cap - used - reserve`) | PRD FR-BUDGET-4 read literally leaves the manual-only band empty (section 11.2). |
| 8 | Alert attempts | 3 attempts total, delays 1 and 5 minutes | PRD FR-ALERT-6 lists three backoffs "1 min, 5 min, 30 min" with "up to 3 attempts". Three delays would imply four sends, so the 30-minute delay is unused. |
| 9 | Preset path | Presets skip `map` and go straight to baseline with their seed URLs | ARCHITECTURE credit table counts one map per site, so it is a safe upper bound. |
| 10 | Discovery retry | `sites.requestRescan` on an `error` site with no pages re-runs `discoverSite` (and re-reserves one credit) | Not specified before. |
| 11 | Extra functions | `owners.ensure`, `sites.listPages`, `sites.recentRuns`, `changes.unreadCount`, `budget.claimSlot`, `budget.init`, `notify.dispatchAlerts`, `notify.sweepStalled`, `maintenance.prune`, `scan.patchRun`, `scan.getRun`, `seed.getDemoPage`, `changes.beginExtraction`, extra crons (`budget rollup`, `prune old rows`, `sweep stalled work`) | Needed by the UI flows and the recovery design. ARCHITECTURE listed `budget.rollup` and a daily cron already. |
| 12 | Table changes | See DATA_MODEL section 2 (A-1 to A-8) | n/a |
| 13 | Pipeline slice as built | `notify.sweepStalled` is the cron target (runs, extractions and alerts). `scan.sweepStalled` stays as the runs and extractions part and shares `sweepStalledWork`. Extra helpers: `sites.getInternal`, `sites.baselineTargets`, `sites.markPausedBudget`, `changes.getForMigration`, `budget.settleLedger`, `lib/budgetCheck.ts`, `lib/pageResult.ts`, `lib/actionHelpers.ts`. `saveExtraction` schedules `findMigrationGuides` when an item qualifies and `notify.dispatchAlerts` otherwise (also when the extraction ends `failed`, because the rules severity can still be high). Rollup and prune crons are not built yet. A removed change inserts its own scan snapshot in `insertRemovedChange`. `findMigrationGuides` skips changes that already have links. | Keeps each module testable before `notify` and `maintenance` land. |
| 14 | Alerts as built | (a) `withSentry` treats every `ConvexError` whose `code` is not `UPSTREAM_FAILED` as expected (breadcrumb, no event), not only the three codes in 1.4, so `NOT_FOUND`, `FORBIDDEN` and `STATE_CONFLICT` from `startConnect` do not create noise. When an error carries a `cause`, the cause is what is reported (`startConnect` and `refreshConnection` attach the Composio error that way, so the client message stays generic). (b) `notify.beginAlertAttempt` returns `channelId` in addition to the `AlertContext`, so `sendAlert` can call `setConnection` without another read. (c) `markAlert` also refuses to move a `failed` row back to `pending`. (d) `beginAlertAttempt` writes `skipped / channel_disabled` for disabled channels. A channel whose connection is not `active` is skipped at dispatch time (`not_connected`), not at send time. (e) `notify.sweepStalled` does not yet mark extractions that reached 3 attempts as `failed`; it skips them, as `scan.sweepStalled` did. (f) A Slack `not_in_channel`, `channel_not_found` or `channel_is_archived` result marks the alert `failed` and stores the invite hint in `lastError` while the connection stays `active`. (g) `@sentry/node` 11 has no `sendDefaultPii`; the server and browser use `dataCollection` (API 6.1, 6.2). | Matches the code and the verified SDK types. |

---

## 15. Verification status

Verified on 2026-12-15 against official pages: Convex limits (document size, nesting, transaction limits, scheduled function limits, concurrency on the Free S16 tier, search limits), text search (single search field, filter fields, equality filters, 1,024 scanned result cap, prefix matching on the last term), scheduled functions (mutations exactly once, actions at most once, 1,000 scheduled per function, cancel states), cron jobs (mutation or action target, UTC, off-peak minutes, skipping when the previous run is still going), actions (`"use node"` only for actions, 10-minute Node limit, `runQuery`/`runMutation` semantics), Firecrawl change tracking (`changeStatus` values, `previousScrapeAt`, `visibility`, `git-diff` result shape including `diff.json.files[].chunks[].changes[]`, tags, persistent snapshots, `modes` and `tag` options), Firecrawl batch scrape (`startBatchScrape`, `getBatchScrapeStatus`, `creditsUsed`, `next` pagination URL, 24-hour result availability, `maxConcurrency`), Composio direct execution (a toolkit version is required, pin a dated version or use the opt-in flag, `AbortSignal` support and `ComposioRequestCancelledError`).

Unverified and flagged inline with **[U]**: Firecrawl SDK v4 option names for crawl and `maxAge`; SDK auto-pagination; map rate limit; credit reporting for single scrapes and search; Composio call path for connect links, account listing, `execute` argument placement, tool slugs and parameter names, Slack permalink in results; Sentry flush in Convex Node actions; production error message redaction; first-run timing of `crons.interval`; hosted URL form for the demo route.

## 16. Test plan (function level)

| Area | Tests (Vitest with `convex-test`, **[U]** package and API check on day 1) |
|---|---|
| `applyPageResult` | one test per row of the decision table; replay of each; duplicate inside and outside the 24-hour window; run not `running`; page counters |
| Lock and runs | busy lock, expired lock, `extendScanLock` after supersede, stale run recovery with and without `batchId` |
| Budget | thresholds at used = 549, 550, 700, 849, 850; concurrent reserves; record with refund; rollup drift correction; search cap of 6; `claimSlot` window reset |
| Alerts | eligibility matrix (relevant, `alertAll`, owner of site, disabled, not connected), rate limit at 10, retry delays, `sent` never regresses, token redaction |
| Extraction | substring validation drops invented quotes, `docs_only` forced to `low`, zero valid items falls back to rules, severity merge, `saveExtraction` no-op replay |
| Queries | visibility filter, `stackOnly` with keywords and short pages, search with filters, empty and one-character queries, `changes.get` without `changeDiffs` |
| Mutations | quotas and cooldown, `PAGE_LIMIT`, `INVALID_URL` table (private IP, `localhost`, `file:`, IP literal, credentials in URL), `stacks.upsert` limits |
| Pure libs | `normalizeUrl`, `diffFilter` (ignore patterns, minimum size, hunk truncation), `rules.classify`, `relevance`, `alertBody` fence escaping |
| Contract smoke (manual, about 10 credits) | as ARCHITECTURE section 9, plus one batch of 2 URLs to record the real `getBatchScrapeStatus` shape and `creditsUsed` |
