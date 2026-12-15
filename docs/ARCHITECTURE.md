# Driftwatch: Architecture

Status: draft v1 · Companion to [PRD.md](./PRD.md). Requirement IDs (FR-*, NFR-*) refer to that file. Table, field and function names here are canonical and match the PRD.

Legend: **[V]** verified against official docs on 2026-12-15. **[U]** unverified, re-check before relying on it.

---

## 1. System overview

Driftwatch is a Convex application. The browser talks only to Convex (queries, mutations, one HTTP route). All outside work (Firecrawl, Composio) happens in Convex actions. There is no other server.

```
Browser (Vite + React + TS)
   │  reactive queries / mutations (WebSocket)
   ▼
Convex deployment ── database (tables) ── scheduler ── crons ── HTTP router
   │ actions ("use node")
   ├──► Firecrawl API (v2): map, crawl, scrape+changeTracking, scrape json, search, batch/scrape
   ├──► Composio API: GitHub issue, Slack message
   └──► Sentry (errors from browser and from actions)
```

## 2. Components

### 2.1 Frontend (`src/`)
| File | Role |
|---|---|
| `src/main.tsx` | Imports `./sentry` first, then creates `ConvexReactClient(import.meta.env.VITE_CONVEX_URL)`, wraps `<ConvexProvider>` and the Sentry error boundary. |
| `src/sentry.ts` | `Sentry.init` with `@sentry/react` (DSN from `VITE_SENTRY_DSN`, `dataCollection` off for user info, cookies and query params, replay masking all text, `tracesSampleRate` 0.2). Setup matches the current React guide: init in a file imported before other code [V]. |
| `src/routes/Feed.tsx` | Timeline, filters, search box, "Only my stack" toggle. Uses `usePaginatedQuery(api.changes.list, ...)` and `useQuery(api.changes.search, ...)`. |
| `src/routes/ChangeDetail.tsx` | Diff viewer, evidence, migration links, alert history, acknowledge, mute. |
| `src/routes/Sites.tsx` | Add site (URL or preset), discovery candidates, page selection, rescan, status, credits. |
| `src/routes/Stack.tsx` | "My stack" editor. |
| `src/routes/Settings.tsx` | Alert channels (connect GitHub / Slack), budget meter, demo controls. |
| `src/lib/owner.ts` | Creates and reads the anonymous `ownerKey` (UUID in `localStorage`). |
| `src/components/Diff.tsx` | Renders `diffJson` chunks, falls back to `diffText`. Text only, never HTML. |

### 2.2 Convex backend (`convex/`)

Convex rule that shapes the layout: a file with `"use node"` may only define actions. Queries and mutations live in non-Node files. **[U]** Whether non-Convex helper exports are allowed in a `"use node"` file. The layout avoids the question by putting helpers in plain modules that Node action files import.

