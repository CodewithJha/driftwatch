# Driftwatch: Credit Budget

Status: design, written 2026-12-15. Companion to ARCHITECTURE section 6.2, BACKEND section 9 and 11, DATA_MODEL sections 4.11 to 4.13 and PRD FR-BUDGET and NFR-1.

Names here match the other files: table `creditLedger`, table `settings` (one row, `key: "global"`), functions `budget.reserve`, `budget.record`, `budget.claimSlot`, `budget.status`, `budget.rollup`, `budget.init`, helper `budgetState`, constants `CREDIT_CAP`, `CREDIT_RESERVE`, `SOFT_TARGET`, `SCRAPES_PER_MINUTE`, `MAX_SEARCHES_PER_DAY`, `SITE_STAGGER_MS`.

Tags used below:
- **[V]** verified on 2026-12-15 against the official page named in the line.
- **[U]** not verified. Each [U] has a day-1 check in section 12.
- **[P]** a proposal in this file that amends an existing spec. Section 11 lists each amendment and whether it is applied.
- **[S]** stretch: designed here, not planned for the 4-day build (BUILD_PLAN 9.1). Skip it unless a day finishes early.

The goal in one sentence: spend the Firecrawl Free plan's 1,000 credits so the demo keeps credits to run on, make an HTTP 402 in front of a judge unlikely, and stay at about 412 credits (plan, section 8) and under the 600 soft target for the build week.

---

## 1. Plan facts that drive the design

| Fact | Value | Source |
|---|---|---|
| Free plan allotment | 1,000 credits per month, no card, no pay-as-you-go | docs.firecrawl.dev/billing, "Free plan" [V] |
| Reset | Monthly, at the start of the billing cycle. Unused credits do not roll over | billing page [V] |
| Out of credits | HTTP 402 `Payment Required: Insufficient credits`, not retryable, until the monthly reset | billing "Running Out of Credits" and api-reference/errors [V] |
| Concurrent browsers | 2. Jobs above that wait in a queue (up to 50,000). Queue time counts against the request `timeout` | rate-limits page [V] |
| Rate limits, requests per minute | `/scrape` 10, `/map` 10, `/crawl` 2, `/search` 10, `/crawl/status` 500 | rate-limits page, Free row [V] |
| Batch scrape limits | `POST /v2/batch/scrape` shares the `/scrape` limit. Batch status, error and cancel share the `/crawl/status` limit | rate-limits page [V] |
| Rate limit scope | Per team. Every API key on the team and every dashboard or playground run draws from the same counters | rate-limits page [V] |
| `/extract` | Removed for free plans 2026-12-10, removed for everyone 2026-12-17 15:00 UTC. Driftwatch never calls it | rate-limits page [V] |
| Credit balance API | `GET https://api.firecrawl.dev/v2/team/credit-usage` returns `remainingCredits`, `planCredits`, `billingPeriodStart`, `billingPeriodEnd` | api-reference/endpoint/credit-usage [V]. Whether the call itself costs credits or has its own rate bucket is **[U]** |

### 1.1 Contradiction with the PRD, resolved
PRD FR-BUDGET-5 says "treat as a one-time pool" because the refresh was unverified. It is verified now: the allotment is monthly. The design keeps the conservative reading for the build week (the app never plans to spend credits it might get back) but uses the monthly reset for the judging window (section 8.2). `billingPeriodEnd` from the credit-usage endpoint tells us the reset date. The exact date of this account's cycle is **[U]** until the key exists and the balance endpoint is called on day 1.

---

## 2. Verified per-call costs

All figures from docs.firecrawl.dev/billing ("Credit costs per endpoint", "Additional credit costs for scrape options", "When credits are charged") unless stated. [V] 2026-12-15 (the page lists `last-reviewed: 2026-12-07`).

| Driftwatch op (`creditLedger.op`) | Endpoint | Base cost | Options Driftwatch sets | Cost used in estimates |
|---|---|---|---|---|
| `map` | `POST /v2/map` | 1 per call, whatever the URL count. `limit: 100000` still costs 1 [V map page] | `search`, `limit`, `sitemap` | **1** |
| `scrape` | `POST /v2/scrape` | 1 per page | `formats: ["markdown", {type:"changeTracking", modes:["git-diff"], tag}]`. `git-diff` has no extra cost [V change-tracking page] | **1** per page |
| `batchScrape` | `POST /v2/batch/scrape` | 1 per page, billed asynchronously as each page completes [V] | same as scrape | **1** per page |
| `crawl` | `POST /v2/crawl` | 1 per page crawled, same per-page option costs | `scrapeOptions` with change tracking, `limit`, `includePaths` | **1** per page, up to `limit` |
| `jsonExtract` | `POST /v2/scrape` with a `json` format | 1 + 4 for JSON format | `{type:"json", schema, prompt}`, no `changeTracking` in the same call | **5** per page |
| `search` | `POST /v2/search` | 2 per 10 results, rounded up per 10 (11 results cost 4) [V]. Any `scrapeOptions` adds the normal scrape cost per scraped result | `limit` of 10 or less, never `scrapeOptions` | **2** per call |

