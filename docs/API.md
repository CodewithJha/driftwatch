# Driftwatch: API Reference

Status: draft v1 · Companion to [PRD.md](./PRD.md), [ARCHITECTURE.md](./ARCHITECTURE.md), [DATA_MODEL.md](./DATA_MODEL.md) and [BACKEND.md](./BACKEND.md). Table, function and field names are identical to those files. Where verification against current official documentation contradicts or sharpens an earlier statement, the difference is listed in section 1.3 and this file wins until the other files are updated.

Legend: **[V]** verified on 2026-12-15 against the official page named in section 9. **[U]** unverified: the official docs do not state it, or it needs a live call to confirm. Every **[U]** has an owner action in section 8 ("Day-1 contract checks").

Scope: (A) every Convex function with request and response shapes, (B) every external call: Firecrawl, Composio, Sentry. Nothing in this file calls the removed Firecrawl `/extract` endpoint. It is removed for free plans on 2026-12-10 and permanently on 2026-12-17 at 15:00 UTC [V]. The only structured extraction is the `json` format on `/v2/scrape`.

---

## 1. Overview

### 1.1 Call map

| Caller | Callee | Purpose | Credits / quota |
|---|---|---|---|
| Browser (`src/`) | Convex public queries, mutations, actions (part A) | All UI data and commands | Convex function calls |
| `discoveryActions.discoverSite` | Firecrawl `map` | Candidate pages | 1 credit |
| `discoveryActions.captureBaseline` | Firecrawl `scrape` (1 to 3 pages) or `startCrawl` + `getCrawlStatus` (more than 3) | Baseline snapshots under tag | 1 credit per page |
| `scanActions.runSite` / `pollBatch` | Firecrawl `startBatchScrape` + `getBatchScrapeStatus` | Rescan with `changeTracking` `git-diff` | 1 credit per page |
| `extractActions.extractChange` | Firecrawl `scrape` with `json` format | Breaking-change items, changed pages only | 5 credits per page (1 + 4) |
| `extractActions.findMigrationGuides` | Firecrawl `search` | Migration links | 2 credits per 10 results |
| `notifyActions.startConnect` / `refreshConnection` | Composio `connectedAccounts.link` / `list` | OAuth connect for GitHub and Slack | Composio API calls |
| `notifyActions.sendAlert` | Composio `tools.execute` (`GITHUB_CREATE_AN_ISSUE`, `SLACK_SEND_MESSAGE`) | Alerts | 1 Composio tool call each |
| Every action | Sentry (`@sentry/node`) | Error capture | Sentry events |
| Browser | Sentry (`@sentry/react`) | Error capture | Sentry events |

### 1.2 Pinned versions (current on 2026-12-15 [V])

| Package | Version | Note |
|---|---|---|
| `@mendable/firecrawl-js` | `4.60.0` | Also published as `firecrawl` `4.60.0`. The current docs install `firecrawl` and `import { Firecrawl } from 'firecrawl'`. Both names are published by the same project and carry the same version number **[U]** that the bytes are identical. Driftwatch pins `@mendable/firecrawl-js@4.60.0` as written in BACKEND.md section 6. Pin exactly (no caret). |
| `@composio/core` | `0.35.0` | ESM only. Requires Node.js 22.22.3 or newer [V]. |
| `@sentry/react` | `11.27.0` | [V] |
| `@sentry/node` | `11.27.0` | [V] |
| `convex` | latest 1.x | `node.nodeVersion` in `convex.json` accepts `"22"`, `"24"`, `"26"` [V]. |
| Composio toolkit `github` | `20261208_00` | Pin through `COMPOSIO_GITHUB_TOOL_VERSION` [V version string on the toolkit page]. |
| Composio toolkit `slack` | `20261211_01` | Pin through `COMPOSIO_SLACK_TOOL_VERSION` [V]. |

`convex.json` must set a Node version that satisfies `@composio/core`:

```json
{ "node": { "nodeVersion": "24" } }
```
`"22"` also works only if Convex's 22.x patch level is at least 22.22.3 **[U]**. Use `"24"` to avoid the question. Node actions then run on that version a few minutes after the push [V].

### 1.3 Findings from verification that change earlier text

| # | Earlier text | Verified fact | Decision |
|---|---|---|---|
| F-1 | BACKEND 7.1 step 4: "`maxAge` ... [U] whether a cached page could serve stale content" | Default `maxAge` is 172,800,000 ms (2 days), capped at 7 days; `maxAge: 0` bypasses the cache. Requests that include `changeTracking` bypass the cache and ignore `maxAge` [V]. | Batch and single tracking scrapes need no `maxAge`. The `json` extraction scrape has no `changeTracking`, so it could return a page up to 2 days old: always pass `maxAge: 0` there (all sites, not only demo). |
| F-2 | BACKEND 8.2 step 3: Slack args `{ channel, text }` | `SLACK_SEND_MESSAGE` takes `markdown_text` (or `blocks`), not `text`. `channel` accepts an id or a name without `#`; a leading `#` is stripped [V]. `SLACK_CHAT_POST_MESSAGE` is marked deprecated [V]. | Use `{ channel, markdown_text }`. Resolves the **[U]** in DATA_MODEL 4.9: both forms are accepted, ids preferred (Enterprise Grid tokens cannot resolve names). |
| F-3 | BACKEND 8.2 step 4 and ARCHITECTURE F13: "GitHub 422 on labels" | The tool docs say labels, assignees and milestone are silently dropped when the user has no push access [V]. A 422 on labels is not documented. | Keep the "retry once without labels" branch as a defensive fallback but do not rely on it. The alert body must not depend on labels being applied. |
| F-4 | BACKEND 4.8: "`connectedAccounts.link()` ... Day 3 decides" | `link()` is the documented path for Composio-managed OAuth in TypeScript. `initiate()` stops working for managed OAuth (2026-05-08 new orgs, 2026-07-03 all orgs) [V]. Direct `tools.execute` is labelled "Legacy API: prefer sessions" but remains supported [V]. | Use `connectedAccounts.link(userId, authConfigId, { callbackUrl })` and direct `tools.execute`. Sessions (`composio.create(userId)`) are the documented alternative if direct execution is ever retired. |
| F-5 | BACKEND 5.4 step 5: "[U] whether SDK v4 auto-paginates" | `getCrawlStatus` and `getBatchScrapeStatus` auto-paginate by default. Options: `autoPaginate: false`, `maxPages`, `maxResults`, `maxWaitTime` [V]. The REST `next` URL is only for direct HTTP. A terminal `failed` or `cancelled` job can still carry a `next` URL, so the loop exit condition is `status`, not the absence of `next` [V]. | `getBatch` / `getCrawl` call the SDK with defaults and read `data` once. Memory is bounded (12 pages). Never write a manual `next` loop. |
| F-6 | BACKEND 5.5 "[U] Firecrawl map rate limit on Free" | Free: `/scrape` 10, `/map` 10, `/crawl` 2, `/search` 10 requests per minute; `/crawl/status` 500. Batch scrape start shares the `/scrape` limit; batch status, error and cancel share the `/crawl/status` limit. Free plan has 2 concurrent browsers [V]. | `claimSlot` stays as a conservative pages-per-minute guard. See B.1.4 for the arithmetic. |
| F-7 | ARCHITECTURE 3.3 / DATA_MODEL 4.13: "1,000 credits" read as a one-time pool | The billing page says the free plan includes 1,000 credits **per month**, reset at the start of each monthly cycle, no rollover, no pay-as-you-go, HTTP 402 when used up [V]. The rate-limit page says "1,000 credits" at sign-up without "per month". | `CREDIT_CAP = 1000` stays correct for the event week. The cap in `settings` is a calendar-month number; `budget.rollup` must not reset `creditsUsed` on its own. Mark as **[U]** whether the first 1,000 are a one-time grant for an account created this month; read the dashboard once. |
| F-8 | BACKEND 5.5: crawl `includePaths` "regex-escaped paths" | `includePaths` and `excludePaths` match the URL **pathname** only, as Rust (RE2-style) regex, no look-around or backreferences; a bad pattern is a 400. `regexOnFullURL: true` matches the full URL. Crawl follows only child paths of the start URL unless `crawlEntireDomain` is set [V]. | Escape each selected pathname and anchor it (`^/docs/changelog$`). Start the crawl at the common parent and set `crawlEntireDomain: true` only when the selected pages are siblings. The existing batch fallback for missing pages stays. |
| F-9 | BACKEND 10.1 / 1.4: production error redaction **[U]** | In production a server error reaching the client is reduced to the function name and a generic `"Server Error"` message. `ConvexError` data is carried to the client [V]. | `ConvexError` for every expected failure, as already specified. |
| F-10 | BACKEND 6: search credits "[U]" | Search costs 2 credits per 10 results, rounded up per 10. Scraping options add normal scrape costs per result. `includeDomains` and `excludeDomains` are mutually exclusive and become `site:` operators. `limit` is 1 to 100 and applies per source. Query is at most 500 characters [V]. | `findMigrationGuides` sends no `scrapeOptions`, so cost is exactly 2 credits per call (the first-call delta check stays as a smoke test). Truncate the query to 500 characters. |
| F-11 | BACKEND 6: "No wrapper calls the removed structured-extraction endpoint" | Confirmed. Removal dates above [V]. | No change. `scripts/check-no-extract.sh` stays. |

### 1.4 Non-goals

Firecrawl also offers a hosted `monitoring` product (scheduled checks with webhook, email and Slack notification) [V]. Driftwatch does not use it: the event brief is to build the scheduler, diffing, extraction and alerts on Convex. Mentioned only so a reviewer knows it was considered.

---

## 2. Conventions used in part A

```ts
type Id<T extends string> = string & { readonly __table: T };   // Convex Id<"sites"> etc.
type OwnerKey = string;                                          // UUID v4, never "system"
type EpochMs = number;
type Severity = "high" | "medium" | "low";
type ItemKind = "breaking" | "deprecation" | "new_api" | "behavior_change" | "docs_only";
type ChangeKind = ItemKind | "removed" | "other";
type ChangeStatus = "new" | "same" | "changed" | "removed";
type SiteStatus = "discovering" | "needs_selection" | "baselining" | "watching" | "paused_budget" | "error";
type ChangeItem = {                                              // DATA_MODEL section 3
  kind: ItemKind; severity: Severity; title: string; affectedApi?: string;
  versionFrom?: string; versionTo?: string; removalDate?: string;
  evidenceQuote: string; suggestedFix?: string;
};
type PaginationResult<T> = { page: T[]; isDone: boolean; continueCursor: string };   // Convex shape [V]
type PaginationOpts = { numItems: number; cursor: string | null };                    // paginationOptsValidator
type Fn = "query" | "mutation" | "action" | "internalQuery" | "internalMutation" | "internalAction";
```