| File | Runtime | Contents |
|---|---|---|
| `convex/schema.ts` | default | Table definitions and indexes (section 4). |
| `convex/crons.ts` | default | `crons.interval("scan watched sites", { hours: 12 }, internal.scan.enqueueDueSites)` and a daily `internal.budget.rollup` at a non-top-of-hour minute. Cron function must be a mutation or action [V]. |
| `convex/http.ts` | default | `httpRouter` with `GET /demo/changelog` serving the latest `demoPages` row as HTML. Only the controllable demo page uses it. |
| `convex/sites.ts` | default | `add`, `list`, `get`, `selectPages`, `requestRescan`, `setPageMuted`, internal `markDiscovered`, `markWatching`, `acquireScanLock`, `releaseScanLock`. |
| `convex/scan.ts` | default | Internal mutations used by scanning: `enqueueDueSites`, `recordRun`, `applyPageResult` (applies one page result and creates `snapshots` and `changes` rows idempotently), `finishRun`. |
| `convex/changes.ts` | default | Queries `list` (paginated, by `detectedAt`), `get`, `search`, `relevantFor`; mutations `acknowledge`; internal mutations `saveExtraction`, `saveMigrationLinks`. |
| `convex/stacks.ts` | default | `get`, `upsert` for "my stack". |
| `convex/budget.ts` | default | `reserve` (mutation, enforces the guard), `record` (internal mutation, appends ledger row and reported credits), `status` (query for the meter), `rollup`. |
| `convex/notify.ts` | default | Queries `channels`, `alertsForChange`; mutations `saveChannel`, `setEnabled`; internal mutations `createAlertIfNeeded`, `markAlert`. |
| `convex/seed.ts` | default | `loadDemo` (guarded), `simulateBreakingChange` (writes a new `demoPages` version). |
| `convex/firecrawlClient.ts` | plain module | The only place that imports `@mendable/firecrawl-js`. Typed wrappers: `mapSite`, `crawlBaseline`, `scrapeWithTracking`, `startBatchTracking`, `getBatch`, `scrapeJson`, `searchGuides`. Maps SDK errors to typed errors. |
| `convex/discoveryActions.ts` | `"use node"` | `discoverSite` (action): map, rank, save candidates. Baseline action `captureBaseline`. |
| `convex/scanActions.ts` | `"use node"` | `runSite` (internal action): lock, reserve credits, batch scrape with change tracking, poll, apply results, schedule extraction and alerts, release lock. `pollBatch` (internal action) for resumable polling. |
| `convex/extractActions.ts` | `"use node"` | `extractChange` (internal action): JSON extraction on the changed URL, validation, `saveExtraction`, optional `findMigrationGuides`. |
| `convex/notifyActions.ts` | `"use node"` | `startConnect`, `refreshConnection` (public actions), `sendAlert` (internal action) using `@composio/core`. |
| `convex/lib/normalizeUrl.ts` | plain | URL normalization and SSRF guard (FR-SITE-5, NFR-9). |
| `convex/lib/diffFilter.ts` | plain | Noise filter, minimum size, truncation at hunk boundary (FR-SCAN-5). |
| `convex/lib/rules.ts` | plain | Keyword severity classifier and `mergeSeverity`. |
| `convex/lib/extractSchema.ts` | plain | `BREAKING_CHANGE_SCHEMA` (JSON Schema sent to Firecrawl) and the matching Convex validators. |
| `convex/lib/sentryNode.ts` | plain | `initSentry()`, `captureAction(err, ctx)`, `flush()` using `@sentry/node`. |
| `convex/lib/presets.ts` | plain | Preset catalog (id, name, rootUrl, seed URLs, allowed hosts, ignorePatterns). |

### 2.3 External services
| Service | Used for | Interface |
|---|---|---|
| Firecrawl | Everything that touches the web | REST v2 via `@mendable/firecrawl-js` (v4.60.0 on npm [V]). |
| Composio | GitHub issue and Slack message on the user's own accounts | `@composio/core` (v0.35.0 on npm [V]). |
| Sentry | Error reporting | `@sentry/react` (browser), `@sentry/node` (actions). |

## 3. Data flow

### 3.1 Whole system

```mermaid
flowchart TD
    U[User in browser] -->|add site / preset| SA[sites.add mutation]
    SA --> DA[discoveryActions.discoverSite]
    DA -->|map: 1 credit| FC[(Firecrawl API v2)]
    DA --> PG[(pages: candidates)]
    U -->|select up to 12 pages| SEL[sites.selectPages]
    SEL --> BL[discoveryActions.captureBaseline]
    BL -->|crawl or scrape + changeTracking tag| FC
    BL --> SN[(snapshots: baseline)]
    CR[crons.ts every 12h] --> EQ[scan.enqueueDueSites]
    UR[Manual rescan] --> RQ[sites.requestRescan]
    EQ --> RS[scanActions.runSite]
    RQ --> RS
    RS --> BG{budget.reserve ok?}
    BG -- no --> PAUSE[site status: paused_budget]
    BG -- yes --> BS[batch scrape + changeTracking git-diff]
    BS --> FC
    BS --> AP[scan.applyPageResult]
    AP -->|same| LC[update lastCheckedAt]
    AP -->|new| SN
    AP -->|changed / removed| CH[(changes row)]
    CH --> EX[extractActions.extractChange]
    EX -->|scrape json format: +4 credits, changed pages only| FC
    EX --> SV[changes.saveExtraction]
    SV -->|deprecation or breaking| MG[findMigrationGuides]
    MG -->|search: 2 credits per 10 results| FC
    SV --> EL{eligible?}
    EL -- yes --> NA[notifyActions.sendAlert]
    NA -->|execute toolkit action| CO[(Composio)]
    CO --> GH[GitHub issue]
    CO --> SL[Slack message]
    NA --> AL[(alerts row)]
    CH -. reactive query .-> FE[Feed.tsx live timeline]
    AL -. reactive query .-> FE
    ERR[Any failure] --> SE[(Sentry)]
```

### 3.2 Scan sequence (one site)