Modifiers that Driftwatch must never turn on (each would silently raise the cost of every page):

| Modifier | Extra cost | Rule |
|---|---|---|
| `changeTracking` mode `json` | 5 credits per page total (the page says JSON mode costs 5 per page) | Never request. `modes` is always `["git-diff"]` |
| Zero Data Retention | +1 per page | Off |
| PDF parsing | +1 per PDF page | Reject PDF URLs in `selectPages` or accept the cost knowingly: **[P]** treat `.pdf` URLs as `INVALID_URL` for watched pages |
| Prompt injection check, PII redaction, `question`/`query`, `highlights`, `audio`, `video` formats | +4 each | Never request |
| Enhanced proxy | +0 | Allowed (no cost) |

Stacking: modifiers add. JSON + ZDR = 6, JSON + PII = 9 [V].

### 2.1 When Firecrawl charges, and what that means for estimates
[V billing "When credits are charged"]
- A document returned with an error status (403, 404) still costs the page credit. The estimate is therefore exact for pages that respond, even when the target returns an error.
- No document returned (site never responded, all render attempts failed): 0 credits. Estimates are upper bounds, and `budget.record` with `reportedCredits` refunds the difference.
- Batch and crawl credits are billed as each page completes, not at submit time. The credit balance can lag the job. Do not compare the balance to the ledger while a run is `running` (section 7).
- Crawl pre-flight: with an explicit `limit`, Firecrawl lowers the limit to the remaining balance when the full request is denied. Driftwatch always passes `limit`, so a crawl on a nearly empty account returns fewer pages instead of failing. The guard refuses before that point anyway.
- Search with `limit: 5` and `limit: 10` both cost 2 credits (rounding is per 10). **[P]** `findMigrationGuides` may use `limit: 10` at no extra cost and rank locally; ARCHITECTURE uses 5. Not required.

Single-scrape and search responses may not report credits used. Batch status does report `creditsUsed` (the batch docs example shows `"creditsUsed": 36`) [V]. Everything else is accounted by estimate and corrected through the reconciliation in section 7. Whether `scrape` and `search` responses carry a credits field is **[U]** and is part of the day-1 smoke test.

### 2.2 Estimator (single source of truth)
**[P]** One pure function, `convex/lib/creditCosts.ts`, imported by `budget.reserve` callers and by tests:

```ts
export type CreditOp = "map" | "crawl" | "scrape" | "batchScrape" | "jsonExtract" | "search";
export const COST = { map: 1, scrape: 1, batchScrape: 1, crawl: 1, jsonExtract: 5, search: 2 } as const;

export function estimate(op: CreditOp, n = 1): number {
  if (!Number.isInteger(n) || n < 1) throw new Error("estimate: n must be a positive integer");
  switch (op) {
    case "map": case "search": return COST[op];          // per call, n ignored
    case "jsonExtract": return COST.jsonExtract * n;
    default: return COST[op] * n;                         // per page
  }
}
```
Edge cases: `n` is the page count for `scrape`, `batchScrape`, `crawl` (use `min(limit, selectedPages)`); `n` is ignored for `map` and `search`. A `search` with `limit` above 10 would cost `2 * ceil(limit / 10)`; the client caps `limit` at 10 so the function does not model it.

---

## 3. Rate limits and what Driftwatch does about each

| Limit (Free) | Where it bites | Design response |
|---|---|---|
| `/scrape` 10 per minute | Single scrapes (baseline of 1 to 3 pages, extraction, manual checks) and batch starts | `budget.claimSlot` (fixed 60 s window in `settings`, BACKEND 9.3). Constant `SCRAPES_PER_MINUTE = 10`. Extraction jobs are spaced by `EXTRACT_STAGGER_MS = 7_000` (about 8.5 per minute) |
| `/crawl` 2 per minute | Baseline of sites with more than 3 pages | The 30 s `SITE_STAGGER_MS` between sites is exactly 2 per minute, with zero margin. `SITE_STAGGER_MS` is now 35 s (applied, BACKEND 1.3). Crawl status polling uses the separate 500 per minute bucket; polling every 10 s is far inside it |
| `/map` 10 per minute | `discoverSite` (one call per site) | Discovery is user-initiated and the add quota is 5 per owner per day, so more than a few per minute cannot happen. No limiter needed; the shared backoff handles an occasional 429 |
| `/search` 10 per minute | `findMigrationGuides` | Daily cap `MAX_SEARCHES_PER_DAY = 6` is far below the minute limit |
| 2 concurrent browsers | Batch jobs and extraction running at the same time | Batch starts pass `maxConcurrency: 2`. Excess work queues at Firecrawl instead of failing, but queue time counts against the scrape `timeout` (60 s). A manual single-scrape started while a large batch runs can time out: it is retried by `withBackoff` (timeout is retryable) |
| Per-team counters | A dashboard playground run or a second key spends the same budget | Do not use the playground during a scan window. The smoke test runs outside scheduled scans |