Every public function takes `ownerKey` as its first argument (BACKEND 1.2). A function that returns `null` writes only. All errors that a client may see are `ConvexError<{ code: ErrorCode; message: string; retryAfterMs?: number }>` (BACKEND section 3). Reference names: `api.<file>.<name>` for public, `internal.<file>.<name>` for internal.

Convex facts these signatures rely on [V]: `"use node"` files can only contain actions; actions reach the database only through `ctx.runQuery` / `ctx.runMutation` with `internal.*` references; scheduled mutations run exactly once, scheduled actions at most once (never retried by Convex); scheduled function arguments are capped at 4 MiB and Node action arguments at 5 MiB; Node actions time out after 10 minutes.

---

## 3. Part A: Convex function reference

Legend for the "Sched" column: functions the function enqueues, with delay.

### 3.1 `owners.ts`

| Function | Kind | Args | Returns | Errors |
|---|---|---|---|---|
| `owners.ensure` | mutation | `{ ownerKey: OwnerKey }` | `{ created: boolean }` | `INVALID_ARGUMENT` (not UUID v4, or `"system"`) |

### 3.2 `sites.ts` (public)

```ts
type SiteSummary = {
  _id: Id<"sites">; name: string; rootUrl: string; host: string; status: SiteStatus; isDemo: boolean;
  presetId?: string; pageCount: number; selectedCount: number; lastScanAt?: EpochMs; nextScanAt: EpochMs;
  scanLockUntil?: EpochMs; lastScanStatus?: "done" | "partial" | "failed"; lastError?: string;
  creditsSpent: number; unreadChanges: number;
};
type SiteDetail = SiteSummary & {
  ignorePatterns: string[]; discoveryNote?: string; alertAll: boolean; scanIntervalHours: number;
  activeRun?: { _id: Id<"scanRuns">; status: "running" | "done" | "partial" | "failed"; startedAt: EpochMs;
                pagesTotal: number; appliedCount: number; counts: RunCounts };
};
type RunCounts = { new: number; same: number; changed: number; removed: number; error: number };
type PageRow = {
  _id: Id<"pages">; url: string; title?: string; source: "map" | "preset" | "manual"; rankScore: number;
  selected: boolean; muted: boolean; pageStatus: "pending" | "ok" | "removed" | "error";
  visibility?: "visible" | "hidden"; lastCheckedAt?: EpochMs; lastChangedAt?: EpochMs;
  suppressedChanges: number; lastError?: string;
};
type RunSummary = {
  _id: Id<"scanRuns">; trigger: "cron" | "manual" | "seed" | "baseline"; status: "running" | "done" | "partial" | "failed";
  startedAt: EpochMs; finishedAt?: EpochMs; counts: RunCounts; creditsEstimated: number; creditsReported?: number; error?: string;
};
```

| Function | Kind | Args | Returns | Errors | Sched |
|---|---|---|---|---|---|
| `sites.add` | mutation | `{ ownerKey; url?: string; presetId?: string; name?: string }` (exactly one of `url`, `presetId`) | `{ siteId: Id<"sites">; existing: boolean }` | `UNAUTHORIZED`, `INVALID_ARGUMENT`, `INVALID_URL`, `QUOTA_EXCEEDED`, `BUDGET_EXCEEDED`, `NOT_FOUND` | URL path: `discoveryActions.discoverSite` (0). Preset path: `discoveryActions.captureBaseline` (0) |
| `sites.list` | query | `{ ownerKey }` | `SiteSummary[]` | none (unknown key sees `"system"` rows) | none |
| `sites.get` | query | `{ ownerKey; siteId: Id<"sites"> }` | `SiteDetail \| null` | none | none |
| `sites.listPages` | query | `{ ownerKey; siteId }` | `PageRow[]` sorted by `rankScore` desc, then `url` | none | none |
| `sites.selectPages` | mutation | `{ ownerKey; siteId; pageIds: Id<"pages">[]; extraUrls?: string[] }` | `{ selectedCount: number; newBaselines: number }` | `FORBIDDEN`, `STATE_CONFLICT`, `INVALID_URL`, `PAGE_LIMIT`, `INVALID_ARGUMENT` | `discoveryActions.captureBaseline` (0) when any selected page is `pending` |
| `sites.requestRescan` | mutation | `{ ownerKey; siteId }` | `{ runId: Id<"scanRuns"> }` | `NOT_FOUND`, `STATE_CONFLICT`, `BUDGET_EXCEEDED`, `COOLDOWN` (with `retryAfterMs`), `QUOTA_EXCEEDED`, `BUSY` | `scanActions.runSite` (0), or `discoverSite` / `captureBaseline` for an `error` site |
| `sites.setPageMuted` | mutation | `{ ownerKey; pageId: Id<"pages">; muted: boolean }` | `null` | `FORBIDDEN`, `NOT_FOUND` | none |
| `sites.recentRuns` | query | `{ ownerKey; siteId; limit?: number }` (default 10, max 25) | `RunSummary[]` | none | none |

Quota counters (`owners.addsToday`, `rescansToday`) are charged only after the idempotency checks, so a double submit costs one unit (BACKEND 4.2).

### 3.3 `sites.ts` (internal)

| Function | Kind | Args | Returns | Notes |
|---|---|---|---|---|
| `sites.markDiscovered` | internalMutation | `{ siteId; pages: Array<{ url: string; title?: string; rankScore: number }>; note?: string }` | `{ inserted: number }` | No-op unless status is `discovering`. |
| `sites.markDiscoveryFailed` | internalMutation | `{ siteId; error: string }` | `null` | `lastError` truncated to 500. |
| `sites.markWatching` | internalMutation | `{ siteId }` | `null` | `nextScanAt = now + effectiveIntervalMs`. |
| `sites.markBaselineFailed` | internalMutation | `{ siteId; error: string }` | `null` | `error` if no page has a baseline, else `watching` with `lastError`. |
| `sites.scanTargets` | internalQuery | `{ siteId }` | `{ site: Doc<"sites">; pages: Array<{ _id: Id<"pages">; url: string; lastContentLength?: number }> }` | `selected && !muted && pageStatus !== "removed"`, max 12. |
| `sites.acquireScanLock` | internalMutation | `{ siteId; trigger: "cron" \| "manual" \| "baseline" }` | `{ runId: Id<"scanRuns"> } \| { busy: true }` | Wraps `acquireScanLockHelper` (BACKEND 4.3). |
| `sites.extendScanLock` | internalMutation | `{ siteId; runId }` | `boolean` | `false` means the run is superseded; the caller must stop. |
| `sites.releaseScanLock` | internalMutation | `{ siteId; runId }` | `null` | Clears only when `activeRunId === runId`. |
| `sites.getForDiscovery` | internalQuery | `{ siteId }` | `Doc<"sites"> \| null` | **Added here.** BACKEND 5.5 says "sites.get-style internal query" without naming it. `discoverSite` uses it. |
| `sites.baselineTargets` | internalQuery | `{ siteId }` | `{ site: Doc<"sites">; pages: Array<{ _id: Id<"pages">; url: string }> }` | **Added here.** Selected, unmuted pages with `pageStatus` `pending` or `error`, max 12. Used by `captureBaseline`. |

### 3.4 `scan.ts` (internal)

```ts
type PageResultInput =
  | { ok: true; changeStatus: ChangeStatus; visibility?: "visible" | "hidden"; previousScrapeAt?: string;
      statusCode?: number; finalUrl?: string; title?: string; contentHash: string; contentLength: number;
      excerpt: string; dedupeKey: string; diffText?: string; diffJson?: unknown }
  | { ok: false; statusCode?: number; error: string };
type ApplyOutcome = "baseline" | "same" | "changed" | "removed" | "hidden" | "suppressed" | "duplicate" | "suspect" | "error";
```

| Function | Kind | Args | Returns | Sched |
|---|---|---|---|---|
| `scan.enqueueDueSites` | internalMutation (cron) | `{}` | `{ enqueued: number; skipped: number }` | `scanActions.runSite` at `i * SITE_STAGGER_MS` (35 s) |
| `scan.getRun` | internalQuery | `{ runId }` | `Doc<"scanRuns"> \| null` | none |
| `scan.patchRun` | internalMutation | `{ runId; patch: { batchId?: string; jobKind?: "batch" \| "crawl" \| "single"; pagesTotal?: number; creditsEstimated?: number; ledgerId?: Id<"creditLedger">; pollDeadline?: EpochMs; nextPollAt?: EpochMs } }` | `null` | none (ignored when the run is not `running`) |
| `scan.applyPageResult` | internalMutation | `{ runId; pageId: Id<"pages">; mode: "scan" \| "baseline"; result: PageResultInput }` | `{ outcome: ApplyOutcome; changeId?: Id<"changes">; needsExtraction: boolean }` | none (caller schedules) |
| `scan.finishRun` | internalMutation | `{ runId; status: "done" \| "partial" \| "failed"; creditsReported?: number; error?: string }` | `null` | none |
| `scan.recoverStaleRuns` | plain helper `(ctx) => { resumed: number; failed: number }` | called by `enqueueDueSites` and `notify.sweepStalled` | | `scanActions.pollBatch` (0) for stale runs that have a `batchId` |

Decision table for `applyPageResult`: BACKEND 5.2 (unchanged). Argument size: one page per call, so well under the 4 MiB scheduled and 5 MiB Node limits as long as `diffJson` is pre-capped to 150,000 bytes by the caller **or** by `lib/diffFilter.ts` inside the mutation (it is applied inside the mutation as specified).

### 3.5 `changes.ts`

```ts
type ChangeListItem = {
  _id: Id<"changes">; siteId: Id<"sites">; siteName: string; pageUrl: string; origin: "scan" | "seed" | "demo";
  kind: ChangeKind; severity: Severity; title: string; summary: string;
  extractionStatus: "pending" | "ok" | "failed" | "skipped"; detectedAt: EpochMs;
  relevant: boolean; acknowledged: boolean; alertState: "none" | "pending" | "sent" | "failed" | "skipped";
};
type ChangeDetail = {
  change: Omit<Doc<"changes">, "dedupeKey" | "runId">;
  diffText: string; diffJson?: unknown; diffExpired: boolean;
  page: { _id: Id<"pages">; url: string; title?: string; muted: boolean; pageStatus: PageRow["pageStatus"] };
  site: { _id: Id<"sites">; name: string; rootUrl: string; isOwner: boolean };
  relevant: boolean; acknowledged: boolean;
  alerts: Array<{ _id: Id<"alerts">; channelType: "github" | "slack"; target: string;
                  status: "pending" | "sent" | "failed" | "skipped"; attempts: number;
                  externalUrl?: string; skipReason?: string; error?: string; sentAt?: EpochMs }>;
};
```