```mermaid
sequenceDiagram
    participant Cron as crons.ts
    participant Q as scan.enqueueDueSites
    participant A as scanActions.runSite
    participant B as budget.reserve
    participant F as Firecrawl
    participant S as scan.applyPageResult
    participant X as extractActions.extractChange
    participant N as notifyActions.sendAlert
    participant C as Composio
    Cron->>Q: every 12h
    Q->>A: scheduler.runAfter(0, {siteId}) per due site
    A->>S: sites.acquireScanLock (scanLockUntil = now+15m)
    A->>B: reserve(estimate = pages x 1)
    B-->>A: ok or BUDGET_EXCEEDED
    A->>F: POST /v2/batch/scrape (urls, changeTracking git-diff, tag)
    F-->>A: batch id
    loop poll every 10s, resumable
        A->>F: GET /v2/batch/scrape/{id}
    end
    F-->>A: data[] with changeTracking.changeStatus and diff
    A->>S: applyPageResult per page (idempotent by dedupeKey)
    S-->>X: scheduler.runAfter for each new changed change
    X->>B: reserve(5)
    X->>F: scrape json format on changed URL
    X->>X: validate items and evidenceQuote substring
    X->>N: scheduler.runAfter if severity high and relevant
    N->>C: execute create-issue / send-message
    C-->>N: issue url or error
    N->>N: markAlert(sent | failed, attempts)
```

### 3.3 Firecrawl call map (the centerpiece)

| Capability | Endpoint | Where called | Credits [V unless noted] | Purpose |
|---|---|---|---|---|
| map | `POST /v2/map` | `discoverSite` | 1 per call, any URL count | Find changelog, release and migration URLs. `search` param ranks relevance. |
| crawl | `POST /v2/crawl` | `captureBaseline` (sites with more than 3 pages) | 1 per page | Bulk baseline with change tracking so every page has a stored snapshot. Free rate limit 2 per minute. |
| scrape + changeTracking | `POST /v2/scrape` | `captureBaseline` (1 to 3 pages), manual one-page checks | 1 per page (`git-diff` mode has no extra cost) | Baseline and single-page diff. Response `changeTracking`: `changeStatus` (`new`, `same`, `changed`, `removed`), `previousScrapeAt`, `visibility`, `diff.text`, `diff.json`. |
| batch scrape | `POST /v2/batch/scrape` | `scanActions.runSite` | 1 per page | Rescan a watched page list in one job. Shares the `/scrape` rate limit. Results available 24 h after completion. |
| scrape json | `POST /v2/scrape` with `formats:[{type:"json",schema,prompt}]` | `extractChange` | 1 + 4 = 5 per page | Structured breaking-change items, changed pages only. |
| search | `POST /v2/search` | `findMigrationGuides` | 2 per 10 results (rounded up per 10) | Migration guide discovery. |
| extract | removed | never | n/a | `/extract` is removed on Dec 17, 2026 [V]. Not used anywhere. A repo check (section 9) fails the build if the string appears in `convex/` or `src/`. |

Request shapes used (JS SDK, verified against docs examples [V], with exact option names for v4 **[U]**):

```ts
// map
await fc.map(rootUrl, { search: "changelog release notes migration", limit: 200, sitemap: "include" });

// scrape with change tracking
await fc.scrape(url, {
  formats: ["markdown", { type: "changeTracking", modes: ["git-diff"], tag: CHANGE_TAG }],
});

// batch rescan
const { id } = await fc.startBatchScrape(urls, {
  options: { formats: ["markdown", { type: "changeTracking", modes: ["git-diff"], tag: CHANGE_TAG }] },
  maxConcurrency: 2,
});
const status = await fc.getBatchScrapeStatus(id); // status, total, completed, creditsUsed, data[], next

// json extraction on a changed page
await fc.scrape(url, {
  formats: [{ type: "json", schema: BREAKING_CHANGE_SCHEMA, prompt: buildPrompt(diffText) }],
});

// migration guide search
await fc.search(`${library} ${affectedApi} migration guide`, { limit: 5 });
```

Notes: the batch-scrape docs show the options nested under `options` for `startBatchScrape` [V]. `getBatchScrapeStatus` paginates with a `next` URL when results exceed about 10 MB, so the poller must follow `next` **[U]** exact threshold. The first scrape of a URL under a tag always returns `changeStatus: "new"` [V], which is why baseline and rescan share one code path and differ only in how the result is applied.

## 4. Data model (Convex schema)

All tables get Convex system fields `_id` and `_creationTime`. Timestamps are epoch milliseconds (`v.number()`). `ownerKey` is a UUID string. Enumerations are `v.union(v.literal(...))`.

### 4.1 Tables

**owners**: `{ ownerKey: string, createdAt: number, addsToday: number, rescansToday: number, quotaDay: string /* YYYY-MM-DD UTC */ }`. Index `by_key: ["ownerKey"]`.