Reading of the limits for batch jobs: the page says batch start shares the `/scrape` limit but does not say whether a batch of N URLs counts as 1 request or N. **[U]** The existing `claimSlot({ n })` assumes N and is deliberately conservative. It costs time, not credits: 8 pages take one 60 s window. Keep it until the day-1 batch test shows the real behaviour; if one batch counts as one request, `n` can drop to 1 and rescans get faster.

Retry behaviour for rate errors is in BACKEND 11.1 (5 s, 15 s, 45 s with jitter, honour `Retry-After`). A 429 does not cost credits, a 402 is not retried and sets the budget state (F2). The `Concurrency limit reached` 429 and the `Rate limit exceeded` 429 are both retryable with backoff [V errors page].

---

## 4. Caching and dedupe: every credit that is not spent

Ordered by how much they save.

### 4.1 Firecrawl `maxAge` cache: a correctness hazard, not a saving
`maxAge` defaults to **172,800,000 ms (2 days)**; a cached copy fresher than that is returned instead of a new fetch. Soft maximum 7 days. `0` always fetches fresh [V advanced-scraping-guide, "Timing and cache"].

Consequence: a 12-hour rescan with the default would compare yesterday's cache against the stored snapshot and could report `same` for a page that changed an hour ago. Rule:

- Every call that exists to detect change (`scrapeWithTracking`, `crawlBaseline` through `scrapeOptions`, `startBatchTracking`) sends `maxAge: 0`. The existing `scrapeWithTracking(url, { tag, maxAge? })` signature already carries the option; make `0` the wrapper default for tracked calls. **[P]**
- Whether a cache hit is billed at 1 credit is **[U]**; the billing page lists no cache discount. Plan as if it is billed.
- The JSON extraction scrape runs right after a change was found. A cached copy would at worst be the page that was just fetched, so `maxAge` can be generous there (for example 3,600,000 ms). Whether the tracking scrape populates the cache that the JSON scrape reads is **[U]**. Do not rely on this for savings; use `maxAge: 0` unless the day-1 test shows a saving.

### 4.2 Change tracking is itself the dedupe layer
Snapshots persist and never expire; tags separate histories; a scrape with no change returns `same` [V]. Driftwatch uses one tag per site purpose (`CHANGE_TAG`, and `driftwatch-demo` for the demo site), so a re-baseline of an already seen URL returns `same` or `changed`, not `new`. Corollary: removing and re-adding a site does not reset the Firecrawl snapshot; the first scan after re-adding compares against the old snapshot and can produce a surprising `changed`. `applyPageResult` already handles `new` as a silent baseline, and for a re-added site the diff is shown once as a change. Accepted.

### 4.3 Spend only on changed pages
| Step | Spends credits? | Rule |
|---|---|---|
| Rescan | 1 per watched page | Unavoidable, the price of watching |
| `same` | none further | Stop here |
| `changed` below `MIN_DIFF_CHARS` (20) after noise filtering | none further | `suppressed`, no extraction (FLOWS) |
| `changed`, duplicate `dedupeKey` inside 24 h | none further | `outcome: "duplicate"`; extraction only if the earlier row is still `pending` |
| `hidden`, `removed`, `seed` origin | none further | `extractionStatus: "skipped"`; removed pages are `high` by construction |
| `changed` normal | 5 (JSON extract) | Once per change: `saveExtraction` is a no-op on replay |

`dedupeKey` is `sha256(pageId + ":" + newContentHash)` (DATA_MODEL 4.5), checked through `changes.by_dedupe`. The same content hash seen again therefore never reaches Firecrawl a second time.

### 4.4 URL dedupe before spending
- `normalizeUrl` runs in `sites.add` and `sites.selectPages`; two spellings of one page (trailing slash, fragment, tracking parameters, default port, host case) collapse to one row. Each duplicate avoided saves 1 credit per scan, forever.
- The 12-page cap (`MAX_PAGES_PER_SITE`) and the preset default of 8 pages bound the per-scan cost: `pages x scans`.
- **[P]** Two different sites in the same owner's workspace can select the same normalized URL. Both would scan it with the same tag. Reject the second selection (`STATE_CONFLICT`) or share the page. Not specified yet; pick one at scaffold time.

### 4.5 Search results reuse
Migration search costs 2 and is capped at 6 per UTC day. **[P]** Before reserving, `findMigrationGuides` looks for an existing change from the last 7 days with the same normalized `affectedApi` and a non-empty `migrationLinks`, and copies the links. A repeat for the same deprecated API across two pages costs 0.

### 4.6 Things that cost credits by accident
| Accident | Prevention |
|---|---|
| Re-running a scan twice | Scan lock plus `nextScanAt` advanced in the same mutation (BACKEND 5.2) |
| Manual rescan spam | 60 s cooldown, 20 rescans per owner per day, `BUSY` while locked |
| Cron retry after a crash | Runs resume; `applyPageResult` is idempotent; a stale run is not re-billed |
| `selectPages` re-run after baseline | `STATE_CONFLICT` on a site that is not in `needs_selection` |
| Extraction retry loop | At most 2 sweeper retries after the first attempt, each reserved separately. A schema-invalid response counts as failed with no retry |
| Search with `scrapeOptions` | Forbidden in `searchGuides` (would add 1 credit per result) |
| Smoke tests during scans | Run them only with `settings.paused = true` or outside a scan window |