| Function | Kind | Args | Returns | Notes |
|---|---|---|---|---|
| `changes.list` | query | `{ ownerKey; siteId?: Id<"sites">; severity?: Severity; stackOnly?: boolean; paginationOpts: PaginationOpts }` | `PaginationResult<ChangeListItem>` | Index choice and the short-page rule: BACKEND 4.4. The UI must keep loading while `status === "CanLoadMore"`. |
| `changes.search` | query | `{ ownerKey; text: string; siteId?: Id<"sites">; severity?: Severity; kind?: ChangeKind }` | `ChangeListItem[]` (max 25) | `[]` when trimmed `text` is under 2 characters. Search index limits: up to 16 terms, 32 characters per term, 1,024 scanned results; last term is a prefix match [V]. |
| `changes.get` | query | `{ ownerKey; changeId }` | `ChangeDetail \| null` | `diffExpired` when no `changeDiffs` row. |
| `changes.relevantFor` | query | `{ ownerKey; changeIds: Id<"changes">[] }` (max 50) | `Record<string, boolean>` | Shares `lib/relevance.ts`. |
| `changes.unreadCount` | query | `{ ownerKey }` | `number` | Latest 100 visible rows, severity `high` or `medium`, relevant and not acknowledged. |
| `changes.acknowledge` | mutation | `{ ownerKey; changeId }` | `null` | Idempotent. |

Internal:

| Function | Kind | Args | Returns | Sched |
|---|---|---|---|---|
| `changes.getForExtraction` | internalQuery | `{ changeId }` | `{ change: Doc<"changes">; diffText: string; excerpt: string; site: Doc<"sites">; page: Doc<"pages"> } \| null` | none. Also used by `findMigrationGuides` for the site name and host. |
| `changes.beginExtraction` | internalMutation | `{ changeId }` | `{ proceed: boolean }` | none. Atomic: checks `extractionStatus === "pending"`, `extractionAttempts < 3`, `extractionClaimedAt` empty or older than 5 min; then increments attempts and sets the claim. |
| `changes.saveExtraction` | internalMutation | `{ changeId; summary: string; items: ChangeItem[]; droppedItems: number }` | `null` | `findMigrationGuides` (0) if any item is `deprecation` or `breaking` with an `affectedApi`; otherwise `notify.dispatchAlerts` (0). No-op if already `ok`. |
| `changes.markExtractionFailed` | internalMutation | `{ changeId; reason: "budget" \| "upstream" \| "invalid"; final: boolean }` | `null` | `notify.dispatchAlerts` (0) when `final` |
| `changes.saveMigrationLinks` | internalMutation | `{ changeId; links: Array<{ url: string; title?: string; description?: string }> }` | `null` | `notify.dispatchAlerts` (0) |

### 3.6 `stacks.ts`

| Function | Kind | Args | Returns | Errors |
|---|---|---|---|---|
| `stacks.get` | query | `{ ownerKey }` | `{ items: Array<{ siteId: Id<"sites">; siteName: string; versionRange?: string; keywords: string[] }>; updatedAt: EpochMs } \| null` | none |
| `stacks.upsert` | mutation | `{ ownerKey; items: Array<{ siteId: Id<"sites">; versionRange?: string; keywords: string[] }> }` | `null` | `INVALID_ARGUMENT` (more than 15 items, duplicate `siteId`, `versionRange` over 40 chars, keyword not 2 to 40 chars or more than 10), `NOT_FOUND` |

### 3.7 `notify.ts` and `notifyActions.ts`

```ts
type ChannelRow = { _id: Id<"alertChannels">; type: "github" | "slack"; target: string;
                    connection: "none" | "pending" | "active" | "error"; enabled: boolean;
                    alertsToday: number; lastError?: string };
type AlertContext = {
  attempt: number;
  change: { _id: Id<"changes">; siteName: string; pageUrl: string; severity: Severity; title: string; summary: string;
            detectedAt: EpochMs };
  items: ChangeItem[]; diffPreview: string; migrationLinks: Array<{ url: string; title?: string; description?: string }>;
  channel: { type: "github" | "slack"; target: string; composioUserId: string; connectedAccountId?: string };
  changeUrl: string;
};
```

| Function | Kind | Args | Returns | Errors / notes |
|---|---|---|---|---|
| `notify.channels` | query | `{ ownerKey }` | `ChannelRow[]` | Day rollover applied at read time. |
| `notify.alertsForChange` | query | `{ ownerKey; changeId }` | `Array<{ _id; channelId; channelType; target; status; attempts; nextAttemptAt?; externalUrl?; skipReason?; error?; sentAt? }>` | Owner scoped. |
| `notify.saveChannel` | mutation | `{ ownerKey; type: "github" \| "slack"; target: string }` | `{ channelId: Id<"alertChannels"> }` | `INVALID_ARGUMENT` (target pattern, more than 4 channels). New row: `connection: "none"`, `enabled: false`, `composioUserId = "dw_" + ownerKey`. |
| `notify.setEnabled` | mutation | `{ ownerKey; channelId; enabled: boolean }` | `null` | `STATE_CONFLICT` when enabling a channel that is not `active`. |
| `notifyActions.startConnect` | action (public) | `{ ownerKey; channelId }` | `{ redirectUrl: string }` | `NOT_FOUND`, `FORBIDDEN`, `STATE_CONFLICT` (pending and patched under 30 s ago), `UPSTREAM_FAILED`. Calls B.2.3. |
| `notifyActions.refreshConnection` | action (public) | `{ ownerKey; channelId }` | `{ connection: "none" \| "pending" \| "active" \| "error" }` | `NOT_FOUND`, `FORBIDDEN`, `UPSTREAM_FAILED`. Calls B.2.4. |
| `notify.channelForConnect` | internalQuery | `{ ownerKey; channelId }` (`patchedAt` is `alertChannels.patchedAt`, else the creation time) | `{ type: "github" \| "slack"; composioUserId: string; connection: ChannelRow["connection"]; patchedAt: EpochMs; connectedAccountId?: string }` | Throws `NOT_FOUND` / `FORBIDDEN`. |
| `notify.setConnection` | internalMutation | `{ channelId; connection: ChannelRow["connection"]; connectedAccountId?: string; lastError?: string }` | `null` | `lastError` truncated to 300, token patterns redacted. |
| `notify.dispatchAlerts` | internalMutation | `{ changeId }` | `{ created: number; skipped: number }` | Sched `notifyActions.sendAlert` (0) per new `pending` row. |
| `notify.createAlertIfNeeded` | internalMutation | `{ changeId; channelId }` | `{ alertId: Id<"alerts">; created: boolean }` | Same helper, one channel. |
| `notify.beginAlertAttempt` | internalMutation | `{ alertId }` | `{ proceed: false; reason: "not_pending" \| "channel_disabled" \| "in_flight" } \| ({ proceed: true; channelId: Id<"alertChannels"> } & AlertContext)` | Writes `skipped / channel_disabled` when the channel was disabled. |
| `notify.getAlertContext` | internalQuery | `{ alertId }` | `AlertContext \| null` | Read-only twin of `beginAlertAttempt` (tests, sweeper). |
| `notify.markAlert` | internalMutation | `{ alertId; status: "pending" \| "sent" \| "failed" \| "skipped"; attempts?: number; nextAttemptAt?: EpochMs; externalUrl?: string; error?: string; sentAt?: EpochMs; skipReason?: "rate_limited" \| "channel_disabled" \| "not_connected" \| "not_relevant" }` | `null` | Never regresses `sent` or `skipped`. Clears `claimedAt`. |
| `notify.sweepStalled` | internalMutation (cron, 15 min) | `{}` | `{ extractions: number; alerts: number; runs: number }` | Up to 60 scheduled calls per tick. |
| `notifyActions.sendAlert` | internalAction | `{ alertId }` | `null` | Retries by scheduling itself: attempt 1 now, then +1 min, then +5 min; `MAX_ALERT_ATTEMPTS = 3`. |

### 3.8 `budget.ts`

```ts
type BudgetState = "ok" | "slow" | "manual_only" | "exhausted" | "paused";
type BudgetStatus = { cap: number; reserve: number; used: number; spendable: number; state: BudgetState;
                      softTarget: 600; overSoftTarget: boolean; searchesToday: number; searchCap: 6;
                      dailyCap: number; creditsToday: number; dayKey: string; dailyRemaining: number; extractsToday: number; lastRollupAt?: EpochMs };
type LedgerOp = "map" | "crawl" | "scrape" | "batchScrape" | "jsonExtract" | "search";
```

| Function | Kind | Args | Returns |
|---|---|---|---|
| `budget.status` | query | `{}` | `BudgetStatus` |
| `budget.init` | internalMutation | `{}` | `{ created: boolean }` |
| `budget.reserve` | internalMutation | `{ op: LedgerOp; estimate: number; priority: "essential" \| "standard" \| "optional"; siteId?: Id<"sites">; runId?: Id<"scanRuns">; ref?: string }` | `{ ok: true; ledgerId: Id<"creditLedger"> } \| { ok: false; reason: "paused" \| "exhausted" \| "search_cap" \| "daily_cap" \| "extract_cap"; retryAfterMs?: number }` |
| `budget.record` | internalMutation | `{ ledgerId; reportedCredits?: number }` | `null` (`0` is a refund; settled rows ignored) |
| `budget.claimSlot` | internalMutation | `{ n: number }` (1 to 10) | `{ ok: true } \| { ok: false; retryAfterMs: number }` |
| `budget.rollup` | internalMutation (cron daily 06:17 UTC) | `{ cursor?: string; runningSum?: number }` | `null` |

Estimates passed to `reserve` (credits, all [V] in section 4.7): map 1, scrape 1 per page, batchScrape 1 per page, crawl 1 per page up to `limit`, jsonExtract 5, search 2.

### 3.9 Actions (`"use node"`)