**sites**
```
{
  ownerKey: string,                    // creator; preset sites use "system"
  name: string,
  rootUrl: string,                     // normalized
  host: string,                        // registrable domain used for same-site checks
  presetId?: string,
  status: "discovering" | "needs_selection" | "baselining" | "watching" | "paused_budget" | "error",
  discoveryNote?: string,
  ignorePatterns: string[],
  alertAll: boolean,                   // alert even when not in anyone's stack
  scanIntervalHours: number,           // 12 default, doubled by budget guard
  nextScanAt: number,
  lastScanAt?: number,
  scanLockUntil?: number,              // FR-SCAN-6
  changeTag: string,                   // "driftwatch-prod" | "driftwatch-dev" | "driftwatch-demo"
  isDemo: boolean,
  lastError?: string
}
```
Indexes: `by_owner: ["ownerKey"]`, `by_due: ["status", "nextScanAt"]`, `by_root: ["rootUrl"]`.

**pages**
```
{
  siteId: Id<"sites">,
  url: string,                         // normalized, unique per site
  canonicalUrl?: string,
  title?: string,
  source: "map" | "preset" | "manual",
  rankScore: number,
  selected: boolean,
  muted: boolean,
  pageStatus: "pending" | "ok" | "removed" | "error",
  visibility?: "visible" | "hidden",   // from changeTracking.visibility
  lastContentHash?: string,
  lastCheckedAt?: number,
  lastChangedAt?: number,
  suppressedChanges: number,
  consecutiveErrors: number,
  lastError?: string
}
```
Indexes: `by_site: ["siteId"]`, `by_site_url: ["siteId", "url"]`, `by_site_selected: ["siteId", "selected"]`.

**snapshots** (bounded metadata only, FR-BASE-4)
```
{
  pageId: Id<"pages">, siteId: Id<"sites">,
  kind: "baseline" | "scan",
  contentHash: string,                 // sha256 of markdown
  excerpt: string,                     // first 2000 chars
  previousScrapeAt?: string,           // as returned by Firecrawl
  changeStatus: "new" | "same" | "changed" | "removed",
  statusCode?: number,
  scannedAt: number,
  runId?: Id<"scanRuns">
}
```
Index `by_page: ["pageId", "scannedAt"]`. Rows with `changeStatus: "same"` are NOT stored (they only update `pages.lastCheckedAt`) to protect the 0.5 GB limit.

**changes**
```
{
  siteId: Id<"sites">, pageId: Id<"pages">, runId?: Id<"scanRuns">,
  dedupeKey: string,                   // sha256(pageId + ":" + newContentHash)
  origin: "scan" | "seed" | "demo",
  kind: "breaking" | "deprecation" | "new_api" | "behavior_change" | "docs_only" | "removed" | "other",
  severity: "high" | "medium" | "low",
  title: string,
  summary: string,
  items: Array<{ kind, severity, title, affectedApi?, versionFrom?, versionTo?, removalDate?, evidenceQuote, suggestedFix? }>,
  droppedItems: number,
  extractionStatus: "pending" | "ok" | "failed" | "skipped",
  diffText: string,                    // unified diff, max 20000 chars
  diffJson?: any,                      // Firecrawl diff.json (files/chunks/changes); v.any() because shape is Firecrawl's
  diffTruncated: boolean,
  migrationLinks: Array<{ url: string, title?: string, description?: string }>,
  searchText: string,                  // title + summary + affectedApi list + first 1000 chars of diff added lines
  detectedAt: number
}
```
Indexes: `by_detected: ["detectedAt"]`, `by_site_detected: ["siteId", "detectedAt"]`, `by_dedupe: ["dedupeKey"]`, `by_severity_detected: ["severity", "detectedAt"]`.
Search index: `.searchIndex("search_text", { searchField: "searchText", filterFields: ["siteId", "severity", "kind"] })` [V: one search field, optional filter fields].

**acks**: `{ ownerKey, changeId: Id<"changes">, at: number }`. Index `by_owner_change: ["ownerKey", "changeId"]`.

**stacks**: `{ ownerKey, items: Array<{ siteId: Id<"sites">, versionRange?: string, keywords: string[] }>, updatedAt }`. Index `by_owner`.

**alertChannels**
```
{ ownerKey, type: "github" | "slack", target: string,
  composioUserId: string, connectedAccountId?: string,
  connection: "none" | "pending" | "active" | "error",
  enabled: boolean, alertsToday: number, quotaDay: string, lastError?: string }
```
Index `by_owner: ["ownerKey"]`.