---

## 5. Budget arithmetic recap

From BACKEND 11.2, unchanged:

```
spendable = creditCap - creditsUsed - creditReserve        // 1000 - used - 150
paused    if settings.paused
exhausted if spendable < 1                                  // used > 849
manual_only if spendable < 150                              // used > 700
slow      if spendable < 300                                // used > 550
ok        otherwise
```
`reserve` refuses when `creditsUsed + estimate + creditReserve > creditCap`; the hard stop is 850. `SOFT_TARGET = 600` is informational (NFR-1); `budget.status.overSoftTarget` drives the amber meter.

What the 150 credit reserve is for: it is what stays when the app is "exhausted". It covers Firecrawl-side drift (cache hits billed, credits spent in the playground) and a final hand-run check. **[S]** an operator override: `budget.reserve` accepts `priority: "operator"` from the manual demo rescan path, allowed to dip into the reserve down to `creditCap - 20`. Not planned: demo rescans use `essential`, and the plan never gets near 850 (section 8).

---

## 6. Per-day budget guard (new)

### 6.1 Why a daily guard
The total guard protects the month. It does not protect a day: a bug that loops (a stale run recovered over and over, a rediscovery loop, a site with 12 changed pages every scan) can burn 300 credits in one hour and the total guard only trips at 850, leaving nothing for the demo days. The daily guard bounds the blast radius of any single day.

### 6.2 Data
Applied to `settings` (DATA_MODEL 4.13). The first four rows are planned; the rest are **[S]**:

| Field | Type | Meaning |
|---|---|---|
| `dayKey` | `v.string()` | UTC day `YYYY-MM-DD` the daily counters belong to. Replaces the role of `searchDay`; keep `searchDay` for compatibility and set both on rollover |
| `creditsToday` | `v.number()` | Sum of estimates reserved today (UTC), net of refunds recorded today |
| `extractsToday` | `v.number()` | Count of `jsonExtract` reservations today |
| `dailyCapOverride` | `v.optional(v.number())` | Operator override of the daily cap (for example 30 after submission, DEPLOYMENT 8) |
| `firecrawlRemaining` | `v.optional(v.number())` | Last `remainingCredits` from the credit-usage endpoint |
| `firecrawlPlanCredits` | `v.optional(v.number())` | Last `planCredits` |
| `cycleStartsAt` | `v.optional(v.number())` | `billingPeriodStart` as epoch ms |
| `cycleEndsAt` | `v.optional(v.number())` | `billingPeriodEnd` as epoch ms |
| `firecrawlSyncedAt` | `v.optional(v.number())` | When the balance was last read |

Fields marked **[S]**: `firecrawlRemaining`, `firecrawlPlanCredits`, `cycleStartsAt`, `cycleEndsAt`, `firecrawlSyncedAt`. They are not in DATA_MODEL until the stretch is built.

All new fields are optional or defaulted by `getOrCreateSettings`, so the existing row stays valid (a schema push with a required new field would fail validation against the existing document).

Constants in `convex/lib/constants.ts` (applied, BACKEND 1.3):
```ts
export const DAILY_CREDIT_CAP = 180;          // UTC day
export const MAX_EXTRACTS_PER_DAY = 15;       // 75 credits
export const PRIORITY_SHARE = { essential: 1.0, standard: 0.8, optional: 0.5 } as const;
// [S] post-event pacing, section 6.5
export const POST_EVENT_DAILY_CAP = 30;       // judging window
export const BUILD_PHASE_ENDS_AT = Date.UTC(2026, 11, 21, 7, 59);   // Dec 20 11:59 PM PT = Dec 21 07:59 UTC [PT is UTC-8 in December]
```
`DAILY_CREDIT_CAP = 180` comes from the plan in section 8: the heaviest planned day is 127, so 180 leaves 40% headroom for retries without letting a runaway day exceed 18% of the month.

### 6.3 Priority classes
| Class | Share of today's cap | Used for |
|---|---|---|
| `essential` | 100% (180) | Baseline of a site the user just added (`map`, `scrape`, `crawl`), extraction of a change whose rules severity is `high` |
| `standard` | 80% (144) | Cron and manual rescans (`batchScrape`, `scrape`), other extractions |
| `optional` | 50% (90) | `search`, re-discovery `map`, any retry after the first |
| `operator` **[S]** | until `creditCap - 20` (total guard only; daily guard ignored) | Not planned. Demo rehearsal and the live demo rescan use `essential` |

Order of defence becomes: owner quota, `budgetAllows` precheck, **daily guard + total guard inside `budget.reserve`**, `claimSlot`, request with backoff, `record`.