| Function | Kind | Args | Returns | Calls | Sched |
|---|---|---|---|---|---|
| `discoveryActions.discoverSite` | internalAction | `{ siteId }` | `null` | `budget.reserve`, Firecrawl `map` (B.1.2), `sites.markDiscovered` / `markDiscoveryFailed`, `budget.record` | none |
| `discoveryActions.captureBaseline` | internalAction | `{ siteId }` | `null` | `sites.acquireScanLock`, `budget.reserve`, `budget.claimSlot`, Firecrawl `scrape` or `startCrawl` + polling (B.1.3, B.1.5), `scan.applyPageResult` (`mode: "baseline"`), `scan.finishRun`, `sites.markWatching` / `markBaselineFailed` | self after 60 s once, when the lock is busy |
| `scanActions.runSite` | internalAction | `{ siteId; runId }` | `null` | `sites.extendScanLock`, `sites.scanTargets`, `budget.reserve`, `budget.claimSlot`, Firecrawl `startBatchScrape` (B.1.6), `scan.patchRun` | `scanActions.pollBatch` (0) |
| `scanActions.pollBatch` | internalAction | `{ runId; attempt: number }` | `null` | Firecrawl `getBatchScrapeStatus` / `getCrawlStatus`, `scan.applyPageResult`, `budget.record`, `scan.finishRun` | itself after `POLL_RESCHEDULE_MS`; `extractChange` at `k * 7 s`; `findMigrationGuides` for `removed` pages |
| `extractActions.extractChange` | internalAction | `{ changeId }` | `null` | `changes.beginExtraction`, `budget.reserve`, `budget.claimSlot`, Firecrawl `scrape` with `json` format (B.1.7), `budget.record`, `changes.saveExtraction` / `markExtractionFailed` | next step is scheduled by the mutations above |
| `extractActions.findMigrationGuides` | internalAction | `{ changeId }` | `null` | `budget.reserve` (op `search`), Firecrawl `search` (B.1.8), `changes.saveMigrationLinks` | `dispatchAlerts` via `saveMigrationLinks` |
| `notifyActions.sendAlert` | internalAction | see 3.7 | | Composio B.2.5 | itself with delay |

All actions are wrapped by `withSentry(name, handler)` (B.3.4). All are safe to re-run (BACKEND section 12).

### 3.10 Remaining files

| Function | Kind | Args | Returns | Errors |
|---|---|---|---|---|
| `seed.loadDemo` | mutation | `{ ownerKey }` | `{ created: boolean; sites: number; changes: number }` | `DEMO_DISABLED`, `UNAUTHORIZED` |
| `seed.simulateBreakingChange` | mutation | `{ ownerKey; scenario: "deprecation" \| "removal" \| "rename" \| "new_api" \| "noise" }` | `{ version: number; url: string }` | `DEMO_DISABLED`, `UNAUTHORIZED` |
| `seed.getDemoPage` | internalQuery | `{ slug: string }` | `{ html: string } \| null` | none |
| `maintenance.prune` | internalMutation (cron daily 07:43 UTC) | `{}` | `{ deleted: Record<string, number>; more: boolean }` | none; reschedules itself while `more` |
| `http.ts` `GET /demo/changelog` | httpAction | none | `200 text/html; charset=utf-8`, `Cache-Control: no-store`, `X-Robots-Tag: noindex`; `404 text/plain` when no row | Only `GET` routed |

### 3.11 Crons (`crons.ts`)

| Name | Target | Schedule |
|---|---|---|
| `scan watched sites` | `internal.scan.enqueueDueSites` | `{ hours: 12 }` |
| `budget rollup` | `internal.budget.rollup` | daily 06:17 UTC |
| `prune old rows` | `internal.maintenance.prune` | daily 07:43 UTC |
| `sweep stalled work` | `internal.notify.sweepStalled` | `{ minutes: 15 }` |

Cron targets must be mutations or actions, schedules are UTC, and a run is skipped while the previous run of the same job is still running [V].

### 3.12 Scheduling graph (who enqueues whom)

```
sites.add ──► discoverSite ──► markDiscovered                      (user selects) sites.selectPages ──► captureBaseline
sites.add (preset) ───────────────────────────────────────────────────────────────────────────────────────► captureBaseline
cron / requestRescan ──► runSite ──► pollBatch ⟲ ──► applyPageResult ──► extractChange (k x 7 s) ──► saveExtraction
                                                                                                          ├─► findMigrationGuides ──► saveMigrationLinks ─┐
                                                                                                          └─────────────────────────────────────────────┐ │
                                                                                                                                dispatchAlerts ◄───────┴─┘
dispatchAlerts ──► sendAlert ⟲ (+1 min, +5 min)         sweepStalled ──► extractChange | sendAlert | pollBatch
```
---

## 4. Part B.1: Firecrawl

Official docs: https://docs.firecrawl.dev (pages listed in section 9). API base `https://api.firecrawl.dev/v2` [V]. All calls go through `convex/firecrawlClient.ts`, the only importer of the SDK.

### 4.1 Client setup

```ts
import { Firecrawl, SdkError } from "@mendable/firecrawl-js";   // docs show 'firecrawl'; see 1.2

const apiKey = process.env.FIRECRAWL_API_KEY;                    // Convex env, never in the browser
if (!apiKey) throw new FirecrawlError("bad_request", "FIRECRAWL_API_KEY not set");
export const fc = new Firecrawl({ apiKey });                     // [V] constructor option name `apiKey`; env var is also read by default
```

- Auth header on the wire: `Authorization: Bearer fc-...` [V].
- The SDK handles pagination, retries and async polling [V statement on the SDK page]. Driftwatch still wraps every call in `withBackoff` (BACKEND 11.1) because the SDK's own retry policy is not documented **[U]**; do not stack unbounded retries (cap total per call at about 65 s plus jitter).
- `SdkError` (thrown for API-returned errors) exposes `status`, `code`, `details`, `jobId`. `jobId` is present when a failed v2 request had already created a job, SDK 4.56.0 and later [V]. Log `jobId` to Sentry extra.
- Types: the SDK ships `.d.ts`. The shapes below are the documented JSON shapes. Confirm exact exported type names after install **[U]**; `firecrawlClient.ts` narrows every response to its own types (BACKEND 6) so the rest of the code does not depend on SDK type names.

```ts
type FcMetadata = {
  title?: string; description?: string; language?: string;
  sourceURL?: string;        // the URL that was submitted (use for matching)
  url?: string;              // final URL after redirects
  statusCode?: number; error?: string;
  concurrencyLimited?: boolean; concurrencyQueueDurationMs?: number;     // [V batch status schema]
};
type FcChangeTracking = {                                                 // [V change tracking page, "Data models"]
  previousScrapeAt: string | null;                                       // ISO with offset, e.g. "2025-06-01T10:00:00.000+00:00"
  changeStatus: ChangeStatus;
  visibility: "visible" | "hidden";
  diff?: { text: string;
           json: { files: Array<{ from: string | null; to: string | null;
                                   chunks: Array<{ content: string;
                                     changes: Array<{ type: "add" | "del" | "normal"; ln?: number; ln1?: number; ln2?: number; content: string }> }> }> } };
  json?: Record<string, { previous: unknown; current: unknown }>;        // only in `json` mode, which Driftwatch does not request
};
type FcDocument = { markdown?: string; json?: unknown; metadata?: FcMetadata; changeTracking?: FcChangeTracking; warning?: string };
type FcJobStatus = {
  status: "scraping" | "completed" | "failed" | "cancelled";              // [V crawl and batch pages]
  total: number; completed: number; creditsUsed?: number;
  expiresAt?: string; createdAt?: string; completedAt?: string; duration?: number;
  next?: string; data: FcDocument[];
};
```

### 4.2 Map: `fc.map(url, options)`

Used by `discoverSite`. Endpoint `POST /v2/map` [V].

```ts
const res = await fc.map(rootUrl, {
  search: "changelog release notes migration deprecation breaking changes",
  limit: 200,
  sitemap: "include",            // "include" (default) | "skip" | "only" [V]
  // includeSubdomains: true (default) [V], ignoreQueryParameters: true (default) [V]
  // ignoreCache: false (default); sitemap data is cached up to 7 days, set true for a just-updated sitemap [V]
  // location: { country: "US", languages: ["en"] }  [V]
  // timeout: ms, no default timeout [V] -> pass 60000 from Driftwatch
});
// res: { links: Array<{ url: string; title?: string; description?: string }> }   (REST adds `success: true`; SDKs return the data object) [V]
```

| Item | Value |
|---|---|
| Request fields (REST, [V]) | `url` (required), `search`, `sitemap` (default `"include"`), `includeSubdomains` (default `true`), `ignoreQueryParameters` (default `true`), `ignoreCache` (default `false`), `limit` (default `5000`), `timeout`, `location` |
| Response | `links` ordered most to least relevant when `search` is set; `title` and `description` are not always present [V] |
| Credits | 1 per call, regardless of how many URLs return [V] |
| Rate limit (Free) | 10 requests per minute [V] |
| Errors | 400 invalid URL, 401, 402, 408 (`timeout`), 429 (`Retry-After`), 5xx (B.1.9) |
| Edge cases | Links come mostly from the sitemap, supplemented by search-engine results and previously crawled pages [V]; a site with no sitemap can return few links, which is the F17 "zero candidates" path. Map returns no `changeTracking` data. |

### 4.3 Scrape with change tracking: `fc.scrape(url, options)`

Used by `captureBaseline` (1 to 3 pages). Endpoint `POST /v2/scrape` [V].

```ts
const doc = await fc.scrape(url, {
  formats: ["markdown", { type: "changeTracking", modes: ["git-diff"], tag: CHANGE_TAG }],
  // timeout: 60000   [V default shown in batch schema; scrape default not stated **[U]**]
  // onlyMainContent default true [V]; keep options identical across scans of one URL (see edge cases)
});
// doc: FcDocument (SDK returns the document directly). REST wraps it as { success: true, data: FcDocument }.
```

Request rules [V, change tracking page]:
- `markdown` must be in `formats` next to `changeTracking`; the comparison is over markdown.
- Format object fields: `type: "changeTracking"` (required), `modes: ("git-diff" | "json")[]` (default `[]`), `schema` (json mode), `prompt` (json mode), `tag` (default `null`).
- `modes: ["git-diff"]` gives `diff.text` and `diff.json`. Basic tracking and `git-diff` cost nothing extra. `json` mode costs 5 credits per page and is never requested.
- `tag` keeps a separate history per `(team, URL, markdown format, tag)`. Driftwatch uses `driftwatch-prod`, `driftwatch-dev`, `driftwatch-demo` (DATA_MODEL 4.2). Never change a site's `changeTag`.