**alerts**
```
{ changeId: Id<"changes">, channelId: Id<"alertChannels">,
  status: "pending" | "sent" | "failed" | "skipped",
  attempts: number, nextAttemptAt?: number,
  externalUrl?: string, skipReason?: string, error?: string,
  sentAt?: number, createdAt: number }
```
Indexes: `by_change_channel: ["changeId", "channelId"]` (uniqueness enforced in `createAlertIfNeeded`, which reads before insert inside one mutation, so it is serializable), `by_change: ["changeId"]`.

**scanRuns**
```
{ siteId, trigger: "cron" | "manual" | "seed",
  status: "running" | "done" | "partial" | "failed",
  startedAt, finishedAt?, batchId?: string,
  counts: { new: number, same: number, changed: number, removed: number, error: number },
  creditsEstimated: number, creditsReported?: number, error?: string }
```
Index `by_site_started: ["siteId", "startedAt"]`.

**creditLedger**
```
{ op: "map" | "crawl" | "scrape" | "batchScrape" | "jsonExtract" | "search",
  credits: number, reportedCredits?: number,
  siteId?: Id<"sites">, runId?: Id<"scanRuns">, at: number, note?: string }
```
Index `by_at: ["at"]`.

**settings** (single row, key `"global"`): `{ key: string, creditCap: 1000, creditReserve: 150, creditsUsed: number, searchesToday: number, searchDay: string, paused: boolean }`. Index `by_key`. `creditsUsed` is a denormalized counter updated inside `budget.reserve`/`record` so the guard is one read; `budget.rollup` recomputes it from the ledger to correct drift.

**demoPages**: `{ slug: string, html: string, version: number, updatedAt: number }`. Index `by_slug`.

### 4.2 Function map (public API surface)

| Function | Type | Visibility | Summary |
|---|---|---|---|
| `sites.add` | mutation | public | Validates and normalizes URL, quota, inserts site, schedules `discoveryActions.discoverSite`. |
| `sites.list`, `sites.get` | query | public | Reactive. |
| `sites.selectPages` | mutation | public | Enforces `PAGE_LIMIT` 12, flips status to `baselining`, schedules `captureBaseline`. |
| `sites.requestRescan` | mutation | public | 60 s cooldown and daily quota, schedules `internal.scanActions.runSite`. |
| `changes.list` | query | public | Paginated by `detectedAt` desc, optional `siteId`, `severity`, `stackOnly`. |
| `changes.search` | query | public | `withSearchIndex("search_text", q => q.search("searchText", text).eq(...))`, `take(25)`. |
| `changes.get` | query | public | Change plus alerts plus page and site. |
| `changes.acknowledge` | mutation | public | Inserts `acks`. |
| `stacks.get`, `stacks.upsert` | query, mutation | public | My stack. |
| `notify.saveChannel`, `notify.setEnabled` | mutation | public | Alert channel setup. |
| `notify.startConnect`, `notify.refreshConnection` | action | public | Composio connect flow. |
| `budget.status` | query | public | Meter data. |
| `seed.loadDemo`, `seed.simulateBreakingChange` | mutation | public, guarded by `DEMO_ENABLED` env | Demo workspace. |
| `scan.enqueueDueSites` | mutation | internal | Cron target. |
| `scanActions.runSite`, `scanActions.pollBatch` | action | internal | Scan. |
| `extractActions.extractChange` | action | internal | JSON extraction. |
| `notifyActions.sendAlert` | action | internal | Alert delivery. |
| `budget.reserve`, `budget.record` | mutation | internal | Guard and ledger. |

Convention: every function has `args` and `returns` validators. Public functions that take `ownerKey` re-check it against `owners`.

## 5. Why each technology

| Choice | Why | Alternatives rejected |
|---|---|---|
| **Firecrawl** | One API covers discovery (`map`), bulk baseline (`crawl`), page-level diffing (`changeTracking` with `git-diff`, snapshots stored for us and do not expire [V]), structured extraction (`json` format) and web search. Replaces a headless-browser fleet, a diff store and an HTML-to-markdown pipeline. Markdown comparison removes most HTML noise. Tags give separate histories per environment [V]. | Own Playwright scraper (cost and time), RSS (no feed on many docs), Firecrawl Monitor (free-plan availability unverified [U], and scheduling belongs in Convex for the Build Break proof), `/extract` (removed Dec 17 [V]) |
| **Convex** | Reactive queries give the live timeline with no polling or WebSocket code. Crons and the scheduler give timers and retry without a queue service. Actions are the right place for side effects. Search indexes give the history search feature natively [V]. TypeScript end to end. Free plan covers the build [V]. | Postgres + Redis + worker + SSE (four systems), Firebase (weaker typed search, no cron-to-function model) |
| **Vite + React + TS** | Fast dev loop, first-class Convex React hooks (`useQuery`, `usePaginatedQuery`), static output deployable anywhere. | Next.js (SSR not needed, Sentry React guide for SPAs fits Vite directly [V]) |
| **Composio (`@composio/core`)** | Managed OAuth and token refresh for the user's own GitHub and Slack. One SDK for both channels instead of two OAuth apps. The free plan lists 10,000 tool calls a month and no card [V], far above alert volume. | Direct GitHub App + Slack App (two OAuth implementations, hosting a callback and token store in 4 days), incoming webhook only (not a partner proof) |
| **Sentry** | Browser errors and action errors in one place with release tags. Convex's built-in exception reporting integration needs a Pro plan [V], so the app calls the Sentry SDK itself and stays on free tiers. Developer plan is free for one user (5,000 errors per research notes) **[U]**. | Console logs only (invisible failures in cron runs), Convex log streams (also a paid integration **[U]**) |