### 6.4 `budget.reserve` with the daily check
Replaces the guard step in BACKEND 9.1. Return type gains `"daily_cap"` and `"extract_cap"`.

```ts
type Priority = "essential" | "standard" | "optional";   // "operator" is stretch
args: { op, estimate: number, priority: Priority, siteId?, runId?, ref? }
returns: { ok: true, ledgerId } | { ok: false, reason: "paused" | "exhausted" | "search_cap" | "daily_cap" | "extract_cap", retryAfterMs?: number }

async function reserve(ctx, a) {
  const s = await getOrCreateSettings(ctx);
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  if (s.dayKey !== today) await ctx.db.patch(s._id, { dayKey: today, searchDay: today, creditsToday: 0, extractsToday: 0, searchesToday: 0 });
  // re-read the patched values, then:
  if (s.paused) return refuse("paused");
  if (s.creditsUsed + a.estimate > s.creditCap - s.creditReserve) return refuse("exhausted");
  const cap = s.dailyCapOverride ?? DAILY_CREDIT_CAP;              // [S] dailyCap(s, now), section 6.5
  if (s.creditsToday + a.estimate > Math.floor(cap * PRIORITY_SHARE[a.priority]))
    return refuse("daily_cap", msUntilNextUtcDay(now));
  if (a.op === "search" && s.searchesToday >= MAX_SEARCHES_PER_DAY) return refuse("search_cap");
  if (a.op === "jsonExtract" && s.extractsToday >= MAX_EXTRACTS_PER_DAY) return refuse("extract_cap");
  // insert creditLedger { state: "reserved", credits: estimate }, then one patch:
  //   creditsUsed += estimate, creditsToday += estimate, searchesToday/extractsToday += 1 where relevant
}
```
- The check and the increment are one mutation, so two concurrent actions cannot both pass the last slot [V serializable mutations, BACKEND 9.1].
- Day rollover happens inside `reserve` as well as in `rollup`. The rollup cron runs once a day at 06:17 UTC; a reserve at 00:05 UTC must not use yesterday's counters, so it cannot wait for the cron.
- `budget.record` adjusts `creditsToday` by the same delta as `creditsUsed` only when the ledger row's `at` falls on the current UTC day. A refund of yesterday's reservation does not hand credits back to today.
- A batch of 8 pages is one `reserve` of 8. A batch that would cross the line is not split: it is refused as a whole (`daily_cap`), and the run ends `failed` with `error: "daily cap"`, `nextScanAt` set to the next UTC midnight plus `SITE_STAGGER_MS x index`. The site stays `watching`, not `paused_budget`.
- A refused extraction leaves the change on rules severity with `extractionStatus: "pending"`; the sweeper retries it after midnight UTC (it is already idempotent, BACKEND 8.3 and 7.1).

### 6.5 Daily cap function **[S]**
Planned form: `dailyCapOverride ?? DAILY_CREDIT_CAP`, with the override set by hand to 30 after submission (DEPLOYMENT 8). The paced function below is stretch.
```ts
function dailyCap(s: Settings, now: number): number {
  if (s.dailyCapOverride !== undefined) return s.dailyCapOverride;
  if (now < BUILD_PHASE_ENDS_AT) return DAILY_CREDIT_CAP;
  const daysLeft = Math.max(1, Math.ceil(((s.cycleEndsAt ?? now + 30 * 86_400_000) - now) / 86_400_000));
  const spendable = Math.max(0, s.creditCap - s.creditReserve - s.creditsUsed);
  return Math.min(POST_EVENT_DAILY_CAP, Math.ceil(spendable / daysLeft));
}
```
- During the build phase the cap is flat so a demo rehearsal is never throttled by pacing.
- After the event the cap paces the rest of the monthly allotment over the days until the cycle ends, never above 30 per day. If `cycleEndsAt` is unknown it assumes 30 days.
- UTC edge: the deadline is Dec 20 11:59 PM PT, which is Dec 21 07:59 UTC. The UTC day Dec 20 ends at 4:00 PM PT. Counters reset at 4:00 PM PT on the last day, so the evening of the deadline has a fresh 180 credit day. That is intended and useful (final demo run), but the total guard still applies.

### 6.6 Status surface
`budget.status` (public, reactive) gains `{ dailyCap, creditsToday, dayKey, dailyRemaining, extractsToday, resetsAt }` **[P]**. The settings meter shows "Today 87 / 180" next to the month meter. No private data is exposed (the same property as today).

### 6.7 What the cron does when the day is full
`enqueueDueSites` reads `budget.status`. If `creditsToday >= 0.8 x dailyCap` (the `standard` share) it enqueues nothing and returns `{ enqueued: 0, skipped: n }`. Sites stay `watching`; their `nextScanAt` does not move, so the next cron tick after midnight UTC picks them up. This is a different outcome from `paused_budget`, which is for the total guard.