Response by status:

| `changeStatus` | `previousScrapeAt` | `diff` | Driftwatch handling |
|---|---|---|---|
| `new` | `null` | absent | First scrape under the tag: baseline (`applyPageResult`) |
| `same` | ISO string | absent | `lastCheckedAt` only |
| `changed` | ISO string | present with `git-diff` | Create `changes` row, schedule extraction |
| `removed` | ISO string | absent | `removed` change |

| Item | Value |
|---|---|
| Credits | 1 per page. A page that returns an error status (403, 404) still comes back as a document and costs 1 credit. A scrape that returns no document costs 0 [V billing]. |
| Rate limit (Free) | 10 per minute, 2 concurrent browsers; jobs above the ceiling queue and the queue time counts against `timeout` [V] |
| Errors | 400, 401, 402, 403 (`UNSUPPORTED_SITE`), 408, 429, 500, 5xx (B.1.9) |
| Cache | `changeTracking` requests bypass the index cache; `maxAge` is ignored [V] |
| Snapshots | Stored persistently, never expire; the first scrape of a URL under a tag returns `new` even if other users scraped it [V] |

Edge cases [V unless marked]:
- The `changeTracking` object can be absent when the database lookup for the previous scrape times out; the response may carry a `warning`. `firecrawlClient` maps a missing `changeTracking` to `{ ok: false, error: "change tracking unavailable" }` for that page and does not advance the baseline.
- Different `includeTags`, `excludeTags` or `onlyMainContent` between scrapes of the same URL give unreliable comparisons. Driftwatch passes none of them anywhere (defaults only) in baseline, rescan and crawl.
- The comparison ignores whitespace and content order changes; iframe source URLs are ignored.
- Matching is on exact source URL. `normalizeUrl` output must be stable (BACKEND 6.1) or every scan returns `new`.
- Every scrape under a tag advances the stored snapshot, even one Driftwatch later decides is suspect (BACKEND 13.1).
- `visibility: "hidden"` means the URL still works but is no longer linked.
- Diff line numbers: `ln` on add and delete lines, `ln1` / `ln2` may appear on others [V type]. `from` and `to` are nullable.
- Hidden risk **[U]**: how a 404 page is reported. It may arrive as `changeStatus: "removed"`, or as `changed` with `metadata.statusCode: 404` and short markdown. `applyPageResult` already treats `statusCode` 404 or 410 with `ok: false` after three occurrences as removal and applies the length heuristic; confirm on the contract smoke test.

### 4.4 Crawl: `fc.startCrawl(url, options)` and `fc.getCrawlStatus(id, opts?)`

Used by `captureBaseline` for more than 3 pages. Endpoints `POST /v2/crawl`, `GET /v2/crawl/{id}` [V]. (`fc.crawl()` is the blocking variant; Driftwatch never uses it because a 10-minute action cannot hold a long crawl.)

```ts
const { id } = await fc.startCrawl(rootOrParentUrl, {
  limit: selectedCount,                         // default 10000 [V]; always set it
  includePaths: ["^/docs/changelog$", "^/docs/migration/v2$"],   // pathname regex, Rust syntax [V]
  // excludePaths: [...], regexOnFullURL: false (default), crawlEntireDomain: false (default),
  // allowSubdomains: false (default), maxDiscoveryDepth, sitemap: "include" (default), delay, maxConcurrency  [V]
  scrapeOptions: { formats: ["markdown", { type: "changeTracking", modes: ["git-diff"], tag: CHANGE_TAG }] },
});
// start response: { id: string; url: string } (REST also success: true)  [id V, url shape **[U]**]

const st = await fc.getCrawlStatus(id);          // auto-paginates [V]; or { autoPaginate: false, maxPages, maxResults, maxWaitTime } [V]
// st: FcJobStatus
```

| Item | Value |
|---|---|
| Statuses | `scraping`, `completed`, `failed`, `cancelled` [V] |
| Counters | `total` = completed + in-flight, failed pages are NOT counted; `completed` = successfully crawled; `creditsUsed` so far. `completed == total` on a finished crawl does not prove every page succeeded [V]. |
| Failed pages | `GET /v2/crawl/{id}/errors` returns `{ errors: Array<{ id; url; error; timestamp }>; robotsBlocked: string[] }`. SDK method name **[U]**. Pages answered with 404 are in `data` with `metadata.statusCode`, not in errors [V]. |
| Credits | 1 per page. Pre-flight: with an explicit `limit` the request is refused with 402 when the limit cannot be covered; without a limit the default is 10,000 [V]. Billing is asynchronous per completed page, so `creditsUsed` lags [V]. |
| Rate limit (Free) | start: 2 per minute (`/crawl`); status: 500 per minute (`/crawl/status`); 2 concurrent browsers [V] |
| Results | Retrievable for 24 hours after completion [V] |
| Cancel | `fc.cancelCrawl(id)` [V]. Driftwatch calls it when a run passes `RUN_DEADLINE_MS`. |
| Scope trap | Without `crawlEntireDomain`, only children of the start URL are followed; `includePaths` filters, it does not widen discovery [V]. Selected pages not reached are baselined through the batch fallback (BACKEND 5.5). |
| Pattern limits | At most 1000 patterns of 2000 characters each; invalid regex returns 400 [V] |

### 4.5 Rate-limit and concurrency arithmetic (Free plan [V])

| Limit | Value | Driftwatch usage |
|---|---|---|
| `/scrape` requests per minute | 10 (batch start shares it) | `claimSlot` counts pages, which over-counts a batch (one start request) and is deliberately conservative. Whether each page of a batch counts toward the 10 per minute **[U]**. |
| `/map` | 10 per minute | 1 per site add |
| `/crawl` | 2 per minute | at most one start per site baseline |
| `/search` | 10 per minute | at most 6 per day (`MAX_SEARCHES_PER_DAY`) |
| `/crawl/status` (also batch status, errors, cancel) | 500 per minute | `pollBatch` polls every 10 s = 6 per minute per run |
| Concurrent browsers | 2, queue up to 50,000 jobs | Pass `maxConcurrency: 2` on batch jobs. A 12-page batch drains in about 12 / 2 page-times. |

Queue time counts against each request's `timeout`; set 60 s or more and expect `metadata.concurrencyLimited: true` on queued pages [V]. A `429` with message `Concurrency limit reached` is retryable with backoff; so is `Rate limit exceeded`, which carries `Retry-After` in seconds when available [V]. The rate limit is per team, so every API key shares it.

### 4.6 Batch scrape: `fc.startBatchScrape(urls, opts)` and `fc.getBatchScrapeStatus(id, opts?)`

Used by `runSite` and `pollBatch`. Endpoints `POST /v2/batch/scrape`, `GET /v2/batch/scrape/{id}` [V].

```ts
const job = await fc.startBatchScrape(urls, {
  options: { formats: ["markdown", { type: "changeTracking", modes: ["git-diff"], tag: site.changeTag }] },   // nested under `options` in the SDK [V]
  maxConcurrency: 2,           // [V REST name; SDK option name matches **[U]**]
  // ignoreInvalidURLs: true   // [V REST name] -> response may list invalidURLs
});
// job: { success?: true; id: string; url: string; invalidURLs?: string[] }   [V REST]

const st = await fc.getBatchScrapeStatus(job.id);   // auto-paginates by default [V]
```

REST body equivalent (formats at top level) [V]:
```json
{ "urls": ["https://docs.example.com/changelog"], "maxConcurrency": 2,
  "formats": ["markdown", { "type": "changeTracking", "modes": ["git-diff"], "tag": "driftwatch-prod" }] }
```

Status response [V]: `{ status, total, completed, creditsUsed, expiresAt, createdAt, completedAt, duration, next?, data: FcDocument[] }`, each `data` item with `markdown`, `metadata.{ title, description, sourceURL, url, statusCode, error }` and `changeTracking`.

| Item | Value |
|---|---|
| Credits | 1 per page; billed asynchronously as pages complete, so `creditsUsed` on a just-completed batch can lag [V]. `budget.record(ledgerId, status.creditsUsed)` is therefore the best available number, and the daily rollup reconciles. |
| Rate limit | Start shares `/scrape` (10 per minute); status shares `/crawl/status` (500 per minute) [V] |
| Results | Available through the API for 24 hours after completion [V]. Resume window for stale runs is therefore 24 h, while Driftwatch gives up at `RUN_DEADLINE_MS` (30 min). |
| Errors | 400 (invalid URLs, schema), 401, 402, 413 (too many URLs; keep at most 12), 429, 5xx. A failed page is missing from `data`; list via the batch errors endpoint **[U]** SDK method name. |
| Pagination | Responses over 10 MB carry `next`; the SDK follows it automatically (F-5). |
| Cancel | `DELETE /v2/batch/scrape/{id}` [V endpoint name `batch-scrape-delete`]; SDK method name **[U]**. |

Edge cases: a URL list with duplicates may return fewer documents than URLs **[U]**, so `pollBatch` matches by `metadata.sourceURL` and treats absent targets as `missing from batch`. A page that fails after Firecrawl returned no document is free; one that returns an HTTP error document costs 1 credit.

### 4.7 Scrape with JSON format: `fc.scrape(url, { formats: [{ type: "json", schema, prompt }] })`

Used by `extractChange` for changed pages only. Endpoint `POST /v2/scrape` [V].

```ts
const doc = await fc.scrape(page.url, {
  formats: [{ type: "json", schema: BREAKING_CHANGE_SCHEMA, prompt: buildPrompt(diffText) }],
  maxAge: 0,                    // F-1: never serve a cached page for extraction
  timeout: 60000,
});
const extracted = doc.json;     // unknown until validated by lib/extractSchema.ts
```

- v2 embeds the schema in the format object; there is no `jsonOptions` parameter [V].
- `schema` is a JSON Schema (use `BREAKING_CHANGE_SCHEMA`, PRD FR-EXTRACT-4). `prompt` is optional and also drives schema-less extraction. `prompt` length cap is not documented **[U]**; keep the whole prompt under 8,000 characters (BACKEND 7.1).
- Do not add `changeTracking` to this call: it would bill json-mode change tracking (5 credits) on top and would advance the tracked snapshot for no benefit.
- Whether a plain scrape (no `changeTracking`) advances or touches the tracked snapshot **[U]**; the documented rule is that snapshots are written by requests that include `changeTracking`.

