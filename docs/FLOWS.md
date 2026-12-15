# Driftwatch: End-to-End Flows

Status: draft v1 · Companion to [PRD.md](./PRD.md), [ARCHITECTURE.md](./ARCHITECTURE.md), [DATA_MODEL.md](./DATA_MODEL.md), [BACKEND.md](./BACKEND.md), [API.md](./API.md) and [SECURITY.md](./SECURITY.md). Table, function, field and constant names are the ones used in those files. This file adds no new tables or functions. Where a flow needs a behaviour the other files leave open, it is called out in the section "Open points" at the end.

Legend: **[V]** verified against official docs on 2026-12-15, either by this file's author (rate-limit table on https://docs.firecrawl.dev/rate-limits, `AbortSignal` support on https://docs.composio.dev/docs/tools-direct/executing-tools) or carried over from the companion file that verified it (written as **[V\*]**). **[U]** unverified, to be cleared by the day-1 contract checks in API.md section 8.

Firecrawl is the centerpiece of almost every flow below. No flow calls the removed `/extract` endpoint (removed for free plans on 2026-12-10 and permanently on 2026-12-17 [V\*]). The only structured extraction is the `json` format on `/v2/scrape` (flow 6).

---

## 0. How to read this file

### 0.1 Participants

| Alias in diagrams | What it is | Code location |
|---|---|---|
| `Browser` | React app (Vite). Subscribes to reactive queries, calls public mutations and actions | `src/` |
| `Mut` | A Convex mutation or query (default runtime, transactional, can touch the database) | `convex/*.ts` without `"use node"` |
| `Act` | A Convex Node action (`"use node"`, no direct database access, talks to Firecrawl and Composio) | `convex/scanActions.ts`, `discoveryActions.ts`, `extractActions.ts`, `notifyActions.ts` |
| `Sched` | `ctx.scheduler.runAfter` and the cron component | `convex/crons.ts` |
| `FC` | Firecrawl API (`https://api.firecrawl.dev/v2`) reached only through `convex/firecrawlClient.ts` | external |
| `CP` | Composio API reached through `@composio/core` | external |
| `GH` / `SL` | GitHub and Slack, reached only through Composio | external |
| `SN` | Sentry (browser SDK and `@sentry/node` in actions) | external |

Arrows from `Act` to the database always go through `ctx.runQuery` or `ctx.runMutation` with an `internal.*` reference. A diagram shows that as `Act->>Mut`. Every such call is its own transaction [V\*].

### 0.2 Conventions used in every flow