### 6.8 Operator controls
| Control | How |
|---|---|
| Kill switch | `settings.paused = true`, edit the row in the Convex dashboard Data tab. Alerts for existing changes still send (they cost no Firecrawl credits) |
| Raise today's cap for the demo | Set `dailyCapOverride` in the dashboard. Clear it afterwards |
| Read state | `npx convex run budget:status '{}'` (public query) |
| Force a balance read | Read the Firecrawl dashboard by hand. `budget:syncFirecrawl` is **[S]**, section 7 |
| Reset after the Firecrawl cycle rolls | **[S]** `syncFirecrawl` sees a new `billingPeriodStart`. By hand: clear `creditsUsed` through the dashboard only after the Firecrawl dashboard shows the new cycle |

---

## 7. Reconciliation against Firecrawl's own balance **[S]**

Planned substitute: compare `budget.status` with the Firecrawl dashboard balance at the end of each day (about 2 minutes) and note the drift in the day summary. The automated sync below is stretch.

The ledger is an estimate. Three things make it drift: a scrape that returns no document (billed 0, estimated 1), single-scrape and search responses with no credits field **[U]**, and credits spent outside the app (playground, a second tool on the same key, the day-1 smoke test run by hand).

**[S]** `budget.syncFirecrawl` (internalAction, `withSentry`), called by `budget.rollup`'s scheduler hook once a day and on demand:
1. Skip when any `scanRuns` row is `running` (batch and crawl credits are billed asynchronously, so the balance lags).
2. `GET /v2/team/credit-usage` (through `firecrawlClient.getCreditUsage()`, a new wrapper, the only file that calls the SDK). Validate `remainingCredits`, `planCredits` as numbers.
3. `runMutation(internal.budget.applyBalance, { remaining, plan, periodStart, periodEnd })` which stores them on `settings` and computes `externalUsed = (plan - remaining) - ledgerSum(since cycleStartsAt)`.
4. State arithmetic uses `effectiveUsed = max(creditsUsed, plan - remaining)` when `firecrawlSyncedAt` is under 36 hours old. The guard therefore never believes in more credits than Firecrawl says remain.
5. If `externalUsed > 25`, log it and add a Sentry breadcrumb ("credits spent outside the app").

Failure of the sync is never fatal: it is skipped with a breadcrumb and the ledger value stands. Cost of the sync: assumed 0 credits **[U]**. The sync is read-only, so it cannot lower the guard's protection.

`budget.rollup` (recompute `creditsUsed` from the ledger, settle stale reservations at 2 hours, reset day counters, reactivate `paused_budget` sites) is planned as in BACKEND 9.5. Restricting its ledger sum to `at >= cycleStartsAt` is **[S]**.

---

## 8. Demo budget table (build week)

Assumptions, all from the existing files: 5 watched sites, 8 pages per site from presets (40 pages), a demo site of 1 page that is rescanned only manually, 12-hour cadence until the end of Dec 18 and 24-hour cadence afterwards (ARCHITECTURE 6.2), JSON extraction on changed pages only, search at most 6 per day. Dates are UTC days; the build window is Dec 16 to Dec 20 (the task states about 4 days; day 1 is the contract smoke test and scaffold).

The count of changes per day is an assumption. Developer changelog pages change a few times a week; the three or four changes per day below are generous. The worst case follows the table.

| Day (UTC) | Activity | Calculation | Credits | Cumulative |
|---|---|---|---|---|
| Dec 16 | Contract smoke test: 1 map (1), 2 tracked scrapes of the demo page (2), 1 scrape after a demo edit (1), 1 JSON scrape (5), 1 search (2), 1 batch of 2 URLs (2) | 1+2+1+5+2+2 | 13 | 13 |
| Dec 16 | Mistakes and retries buffer | | 7 | 20 |
| Dec 17 | `discoverSite` for 5 sites + 2 re-discoveries | 5+2 | 7 | 27 |
| Dec 17 | Demo site baseline | 1 | 1 | 28 |
| Dec 17 | Baselines, 5 sites x 8 pages | 40 | 40 | 68 |
| Dec 17 | One rescan (12 h cadence starts) | 40 | 40 | 108 |
| Dec 17 | Extraction, 3 changes | 3 x 5 | 15 | 123 |
| Dec 17 | Migration search, 1 | 1 x 2 | 2 | 125 |
| Dec 18 | Two rescans | 2 x 40 | 80 | 205 |
| Dec 18 | Extraction, 5 changes | 5 x 5 | 25 | 230 |
| Dec 18 | Migration search, 2 | 2 x 2 | 4 | 234 |
| Dec 18 | Demo rehearsal: 3 rescans of the demo page, 3 extractions | 3 + 3 x 5 | 18 | 252 |
| Dec 19 | One rescan (24 h cadence) | 40 | 40 | 292 |
| Dec 19 | Extraction, 4 changes | 4 x 5 | 20 | 312 |
| Dec 19 | Migration search, 2 | 2 x 2 | 4 | 316 |
| Dec 19 | Demo rehearsal and recording: 6 rescans, 4 extractions | 6 + 4 x 5 | 26 | 342 |
| Dec 20 | One rescan | 40 | 40 | 382 |
| Dec 20 | Extraction, 3 changes | 3 x 5 | 15 | 397 |
| Dec 20 | Migration search, 1 | 1 x 2 | 2 | 399 |
| Dec 20 | Final demo run: 3 rescans, 2 extractions | 3 + 2 x 5 | 13 | 412 |
| **Total** | | | **412** | |