| Item | Value |
|---|---|
| Credits | 1 (scrape) + 4 (JSON format) = 5 per page [V billing]. |
| Rate limit | Shares `/scrape` (10 per minute); `claimSlot({ n: 1 })` precedes the call. |
| Errors | 400 and 422 for schema or extraction problems (422 is "sometimes" retryable); 408; 429; 5xx [V]. A 422 counts as `invalid` and is not retried. |
| Response | `json` holds the structured object; shape is whatever the model produced under the schema, so every field is re-validated and `evidenceQuote` is substring-checked (BACKEND 7.1 step 5). |
| Optional guard | Top-level `checkPromptInjection: true` scrape option exists (+4 credits per page, error 403 `SCRAPE_PROMPT_INJECTION_DETECTED`) [V]. Not enabled: doc pages are public and the quote check blocks invented claims. Revisit if budget allows. |

### 4.8 Search: `fc.search(query, options)`

Used by `findMigrationGuides`. Endpoint `POST /v2/search` [V].

```ts
const res = await fc.search(`${site.name} ${affectedApi} migration guide`.slice(0, 500), {
  limit: 5,                          // 1..100, default 10, per source [V]
  includeDomains: [site.host],       // domains only, no protocol or path; mutually exclusive with excludeDomains [V]
  // sources default ["web"]; no scrapeOptions => no per-result scrape cost [V]
  // timeout: 60000 (REST default shown) [V]
});
// SDK returns grouped results, not `.data`: [V]
// res: { web?: Array<{ url: string; title?: string; description?: string; position?: number; category?: string }>;
//        news?: Array<{ title: string; url: string; snippet?: string; date?: string; position?: number }>;
//        images?: Array<...> }
const links = (res.web ?? []).slice(0, 3);
```

| Item | Value |
|---|---|
| Credits | 2 per 10 results, rounded up per 10 (1 to 10 results = 2). Any `scrapeOptions` add scrape costs per result; Driftwatch sends none [V]. |
| Rate limit (Free) | 10 per minute; Driftwatch caps at 6 per day [V limit, our cap] |
| Query limit | 500 characters [V] |
| Errors | 400 (for example the removed `github` category), 401, 402, 408, 429, 5xx |
| Edge cases | `includeDomains` becomes a `site:` operator, so a very new or unindexed domain returns an empty list; the fallback is an empty `migrationLinks` (BACKEND 7.3). A search request is not repeated with another query (daily cap). The first-call credit delta is the smoke test for the "no extra credit" assumption. |

### 4.9 Error codes and mapping to `FcErrorKind`

Every non-2xx response is JSON `{ success: false, error: string, code?: string, details?: unknown, jobId?: string }` [V]. `jobId` is present only if the failure happened after the job started.

| HTTP | Typical `error` | `FcErrorKind` | Retry | Driftwatch action |
|---|---|---|---|---|
| 400 | `Bad Request`, `Invalid URL`, schema validation | `bad_request` | no | Page error, no credits. Bad regex in `includePaths` and `THIRD_PARTY_DATA_*` also map here [V]. |
| 401 | `Unauthorized: Invalid token` | `bad_request` | no | Sentry error, stop the scan run, operator fixes the key |
| 402 | `Payment Required: Insufficient credits` | `payment_required` | no | `budget` flips to exhausted, sites `paused_budget`, `captureMessage` warning (F2) |
| 403 | `Forbidden`, `UNSUPPORTED_SITE`, `SCRAPE_PROMPT_INJECTION_DETECTED` | `bad_request` | no | Page error |
| 404 | `Not Found` (job id or resource) | `not_found` | no | For a batch id: "batch lost" (F11) |
| 408 | `Request Timeout` | `timeout` | yes, backoff | |
| 409 | `Conflict` | `bad_request` | no | |
| 413 | `Payload Too Large` | `bad_request` | no | Too many URLs or schema too large |
| 422 | extraction schema error | `bad_request` | sometimes | Extraction `invalid`, no retry |
| 429 | `Rate limit exceeded` or `Concurrency limit reached` | `rate_limited` | yes, honour `Retry-After` | Backoff 5 s, 15 s, 45 s |
| 500, 502, 503, 504 | server errors, gateway timeout | `server` | yes, backoff | For 504 on long work use async endpoints [V]; Driftwatch already does |
| none | fetch failure, abort | `network` | yes | |

A scrape that returned a document with `metadata.statusCode >= 400` is not an API error. It is a successful call whose page result is `{ ok: false, statusCode, error }` (BACKEND 5.4 step 6).

### 4.10 Credit ledger summary (per flow)

| Flow | Calls | Credits |
|---|---|---|
| Add custom site | 1 map + baseline of N pages | 1 + N |
| Add preset site | baseline of N pages | N |
| Rescan | batch of N pages | N |
| Changed page extraction | 1 JSON scrape | 5 |
| Migration lookup | 1 search, no scrape | 2 |
| Worked example (5 sites x 8 pages, 12 h cadence, 7 days, 10 changes) | 5 + 40 baseline, 14 rescans x 40, 10 x 5, 4 x 2 | about 663 |

The worked example is a one-week upper bound at constant 12 h cadence. It sits above `SOFT_TARGET = 600`, which is why adaptive cadence exists (BACKEND 11.2). The build-week plan is CREDIT_BUDGET 8 (412 credits); that table wins.

---

## 5. Part B.2: Composio

Official docs: https://docs.composio.dev (pages in section 9). Dashboard setup (auth configs, API key) is manual and not part of the code; no sign-up is done by this repository.

### 5.1 Client initialization (`@composio/core` 0.35.0)

```ts
"use node";
import { Composio, ComposioRequestCancelledError } from "@composio/core";

export const composio = new Composio({
  apiKey: process.env.COMPOSIO_API_KEY,           // also read from COMPOSIO_API_KEY by default [V]
  allowTracking: false,                           // [V option] no telemetry from server code
  // baseURL, defaultHeaders, disableVersionCheck available [V]
  toolkitVersions: {                              // [V option name]
    github: process.env.COMPOSIO_GITHUB_TOOL_VERSION!,   // for example "20261208_00" [V current]
    slack: process.env.COMPOSIO_SLACK_TOOL_VERSION!,     // for example "20261211_01" [V current]
  },
});
```

- ESM only, Node 22.22.3 or newer [V]; see 1.2 for `convex.json`.
- A toolkit version is mandatory for direct execution. `tools.execute()` without a version throws `ComposioToolVersionRequiredError`; `"latest"` alone is rejected. Allowed: a dated version (recommended, because Driftwatch parses the output) or `dangerouslySkipVersionCheck: true` [V].
- Free plan: 10,000 tool calls per month, up to 3 members [V pricing page]. Rate limit: Hobby 2,000 requests per minute per organization, headers `X-RateLimit`, `X-RateLimit-Remaining`, `X-RateLimit-Window-Size`, and `Retry-After` on 429 [V]. Neither is a practical limit at 10 alerts per owner per day.
- Cancellation: SDK methods accept an `AbortSignal` in trailing request options; aborts throw `ComposioRequestCancelledError` [V for the pattern, shown on `toolkits.get`]. Checked against the 0.35.0 type declarations: the third argument of `tools.execute` is `ExecuteToolModifiers & { signal?: AbortSignal }`, and `link` and `connectedAccounts.list` take `{ signal }` as their last argument. `composioClient.ts` passes `AbortSignal.timeout(15_000)` to all three. Not yet confirmed against the live service.

### 5.2 Concepts used

| Term | Meaning | Driftwatch field |
|---|---|---|
| user id | Your own stable id for a person | `alertChannels.composioUserId` (`"dw_" + ownerKey`) |
| toolkit | `github`, `slack` | `alertChannels.type` |
| auth config | Reusable developer credentials and scopes per toolkit, created in the dashboard | env `COMPOSIO_GITHUB_AUTH_CONFIG_ID`, `COMPOSIO_SLACK_AUTH_CONFIG_ID` |
| connected account | One user's authorised connection (`ca_...`) | `alertChannels.connectedAccountId` |
| tool | One API action, slug like `GITHUB_CREATE_AN_ISSUE` | constants in `notifyActions.ts` |

Composio-managed OAuth is available for both toolkits [V], so no OAuth app is required for the event. The GitHub default auth config requests `repo`, `user`, `gist`, `notifications`, `project`, `workflow`, `codespace`; trim it in the dashboard to what issue creation needs [V]. The Slack toolkit acts as the connecting user, not as a bot [V]. Managed apps share provider rate limits with other Composio customers [V].

### 5.3 Connect link: `composio.connectedAccounts.link(userId, authConfigId, options)`

Called by `notifyActions.startConnect`.

```ts
const req = await composio.connectedAccounts.link(
  channel.composioUserId,
  authConfigId,                                       // from env by channel.type
  { callbackUrl: `${APP_URL}/settings?channel=${channelId}` },   // [V option name]; APP_URL is the deployed frontend
);
// req: { id: string; redirectUrl: string; waitForConnection(timeoutMs?): Promise<ConnectedAccount>; ... }   [V: redirectUrl, id, waitForConnection]
return { redirectUrl: req.redirectUrl };
```

| Item | Value |
|---|---|
| Request | `userId: string`, `authConfigId: string`, `{ callbackUrl?: string; allowMultiple?: boolean }`. REST: `POST https://backend.composio.dev/api/v3.1/connected_accounts/link` with `x-api-key`, body `{ user_id, auth_config_id, callback_url }` [V]. |
| Response | `redirectUrl` (hosted consent page), `id` of the pending connected account. REST: `{ redirect_url, ... }` [V]. |
| Callback | Composio redirects to `callbackUrl` and appends `status` (`success` or `failed`) and `connected_account_id`; your own query parameters are preserved [V]. Treat these as hints only: the app confirms through `refreshConnection`, never from the URL alone. |
| Expiry | A connection in `INITIATED` auto-expires after 10 minutes [V]. The UI polling window of 2 minutes (BACKEND 4.8) is inside it. |
| Duplicates | `link()` refuses a second active connection for the same user and auth config unless `allowMultiple: true` [V]. Driftwatch never sets it; one account per owner per toolkit. A re-connect after `error` uses the same call; if Composio reports an active account already exists, `refreshConnection` heals the row. |
| Removed path | `connectedAccounts.initiate()` is being retired for managed OAuth [V]. Do not use it. |
| Errors | Any exception maps to `UPSTREAM_FAILED` with a generic client message; detail goes to Sentry. 429 carries `Retry-After` [V]. |