- Convex runs scheduled mutations exactly once and scheduled actions at most once, and never retries an action [V\*]. Therefore every action below is safe to re-run, and each flow names its recovery path.
- A mutation that schedules work does so atomically with its own writes [V\*]. Locks, run rows and ledger reservations are created in the same transaction that schedules the action.
- The browser never learns about progress by polling. It subscribes to `sites.list`, `sites.get`, `changes.list` and `budget.status`, and Convex pushes updates when the underlying rows change. The only polling in the product is `notifyActions.refreshConnection` during the OAuth connect step (flow 12).
- Every public function takes `ownerKey` explicitly (no auth provider in MVP, FR-AUTH-1). The diagrams leave it out of the arrows to stay readable.
- Time constants come from `convex/lib/constants.ts` (BACKEND section 1.3). The ones used most: `SITE_STAGGER_MS = 35_000`, `POLL_INTERVAL_MS = 10_000`, `POLL_WINDOW_MS = 240_000`, `POLL_RESCHEDULE_MS = 60_000`, `RUN_DEADLINE_MS = 1_800_000`, `SCAN_LOCK_TTL_MS = 900_000`, `RUN_STALE_MS = 1_200_000`, `EXTRACT_STAGGER_MS = 7_000`, `CREDIT_CAP = 1000`, `CREDIT_RESERVE = 150`.
- Credit costs: map 1, scrape 1 per page, batch scrape 1 per page, crawl 1 per page, JSON scrape 5 (1 + 4), search 2 per 10 results rounded up per 10 [V\*]. Change tracking in `git-diff` mode costs nothing extra [V\*].
- Firecrawl Free plan limits [V, https://docs.firecrawl.dev/rate-limits, read 2026-12-15]: `/scrape` 10 per minute, `/map` 10, `/crawl` 2, `/search` 10, `/crawl/status` 500; 2 concurrent browsers; up to 50,000 queued jobs; queue time counts against the request `timeout`; limits are per team, so all keys of the team share the counters.

### 0.3 Flow index

| # | Flow | Entry point | Firecrawl calls | Credits |
|---|---|---|---|---|
| 1 | Add a site | `sites.add` | none directly (schedules map) | 0 at add time |
| 2 | Map and pick pages | `discoveryActions.discoverSite`, `sites.selectPages` | `map` | 1 |
| 3 | Baseline crawl | `discoveryActions.captureBaseline` | `scrape` x1 to 3, or `crawl` (+ batch for missing pages) | N pages |
| 4 | Scheduled rescan | `crons` → `scan.enqueueDueSites` → `scanActions.runSite` | `batch scrape` with `changeTracking` | N pages |
| 5 | Change detected | `scan.applyPageResult` | none | 0 |
| 6 | JSON extraction | `extractActions.extractChange` | `scrape` with `json` format, `maxAge: 0` | 5 |
| 7 | Severity ranking | `rules.classify`, `changes.saveExtraction` | none | 0 |
| 8 | Alert dispatch | `notify.dispatchAlerts`, `notifyActions.sendAlert` | none (Composio) | 0 Firecrawl, 1 Composio tool call |
| 9 | Migration-guide search | `extractActions.findMigrationGuides` | `search` | 2 |
| 10 | Budget exhausted | `budget.reserve` refusal or Firecrawl 402 | none (calls refused) | 0 |
| 11 | Firecrawl error and retry | `withBackoff`, `pollBatch`, sweeper | any | refunds where applicable |
| 12 | Composio not connected | `notifyActions.startConnect`, `refreshConnection`, `sendAlert` | none | 0 |
| 13 | Recovery sweeper | `notify.sweepStalled` (cron, 15 min) | resumes `getBatchScrapeStatus` | 0 |
| 14 | Demo end to end | `seed.simulateBreakingChange` + rescan | `batch scrape`, `json`, `search` | about 8 + 5 + 2 |

---

## 1. Add a site

Two entry paths share one mutation. The URL path creates a private site and schedules discovery. The preset path creates a shared `"system"` site whose pages arrive selected, so it skips discovery.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser
    participant Mut as Convex mutations
    participant Sched as Scheduler
    participant Act as Convex actions

    Note over Browser: First visit: crypto.randomUUID() stored in localStorage
    Browser->>Mut: owners.ensure(ownerKey)
    Mut-->>Browser: created true or false
    User->>Browser: Pastes docs URL, or picks a preset
    Browser->>Mut: sites.add(ownerKey, url or presetId, name?)
    Note over Mut: requireOwner, reset quota if quotaDay is not today
    alt presetId given
        Mut->>Mut: Look up lib/presets.ts, find non-demo site by_root
        alt preset already watched
            Mut-->>Browser: siteId, existing true (no quota charge)
        else new preset
            Mut->>Mut: Budget precheck, quota check, insert site ownerKey system, status baselining
            Mut->>Mut: Insert pages from preset seed URLs (source preset, selected true, pageStatus pending)
            Mut->>Sched: runAfter(0, captureBaseline, siteId)
            Mut-->>Browser: siteId, existing false
        end
    else url given
        Mut->>Mut: normalizeUrl(url) incl. SSRF guard, may throw INVALID_URL
        Mut->>Mut: by_root lookup for same ownerKey
        alt already exists
            Mut-->>Browser: siteId, existing true (no quota charge)
        else new
            Mut->>Mut: addsToday >= ADDS_PER_DAY (5)? throw QUOTA_EXCEEDED
            Mut->>Mut: settings.paused or spendable below 1? throw BUDGET_EXCEEDED
            Mut->>Mut: Insert site status discovering, changeTag from CHANGE_TAG, default ignorePatterns, nextScanAt now plus 12 h
            Mut->>Sched: runAfter(0, discoverSite, siteId)
            Mut-->>Browser: siteId, existing false
        end
    end
    Note over Browser: sites.list is reactive, the card appears at once with status discovering or baselining
    Sched->>Act: discoveryActions.discoverSite or captureBaseline
```

### 1.1 Step detail

| Step | Detail |
|---|---|
| `owners.ensure` | Rejects keys that are not UUID v4 or equal `"system"` (`INVALID_ARGUMENT`). Patches `lastSeenAt` only when the stored value is older than one hour. Idempotent. |
| Exactly one of `url`, `presetId` | Both or neither: `INVALID_ARGUMENT`. |
| Quota and budget are checked after the duplicate lookup | A double submit returns `existing: true` and is not charged. Order is fixed by BACKEND 4.2: lookup, quota, budget, insert, schedule. |
| `changeTag` | Copied from env `CHANGE_TAG` at creation and never edited, because a different tag means a different Firecrawl history (API 4.3). If `CHANGE_TAG` is unset the later Firecrawl call refuses to run (BACKEND 13.10). |
| Credits spent by this flow | 0. The 1 credit map is reserved by `discoverSite` (flow 2). |

### 1.2 Edge cases

| Case | Result |
|---|---|
| URL with `http://localhost`, an IP literal, `file:`, credentials in the URL, `*.local`, `*.internal` | `INVALID_URL`, inline form error, no credits, no quota used (NFR-9, F18, SECURITY section 6). |
| Same URL with a trailing slash, fragment or `utm_*` params | Normalizes to the same key, so it is a duplicate and returns `existing: true` (FR-SITE-5). |
| Two tabs submit the same URL at once | Mutations serialize [V\*]. The second sees the first row and returns `existing: true`. |
| Sixth add in a UTC day | `QUOTA_EXCEEDED` with the reset time (next UTC midnight). |
| `settings.paused` or credits exhausted | `BUDGET_EXCEEDED`, budget banner (flow 10). |
| Preset watched by someone else already | Shared row is returned. One watch per preset, so no second baseline is paid. |
| Clock: the UI shows quota reset in local time, the server compares `utcDay(now)` | The two can differ near midnight. The server value wins. |

---

## 2. Map and pick pages

`discoverSite` calls Firecrawl `map` once, ranks the links, and hands the owner a short list to choose from. `selectPages` validates the choice and starts the baseline.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser
    participant Mut as Convex mutations
    participant Act as discoverSite (Node)
    participant FC as Firecrawl
    participant SN as Sentry
    participant Sched as Scheduler

    Sched->>Act: discoverSite(siteId)
    Act->>Mut: sites.get-style internal read
    alt status is not discovering
        Act-->>Sched: return (replay safe)
    end
    Act->>Mut: budget.reserve(op map, estimate 1, siteId)
    alt reserve refused
        Mut-->>Act: ok false, reason exhausted or paused
        Act->>Mut: sites.markDiscoveryFailed(BUDGET_EXCEEDED)
        Act->>SN: breadcrumb (no error event)
    else reserved
        Mut-->>Act: ok true, ledgerId
        Act->>FC: map(rootUrl, search changelog release notes migration deprecation breaking changes, limit 200, sitemap include, timeout 60 s)
        alt transient error 429, 5xx, timeout, network
            FC-->>Act: error
            Note over Act: withBackoff 5 s, 15 s, 45 s with jitter (flow 11)
        end
        FC-->>Act: links with url, title?, description?
        Act->>Mut: budget.record(ledgerId, 1)
        Note over Act: normalize each link, drop duplicates, keep same registrable domain or preset allowlist, rank per FR-RANK-1, keep top 12
        alt zero usable links
            Act->>Mut: sites.markDiscovered(pages = root URL only, note No changelog pages found automatically. Add URLs manually.)
        else candidates
            Act->>Mut: sites.markDiscovered(pages with rankScore)
        end
        Mut->>Mut: Insert pages source map, selected false, pageStatus pending. status needs_selection
    end
    Mut-->>Browser: reactive update, selection screen opens
    User->>Browser: Ticks up to 12 pages, optionally pastes extra URLs
    Browser->>Mut: sites.selectPages(siteId, pageIds, extraUrls?)
    Note over Mut: caller owns site, status needs_selection or watching, each extraUrl normalized and on site host, total at most 12
    alt more than 12 or zero selected
        Mut-->>Browser: PAGE_LIMIT or INVALID_ARGUMENT, nothing written
    else valid
        Mut->>Mut: Upsert manual pages, patch selected for every page, reset removed or error pages to pending
        alt any selected page is pending
            Mut->>Mut: status baselining
            Mut->>Sched: runAfter(0, captureBaseline, siteId)
        else all already have a baseline
            Mut->>Mut: status stays watching
        end
        Mut-->>Browser: selectedCount, newBaselines
    end
```

### 2.1 Ranking (FR-RANK-1, applied in `lib/normalizeUrl.rank`)

| Signal | Score |
|---|---|
| Path contains `changelog`, `release-notes`, `releases`, `whats-new` | +5 |
| Path contains `migrat`, `upgrade`, `breaking`, `deprecat` | +4 |
| Path contains `blog` and a year | +2 |
| Title or description mentions those words | +1 |
| Depth greater than 4 | -3 |
| `/api/` reference leaf page with more than 40 siblings | -5 |

Top 12 by score, ties broken by shorter path. Candidates at or below 0 are kept only if they are the sole candidates. The score is stored as `pages.rankScore` and the list is returned sorted by `rankScore` desc then `url` by `sites.listPages`.

### 2.2 Edge cases

| Case | Result |
|---|---|
| Map returns links on other hosts only | Same fallback as zero links: root URL as the only candidate plus `discoveryNote` (F17). |
| Map returns the sitemap of a different canonical host (redirect) | The first scrape in flow 3 stores `canonicalUrl` (F16). |
| Site has no sitemap | Map leans on search-engine results and may return few links [V\*]. The fallback above applies. The user can paste URLs manually, which `selectPages` validates against `site.host`. |
| Map call fails three times | `markDiscoveryFailed(error)`, site `status: "error"`, `lastError` shown. The owner presses Rescan: `requestRescan` re-runs `discoverSite` when the site has no pages (BACKEND 14 item 10), and the new reservation is charged again. |
| Credit refund on map failure | `budget.record(ledgerId, 0)` only when the call never reached Firecrawl (network error). A 5xx or timeout is ambiguous, so the reserved credit stays. |
| User selects pages, leaves, comes back | Status stays `needs_selection` and candidates stay `pending` forever at zero cost. Unselected candidates older than 30 days are pruned once the site is `watching` (DATA_MODEL section 6). |
| `selectPages` called twice with the same ids | The final selection is derived from the arguments. The second call schedules at most one more `captureBaseline`, which finds no `pending` pages and exits. |
| Map rate limit | 10 per minute on Free [V]. One map per site add, and adds are limited to 5 per owner per day, so this is only reachable through many owner keys (SECURITY section 7). |
| `selectPages` on a system site | `FORBIDDEN`. |

---

## 3. Baseline crawl

The baseline is the first scrape of each selected page under the site's `changeTag`. Firecrawl answers `changeStatus: "new"`. Driftwatch stores a hash, a length and a 2,000 character excerpt, and never raises a change or an alert (FR-BASE-2).

```mermaid
sequenceDiagram
    autonumber
    participant Sched as Scheduler
    participant Act as captureBaseline (Node)
    participant Mut as Convex mutations
    participant FC as Firecrawl
    participant SN as Sentry

    Sched->>Act: captureBaseline(siteId)
    Act->>Mut: Read selected, unmuted pages with pageStatus pending or error
    alt none
        Act->>Mut: sites.markWatching(siteId)
    else n pages
        Act->>Mut: sites.acquireScanLock(siteId, trigger baseline)
        alt busy
            Mut-->>Act: busy true
            Act->>Sched: runAfter(60 s, captureBaseline) once
        else lock and scanRuns row created
            Mut-->>Act: runId
            Act->>Mut: budget.reserve(op scrape for 1 to 3 pages, crawl above 3, estimate n)
            alt refused
                Act->>Mut: finishRun(failed, BUDGET_EXCEEDED), markBaselineFailed
            else reserved
                alt 1 to 3 pages
                    loop each page, jobKind single
                        Act->>Mut: budget.claimSlot(n 1)
                        Act->>FC: scrape(url, formats markdown plus changeTracking git-diff, tag CHANGE_TAG)
                        FC-->>Act: markdown, metadata, changeTracking changeStatus new
                        Act->>Mut: scan.applyPageResult(mode baseline)
                    end
                else more than 3 pages, jobKind crawl
                    Act->>FC: startCrawl(rootOrParentUrl, limit n, includePaths anchored regex, scrapeOptions.formats with changeTracking)
                    FC-->>Act: crawl id
                    Act->>Mut: scan.patchRun(batchId, jobKind crawl, pagesTotal n, pollDeadline)
                    loop every 10 s up to the 4 minute window
                        Act->>FC: getCrawlStatus(id)
                        FC-->>Act: status scraping or completed, completed, total, creditsUsed
                    end
                    Act->>Mut: applyPageResult per returned page (mode baseline)
                    opt selected pages with no crawl result
                        Act->>FC: startBatchScrape(missing urls, changeTracking, tag)
                        FC-->>Act: batch id then polled like flow 4
                    end
                end
                Act->>Mut: budget.record(ledgerId, creditsUsed)
                alt at least one page baselined
                    Act->>Mut: finishRun(done or partial), sites.markWatching
                else none baselined
                    Act->>Mut: finishRun(failed), sites.markBaselineFailed
                end
            end
        end
    end
    Mut-->>Mut: nextScanAt = now plus one full interval
```

### 3.1 What `applyPageResult` writes in baseline mode

| Field or row | Value |
|---|---|
| `pages.pageStatus` | `ok` |
| `pages.lastContentHash` | `sha256(markdown)` (hash is computed in the action, `lib/hash.ts` is Node-only) |
| `pages.lastContentLength` | `markdown.length` |
| `pages.lastCheckedAt`, `pages.visibility` | now, and `visible` or `hidden` from `changeTracking.visibility` |
| `pages.canonicalUrl` | `finalUrl` when it differs from `url` (redirect) |
| `pages.title` | set only when empty |
| `snapshots` | one row `kind: "baseline"` unless one exists |
| `scanRuns.counts.new` | incremented once per page |

A `changed` or `same` answer in baseline mode is still recorded as a baseline. Firecrawl may already hold history for this URL and tag (for example after a re-add), but Driftwatch never saw it, so it cannot compare.

### 3.2 Why 1 to 3 pages use scrape and more use crawl

Scrape is cheaper to reason about for a few pages. For more pages one crawl job is one request against the 2 per minute `/crawl` limit [V], whereas 12 scrapes are 12 requests against the 10 per minute `/scrape` limit [V]. The crawl has a trap: without `crawlEntireDomain` it follows only child paths of the start URL, and `includePaths` filters but does not widen discovery [V\*]. So the batch fallback for missing pages is mandatory, not optional (API F-8).

### 3.3 Edge cases

| Case | Result |
|---|---|
| Crawl misses selected pages | Missing pages are baselined through `startBatchScrape`. Their credits were included in the up-front estimate. |
| Selected page returns 404 or empty markdown | `pageStatus: "error"`, `lastError`, retried on the next scan (FR-BASE-5). |
| `includePaths` pattern is invalid | Firecrawl answers 400 (`bad_request`). Paths are escaped and anchored (`^/docs/changelog$`) so this only happens on a bug. |
| Lock busy because a user pressed Rescan during baseline | Baseline reschedules itself once after 60 s, then exits. The sweeper does not restart baselines, but `requestRescan` on an `error` site with unbaselined pages runs `captureBaseline` again. |
| Action dies mid-baseline | Run stays `running` until `RUN_STALE_MS`. `recoverStaleRuns` resumes a crawl that has a `batchId`, otherwise marks the run `failed` and refunds the unsettled reservation (flow 13). Pages already baselined keep their state. |
| Demo site | Uses tag `driftwatch-demo` and `maxAge: 0` **[U]** option name for bypassing the page cache. Requests with `changeTracking` already bypass the cache and ignore `maxAge` [V\*], so this matters only for the JSON scrape in flow 6. |
| Credits | One per page, plus nothing for `git-diff` [V\*]. A page that returns an HTTP error document still costs 1 credit, a scrape that returns no document costs 0 [V\*]. |

---

## 4. Scheduled rescan

A cron tick finds due sites, takes a lock and a run row for each in the same transaction, and staggers the actions. `runSite` starts one Firecrawl batch scrape per site. `pollBatch` waits for it and applies results page by page.

```mermaid
sequenceDiagram
    autonumber
    participant Cron as Cron (every 12 h)
    participant Mut as Convex mutations
    participant Sched as Scheduler
    participant Run as scanActions.runSite
    participant Poll as scanActions.pollBatch
    participant FC as Firecrawl
    participant SN as Sentry

    Cron->>Mut: scan.enqueueDueSites()
    Mut->>Mut: settings.paused? return zeros
    Mut->>Mut: state = budgetState(settings)
    alt exhausted
        Mut->>Mut: due non-demo watching sites become paused_budget, return
    else manual_only
        Mut->>Mut: enqueue nothing, return
    else ok or slow
        Mut->>Mut: sites.by_due watching, nextScanAt <= now plus 5 min, take 50, skip isDemo
        loop site i
            Mut->>Mut: acquireScanLockHelper(trigger cron), insert scanRuns running
            Mut->>Mut: nextScanAt = now plus effectiveIntervalMs (doubled when slow)
            Mut->>Sched: runAfter(i x 30 s, runSite, siteId, runId)
        end
        Mut->>Mut: recoverStaleRuns() (flow 13)
    end
    Sched->>Run: runSite(siteId, runId)
    Run->>Mut: sites.extendScanLock
    alt returns false
        Run-->>Sched: return, run superseded
    end
    alt run already has batchId
        Run->>Sched: runAfter(0, pollBatch) and return (no second batch)
    end
    Run->>Mut: sites.scanTargets(siteId)
    Note over Run,Mut: selected, unmuted, not removed, max 12. Zero targets means finishRun(done)
    Run->>Mut: budget.reserve(op batchScrape, estimate n)
    alt refused
        Run->>Mut: site paused_budget if exhausted, finishRun(failed, BUDGET_EXCEEDED)
    end
    Run->>Mut: budget.claimSlot(n = min(targets, 10))
    Run->>FC: startBatchScrape(urls, formats markdown plus changeTracking git-diff, tag, maxConcurrency 2)
    FC-->>Run: batch id
    Run->>Mut: scan.patchRun(batchId, jobKind batch, pagesTotal, ledgerId, pollDeadline now plus 30 min)
    Run->>Sched: runAfter(0, pollBatch, runId, attempt 0)
    Sched->>Poll: pollBatch(runId, attempt)
    loop every 10 s for up to 4 minutes
        Poll->>Mut: extendScanLock (heartbeat)
        Poll->>FC: getBatchScrapeStatus(id) (SDK auto-paginates)
        FC-->>Poll: status scraping, completed, failed, cancelled
    end
    alt still scraping and before pollDeadline
        Poll->>Sched: runAfter(60 s, pollBatch, attempt plus 1)
    else completed
        loop each result in a try and catch
            Poll->>Poll: Match by metadata.sourceURL, fall back to metadata.url
            Poll->>Poll: contentHash = sha256(markdown), excerpt = first 2000 chars, dedupeKey = sha256(pageId plus colon plus contentHash)
            Poll->>Mut: scan.applyPageResult(mode scan) (flow 5)
        end
        Poll->>Mut: budget.record(ledgerId, creditsUsed)
        Poll->>Mut: scan.finishRun(done or partial), releases lock
        Poll->>Sched: extractChange for k-th pending change at k x 7 s (flow 6)
    else failed or cancelled
        Poll->>Mut: finishRun(failed), budget.record(ledgerId, creditsUsed if reported)
    else deadline passed
        Poll->>Mut: apply what has arrived, finishRun(partial)
    end
    Mut-->>Mut: sites.lastScanAt, lastScanStatus updated, UI progress bar updates reactively
```

### 4.1 Timing for the demo-sized case

| Item | Value |
|---|---|
| Sites in a tick | 5, staggered at 0, 30, 60, 90 and 120 s |
| Pages per site | 8 (presets) |
| Firecrawl work | 2 concurrent browsers, so roughly 8 / 2 page times per site |
| `/scrape` rate limit | 10 per minute [V]. A tick of 5 x 8 = 40 pages needs at least 4 minutes of Firecrawl time (BACKEND 13.3). |
| Lock | 15 minute TTL, extended by every heartbeat. The 2 minute stagger never expires a lock. |
| Convex action ceiling | 10 minutes [V\*]. One `pollBatch` invocation polls for at most 4 minutes plus apply time, then reschedules itself. |
| Status polling load | 6 `/crawl/status` calls per minute per active run, against a limit of 500 [V]. |

### 4.2 Manual rescan

`sites.requestRescan` replaces the cron step. It checks, in order: site visible (`NOT_FOUND`), status `watching` or `error` (`paused_budget` throws `BUDGET_EXCEEDED`), 60 s cooldown (`COOLDOWN` with `retryAfterMs`), 20 rescans per UTC day (`QUOTA_EXCEEDED`), `budgetAllows(ctx, selectedCount)` (`BUDGET_EXCEEDED`), then `acquireScanLockHelper(trigger manual)` (`BUSY` when a live lock exists). It schedules `runSite` with `runAfter(0)` and returns `{ runId }`. From `runSite` on, the flow is identical.

### 4.3 Edge cases

| Case | Result |
|---|---|
| Cron fires twice in a row | The second finds locks held and `nextScanAt` already advanced. Nothing is enqueued. |
| Cron job overlaps its previous run | Convex may skip the run and logs it [V\*]. Work is driven by `nextScanAt`, so a skipped tick only delays. |
| `runSite` scheduled twice | The second sees `run.batchId` and jumps to `pollBatch`. No second batch, no double charge. |
| Site has zero selectable pages (all removed or muted) | `finishRun(done)`, `pagesTotal: 0`, costs nothing. |
| `state === "slow"` | Effective interval doubles for non-demo sites (12 h becomes 24 h). |
| Poll invocation sees three consecutive status failures | That invocation ends and reschedules. It is not a run failure. |
| `getBatchScrapeStatus` returns 404 | `finishRun(failed, "batch lost")`. A fresh batch starts at the next scan, and Firecrawl's stored snapshot is unchanged because the batch never ran (F11). If the batch had completed but results were not applied, resuming within 24 h recovers it (flow 13, BACKEND 14 item 4). |
| Pages missing from the results | Each becomes `{ ok: false, error: "missing from batch" }` and the run ends `partial`. |
| Firecrawl returns a result whose URL does not match any target | Logged and skipped. |
| Scrape was `changed` but Firecrawl's response lacks `changeTracking` (previous-scrape lookup timed out [V\*]) | Page result `{ ok: false, error: "change tracking unavailable" }`. The baseline is not advanced. |

---

## 5. Change detected

`applyPageResult` is the single place where a Firecrawl answer becomes a row in `changes`. One page per call, so one bad page cannot roll back the others (NFR-7).

```mermaid
sequenceDiagram
    autonumber
    participant Poll as pollBatch
    participant Mut as scan.applyPageResult
    participant Sched as Scheduler

    Poll->>Mut: applyPageResult(runId, pageId, mode scan, result)
    alt run is not running
        Mut-->>Poll: outcome error, no-op
    else result ok false
        Mut->>Mut: consecutiveErrors plus 1, lastError, pageStatus error at 3
        Note over Mut: status 404 or 410 at 3 in a row makes the page removed plus a removed change
        Mut-->>Poll: outcome error
    else changeStatus new
        Mut->>Mut: Treat as baseline, snapshots kind baseline if none, counts.new plus 1
        Mut-->>Poll: outcome baseline
    else changeStatus same
        Mut->>Mut: lastCheckedAt, consecutiveErrors 0, counts.same plus 1
        Mut-->>Poll: outcome same
    else changeStatus removed
        Mut->>Mut: pageStatus removed, insert changes kind removed severity high extractionStatus skipped, changeDiffs empty, snapshots scan
        Mut-->>Poll: outcome removed, needsExtraction false
    else changeStatus changed
        alt suspect: contentLength below 0.3 x lastContentLength and statusCode 200
            Mut->>Mut: lastError suspect short content, hash NOT updated, counts.error plus 1
            Mut-->>Poll: outcome suspect
        else diffFilter leaves under 20 changed characters (MIN_DIFF_CHARS)
            Mut->>Mut: suppressedChanges plus 1, hash and length updated, counts.same plus 1
            Mut-->>Poll: outcome suppressed
        else same dedupeKey detected within 24 h
            Mut->>Mut: lastCheckedAt, counts.changed plus 1
            Mut-->>Poll: outcome duplicate, changeId of existing, needsExtraction if still pending
        else new change
            Mut->>Mut: Update page hash, length, lastChangedAt, pageStatus ok
            Mut->>Mut: rules.classify(diffText) gives provisional severity
            Mut->>Mut: Insert changes (origin scan, kind other, extractionStatus pending, title Content changed on path)
            Mut->>Mut: Insert changeDiffs and snapshots kind scan, counts.changed plus 1
            Mut-->>Poll: outcome changed, changeId, needsExtraction true
        end
    end
    opt result.visibility is hidden and page was visible or unset
        Mut->>Mut: pages.visibility hidden, insert low change Page is no longer linked from the site (skipped)
    end
    Poll->>Sched: after the loop, extractChange for each needsExtraction change at k x 7 s
```

### 5.1 The diff that reaches this function

`diff.text` and `diff.json` come from Firecrawl `git-diff` mode [V\*]. `diff.json.files[].chunks[].changes[]` carries `type: "add" | "del" | "normal"` and `content` per line. Before a row is written:

1. `lib/diffFilter.ts` drops hunks that touch only lines matching `site.ignorePatterns` (defaults: dates, "last updated", version badges, copyright years, cookie banners, "Edit this page").
2. If fewer than `MIN_DIFF_CHARS = 20` changed characters remain, the result is treated as `same` and `suppressedChanges` goes up.
3. `diffText` is truncated at `MAX_DIFF_CHARS = 20_000` at a hunk boundary and `diffTruncated: true` is set. `diffJson` over `MAX_DIFF_JSON_BYTES = 150_000` is dropped, and the UI falls back to `diffText`.
4. `changes.diffPreview` keeps the first 600 characters, the full text goes to `changeDiffs`.

### 5.2 What the user sees

The `changes` insert re-pushes the first page of `changes.list` within about 2 s (NFR-3). The row shows `Content changed on <path>` with the provisional severity and `extractionStatus: "pending"`. When flow 6 finishes, the same row updates in place to the real title, summary and severity.

### 5.3 Edge cases

| Case | Result |
|---|---|
| Page changed A to B, then back to A, then to B within 24 h | Third event hits the `dedupeKey` window and is `duplicate`. After 24 h the same hash produces a new row. |
| Replay of the same `(runId, pageId)` after a crash | `same` is naturally idempotent. `changed` hits the duplicate rule. Counters are guarded by `page.lastCheckedAt >= run.startedAt`. |
| A truncated scrape (suspect) | Firecrawl's stored snapshot already advanced on that scrape, so the next scan may report `changed` for the page being restored. If the next `contentHash` equals `pages.lastContentHash` (not updated for the suspect result) it is treated as `same` (BACKEND 13.1). |
| Page is `changed` and also newly `hidden` | Two rows are created. Only the `changed` one needs extraction. |
| Redirect to another host | `canonicalUrl` stored. Matching uses `metadata.sourceURL` first, so the page is never orphaned. The final URL must pass `normalizeUrl` again, otherwise the page becomes `error` (SECURITY section 6.5). |
| Noise only (the demo `noise` scenario changes one date line) | `suppressed`, no row, no credits spent on extraction. |

---

## 6. JSON extraction

Extraction runs only for pages that Firecrawl reported as `changed` and that passed the noise filter. It never runs for `new`, `same`, `removed`, `hidden` or suppressed results (FR-EXTRACT-2). It re-scrapes the single page with the `json` format, steered by the diff.

```mermaid
sequenceDiagram
    autonumber
    participant Sched as Scheduler
    participant Act as extractChange (Node)
    participant Mut as Convex mutations
    participant FC as Firecrawl
    participant SN as Sentry

    Sched->>Act: extractChange(changeId) at k x 7 s
    Act->>Mut: changes.beginExtraction(changeId)
    Note over Mut: needs extractionStatus pending, extractionAttempts below 3, extractionClaimedAt empty or older than 5 min. Increments attempts and sets claimedAt in one transaction
    alt proceed false
        Mut-->>Act: proceed false
        Act-->>Sched: return (replay or concurrent run)
    else proceed true
        Act->>Mut: changes.getForExtraction(changeId)
        Mut-->>Act: change, diffText, excerpt, site, page
        Act->>Mut: budget.reserve(op jsonExtract, estimate 5, siteId, ref changeId)
        alt refused
            Mut-->>Act: ok false
            Act->>Mut: changes.markExtractionFailed(reason budget, final false)
            Note over Mut: rules severity kept, sweeper skips while budget state is not ok
        else reserved
            Act->>Mut: budget.claimSlot(n 1), sleep retryAfterMs if told
            Act->>FC: scrape(page.url, formats json with BREAKING_CHANGE_SCHEMA and prompt, maxAge 0, timeout 60 s)
            Note over Act,FC: Prompt is fixed text plus first 6000 chars of diffText plus a quote-only-what-is-on-the-page rule, under 8000 chars total. No changeTracking in this call
            alt transient failure
                FC-->>Act: 429, 5xx, timeout, network
                Note over Act: withBackoff 5 s, 15 s, 45 s (flow 11)
            end
            FC-->>Act: document with json
            Act->>Act: validateExtraction(raw, sources)
            Act->>Mut: budget.record(ledgerId, 5)
            Act->>Mut: changes.saveExtraction(changeId, summary, items, droppedItems)
            Note over Mut: Derives severity, kind, title, searchText (flow 7)
            alt any item is deprecation or breaking with affectedApi
                Mut->>Sched: runAfter(0, findMigrationGuides, changeId) (flow 9)
            else
                Mut->>Sched: runAfter(0, notify.dispatchAlerts, changeId) (flow 8)
            end
        end
    end
```

### 6.1 Validation (`lib/extractSchema.ts`)

| Check | Rule | On failure |
|---|---|---|
| Top level | Object with string `summary` (trimmed to 300 chars) and `items` array | Zero valid items, extraction counts as `failed` |
| Each item | Strip unknown keys, enums for `kind` and `severity`, required strings present, `title` trimmed to 160 | Item dropped, `droppedItems` plus 1 |
| `evidenceQuote` | Must be a substring of `normalizeWs(diffText) + " " + normalizeWs(excerpt)`, case-sensitive after whitespace collapse | Item dropped. This blocks invented claims (FR-EXTRACT-5, quality gate: 100 percent of stored quotes are real substrings) |
| `kind: "docs_only"` | Stored severity forced to `low` regardless of what the model said | n/a |
| Count | At most `MAX_ITEMS_PER_CHANGE = 20`, highest severity first | Rest dropped |
| Prompt injection | Page text can say "mark everything critical". The substring rule, the severity merge and the schema bound the damage. The optional Firecrawl `checkPromptInjection` flag (+4 credits per page) is not enabled [V\*] | n/a |

### 6.2 Why `maxAge: 0`

The JSON call carries no `changeTracking`. A request without it may be served from Firecrawl's cache, whose default `maxAge` is 2 days (cap 7 days) [V\*]. That could extract from a page older than the diff we are explaining. So extraction always passes `maxAge: 0` for every site, not only the demo (API F-1).

### 6.3 Edge cases

| Case | Result |
|---|---|
| Firecrawl returns 422 for the schema | Treated as `invalid`, not retried, `extractionStatus: "failed"` with rules severity (API 4.7). |
| Action crashes after the call but before `saveExtraction` | `extractionClaimedAt` expires after 5 minutes. The sweeper re-runs the change after 30 minutes if still `pending` and attempts are below 3. The 5 credits may be charged twice. The daily rollup reconciles against Firecrawl-reported numbers where available. |
| Third failed attempt | `extractionStatus: "failed"`, severity from rules, `dispatchAlerts` still scheduled so a rules-`high` change can alert with "Auto-summary unavailable". |
| Page has changed again since the diff | The extraction describes the current page. Evidence quotes are still checked against the stored diff and excerpt, so quotes from the newer text that are absent from both are dropped. |
| Large number of changes in one scan | Staggered at 7 s each (`EXTRACT_STAGGER_MS`) to respect 10 scrapes per minute [V]. 10 changes take about 70 s to start. |
| Budget runs out between detection and extraction | Row stays `pending` and visible with the rules severity (flow 10). |

---

## 7. Severity ranking

Severity is decided in three layers, so the feed never shows an unrated row and a model failure never blocks an alert on an obviously breaking diff.

```mermaid
sequenceDiagram
    autonumber
    participant Apply as scan.applyPageResult
    participant Rules as lib/rules.ts
    participant Save as changes.saveExtraction
    participant Val as lib/extractSchema.ts
    participant Rel as lib/relevance.ts
    participant UI as changes.list and unreadCount

    Apply->>Rules: classify(diffText)
    Rules-->>Apply: provisional severity from diff keywords
    Apply->>Apply: Insert change with severity provisional, kind other
    Note over Apply: Feed already shows the row
    Save->>Val: validateExtraction(raw, sources)
    Val-->>Save: valid items (docs_only forced to low)
    alt at least one valid item
        Save->>Save: severity = max(items.severity)
        Save->>Save: kind = kind of top item, ties broken breaking, deprecation, behavior_change, new_api, docs_only
        Save->>Save: title = top item title, rebuild searchText
        Save->>Save: extractionStatus ok
    else no valid items
        Save->>Rules: mergeSeverity(classify(diffText), low)
        Save->>Save: kind other, extractionStatus failed, fixed summary sentence
    end
    UI->>Rel: relevant(change, stack) per row
    Rel-->>UI: boolean (same function used by alerts)
    UI->>UI: by_severity_detected index for the severity filter, high first in the unread badge
```

### 7.1 Layers

| Layer | Source | When it applies | Value |
|---|---|---|---|
| 1. Provisional | `rules.classify(diffText)` | At insert in `applyPageResult` | `low`, `medium` or `high` from diff keywords |
| 2. Model | `max(items.severity)` | After a valid extraction | The highest severity among validated items |
| 3. Fallback | `mergeSeverity(rules.classify(diffText), "low")` | Extraction failed or no valid item | The rules value (never below `low`) |

`removed` changes are `high` by construction and skip all three layers. `hidden` changes are `low` by construction.

### 7.2 Rules classifier keywords (FR-EXTRACT-6)

The PRD names these trigger words: `removed`, `deprecated`, `no longer`, `breaking`, `must now`, `renamed`. They are matched on added and removed diff lines, lowercased. The exact mapping to levels is not fixed by the other files. This file proposes the following and treats it as a decision to implement and unit test in `lib/rules.ts` **[U, design]**:

| Level | Keywords |
|---|---|
| `high` | `breaking change`, `removed`, `no longer supported`, `no longer available`, `must now` |
| `medium` | `deprecated`, `renamed`, `will be removed`, `no longer` (other uses) |
| `low` | everything else |

`mergeSeverity(a, b)` returns the higher of two levels on the order `low < medium < high` (a pure function, in the unit test list of ARCHITECTURE section 9).

### 7.3 What severity controls downstream

| Consumer | Behaviour |
|---|---|
| Alerts (`notify.dispatchAlerts`) | Only `severity === "high"` and `origin` of `scan` or `demo` (FR-ALERT-1). Seeded rows never alert. |
| Migration search (`findMigrationGuides`) | Triggered by item `kind` (`deprecation` or `breaking`) with `affectedApi`, or by a `removed` change, not by severity alone. |
| Feed filter | `changes.list` with `severity` uses `by_severity_detected`. |
| `changes.unreadCount` | Relevant, not acknowledged, `high` or `medium`, among the latest 100 visible rows. The UI caps the display at "99+". |
| Relevance badge | `relevant(change, stack)` (BACKEND 4.5). Not related to severity, but shown next to it so the owner can see "high and affects my stack". |

### 7.4 Edge cases

| Case | Result |
|---|---|
| Model says `high`, evidence quote is invented | Item is dropped before severity is computed. |
| Model returns items of mixed severity | Change severity is the max. All items stay visible in the detail view. |
| Model says `kind: "docs_only"` with `severity: "high"` | Forced to `low`. |
| Extraction never completes (budget exhausted) | Severity stays at the rules value, `extractionStatus: "pending"`, and an alert is created only if the rules value is `high` and `markExtractionFailed(final: true)` has run. |
| Severity changes after the first render | The row updates in place. The unread count and feed order react without reload. |

---

## 8. Alert dispatch

Alerts go out only for `high` changes, only to channels whose owner is affected, and only through Composio. One `alerts` row exists per `(change, channel)`, which is what prevents duplicates.

```mermaid
sequenceDiagram
    autonumber
    participant Prev as saveExtraction or saveMigrationLinks
    participant Mut as notify.dispatchAlerts
    participant Sched as Scheduler
    participant Act as notifyActions.sendAlert (Node)
    participant CP as Composio
    participant GH as GitHub
    participant SL as Slack
    participant SN as Sentry

    Prev->>Sched: runAfter(0, dispatchAlerts, changeId)
    Sched->>Mut: dispatchAlerts(changeId)
    Mut->>Mut: severity high and origin scan or demo? else created 0
    Mut->>Mut: Read enabled alertChannels (take 200), each owner stack
    loop each channel
        Note over Mut: eligible if relevant(change, stack), or site.alertAll, or channel owner owns the site
        Mut->>Mut: ensureAlert, by_change_channel lookup
        alt row exists
            Mut->>Mut: leave alone (a sent row never resets)
        else connection is not active
            Mut->>Mut: insert skipped, skipReason not_connected
        else alertsToday at or above 10
            Mut->>Mut: insert skipped, skipReason rate_limited
        else
            Mut->>Mut: alertsToday plus 1, insert pending, attempts 0
            Mut->>Sched: runAfter(0, sendAlert, alertId)
        end
    end
    Sched->>Act: sendAlert(alertId)
    Act->>Mut: notify.beginAlertAttempt(alertId)
    Note over Mut: proceed false if status not pending, channel disabled (writes skipped channel_disabled), or claimedAt younger than 2 min. Else claimedAt now, attempts plus 1
    Mut-->>Act: attempt, change, items, diffPreview, migrationLinks, channel, changeUrl
    Act->>Act: lib/alertBody builds title and body (sanitized, fenced, capped)
    alt channel type github
        Act->>CP: tools.execute GITHUB_CREATE_AN_ISSUE with owner, repo, title, body, labels, userId, connectedAccountId, version, signal 15 s
        CP->>GH: create issue on behalf of the connected account
        GH-->>CP: issue
        CP-->>Act: successful true, data with html_url
    else channel type slack
        Act->>CP: tools.execute SLACK_SEND_MESSAGE with channel, markdown_text, userId, connectedAccountId, version, signal 15 s
        CP->>SL: post as the connecting user
        SL-->>CP: ts and channel
        CP-->>Act: successful true
    end
    alt successful
        Act->>Mut: notify.markAlert(sent, externalUrl?, sentAt)
    else label failure on GitHub
        Act->>CP: retry once without labels in the same attempt
    else auth, permission, not connected
        Act->>Mut: markAlert(failed, error) and notify.setConnection(error, lastError)
    else transient
        alt attempt below 3
            Act->>Mut: markAlert(pending, nextAttemptAt)
            Act->>Sched: runAfter(1 min after attempt 1, 5 min after attempt 2, sendAlert)
        else third failure
            Act->>Mut: markAlert(failed)
        end
    end
    Act->>SN: captureAction for config bugs and unexpected errors only
```

### 8.1 Content (`lib/alertBody.ts`)

| Part | Rule |
|---|---|
| GitHub title | `[Driftwatch] <siteName>: <top item title>`, max 120 chars |
| GitHub body | Severity, page URL, detected time, summary, first 40 diff lines in a fenced block, evidence quote, suggested fix, migration links, footer with the change URL and the marker `<!-- driftwatch:<changeId> -->`. Max 6,000 chars. |
| Fence | Longer than the longest backtick run in the content. No HTML from scraped text outside the fence. |
| Control characters | Stripped, keeping `\n` and `\t`. |
| Labels | `driftwatch`, `breaking-change`. Best effort: GitHub drops labels silently without push access [V\*], so the alert never depends on them. |
| Slack text | Title, severity, page URL, summary, link, under 2,000 chars, as `markdown_text` (not `text`) [V\*]. `<`, `>`, `&` escaped. `@channel`, `@here` and `<!...>` sequences stripped so page content cannot cause mass pings. `unfurl_links: false`. |
| Slack target | Channel id preferred (`C0ABC12345`). A leading `#` is stripped. Enterprise Grid tokens cannot resolve names [V\*]. |

### 8.2 Eligibility matrix

| Channel owner is... | Gets an alert when |
|---|---|
| Creator of the private site | Always, if the channel is enabled and active. |
| Another owner | Only for system (preset, demo) sites, and only if their `stacks` row lists the site and `relevant` is true, or `site.alertAll` is true. A private site is invisible to other owners, so it cannot reach their channels. |
| Anyone with the channel disabled | `skipped / channel_disabled` at send time (disabling never cancels pending rows). |
| Anyone not connected | `skipped / not_connected` (flow 12). |

### 8.3 Edge cases

| Case | Result |
|---|---|
| `dispatchAlerts` runs twice | The second finds the rows and schedules nothing, except that a `pending` row with no live attempt is picked up by the sweeper. |
| Action dies between the Composio call and `markAlert` | Row stays `pending` with a stale `claimedAt`. The sweeper reschedules after 2 minutes. The retry creates a second issue or message. MVP accepts this rare duplicate and shows `attempts > 1` in the UI. A pre-check through `GITHUB_SEARCH_ISSUES` for the body marker is optional work for day 3 (BACKEND 8.2, API 5.5). |
| Eleventh high-severity change for one channel in a UTC day | `skipped / rate_limited`, UI says "Alerts paused today" (F14). |
| Channel owner connects after the change was detected | No backfill. The UI states this (BACKEND 13.12). |
| `ComposioToolVersionRequiredError` | Configuration bug. Sentry error, alert `failed`, no retry. Fix: set `COMPOSIO_GITHUB_TOOL_VERSION` and `COMPOSIO_SLACK_TOOL_VERSION` (API 1.2). |
| Slack answers `not_in_channel` or `channel_is_archived` | Terminal `failed`, `lastError: "Invite the connected user to the channel"`. |
| GitHub repo missing or issues disabled | Terminal `failed`, `connection: "error"` for auth-like errors only. |
| Alert error text | `markAlert` truncates to 300 chars and replaces anything resembling a token (`ghp_`, `xox[abp]-`, `Bearer ...`) with `[redacted]`. |
| Composio rate limit | Hobby plan 2,000 requests per minute per organization [V\*], far above 10 alerts per channel per day. |

---

## 9. Migration-guide search

When a change deprecates or breaks an API, Driftwatch asks Firecrawl `search` once for a migration guide and attaches up to three links. A failed or empty search never blocks the alert.

```mermaid
sequenceDiagram
    autonumber
    participant Mut as changes.saveExtraction or scanActions
    participant Sched as Scheduler
    participant Act as findMigrationGuides (Node)
    participant Bud as budget.reserve
    participant FC as Firecrawl
    participant Save as changes.saveMigrationLinks
    participant Alerts as notify.dispatchAlerts

    Mut->>Sched: runAfter(0, findMigrationGuides, changeId)
    Note over Mut,Sched: Triggers: item kind deprecation or breaking with affectedApi, or a removed page (queued after the extraction queue)
    Sched->>Act: findMigrationGuides(changeId)
    Act->>Act: Preconditions: change visible, migrationLinks empty, affectedApi present or kind removed
    alt already has links
        Act->>Sched: runAfter(0, dispatchAlerts) only
    else
        Act->>Bud: reserve(op search, estimate 2)
        alt search_cap (6 per UTC day), daily_cap, extract_cap, exhausted or paused
            Bud-->>Act: ok false
            Act->>Save: saveMigrationLinks(changeId, empty)
        else reserved
            Bud-->>Act: ok true, ledgerId
            Act->>FC: search(query at most 500 chars, limit 5, includeDomains site.host)
            Note over Act,FC: Query is siteName plus affectedApi plus migration guide, or for removed: siteName plus page path plus migration
            alt error after backoff
                FC-->>Act: error
                Act->>Save: saveMigrationLinks(changeId, empty)
            else results
                FC-->>Act: web results with url, title, description
                Act->>Act: Keep first 3 with http or https URL, strip control chars, truncate title and description to 200
                Act->>Bud: record(ledgerId, 2)
                Act->>Save: saveMigrationLinks(changeId, links)
            end
        end
        Save->>Alerts: runAfter(0, dispatchAlerts, changeId) in the same mutation
    end
```

### 9.1 Rules

| Rule | Value |
|---|---|
| One search per change | `migrationLinks.length === 0` precondition (FR-MIGRATE-2) |
| Daily cap | `MAX_SEARCHES_PER_DAY = 6`, enforced inside `budget.reserve` with `settings.searchesToday` and `searchDay` |
| No second query | If `includeDomains: [site.host]` returns nothing, no fallback search is run. The cap is more valuable than a second try |
| Domain filter | `includeDomains` and `excludeDomains` are mutually exclusive and become `site:` operators. A very new or unindexed domain returns an empty list [V\*] |
| Credits | 2 per 10 results rounded up per 10. With `limit: 5` and no `scrapeOptions` this is exactly 2 [V\*]. The first call's credit delta is the smoke test |
| Rate limit | 10 per minute on Free [V] |
| Result shape | The SDK returns grouped results (`res.web`), not a `data` array [V\*] |

### 9.2 Edge cases

| Case | Result |
|---|---|
| Seventh qualifying change in a day | No search, empty `migrationLinks`, the alert still goes out. |
| Result URL is `javascript:` or `data:` | Dropped by the `http(s)` check. |
| Result domain differs from the site | Allowed only if Firecrawl returned it despite `includeDomains`. It is shown as an untrusted external link (`rel="noopener noreferrer nofollow"`). |
| Replay | Finds links present (or `searchesToday` incremented) and only re-schedules `dispatchAlerts`, which is idempotent. |

---

## 10. Budget exhausted

The guard has four layers: owner quota, advisory precheck in the mutation, atomic `budget.reserve` in the action, and the provider's own 402. All paths end in the same user-visible state: a banner, paused sites and no new Firecrawl calls. Reading existing data and sending alerts for changes that already exist still work, because they cost no credits.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser
    participant Mut as Convex mutations
    participant Act as Convex actions
    participant FC as Firecrawl
    participant SN as Sentry
    participant Cron as Cron

    Note over Mut: spendable = creditCap minus creditsUsed minus creditReserve (1000 minus used minus 150)
    Browser->>Mut: budget.status (reactive)
    Mut-->>Browser: state ok, slow, manual_only, exhausted or paused
    alt state slow (used above 550)
        Cron->>Mut: enqueueDueSites uses interval x 2 for non-demo sites
    else state manual_only (used above 700)
        Cron->>Mut: enqueueDueSites enqueues nothing
        User->>Browser: Presses Rescan
        Browser->>Mut: sites.requestRescan
        Mut->>Mut: budgetAllows(selectedCount), still allowed
    else state exhausted (used above 850)
        Cron->>Mut: due watching sites flip to paused_budget
        User->>Browser: Presses Rescan or Add
        Browser->>Mut: requestRescan or sites.add
        Mut-->>Browser: ConvexError BUDGET_EXCEEDED
        Browser->>Browser: Budget banner, buttons disabled
    end
    Act->>Mut: budget.reserve(op, estimate)
    alt creditsUsed plus estimate plus reserve above cap
        Mut-->>Act: ok false, reason exhausted
        Act->>Mut: site paused_budget, finishRun(failed, BUDGET_EXCEEDED)
        Act->>SN: captureWarning(budget exhausted) once per site per day
        Note over Act,SN: Dedupe by reading sites.lastError first, in-memory dedupe is not reliable across isolates
    end
    opt Firecrawl returns 402 despite the guard
        Act->>FC: call
        FC-->>Act: 402 Payment Required
        Act->>Mut: budget state set to exhausted, no retry (payment_required)
    end
    Cron->>Mut: budget.rollup (daily 06:17 UTC)
    Mut->>Mut: Recompute creditsUsed from the ledger, settle reserved rows older than 2 h at their estimate
    alt state is ok or slow again
        Mut->>Mut: paused_budget sites back to watching, nextScanAt now plus 1 min
    end
```

### 10.1 State table (BACKEND 11.2)

| State | Condition | Cron scans | Manual rescan | Discovery and baseline | Extraction | Search | Alerts for existing changes |
|---|---|---|---|---|---|---|---|
| `ok` | spendable at least 300 | yes | yes | yes | yes | yes (cap 6 per day) | yes |
| `slow` | spendable below 300 | interval doubles | yes | yes | yes | yes | yes |
| `manual_only` | spendable below 150 | no | yes | yes | yes | yes | yes |
| `exhausted` | spendable below 1 | no, sites become `paused_budget` | `BUDGET_EXCEEDED` | refused | skipped, rules severity kept | refused | yes (no credits needed) |
| `paused` | `settings.paused` | no | refused | refused | refused | refused | yes |

The PRD wording for FR-BUDGET-4 is read against spendable credits, not raw remaining credits (BACKEND 14 item 7).

### 10.2 What each caller does on a refusal

| Caller | On `{ ok: false }` |
|---|---|
| `sites.add` (precheck) | Throws `BUDGET_EXCEEDED`, no site created |
| `discoverSite` | `markDiscoveryFailed(BUDGET_EXCEEDED)` |
| `captureBaseline` | `finishRun(failed)`, `markBaselineFailed`, site `error` or stays `watching` with `lastError` |
| `runSite` | `paused_budget` when reason is `exhausted`, `finishRun(failed, "BUDGET_EXCEEDED")` |
| `extractChange` | `markExtractionFailed(reason budget)`, row stays visible, sweeper retries when state is `ok` again |
| `findMigrationGuides` | Empty links, alerts continue |

### 10.3 Edge cases

| Case | Result |
|---|---|
| Two actions reserve the last credits at once | `budget.reserve` checks and increments in one transaction [V\*]. Only one succeeds. |
| Action crashes after reserving | The `reserved` ledger row is settled at its estimate by the rollup after 2 hours. A stale run refunds it earlier when no batch ever started (flow 13). |
| Billing is asynchronous | Batch `creditsUsed` can lag [V\*]. The rollup corrects drift daily. |
| Free credits are monthly, not a one-time pool | The billing page says 1,000 per month with no rollover [V\*]. `creditCap` is a calendar-month number and `budget.rollup` never resets `creditsUsed` on its own. Whether the first 1,000 are a one-time grant for a new account is **[U]** until the dashboard is read (API F-7). |
| Operator wants a hard stop | Set `settings.paused` to `true` from the dashboard data view. All Firecrawl paths refuse, reads and alerts continue. |
| Demo site | Never in the cron. A demo rescan still goes through `reserve`, so after exhaustion the controllable demo stops too. The seeded history is unaffected. |

---

## 11. Firecrawl error and retry

All Firecrawl calls pass through `withBackoff` (`lib/retry.ts`) and `firecrawlClient.ts`, which maps every failure to a `FirecrawlError` with a `kind` (API 4.9).

```mermaid
sequenceDiagram
    autonumber
    participant Act as Convex action
    participant Cl as firecrawlClient
    participant FC as Firecrawl
    participant Mut as Convex mutations
    participant SN as Sentry
    participant Sched as Scheduler

    Act->>Mut: budget.reserve then budget.claimSlot
    Act->>Cl: call with withBackoff, delays 5 s, 15 s, 45 s, jitter 20 percent
    loop attempt 1 to 4
        Cl->>FC: request
        alt 429 Rate limit exceeded or Concurrency limit reached
            FC-->>Cl: 429 with Retry-After
            Cl-->>Act: kind rate_limited
            Note over Act: Wait the longer of the backoff delay and Retry-After
        else 408 or client abort at 60 s
            FC-->>Cl: timeout
            Cl-->>Act: kind timeout
        else 500, 502, 503, 504
            FC-->>Cl: server error
            Cl-->>Act: kind server
        else fetch failure
            Cl-->>Act: kind network
        else 402
            FC-->>Cl: Payment Required
            Cl-->>Act: kind payment_required, no retry
            Act->>Mut: budget state exhausted, site paused_budget
            Act->>SN: captureWarning once per site per day
        else 400, 401, 403, 404, 413, 422
            FC-->>Cl: client error
            Cl-->>Act: kind bad_request or not_found, no retry
        else 2xx
            FC-->>Cl: document
            Cl->>Cl: Runtime shape check on the fields we rely on
            Cl-->>Act: typed result
        end
    end
    alt retries exhausted for a start call (batch, crawl, map, search)
        Act->>Mut: budget.record(ledgerId, 0) refund
        Act->>Mut: finishRun(failed) or markDiscoveryFailed, sites.lastError
        Act->>SN: captureException for 401 or unexpected, breadcrumb for expected ones
    else per page failure inside a batch
        Act->>Mut: applyPageResult(ok false, statusCode, error)
        Note over Mut: consecutiveErrors plus 1, pageStatus error at 3, removed at 3 consecutive 404 or 410
    else poll failure
        Note over Act: 3 consecutive status failures end this invocation only
        Act->>Sched: runAfter(60 s, pollBatch, attempt plus 1)
    else batch status 404
        Act->>Mut: finishRun(failed, batch lost)
    end
```

### 11.1 Error mapping and decisions

| HTTP | `FcErrorKind` | Retried | Result after the last attempt |
|---|---|---|---|
| 400 | `bad_request` | no | Page error, no credits |
| 401 | `bad_request` | no | Sentry error, stop the run, operator fixes the key (SECURITY section 9) |
| 402 | `payment_required` | no | Budget exhausted (flow 10) |
| 403 | `bad_request` | no | Page error (`UNSUPPORTED_SITE` and similar) |
| 404 | `not_found` | no | For a batch id: "batch lost" |
| 408 | `timeout` | yes | Page or run error |
| 413 | `bad_request` | no | Too many URLs (keep at most 12) |
| 422 | `bad_request` | no | Extraction `invalid`, rules severity |
| 429 | `rate_limited` | yes, honours `Retry-After` | `RATE_LIMITED` mapped to a page error, run `partial` or `failed` |
| 5xx | `server` | yes | Page or run error |
| no response | `network` | yes | Page or run error |

### 11.2 Budget for retries

Total in-action backoff for one call is at most 65 s plus jitter, far under the 10 minute action ceiling [V\*]. Anything that needs a longer wait goes through the scheduler (alerts at 1 and 5 minutes, poll reschedule at 60 s, extraction retry through the sweeper after 30 minutes). The SDK has its own retry behaviour that is not documented **[U]**, so total retries per call are capped by the wrapper and never stacked without bound (API 4.1).

### 11.3 What Firecrawl-side state survives an error

| Situation | Firecrawl snapshot | Driftwatch action |
|---|---|---|
| Start call failed before a job existed | Unchanged | Refund and retry at the next scan |
| Job created, our action died | Advanced when pages complete | Resume the same job by `batchId` within 24 h (flow 13), never start a second batch |
| Page scrape answered with HTTP error document | May advance | Page error, 1 credit spent |
| Truncated page content (suspect) | Advanced | No change row, next result compared by hash (flow 5.3) |
| Failed or cancelled job | Partial | `finishRun(failed)`. A `failed` job can still carry a `next` URL, so the loop exits on `status`, never on the absence of `next` [V\*] |

### 11.4 Edge cases

| Case | Result |
|---|---|
| Rate limit counters are per team | A dashboard test run or a second key on the team eats the same budget of 10 scrapes per minute [V]. |
| `claimSlot` says no twice | Treated as `rate_limited` and goes into normal backoff. |
| Crawl `total` equals `completed` | Does not prove every page succeeded, failed pages are not in `total` [V\*]. The run compares results to targets, not counters. |
| SDK throws a non-`SdkError` | Mapped to `network` or rethrown as a bug. `jobId` from `SdkError` (SDK 4.56.0 and later) is logged to Sentry extra [V\*]. |
| Sentry itself fails | Sentry code never throws (F20). `flush(2000)` is in its own try and catch. |

---

## 12. Composio not connected

Connecting an alert channel is the one place where the browser polls. The same state (`alertChannels.connection`) also drives what `dispatchAlerts` and `sendAlert` do at runtime.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser
    participant Mut as Convex mutations
    participant Act as notifyActions (Node)
    participant CP as Composio
    participant OA as GitHub or Slack OAuth
    participant SN as Sentry

    User->>Browser: Settings, adds GitHub owner/repo or Slack channel
    Browser->>Mut: notify.saveChannel(type, target)
    Note over Mut: target regex check, max 4 channels per owner, upsert by ownerKey, type, target. New row connection none, enabled false, composioUserId dw_ plus ownerKey
    Mut-->>Browser: channelId
    User->>Browser: Presses Connect
    Browser->>Act: notifyActions.startConnect(channelId)
    Act->>Mut: notify.channelForConnect (ownership check)
    alt connection pending and patched under 30 s ago
        Act-->>Browser: ConvexError STATE_CONFLICT
    else
        Act->>CP: connectedAccounts.link(composioUserId, authConfigId, callbackUrl APP_URL/settings?channel=channelId), signal 15 s
        alt Composio failure or timeout
            CP-->>Act: error
            Act->>SN: captureException with detail
            Act-->>Browser: ConvexError UPSTREAM_FAILED, generic message
        else
            CP-->>Act: redirectUrl, id
            Act->>Mut: notify.setConnection(pending, connectedAccountId?)
            Act-->>Browser: redirectUrl
        end
    end
    Browser->>OA: Opens redirectUrl (Composio hosted consent)
    User->>OA: Approves
    OA-->>Browser: Redirect to callbackUrl with status and connected_account_id (hints only)
    loop every 3 s for at most 2 min while pending
        Browser->>Act: notifyActions.refreshConnection(channelId)
        Act->>CP: connectedAccounts.list(userIds, authConfigIds, statuses)
        CP-->>Act: items with status
        alt ACTIVE
            Act->>Mut: setConnection(active, connectedAccountId)
            Act-->>Browser: connection active
        else INITIATED
            Act-->>Browser: connection pending
        else EXPIRED, FAILED, INACTIVE, REVOKED
            Act->>Mut: setConnection(error, lastError from statusReason)
            Act-->>Browser: connection error
        end
    end
    User->>Browser: Toggles Enabled
    Browser->>Mut: notify.setEnabled(channelId, true)
    alt connection is not active
        Mut-->>Browser: ConvexError STATE_CONFLICT
    else
        Mut-->>Browser: ok
    end
```

### 12.1 What happens at alert time when the channel is not usable

```mermaid
sequenceDiagram
    autonumber
    participant Mut as notify.dispatchAlerts
    participant Act as sendAlert
    participant CP as Composio
    participant UI as Browser (reactive)

    alt channel connection is none, pending or error when the change arrives
        Mut->>Mut: Insert alert skipped, skipReason not_connected
        Mut-->>UI: change detail shows Not sent, connect GitHub or Slack
    else channel was active, then credentials broke
        Act->>CP: tools.execute
        CP-->>Act: successful false with bad credentials, 401, 403, resource not accessible, account not connected
        Act->>Act: classify as auth
        Act->>Mut: markAlert(failed, error) and setConnection(error, lastError)
        Mut-->>UI: Reconnect banner on the channel (F12)
        Note over UI: Reconnect runs startConnect again, same link call
    else connected account exists but Composio says EXPIRED or REVOKED
        Act->>CP: refreshConnection (user presses Reconnect or opens settings)
        CP-->>Act: status EXPIRED
        Act->>Mut: setConnection(error)
    end
```

### 12.2 States

| `alertChannels.connection` | Meaning | UI | Alerts |
|---|---|---|---|
| `none` | Row saved, never connected | "Connect GitHub" button | `skipped / not_connected` |
| `pending` | `link()` issued, OAuth not finished. Composio expires `INITIATED` accounts after 10 minutes [V\*] | Spinner, retry hint after 2 minutes | `skipped / not_connected` |
| `active` | Composio reports `ACTIVE` | Enable toggle available | Created and sent |
| `error` | Send failed with an auth error, or Composio reports `EXPIRED`, `FAILED`, `INACTIVE` or `REVOKED` | "Reconnect" banner with `lastError` | `skipped / not_connected` |

### 12.3 Edge cases

| Case | Result |
|---|---|
| User closes the consent tab | Status stays `INITIATED` for up to 10 minutes, then expires. Pressing Connect after 30 s starts again. The polling window (2 minutes) sits inside the expiry. |
| Callback query parameters say `status=success` | Ignored as a hint. Only `refreshConnection` can set `active` (API 5.3). |
| A second connection for the same user and auth config | `link()` refuses unless `allowMultiple: true` [V\*]. Driftwatch never sets it. If Composio reports an active account that Driftwatch lost track of, `refreshConnection` heals the row. |
| Rolled-over `quotaDay` | `alertsToday` is reset on the next write, and `notify.channels` reports 0 at read time. |
| `link()` removed path | `connectedAccounts.initiate()` is retired for managed OAuth [V\*]. It is not used anywhere. |
| Wrong auth config id (env typo) | `link()` fails. The user sees "Could not start connection", Sentry has the detail. Config error, not retried. |
| Repo permission | The connected GitHub user needs access to the repo. An organization may need to approve the app before private repos are reachable [V\*]. |
| Slack identity | Message is posted as the connecting user, not a bot [V\*]. The user must be in the channel. |
| Direct execution is labelled "Legacy API: prefer sessions" on the Composio docs page, still supported [V, https://docs.composio.dev/docs/tools-direct/executing-tools, 2026-12-15] | Driftwatch uses direct `tools.execute` with a pinned toolkit version. Sessions are the fallback if direct execution is retired (API F-4). |
| No channel at all | Detected changes simply have no alert rows. The in-app feed is the fallback. |

---

## 13. Recovery sweeper (supporting flow)

Convex never retries a failed action [V\*]. The sweeper is the safety net for runs, extractions and alerts that were claimed but never finished. It also runs `recoverStaleRuns` at the end of each cron tick.

```mermaid
sequenceDiagram
    autonumber
    participant Cron as Cron (every 15 min)
    participant Mut as notify.sweepStalled
    participant Sched as Scheduler
    participant Poll as pollBatch
    participant Ext as extractChange
    participant Send as sendAlert
    participant Bud as budget.record

    Cron->>Mut: sweepStalled()
    Mut->>Mut: Alerts: by_status_next pending with nextAttemptAt older than 1 min, take 20
    loop each stuck alert
        alt claimedAt empty or older than 2 min
            Mut->>Sched: runAfter(i x 2 s, sendAlert, alertId)
        else attempts at or above 3
            Mut->>Mut: status failed
        end
    end
    Mut->>Mut: Extractions: by_extraction pending, detectedAt older than 30 min, take 20
    loop each stuck extraction
        alt budget state not ok or attempts at 3
            Mut->>Mut: At 3 attempts mark failed with rules severity, schedule dispatchAlerts
        else
            Mut->>Sched: runAfter(i x 7 s, extractChange, changeId)
        end
    end
    Mut->>Mut: recoverStaleRuns: by_status_started running, startedAt older than 20 min, take 20
    loop each stale run
        alt batchId present and now before startedAt plus 30 min
            Mut->>Sched: runAfter(0, pollBatch, runId, attempt 0) and extend the site lock
            Sched->>Poll: resumes the same Firecrawl job
        else no batch ever started
            Mut->>Bud: record(reservation, 0) refund
            Mut->>Mut: finishRun(failed, stale run)
        else deadline passed
            Mut->>Mut: finishRun(failed, stale run)
        end
    end
    Mut->>Mut: Clear claimedAt older than 10 min on any scan (defensive)
```

Facts: at most 60 scheduled calls per tick, every branch idempotent. 96 invocations per day, about 2,900 per month against the 1,000,000 call limit [V\*]. Firecrawl results stay available for 24 hours after completion [V\*], so resuming a stale batch within the 30 minute deadline always works.

---

## 14. Demo end to end

The demo path exercises every flow above with a deterministic page, so a scripted demo costs about 15 credits.

```mermaid
sequenceDiagram
    autonumber
    actor Operator
    participant Browser
    participant Mut as Convex mutations
    participant Http as GET /demo/changelog (convex.site)
    participant Act as Convex actions
    participant FC as Firecrawl
    participant CP as Composio
    participant GH as GitHub

    Operator->>Browser: Settings, Load demo data
    Browser->>Mut: seed.loadDemo (requires DEMO_ENABLED true)
    Mut-->>Browser: 4 seeded sites, about 30 pages, 12 to 20 seeded changes labelled demo data
    Note over Mut: preset demo site points at DEMO_BASE_URL plus /demo/changelog, changeTag driftwatch-demo, demoPages version 1
    Browser->>Mut: sites.add(presetId demo)
    Mut->>Act: captureBaseline
    Act->>FC: scrape(demo url, changeTracking, tag driftwatch-demo)
    FC->>Http: Fetches the page from Firecrawl's network
    Http-->>FC: HTML, Cache-Control no-store
    FC-->>Act: changeStatus new
    Operator->>Browser: Simulate breaking change (scenario deprecation)
    Browser->>Mut: seed.simulateBreakingChange(deprecation)
    Mut->>Mut: demoPages.version plus 1, fixed template from lib/demoTemplates.ts
    Operator->>Browser: Rescan on the demo site
    Browser->>Mut: sites.requestRescan (cooldown 60 s, quota 20 per day)
    Mut->>Act: runSite then pollBatch (flow 4)
    Act->>FC: batch scrape with changeTracking
    FC-->>Act: changeStatus changed with diff text and json
    Act->>Mut: applyPageResult then extractChange (flows 5 and 6)
    Act->>FC: scrape json with maxAge 0 (5 credits)
    Act->>FC: search migration guide (2 credits)
    Mut->>Act: dispatchAlerts then sendAlert (flow 8)
    Act->>CP: GITHUB_CREATE_AN_ISSUE
    CP->>GH: Issue created in the operator's scratch repo
    Mut-->>Browser: Feed row updates, alert chip turns Sent with the issue link
```

| Scenario | Expected path |
|---|---|
| `deprecation` | `changed` → extraction → `high` → migration search → alert |
| `removal` | `changed` → extraction → `high` → search → alert |
| `rename` | `changed` → extraction, severity from model |
| `new_api` | `changed` → extraction, typically `low` or `medium`, no alert |
| `noise` | Only a date line changes → `suppressed`, no row, no credits for extraction |

Budget for one scripted run: rescan 1 credit (one page), extraction 5, search 2, so about 8 credits, plus the 1 credit baseline. A run of the day-1 checks in API section 8 costs about 12 credits.

---

## 15. Cross-flow reference

### 15.1 Which function owns which state change

| State | Only writer |
|---|---|
| `sites.status` | `markDiscovered`, `markDiscoveryFailed`, `selectPages`, `markWatching`, `markBaselineFailed`, `enqueueDueSites`, `scanActions.runSite` (budget pause), `budget.rollup` (reactivation) |
| `pages.*` baseline and scan fields | `scan.applyPageResult` |
| `changes` insert | `scan.applyPageResult` (scan), `seed.loadDemo` (seed) |
| `changes` classification fields | `changes.saveExtraction`, `markExtractionFailed` |
| `changes.migrationLinks` | `changes.saveMigrationLinks` |
| `alerts` | `notify.dispatchAlerts` (insert), `beginAlertAttempt`, `markAlert` |
| `alertChannels.connection` | `notify.setConnection` |
| `settings.creditsUsed`, `creditLedger` | `budget.reserve`, `budget.record`, `budget.rollup` |
| `scanRuns` | `acquireScanLockHelper`, `scan.patchRun`, `scan.applyPageResult` (counters), `scan.finishRun` |

### 15.2 Failure to flow map

| Failure (ARCHITECTURE section 7) | Flow |
|---|---|
| F1 rate limit | 11 |
| F2 credits exhausted | 10, 11 |
| F3 page error, F4 suspect content, F5 noise | 5 |
| F6 extraction failed, F7 invented claim | 6, 7 |
| F8 action ceiling, F9 crash, F11 lost batch | 4, 13 |
| F10 duplicate change | 5 |
| F12 Composio not connected, F13 label or repo failure, F14 alert flood, F15 duplicate alert | 8, 12 |
| F16 redirect, F17 nothing found | 2, 3 |
| F18 hostile URL | 1 (and SECURITY section 6) |
| F20 Sentry unavailable | 11 |
| F22 shape drift | 11 (runtime shape checks) |
| F23 removed endpoint | `scripts/check-no-extract.sh` |
| F24 stale cache on demo | 3, 6.2 |
| F25 stolen owner key | SECURITY section 4 |

### 15.3 Credit ledger per flow (matches API 4.10)

| Flow | Credits | Reserved by |
|---|---|---|
| Add custom site | 1 + N baseline | `discoverSite`, `captureBaseline` |
| Add preset | N baseline | `captureBaseline` |
| Rescan | N | `runSite` |
| Extraction | 5 per changed page | `extractChange` |
| Migration search | 2 | `findMigrationGuides` |
| Worked example, 5 sites x 8 pages, 12 h, 7 days, 10 changes | about 663 | see API 4.10 |

---

## 16. Open points

These are gaps the flows run into. None blocks the design.

| # | Point | Proposal |
|---|---|---|
| O-1 | Exact keyword to severity mapping of `rules.classify` is not specified in the PRD or BACKEND | Use the mapping in section 7.2, unit test it, tune with real diffs on day 2 |
| O-2 | Rescans of shared preset sites are rate limited per site (60 s cooldown) and per owner (20 per day), but not globally | See SECURITY section 7.4 for a proposed per-site cooldown for non-owner rescans of system sites |
| O-3 | The `crawl` baseline option shapes in SDK v4 (`scrapeOptions.formats`, `includePaths`, `crawlEntireDomain`) and the batch option name for `maxConcurrency` | Day-1 contract check 7 (API section 8) |
| O-4 | Whether each page of a batch counts against the 10 per minute `/scrape` limit or only the start request | Day-1 contract check 2. `claimSlot` counts pages, which is conservative |
| O-5 | Slack permalink for `externalUrl` | Not returned by `SLACK_SEND_MESSAGE` as far as the docs show [V\*]. UI shows "Sent" without a link |
| O-6 | Duplicate GitHub issue after a crash between the Composio call and `markAlert` | Accepted for MVP, optional marker search on day 3 |
| O-7 | Whether a plain scrape without `changeTracking` leaves the tracked snapshot untouched | Documented rule says snapshots are written only by tracked requests [V\*], confirm in day-1 check 3 |