Per-day totals: Dec 16 = 20, Dec 17 = 105, Dec 18 = 127, Dec 19 = 90, Dec 20 = 70.

Checks against the gates:
| Gate | Limit | Plan | Result |
|---|---|---|---|
| NFR-1 soft target | 600 | 412 | 188 credits of headroom |
| Hard stop | 850 | 412 | 438 credits of headroom |
| Daily cap (build phase) | 180 | worst day 127 (Dec 18) | 53 of headroom (29%) |
| `standard` share on the worst day | 144 | 127 (all spend counts toward `creditsToday`) | under, 17 of headroom |
| ARCHITECTURE 6.2 plan with 40 pages | about 570 | 412 | lower because cadence drops to 24 h on Dec 19, rescans total 240 not 320 |

Why ARCHITECTURE shows 570 and this table 412: ARCHITECTURE counted 2 scans a day for 4 days (320 credits of rescans). This table counts 6 scans over 4 days (one on Dec 17, two on Dec 18, one on each of Dec 19 and Dec 20), which is 240 credits. If a 12-hour cadence is wanted until the deadline, add 2 x 40 more on Dec 19 and 20, giving about 572, still under 600.

### 8.1 Worst cases
| Scenario | Extra credits | Guard that stops it |
|---|---|---|
| Docs platform redesign: every page of one site changes (8 pages) | 8 x 5 = 40 extraction | `MAX_EXTRACTS_PER_DAY = 15` (75 credits) and the daily cap |
| Every page of every site changes on one scan (40 pages) | 200 | Extraction cap: the 16th extraction of the day is refused (`extract_cap`); the rest keep rules severity and retry after midnight UTC |
| Scan loop bug (a run recovered and restarted forever) | unbounded without a guard | Daily cap stops at 144 (`standard`) |
| Crawl baseline with `limit` too high | up to `limit` | `limit` is `min(selectedPages, MAX_PAGES_PER_SITE)`, estimate uses the same number |
| Sync shows credits spent outside the app | n/a | `effectiveUsed` takes the larger number |

### 8.2 Judging window, Dec 21 to about Jan 22
A 40-page 24-hour cadence costs 40 x 30 = 1,200 per month, which is more than the whole allotment. After Dec 20 the cadence must drop:
- Set non-demo sites to a 72-hour interval (`scanIntervalHours = 72`, a dashboard edit, DEPLOYMENT 8): 40 / 3 = 13.3 credits per day, about 400 per month, plus extraction.
- Set `settings.dailyCapOverride = 30` so a forgotten edit cannot spend more than 30 a day. The paced `POST_EVENT_DAILY_CAP` formula in 6.5 is the stretch version of the same guard.
- Judges who press "Rescan" on the demo site spend 1 to 6 credits each; the 20 rescans per owner per day limit and the daily cap bound that.
- The cycle reset date is unknown **[U]** until the credit-usage endpoint or the dashboard is read on Day 0. If the cycle rolls in the window, the new allotment is only picked up by the stretch sync (section 7); without it the app keeps believing the old `creditsUsed`, so `creditsUsed` has to be corrected by hand.
- When the spendable total is low, the site list shows the "paused: budget" state and the feed keeps showing stored changes (reads cost nothing). The seeded demo data keeps the app presentable at 0 credits.

---

## 9. Failure behaviour when credits run out

| State | What the user sees | What the code does |
|---|---|---|
| `slow` (spendable < 300) | Amber meter | Cadence doubles for non-demo sites |
| `manual_only` (spendable < 150) | Banner "Automatic scans paused to protect credits" | `enqueueDueSites` enqueues nothing; manual rescan still works through `reserve` |
| `exhausted` | Red meter, sites show "Paused: budget" | New discovery and rescans refused (`BUDGET_EXCEEDED`), extraction skipped with rules severity, alerts for existing changes still send |
| `daily_cap` | "Daily limit reached, resumes 00:00 UTC" | Sites stay `watching`; work resumes after midnight UTC |
| Firecrawl HTTP 402 despite the guard | Same as `exhausted` | `payment_required` maps to `exhausted` (F2): set `creditsUsed = cap - reserve + 1` through `applyBalance` when the sync cannot run, add a Sentry `warning` once per site per day |
| Firecrawl HTTP 429 | Nothing (retry) | Backoff; 3 failures give `rate_limited` for that call, the run continues for other pages |

The demo must work at 0 credits: `seed.loadDemo` writes 12 to 20 changes with `origin: "seed"` and no Firecrawl calls. A judge can read the whole product from stored data even if the live path is empty.

---

## 10. Ledger shape and what each op writes