Design decisions worth recording:
1. **Two-phase detection, one-phase cost.** Cheap detection (1 credit per page, `git-diff`) runs everywhere. Expensive extraction (5 credits) runs only when Firecrawl says `changed`. This is the main credit lever (PRD G2, G4).
2. **Do not use `changeTracking` `json` mode.** It costs 5 credits per page for every scrape including unchanged ones [V]. Using `git-diff` plus a separate JSON scrape only on changed pages is cheaper whenever fewer than 4 of 5 pages change.
3. **Extraction re-scrape omits `changeTracking`.** So the stored comparison snapshot is advanced only by the detection scrape. **[U]** Confirm a non-tracking scrape does not move the baseline (docs say snapshots are stored per scrape with the `changeTracking` format enabled, which implies it does not).
4. **Convex stores hashes and excerpts, not page bodies.** Firecrawl is the system of record for page snapshots [V persistent].
5. **Our own dedupe and lock.** Convex does not auto-retry actions [V], so every action is written to be re-run safely.

## 6. Deployment topology

```mermaid
flowchart LR
    subgraph Client
      B[Browser SPA]
    end
    subgraph Static[Static host - free tier]
      S[Vite build: index.html + assets]
    end
    subgraph ConvexCloud[Convex Cloud - Free plan]
      D[(Database + search indexes)]
      F[Functions: queries, mutations]
      N[Node actions]
      C[Crons + scheduler]
      H[HTTP router /demo/changelog]
    end
    FC[Firecrawl API]
    CO[Composio API]
    GH[GitHub]
    SL[Slack]
    SE[Sentry]
    B -->|HTTPS| S
    B <-->|WebSocket sync| F
    F <--> D
    C --> N
    N --> FC
    N --> CO
    CO --> GH
    CO --> SL
    B -.errors.-> SE
    N -.errors.-> SE
    FC -->|fetches| H
```

- **Environments.** `dev` (local, `npx convex dev`, tag `driftwatch-dev`) and `prod` (Convex production deployment, tag `driftwatch-prod`). The demo site uses tag `driftwatch-demo` in both.
- **Frontend hosting.** **[U]** Build output is static, so any free static host works. Convex can also host static files (self-hosting) but this was not verified. The live URL decision is made on day 4. No deploy or signup is part of this documentation task.
- **Secrets.** Set in the Convex dashboard environment variables (server) and `.env.local` (local, gitignored). `.env.example` contains placeholders only.

| Variable | Where | Used by |
|---|---|---|
| `VITE_CONVEX_URL` | client | `src/main.tsx` |
| `VITE_SENTRY_DSN` | client | `src/sentry.ts` |
| `FIRECRAWL_API_KEY` | Convex env | `convex/firecrawlClient.ts` (SDK also reads this name by default [V]) |
| `COMPOSIO_API_KEY` | Convex env | `convex/notifyActions.ts` |
| `SENTRY_DSN` | Convex env | `convex/lib/sentryNode.ts` |
| `SENTRY_ENVIRONMENT` | Convex env | same |
| `CHANGE_TAG` | Convex env | `driftwatch-prod` / `driftwatch-dev` |
| `DEMO_ENABLED` | Convex env | `convex/seed.ts` |
| `DEMO_BASE_URL` | Convex env | public URL of `/demo/changelog` so Firecrawl can reach it |

The demo page must be publicly reachable for Firecrawl to scrape it, so it is served by the deployed Convex HTTP router (`https://<deployment>.convex.site/demo/changelog`, **[U]** confirm the site URL form in the dashboard). It cannot be tested against `localhost` because Firecrawl fetches from its own network.

### 6.1 Capacity estimate (free tiers)

Assumptions: 5 sites, 12 pages each watched, 12 h cadence, build week of 7 days plus judging window.