### 5.4 Connection status: `composio.connectedAccounts.list(...)` and `.get(id)`

Called by `notifyActions.refreshConnection`.

```ts
const res = await composio.connectedAccounts.list({
  userIds: [channel.composioUserId],
  authConfigIds: [authConfigId],
  statuses: ["ACTIVE"],               // omit to see every status
});
// res.items: Array<{ id: string; status: "ACTIVE" | "INITIATED" | "EXPIRED" | "FAILED" | "INACTIVE" | "REVOKED"; statusReason?: string; ... }>
const one = await composio.connectedAccounts.get(connectedAccountId);   // { id, status, ... } [V]
```

| Composio status [V] | Meaning | `alertChannels.connection` |
|---|---|---|
| `ACTIVE` | Tools can run | `active`, store `connectedAccountId` |
| `INITIATED` | OAuth started, not finished; auto-expires after 10 min | `pending` |
| `EXPIRED` | Credentials invalid and not auto-refreshable; user must re-authenticate | `error` with `lastError` from `statusReason` |
| `FAILED` | Consent denied, bad code, or bad auth config | `error` |
| `INACTIVE` | Disabled through the API | `error` ("connection disabled") |
| `REVOKED` | Upstream tokens revoked | `error` |

`composio.connectedAccounts.refresh()` is deprecated; re-run `link()` instead [V]. Items without `ACTIVE` are never used to execute tools [V]. The `REVOKED` status string appears in the revoke documentation; its presence in `list` filters **[U]**.

### 5.5 GitHub issue: tool `GITHUB_CREATE_AN_ISSUE`

```ts
const res = await composio.tools.execute("GITHUB_CREATE_AN_ISSUE", {
  userId: ctx.channel.composioUserId,
  connectedAccountId: ctx.channel.connectedAccountId,          // pass both [V: userId is checked on 2FA projects]
  version: process.env.COMPOSIO_GITHUB_TOOL_VERSION,           // dated version, satisfies the direct-execution check [V]
  arguments: { owner, repo, title, body, labels: ["driftwatch", "breaking-change"] },
}, { signal: AbortSignal.timeout(15_000) });                    // trailing options slot **[U]**
```

Input parameters [V, toolkit page, version 20261208_00]:

| Parameter | Type | Required | Notes |
|---|---|---|---|
| `owner` | string | yes | Case-insensitive account or organization |
| `repo` | string | yes | Without `.git`; must exist, be accessible, have issues enabled |
| `title` | string | yes | Driftwatch caps at 120 characters |
| `body` | string | no | Driftwatch caps at 6,000 characters (BACKEND 8.2) |
| `labels` | string[] | no | Dropped silently without push access (F-3) |
| `assignees`, `assignee`, `milestone`, `type`, `status`, `parent_issue_id`, `issue_field_values` | various | no | Not used |

Split `target = "owner/repo"` on the first `/` after validation (DATA_MODEL 4.9 regex).

Output [V]: `{ data: <tool data>, error?: string, successful: boolean }`. The docs type `data` as a string description; the real payload is the GitHub API issue object serialized by Composio **[U]**. `extractIssueUrl(res)` therefore searches `data` for `html_url` (and a nested `details` / `response_data` level) and returns `undefined` if absent; the alert is still `sent`, the UI shows "Sent".

| Item | Value |
|---|---|
| Success | `res.successful === true` → `markAlert({ status: "sent", externalUrl, sentAt })` |
| Failure strings | Match case-insensitively: `bad credentials`, `401`, `403`, `resource not accessible`, `not found`, `must have push access`, `issues are disabled` (410) → terminal, `setConnection(error)` for the auth ones. `rate limit`, `429`, `timeout`, `502`, `503`, `504` → transient. Anything else after attempt 3 → `failed`. The exact error text format **[U]**; log it (redacted) on the first live run and refine the matcher. |
| Thrown | `ComposioRequestCancelledError` → transient timeout. `ComposioToolVersionRequiredError` → configuration bug, Sentry error, terminal. A tool-not-found error (404, or 400 for a malformed slug) → configuration bug, terminal [V from error class docs]. |
| Cost | 1 tool call of the 10,000 per month |
| Idempotency | Creating an issue is not idempotent; see BACKEND 8.2 "duplicate protection". A search for an existing issue by body marker can use `GITHUB_SEARCH_ISSUES` (slug exists [V], parameters **[U]**). |
| Permission | The repo must be accessible to the connected GitHub user; an organization may require owner approval of the app before private repos are reachable [V]. |

### 5.6 Slack message: tool `SLACK_SEND_MESSAGE`

```ts
const res = await composio.tools.execute("SLACK_SEND_MESSAGE", {
  userId: ctx.channel.composioUserId,
  connectedAccountId: ctx.channel.connectedAccountId,
  version: process.env.COMPOSIO_SLACK_TOOL_VERSION,            // dated version [V current 20261211_01]
  arguments: { channel: target.replace(/^#/, ""), markdown_text: text },
}, { signal: AbortSignal.timeout(15_000) });
```

Input parameters [V, toolkit page, version 20261211_01]:

| Parameter | Type | Required | Notes |
|---|---|---|---|
| `channel` | string | yes | Id or name; do not include `#` (a leading `#` is stripped). Enterprise Grid tokens cannot resolve names (`team_not_found`); pass the id (`C0ABC12345`). DMs need the `D...` id from `SLACK_OPEN_DM`. |
| `markdown_text` | string | one of | Standard Markdown, sent through Slack's native `markdown_text`. Do not combine with `blocks`. |
| `blocks` | array | one of | Raw Block Kit; not used. `fallback_text` pairs with `blocks` only. |
| `thread_ts`, `reply_broadcast`, `unfurl_links`, `unfurl_media` | | no | Not used; set `unfurl_links: false` to keep the alert compact |

Output [V]: `{ data, error?, successful }`. Slack's `ts` and `channel` are expected inside `data` **[U]**; the docs do not promise a permalink, so `externalUrl` stays `undefined` for Slack unless a permalink tool is added **[U]** (a `SLACK_GET_PERMALINK`-style slug was not verified).

| Item | Value |
|---|---|
| Errors in tool text [V] | `not_in_channel`, `channel_not_found`, `channel_is_archived` → terminal and reported as `lastError` "Invite the connected user to the channel" ; `team_not_found` → ask for the channel id |
| Rate limit | About 1 request per second per Slack rules, 429 with `Retry-After`; not idempotent, duplicate calls post duplicate messages [V] |
| Deprecated alternative | `SLACK_CHAT_POST_MESSAGE` is marked deprecated; do not use [V] |
| Identity | Message is posted as the connecting user (Slack toolkit), not a bot [V]. A bot identity would need the separate Slackbot toolkit; out of scope. |

Slack text variant (BACKEND 8.2): title, severity, page URL, summary, link, under 2,000 characters, no scraped HTML. Escape `<`, `>` and `&` in scraped text before putting it in Markdown, and strip `@channel`, `@here` and `<!...>` control sequences to prevent mass pings from page content.

### 5.7 Result handling contract

```ts
type ComposioResult = { data: unknown; error: string | null; successful: boolean; logId?: string };   // successful, data, error [V]; logId **[U]**
type Classified =
  | { kind: "sent"; externalUrl?: string }
  | { kind: "retry"; reason: string }            // schedule +1 min / +5 min
  | { kind: "auth"; reason: string }             // failed + connection "error"
  | { kind: "fatal"; reason: string };          // failed, no retry
```
Read `successful`, not HTTP status, for direct execution. A non-throwing call is not proof the provider action happened (check `successful` and the tool data) [V SDK note]. Thrown transport or auth errors are handled separately from returned failures [V].

---

## 6. Part B.3: Sentry

Official docs: https://docs.sentry.io/platforms/javascript/guides/react/ and `.../guides/node/` (section 9). Versions: `@sentry/react` and `@sentry/node` 11.27.0 [V].

### 6.1 React (browser): `src/sentry.ts`

```ts
import * as Sentry from "@sentry/react";
import { ConvexError } from "convex/values";

Sentry.init({
  dsn: import.meta.env.VITE_SENTRY_DSN,          // public DSN, safe in the bundle; empty disables the SDK
  environment: import.meta.env.MODE,
  release: import.meta.env.VITE_RELEASE,         // optional, matches uploaded source maps
  dataCollection: { userInfo: false, cookies: false, urlQueryParams: false },   // v11 replaced `sendDefaultPii`; the option is gone from the types
  tracesSampleRate: 0.2,                         // [V option] matches ARCHITECTURE 5
  integrations: [
    Sentry.browserTracingIntegration(),          // [V]
    Sentry.replayIntegration({ maskAllText: true, blockAllMedia: true }),   // [V integration; mask options **[U]**]
  ],
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 1.0,                 // [V option names]
  beforeSend(event, hint) {                      // drop expected business errors
    const err = hint.originalException;
    if (err instanceof ConvexError) {
      const code = (err.data as { code?: string } | undefined)?.code;
      if (code && EXPECTED_CODES.has(code)) return null;
    }
    return event;
  },
});
```

- Import `./sentry` as the first import of `src/main.tsx` so the SDK is active before the app code runs [V].
- React 19 error hooks: `createRoot(el, { onUncaughtError: Sentry.reactErrorHandler(), onCaughtError: Sentry.reactErrorHandler(), onRecoverableError: Sentry.reactErrorHandler() })` [V]. Use this when the project is on React 19; on React 18 use `Sentry.ErrorBoundary` only.
- Error boundary: `<Sentry.ErrorBoundary fallback={<AppError />}>` around `<App />` [V component]. Fallback renders a retry button; never render the error message from `ConvexError` unescaped.
- `EXPECTED_CODES = new Set(["UNAUTHORIZED","INVALID_ARGUMENT","INVALID_URL","PAGE_LIMIT","QUOTA_EXCEEDED","COOLDOWN","BUDGET_EXCEEDED","BUSY","STATE_CONFLICT","DEMO_DISABLED","NOT_FOUND","FORBIDDEN"])`. `UPSTREAM_FAILED` and any non-`ConvexError` error are reported.
- Convex client errors: in production an unexpected server error reaches the browser as the function name plus a generic `"Server Error"`; `ConvexError` data reaches it intact [V]. So browser reports for unexpected mutation or query failures contain no stack from the server; correlate through the function name. Server-side stacks stay in Convex logs.
- PII: the `ownerKey` is a bearer secret. Never put it in `Sentry.setUser`, tags, breadcrumbs or URLs; scrub query params in `beforeBreadcrumb`. Use a hash (first 8 hex of `sha256(ownerKey)`) as `Sentry.setUser({ id })` if a user dimension is wanted.
- Source maps: the build can upload through the Sentry Vite plugin (`@sentry/vite-plugin`, **[U]** exact package and option names; the Vite upload guide is linked from the React source maps page [V]). Needs `SENTRY_AUTH_TOKEN` at build time only. Optional for the event; skip if time is short, stack traces are still grouped.