| Moment | Ledger write | Notes |
|---|---|---|
| Before a call | `reserve` inserts `{ op, credits: estimate, state: "reserved", siteId, runId, ref, at }` | `ref` is the `changeId` for `jsonExtract`, the URL for single scrapes, the query for search (max 200 chars, truncated) |
| After a call | `record` sets `reportedCredits` and `state: "settled"` | Batch: the `creditsUsed` from the final status. Failed call: `reportedCredits: 0` |
| Crash before `record` | Row stays `reserved` | Settled at the estimate by `rollup` after 2 hours |
| Daily rollup | Recompute sum | Logs drift |

Row count: about 100 to 150 for the build week (per scan one batch row, plus per-change extraction rows), well under the 500 page size of `rollup`.

---

## 11. Amendments to other files

Status on 2026-12-15: rows marked **applied** are merged into the other file; rows marked **[S]** are stretch and not merged.

| File | Change |
|---|---|
| DATA_MODEL 4.13 `settings` | **applied:** `dayKey`, `creditsToday`, `extractsToday`, `dailyCapOverride?`. **[S]:** `firecrawlRemaining?`, `firecrawlPlanCredits?`, `cycleStartsAt?`, `cycleEndsAt?`, `firecrawlSyncedAt?` |
| DATA_MODEL 4.12 `creditLedger` | No change. Priority is not stored; `ref` and `op` suffice |
| BACKEND 1.3 constants | **applied:** `DAILY_CREDIT_CAP`, `MAX_EXTRACTS_PER_DAY`, `PRIORITY_SHARE`, `SITE_STAGGER_MS` 35 s. **[S]:** `POST_EVENT_DAILY_CAP`, `BUILD_PHASE_ENDS_AT` |
| BACKEND 9.1 `budget.reserve` | **applied** (without `operator`): `priority` argument, daily and extract checks, refusal reasons `daily_cap` and `extract_cap` |
| BACKEND 9.4 `budget.status` | **applied:** `dailyCap`, `creditsToday`, `dayKey`, `dailyRemaining`, `extractsToday` (`resetsAt` is derived in the client) |
| BACKEND 9.5 `budget.rollup` | **applied:** set `dayKey`, reset day counters. **[S]:** sum only rows since `cycleStartsAt` |
| BACKEND 9 (new) | **[S]** `budget.syncFirecrawl` (internalAction) and `budget.applyBalance` (internalMutation); `firecrawlClient.getCreditUsage()` |
| BACKEND 6 | `maxAge: 0` default for tracked calls; no `scrapeOptions` on search |
| BACKEND 5.2 | `enqueueDueSites` honours `creditsToday` |
| BACKEND 11.2 | Add the daily gate to the order of defence |
| BACKEND 1.3 `SITE_STAGGER_MS` | **applied:** 35 s (2 crawl starts per minute limit, with margin) |
| PRD FR-BUDGET-5 | **applied** |
| `lib/creditCosts.ts` (new) | Section 2.2, planned (BUILD_PLAN 0.4) |
| Operator access | `budget.setPaused` and `budget.setDailyCap` are **[S]**; the dashboard Data tab edits `settings` |

---

## 12. Day-1 checks (credits spent about 13, part of the smoke test)

| # | Check | Settles |
|---|---|---|
| 1 | `GET /v2/team/credit-usage` before and after the smoke test | Real balance, cycle dates, whether the call costs credits, drift of the ledger |
| 2 | Batch of 2 URLs, then a batch status call | `creditsUsed` field, whether a batch counts as 1 or N requests toward the 10 per minute limit |
| 3 | Same URL scraped twice with the default `maxAge`, then with `maxAge: 0`, with `changeTracking` | Whether the default cache hides a change; whether a cache hit is billed |
| 4 | A single scrape and a search response | Whether a credits field is present |
| 5 | Search with `limit: 5` and `limit: 10`, balance before and after | Both cost 2 |
| 6 | A scrape of a 404 URL | Billed 1 credit, `statusCode` 404 |
| 7 | Rapid-fire 12 scrapes of the demo page (costs 12; do it once, optional) | Real 429 shape and `Retry-After` |
| 8 | Crawl of a 4-page demo path with `scrapeOptions.changeTracking` | `crawl` option names in the SDK, credits per page |

Unverified in this file (all marked **[U]**): whether cache hits are billed; whether the credit-usage endpoint costs credits or has its own rate bucket; whether single-scrape and search responses report credits; whether a batch counts as one or N requests; this account's billing cycle date; whether the tracking scrape populates the cache read by the JSON scrape; SDK option names. The package name is settled: the Node SDK page shows `firecrawl`, the other files pin `@mendable/firecrawl-js` (same project, same version), and `partners.md` accepts both. `firecrawlClient.ts` stays the only file that names it.

Sources read on 2026-12-15: docs.firecrawl.dev/billing, /rate-limits, /advanced-scraping-guide, /features/change-tracking, /features/map, /features/search, /features/batch-scrape, /api-reference/errors, /api-reference/endpoint/credit-usage, /sdks/node.