- Firecrawl: see the credit budget table below. Rate limit 10 scrapes per minute [V], so 60 pages take at least 6 minutes. Sites are scanned sequentially via the scheduler with a 30 s gap.
- Convex function calls: crons about 3,500 a month in total (BACKEND 10.3, four jobs), per scan about 5 sites x (1 action + 60 page mutations + polling about 20) = about 500 per scan, 1,000 per day. Month total about 30k, well under 1M [V]. Reactive subscriptions count as function calls on updates only.
- Convex action compute: Node action 512 MiB [V]. A 90 s action uses about 0.0125 GB-hours at 512 MiB. 5 sites x 2 scans x 0.0125 = about 0.13 GB-hours per day, about 4 per month, under 20 [V].
- Database: change rows about 8 KB (diff up to 20 KB worst case), 500 rows = about 4 MB to 10 MB. Far under 0.5 GB [V].

### 6.2 Firecrawl credit budget (matches the research notes, corrected)

| Item | Count | Credits |
|---|---|---|
| Map, 5 sites (+4 spare for re-discovery) | 9 | 9 |
| Baseline, 5 sites x up to 12 pages | 60 | 60 |
| Demo site baseline | 1 | 1 |
| Rescans: 60 pages x 2 per day x 4 days | 480 | 480 |
| Extraction on changed pages: 25 changes x 5 | 25 | 125 |
| Migration search: 6 queries x 2 | 6 | 12 |
| Smoke tests and retries buffer | n/a | 40 |
| **Total** | | **about 727** |

This is above the PRD target of 600 (NFR-1) if all 60 pages are rescanned twice daily. The plan therefore sets defaults to lower the load: 8 pages per site in presets (40 pages), 12 h cadence until the end of Dec 18 and 24 h afterwards (a dashboard edit of `scanIntervalHours`, DEPLOYMENT 8), the demo site manual-only. This section is the upper bound: 40 pages at 12 h for four days is about 570 credits. The planned spend is the day-by-day table in CREDIT_BUDGET 8, **412 credits** (6 scans over 4 days, not 8). CREDIT_BUDGET wins. The hard stop at 850 and reserve of 150 stay as in PRD FR-BUDGET. The research note's earlier total (about 520) assumed 30 pages and 2 scans per day for 4 days.

## 7. Failure modes and handling