### 6.2 Node (Convex actions): `convex/lib/sentryNode.ts`

```ts
import * as Sentry from "@sentry/node";

let ready = false;
export function initSentry(): void {
  if (ready || !process.env.SENTRY_DSN) return;
  try {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.SENTRY_ENVIRONMENT ?? "production",
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [] },   // v11 replaced `sendDefaultPii`
      tracesSampleRate: 0,                        // no tracing; Node auto-instrumentation needs --import preloading, impossible in Convex
    });
    ready = true;
  } catch { /* Sentry must never break an action (F20) */ }
}

export function captureAction(err: unknown, ctx: { tags?: Record<string, string>; extra?: Record<string, unknown> }): void {
  if (!ready) return;
  try {
    Sentry.withScope((scope) => {                  // [V API family: captureException, setTag, setTags, setContext]
      if (ctx.tags) scope.setTags(ctx.tags);
      if (ctx.extra) scope.setExtras(ctx.extra);
      Sentry.captureException(err);
    });
  } catch { /* ignore */ }
}

export function captureWarning(message: string, tags?: Record<string, string>): void {
  if (!ready) return;
  try { Sentry.captureMessage(message, { level: "warning", tags }); } catch { /* ignore */ }
}

export async function flush(timeoutMs = 2000): Promise<void> {
  if (!ready) return;
  try { await Sentry.flush(timeoutMs); } catch { /* ignore */ }   // flush(timeout?): Promise<boolean> [V]
}
```

- `flush(timeout)` drains the queue and keeps the client enabled. `close(timeout)` drains and disables the client for good: never call `close()` in a Convex isolate that may be reused [V].
- `withSentry(name, handler)` (`lib/withSentry.ts`): `initSentry()`; `try { return await handler(ctx, args) } catch (err) { if (!isExpected(err)) captureAction(err, { tags: { op: name, siteId, runId } }); await flush(2000); throw err }`. Expected business errors (`BUDGET_EXCEEDED`, `RATE_LIMITED` after retries, `INVALID_URL`) become breadcrumbs (`Sentry.addBreadcrumb`) not events.
- Budget trips send one `captureWarning("budget exhausted", { siteId })` per site per day; deduplicate by reading `sites.lastError` first (BACKEND 1.4).
- Unverified **[U]**: that `@sentry/node` initializes, captures and flushes in a Convex Node action. If `Sentry.init` fails on module load, set `node.externalPackages: ["@sentry/node"]` in `convex.json` (documented mechanism [V]) and retest; if it still fails, fall back to posting the event to the Sentry envelope endpoint with `fetch` from the action, or log only. Day-1 check: throw inside a test action and confirm one event arrives.
- Free Developer plan limits (about 5,000 errors per month, one user) **[U]**: the pricing page confirms a free Developer plan exists [V] but not these numbers. `beforeSend`-style filtering of expected errors keeps volume low; do not enable replay on the server.

### 6.3 What is reported where

| Failure | Where | How |
|---|---|---|
| Uncaught React render error | Browser | `ErrorBoundary` / `reactErrorHandler` |
| Convex mutation or query throws unexpected error | Browser | caught in the calling component, `Sentry.captureException` with tag `convexFn` |
| `ConvexError` with expected code | Nowhere (UI toast) | filtered |
| Action throws | Convex logs and Sentry | `withSentry` |
| Firecrawl 402 / budget | Sentry warning, once per site per day | `captureWarning` |
| Composio `UPSTREAM_FAILED` | Sentry error | `withSentry` |

---

## 7. Environment variables

| Name | Where set | Used by | Notes |
|---|---|---|---|
| `FIRECRAWL_API_KEY` | Convex env | `firecrawlClient.ts` | `fc-...`; never committed |
| `CHANGE_TAG` | Convex env | `sites.add`, `firecrawlClient.ts` | `driftwatch-prod` / `driftwatch-dev` / `driftwatch-demo`. Missing → refuse to scan (BACKEND 13.10) |
| `COMPOSIO_API_KEY` | Convex env | `notifyActions.ts` | |
| `COMPOSIO_GITHUB_AUTH_CONFIG_ID`, `COMPOSIO_SLACK_AUTH_CONFIG_ID` | Convex env | `startConnect` | From the Composio dashboard |
| `COMPOSIO_GITHUB_TOOL_VERSION`, `COMPOSIO_SLACK_TOOL_VERSION` | Convex env | `tools.execute` | Dated, for example `20261208_00`, `20261211_01` |
| `APP_URL` | Convex env | `startConnect` callback | Deployed frontend origin. **Added here**, was implicit in BACKEND 4.8. |
| `DEMO_ENABLED`, `DEMO_BASE_URL` | Convex env | `seed.*`, preset demo site | `DEMO_BASE_URL` is the deployed `.convex.site` URL |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT` | Convex env | `lib/sentryNode.ts` | |
| `VITE_SENTRY_DSN`, `VITE_CONVEX_URL` | `.env.local` | `src/` | Public values only |
| `SENTRY_AUTH_TOKEN` | build env only | source map upload | Optional; never in the bundle |
| `ALLOW_PUBLIC_ADDS` | Convex env | `sites.add` | `true` while building, `false` for judging (SECURITY H-1, DEPLOYMENT 3.1). Unset is treated as `false` |

`.env.example` carries placeholders only; `.env.local` is gitignored.

---

## 8. Day-1 contract checks (clears every **[U]**)

Total cost about 12 credits and a handful of Composio calls. Record real response shapes as fixtures in `convex/__fixtures__/` (no secrets).

| # | Check | Pass criterion |
|---|---|---|
| 1 | `fc.scrape` of the demo URL twice with `changeTracking` + `git-diff` and the demo tag | first `new`, second `same`; after a template edit `changed` with `diff.text` and `diff.json` |
| 2 | One batch of 2 URLs, `maxConcurrency: 2` | `getBatchScrapeStatus` shape recorded; `creditsUsed` equals 2 (possibly after a delay) |
| 3 | JSON scrape with `maxAge: 0` on the demo page | `doc.json` conforms; credits delta equals 5 |
| 4 | One search, `limit: 5`, `includeDomains` | credits delta equals 2; `res.web` shape recorded |
| 5 | One map with `search` | credits delta equals 1; links ordered |
| 6 | Scrape a URL that returns 404 under a tag that saw it before | record `changeStatus` and `statusCode` (clears 4.3 hidden risk) |
| 7 | SDK type names, `startBatchScrape` option names, `cancelCrawl`, batch errors method | match section 4; update `firecrawlClient.ts` only |
| 8 | Composio: `link` for GitHub, then `list` with `statuses` | `redirectUrl` returned; status moves `INITIATED` → `ACTIVE` |
| 9 | Composio: create an issue in a scratch repo and send a Slack message to a test channel | record `data` shape: issue `html_url` location, Slack `ts`; confirm third-argument `signal` works |
| 10 | Sentry: throw in a test action | one event arrives; if not, apply the 6.2 fallback |
| 11 | Convex `convex.json` Node version | `"24"` deploys; `@composio/core` imports without engine errors |
| 12 | Firecrawl dashboard shows monthly credit allotment | resolves F-7 |

---

## 9. Sources (all read on 2026-12-15)

Firecrawl
- Change tracking: https://docs.firecrawl.dev/features/change-tracking
- Rate limits: https://docs.firecrawl.dev/rate-limits
- Billing and credits: https://docs.firecrawl.dev/billing
- Errors: https://docs.firecrawl.dev/api-reference/errors
- Node SDK: https://docs.firecrawl.dev/sdks/node and https://www.npmjs.com/package/@mendable/firecrawl-js
- Map: https://docs.firecrawl.dev/features/map and https://docs.firecrawl.dev/api-reference/endpoint/map
- Crawl: https://docs.firecrawl.dev/features/crawl
- Batch scrape: https://docs.firecrawl.dev/features/batch-scrape and https://docs.firecrawl.dev/api-reference/endpoint/batch-scrape-get
- Scrape (cache and `maxAge`): https://docs.firecrawl.dev/features/scrape
- JSON format: https://docs.firecrawl.dev/features/llm-extract
- Search: https://docs.firecrawl.dev/features/search and https://docs.firecrawl.dev/api-reference/endpoint/search

Composio
- Executing tools (direct, legacy): https://docs.composio.dev/docs/tools-direct/executing-tools
- Authenticating tools: https://docs.composio.dev/docs/tools-direct/authenticating-tools
- Toolkit versioning: https://docs.composio.dev/docs/tools-direct/toolkit-versioning
- GitHub toolkit (tool slugs and parameters): https://docs.composio.dev/toolkits/github and https://docs.composio.dev/toolkits/github.md
- Slack toolkit: https://docs.composio.dev/toolkits/slack and https://docs.composio.dev/toolkits/slack.md
- Rate limits: https://docs.composio.dev/reference/rate-limits
- Pricing (free tier): https://composio.dev/pricing
- Package: https://www.npmjs.com/package/@composio/core
- Full docs text used for terminology and error classes: https://docs.composio.dev/llms-full.txt

Sentry
- React guide: https://docs.sentry.io/platforms/javascript/guides/react/
- React source maps: https://docs.sentry.io/platforms/javascript/guides/react/sourcemaps/
- Node guide: https://docs.sentry.io/platforms/javascript/guides/node/
- Node API (`flush`, `close`, capture): https://docs.sentry.io/platforms/javascript/guides/node/configuration/apis/
- Packages: https://www.npmjs.com/package/@sentry/react and https://www.npmjs.com/package/@sentry/node

Convex
- Project configuration (`node.nodeVersion`, `externalPackages`): https://docs.convex.dev/production/project-configuration
- Application errors: https://docs.convex.dev/functions/error-handling/application-errors
- Error handling (production redaction): https://docs.convex.dev/functions/error-handling/
- Limits, scheduling, cron, actions, text search, pagination: https://docs.convex.dev/ (pages cited in BACKEND.md section 15)