| # | Failure | Detection | Handling | User-visible result |
|---|---|---|---|---|
| F1 | Firecrawl 429 (rate limit 10 per min or queue full) | HTTP 429 from SDK | Exponential backoff 5 s, 15 s, 45 s inside the action. After 3 tries record page `error`, reschedule site in 15 min | Page shows "Retrying", no data loss |
| F2 | Free credits exhausted (402 or ledger guard) | `BUDGET_EXCEEDED` or HTTP 402 | Set site `paused_budget`, stop cron enqueue, Sentry warning | Budget banner, manual rescans disabled |
| F3 | Firecrawl returns error status or empty markdown for a page | `metadata.statusCode >= 400` or empty | `pageStatus: "error"`, `consecutiveErrors++`. After 3 consecutive 404s mark `removed` and create a `removed` change | Badge on page |
| F4 | Page is JS-heavy or bot-blocked, content partial | Markdown shorter than 30% of last hash source length with status 200 **[U heuristic]** | Do not create a change. Flag `suspect`, retry once with `waitFor` **[U]** option, then skip | "Scrape looks incomplete" note |
| F5 | Noisy diff (dates, nav, banners) | `diffFilter` leaves under 20 chars | Treat as `same`, increment `suppressedChanges` | None |
| F6 | JSON extraction fails or times out | Error or schema validation fails | `extractionStatus: "failed"`, rules classifier supplies severity, raw diff still shown | Chip "Auto-summary unavailable" |
| F7 | Model invents a claim | `evidenceQuote` not a substring of source | Drop item, increment `droppedItems` | Item not shown |
| F8 | Convex action hits 10-minute limit [V] | Long batch | Polling is resumable: `pollBatch` reschedules itself every 10 s for up to 5 min, then yields and reschedules at 60 s. Run state is in `scanRuns` | Progress bar continues |
| F9 | Action crashes midway (no automatic retry [V]) | Run stays `running` past lock TTL | `scanLockUntil` expires. Next cron picks the site again. `applyPageResult` is idempotent via `dedupeKey` | None |
| F10 | Duplicate change from overlapping scans | Same `dedupeKey` | Insert skipped | None |
| F11 | Batch job lost (results expire after 24 h [V]) or never completes | `getBatchScrapeStatus` 404 or stuck | Mark run `failed`, release lock, next scan starts a fresh batch. The Firecrawl snapshot is unchanged, so no change is lost: the next scan still diffs against the last stored snapshot | None |
| F12 | Composio not connected, token revoked or toolkit error | `connection: "error"` or tool `successful: false` | Retry 3 times (1, 5, 30 min). Then `alerts.status: "failed"`, channel marked `error` | Banner "Reconnect GitHub" |
| F13 | GitHub issue creation fails on labels or repo permissions | Tool error text | Retry once without labels. If repo not found or forbidden mark channel `error` | Banner |
| F14 | Alert flood (many high-severity changes) | `alertsToday >= 10` | Skip with `rate_limited`, show in UI | "Alerts paused today" |
| F15 | Alert sent but the mark-sent mutation fails | Next retry sees `pending` | Before sending, search the repo for an open issue with the change's `dedupeKey` embedded in the body footer **[U]** needs a Composio search action; fallback accepts a rare duplicate and documents it | Rare duplicate issue |
| F16 | Site moves or redirects | Final URL differs | Store `canonicalUrl`, keep watching, log note | None |
| F17 | Discovery finds nothing useful | map returns 0 links or all low rank | Use preset seed URLs or root URL only, set `discoveryNote` | Message prompts manual URLs |
| F18 | Hostile or invalid user URL | `normalizeUrl` rejects (private IP, scheme) | `INVALID_URL` error, no credits spent | Form error |
| F19 | Convex free-plan cap reached (hard caps on Free per research **[U]**) | Function errors | Sentry alert, cron backs off, UI shows read-only data | Degraded but readable |
| F20 | Sentry unavailable or flush slow in a short action | `flush(2000)` timeout | Never throw from Sentry code, log to Convex logs as fallback | None |
| F21 | Clock or timezone mistakes in schedule | n/a | All Convex cron times are UTC [V]. App stores epoch ms and renders local | None |
| F22 | Firecrawl API shape drift or SDK upgrade | Type errors in `firecrawlClient.ts`, smoke test fails | All calls isolated in one module with runtime shape checks. Pin SDK version in `package.json` | Build fails early |
| F23 | `/extract` accidentally called | CI grep | Check fails the build | n/a |
| F24 | Demo page edited but Firecrawl cached old content | `same` returned after an edit **[U]** cache behaviour | Demo scrape passes `maxAge: 0` **[U]** option name | Demo reliable |
| F25 | Anonymous key stolen | Abuse symptoms | Quotas per key plus global budget. No sensitive data stored per key | Limited blast radius |

## 8. Security notes
- Secrets only in Convex env and `.env.local`. The client never holds `FIRECRAWL_API_KEY` or `COMPOSIO_API_KEY`.
- All Firecrawl and Composio calls are in actions. No public function returns tokens.
- Output sanitation before GitHub or Slack: strip control characters, cap 6,000 chars for body, wrap diff in a fenced block with a fence longer than any backtick run in the content.
- Content from scraped pages is never executed or rendered as HTML.
- Sentry: `dataCollection` off for user info, cookies and query params, no request bodies, scrub query params.

## 9. Testing and verification plan
| Layer | Tests |
|---|---|
| Unit (Vitest) | `normalizeUrl`, SSRF guard, `diffFilter`, `rules.classify`, `mergeSeverity`, dedupe key, extract validation (substring check), budget estimates, issue body builder (fence escaping). |
| Convex function tests (`convex-test`) | `applyPageResult` for each `changeStatus`, idempotent replay, `createAlertIfNeeded` uniqueness, `budget.reserve` thresholds, `sites.selectPages` limit. **[U]** package and API surface check on day 1. |
| Contract smoke (manual, 10 credits) | One map, one scrape with `changeTracking` twice (expect `new` then `same`), edit demo page (expect `changed` and a `diff`), one JSON scrape. Record the real response shapes in `docs/firecrawl-samples/` and update this file where they differ. |
| Repo guard | `scripts/check-no-extract.sh` greps for the removed endpoint in `convex/` and `src/`. |
| End-to-end demo | Run `seed.simulateBreakingChange`, rescan, watch feed update, confirm GitHub issue. |

## 10. Open items summary (all [U])
1. Option shapes in SDK v4 (`crawl.scrapeOptions`, `maxAge`, `waitFor`, `onlyMainContent` default).
2. Composio TypeScript call path and exact tool slugs and argument names.
3. Whether a scrape without `changeTracking` leaves the tracked baseline unchanged.
4. Search credit with no `scrapeOptions`.
5. Sentry flush behaviour inside Convex Node actions.
6. Live URL hosting and the Convex HTTP site URL form.
7. Free-credit refresh and Sentry Developer plan numbers.
