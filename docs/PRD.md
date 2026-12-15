# Driftwatch: Product Requirements Document

Status: draft v1 · Owner: solo builder · Event: Build Break Week 1 (deadline Sun 2026-12-20, 11:59 PM PT) · Budget: free tiers only, about 4 build days.

Companion document: [ARCHITECTURE.md](./ARCHITECTURE.md). Table, function and field names below are the canonical names. ARCHITECTURE.md uses the same ones. If they ever disagree, this file's names win and the other file is a bug.

Verification legend used in both docs:
- **[V]** checked against official docs on 2026-12-15 (URL given in the Sources section).
- **[U]** unverified. Taken from memory or secondary research, or the docs were unreachable. Re-check before relying on it.

---

## 1. Problem

Developer documentation and changelogs change silently. A renamed option, a tightened default, a deprecation notice added to one paragraph, or a removed endpoint rarely produces a loud signal. Teams find out when a build breaks, a deploy misbehaves, or a user files a bug.

Today's options all fall short:

| Option | Why it fails |
|---|---|
| Read changelogs manually | Does not scale past a few dependencies. People skip it. |
| RSS or GitHub releases | Many docs sites and changelog pages have no feed. Docs edits between releases never appear. |
| Dependabot / Renovate | Tell you a version bumped, not that a docs page changed meaning. They miss hosted APIs (for example a SaaS endpoint deprecation). |
| Generic page-change monitors | Report raw text diffs on any page. No notion of "breaking", no link to your stack, noisy on timestamps and navigation. |
| Asking a chatbot | Answers from stale training data and shows no evidence. |

Driftwatch is "git log for the web". It watches the docs and changelog pages of the libraries and APIs you depend on. It shows every change as a real diff on a timeline. It classifies each change (breaking, deprecation, new API, other) with a severity, links it to your stack, and pushes high-severity changes to where you already work (a GitHub issue or a Slack message).

## 2. Target users and personas

### P1: Maya, solo or indie full-stack developer (primary)
- Ships on a modern managed stack (a backend platform, an auth provider, a scraping API, an error tracker).
- Has 5 to 15 third-party services. No time to read every changelog.
- Pain: "I only learn about a breaking change when production errors spike."
- Wants: add 5 libraries in under 2 minutes, one feed, an alert only when it matters.
- Success looks like: one GitHub issue per real breaking change, in her own repo, with the diff and a suggested fix.

### P2: Dev, engineer on a small team (secondary)
- Owns dependency upgrades for a team of 3 to 10.
- Pain: breaking-change research is an unplanned interrupt each sprint.
- Wants: shared watchlist, Slack channel alerts, a searchable history ("when did they deprecate X?").

### P3: Priya, developer-relations or technical writer at a vendor (tertiary)
- Wants to see how her own docs change over time and what her competitors changed this week.
- Uses the timeline and search. Not a target for alerts in v1.

### P4: Event judge (meta-persona for Build Break)
- Opens the live URL and the public repo. Judges and agents look at the repo to confirm the partner stack is really used.
- Needs a demo that shows a real change within one minute, and files that prove each partner (see section 9).

## 3. User stories

IDs are referenced by requirements (section 6). "Must" = ships in the 4-day MVP. "Should" = ships if time remains. "Could" = documented, not planned.

| ID | Priority | Story |
|---|---|---|
| US-1 | Must | As Maya, I paste a docs URL and see Driftwatch discover its changelog and migration pages, so I can pick what to watch without hunting for URLs. |
| US-2 | Must | As Maya, I pick a library from a preset catalog (Convex, WorkOS, Firecrawl, Composio, Sentry) and start watching in one click. |
| US-3 | Must | As Maya, I see a baseline for each watched page so I know future diffs compare against something real. |
| US-4 | Must | As Maya, I see a live timeline of changes (newest first) that updates without a refresh when a rescan finds something. |
| US-5 | Must | As Maya, I open a change and see the real diff (added and removed lines), the page URL, and when it was detected. |
| US-6 | Must | As Maya, I see each change classified (`breaking`, `deprecation`, `new_api`, `other`) with a severity (`high`, `medium`, `low`) and a one-line summary. |
| US-7 | Must | As Maya, I declare "my stack" (libraries plus optional version or feature keywords) and see which changes affect me first. |
| US-8 | Must | As Maya, I connect GitHub through Composio and get an issue filed on my repo for each `high` severity change. |
| US-9 | Should | As Dev, I also post to a Slack channel through Composio. |
| US-10 | Must | As Maya, I search the whole history by keyword ("deprecated", "removed", "migrate") and filter by library and severity. |
| US-11 | Should | As Maya, when a change is a deprecation or removal, I see links to a migration guide found by search. |
| US-12 | Must | As Maya, I can force a rescan of one site and see its status and credits used. |
| US-13 | Must | As the operator, I can see remaining Firecrawl credits and the app refuses to scan when the budget guard trips. |
| US-14 | Should | As Maya, I mute a noisy page or acknowledge a change so it leaves my unread count. |
| US-15 | Must | As the operator, unexpected errors in the client and in actions reach Sentry with enough tags to debug them. |
| US-16 | Must | As a judge, I load a seeded demo workspace with real history and one page I can edit live to trigger a change. |
| US-17 | Could | As Dev, I invite teammates and share a workspace. (Out of MVP; see non-goals.) |
| US-18 | Could | As Maya, I get a weekly digest email. |

## 4. Goals

G1. Detect a real docs change and show the diff within the scan interval (default 12 h for the watchlist; on-demand rescan under 60 s for one site of up to 10 pages).
G2. Turn a raw diff into a structured breaking-change record only on pages that changed (cost control).
G3. Deliver one actionable alert (GitHub issue or Slack message) per high-severity change, with no duplicates.
G4. Stay inside the Firecrawl free tier (1,000 credits) for the whole build week, with a planned buffer of at least 40%.
G5. Ship a public repo plus live URL with every partner's use provable from checked-in source (section 9).
G6. Make the demo deterministic despite a quiet week: a controllable page and seeded history.

## 5. Non-goals

- **No use of the Firecrawl `/extract` endpoint.** It is deprecated: removed for free plans on 2026-12-10 and permanently on 2026-12-17 15:00 UTC [V]. Structured data comes from `json` format on `/v2/scrape` and `/v2/batch/scrape` only. (`/agent` is the documented successor for multi-page extraction. We do not use it either, because of its separate rate limit of 2 per minute on Free [V] and unpredictable cost.)
- No Firecrawl Monitor feature (hosted scheduled checks). The billing page says Monitor works on the free plan [V] and bills 1 credit per page per check, but a second scheduler adds scope, and scheduling in Convex is part of the required stack. We use Convex crons. Monitor is on the stretch list (BUILD_PLAN 9.1).
- No multi-tenant billing, teams, roles or SSO in MVP. (Auth: see FR-AUTH below.)
- No crawling of pages behind a login, no CAPTCHA bypass, no scraping of sites whose robots or terms forbid it. Presets are public docs sites only.
- No mobile app. No browser extension.
- No full semantic understanding of code. Severity is a model-assisted heuristic plus rules, not a guarantee. Driftwatch never claims "safe".
- No auto-opened pull requests or auto-fixes. Alerts carry a suggested fix as text only.
- No self-hosted deployment guide.
- No per-user credit pools. One shared Firecrawl key and one shared budget.

## 6. Requirements

### 6.1 Functional requirements

Naming convention: Convex table names are lowerCamel plural (`sites`), fields are lowerCamel, function paths are `module.name` (for example `internal.scan.runSite`). Full schema is in ARCHITECTURE.md section 4.

#### FR-SITE: Sites and discovery
- **FR-SITE-1** (US-1, US-2). A user can add a site by URL or by preset id. Stored in `sites` with `status: "discovering"`.
- **FR-SITE-2.** Discovery runs a Firecrawl `map` call on the root URL with `search` set to a changelog-oriented term, `limit` of 200, and `sitemap: "include"`. One map call is 1 credit regardless of URL count [V]. Results are ranked by Driftwatch (section 6.1.FR-RANK) and the top candidates are saved in `pages` with `selected: false`.
- **FR-SITE-3.** A preset may also supply hand-picked URLs. These are marked `source: "preset"` and `selected: true` and skip ranking.
- **FR-SITE-4.** The user (or the preset) selects at most `MAX_PAGES_PER_SITE = 12` pages. Selecting more is rejected with a typed error (`PAGE_LIMIT`).
- **FR-SITE-5.** URL normalization: lowercase host, strip fragment, strip tracking params (`utm_*`, `ref`), keep path case, drop trailing slash except root. Normalized URL is the unique key per site (index `by_site_url`). Duplicates are ignored, not errored.
- **FR-SITE-6.** Edge cases: map returns zero links (fall back to the root URL only and set `discoveryNote`); map returns links on other hosts (keep only same registrable domain plus an allowlist per preset); redirects to a new host (store `canonicalUrl`, keep watching the final URL); non-HTTP(S) or private-IP URL (rejected: `INVALID_URL`).

#### FR-BASE: Baseline
- **FR-BASE-1** (US-3). After selection, Driftwatch captures a baseline for each selected page. For a site with more than 3 selected pages it uses `crawl` restricted with `includePaths` built from the selected paths, `limit` equal to the selected count and `scrapeOptions.formats = ["markdown", {type:"changeTracking", modes:["git-diff"], tag: CHANGE_TAG}]`. For 1 to 3 pages it uses individual `scrape` calls. **[U]** Whether `changeTracking` inside `crawl.scrapeOptions` is honoured in the JS SDK v2 shape. The docs state change tracking works with `/crawl` [V]. The exact option shape must be tested on day 1. Fallback is the batch scrape path in FR-SCAN-2.
- **FR-BASE-2.** The first scrape returns `changeStatus: "new"` [V]. Driftwatch stores a `snapshots` row with `kind: "baseline"` and does NOT create a `changes` row, does NOT run JSON extraction, and does NOT alert.
- **FR-BASE-3.** `CHANGE_TAG` is an environment-specific string (`driftwatch-prod`, `driftwatch-dev`, `driftwatch-demo`). Tags keep separate histories for the same URL [V] so development scrapes never pollute production diffs.
- **FR-BASE-4.** Baseline content (markdown) is stored in Convex only as a hash (`contentHash`, SHA-256) plus a bounded excerpt (`excerpt`, first 2,000 chars). Full markdown is not stored. Firecrawl holds snapshots persistently [V]. This keeps the 0.5 GB database limit safe.
- **FR-BASE-5.** A page that fails baseline (HTTP 4xx/5xx in `metadata.statusCode`, empty markdown) is marked `pageStatus: "error"` with `lastError` and is retried on the next scan.

#### FR-SCAN: Rescans and change detection
- **FR-SCAN-1.** A Convex cron (`crons.interval("scan watched sites", { hours: 12 }, internal.scan.enqueueDueSites)`) runs every 12 h. The mutation picks sites whose `nextScanAt <= now` and `status == "watching"` and schedules one action per site with `ctx.scheduler.runAfter(0, internal.scanActions.runSite, { siteId })`. Do not schedule on the top of the hour. Convex recommends off-peak minutes [V].
- **FR-SCAN-2** (US-12). `internal.scanActions.runSite` calls Firecrawl batch scrape (`POST /v2/batch/scrape`, SDK `startBatchScrape` then poll `getBatchScrapeStatus`) with the selected, unmuted page URLs and `formats: ["markdown", {type:"changeTracking", modes:["git-diff"], tag: CHANGE_TAG}]`. Batch scrape shares the `/scrape` rate limit of 10 requests per minute on Free [V] and the concurrency of 2 browsers [V]. Set `maxConcurrency: 2`.
- **FR-SCAN-3.** For each result: map `changeTracking.changeStatus` to behaviour.

| changeStatus [V] | Driftwatch behaviour |
|---|---|
| `new` | Page was never scraped under this tag. Store baseline snapshot. No change row. |
| `same` | Update `pages.lastCheckedAt`. Nothing else. No extraction. |
| `changed` | Create `snapshots` row, create `changes` row with `diffText`, queue extraction (FR-EXTRACT). |
| `removed` | Create `changes` row with `kind: "removed"`, `severity: "high"`, `pageStatus: "removed"`. Run FR-MIGRATE search. |

- **FR-SCAN-4.** `changeTracking.visibility === "hidden"` [V] means the URL still works but is no longer linked. Store `pages.visibility` and add a `low` severity change with summary "Page is no longer linked from the site".
- **FR-SCAN-5.** Noise control. Before creating a `changes` row: (a) normalize the diff by dropping hunks that only touch lines matching a per-site `ignorePatterns` list (default: dates, "last updated", version badges, copyright years, cookie banners, "Edit this page"); (b) if the remaining diff has fewer than `MIN_DIFF_CHARS = 20` changed characters, record `pages.lastCheckedAt` and treat as `same` (store `suppressedChanges` counter on the page). Diffs larger than `MAX_DIFF_CHARS = 20000` are truncated at a hunk boundary and flagged `diffTruncated: true`.
- **FR-SCAN-6.** Idempotency. A `changes` row has a unique `dedupeKey = sha256(pageId + ":" + newContentHash)`. If a retried action sees an existing key, it skips creation. Two overlapping scans of one site are prevented by a `sites.scanLockUntil` timestamp set in a mutation before the action starts (TTL 15 min).
- **FR-SCAN-7.** `scanRuns` records one row per run: `trigger` (`cron` | `manual` | `seed`), counts per `changeStatus`, `creditsEstimated`, `creditsReported` (from batch `creditsUsed` [V]), `error`.
- **FR-SCAN-8.** Manual rescan: public mutation `sites.requestRescan` validates a 60 s per-site cooldown, then schedules the same internal action.

#### FR-EXTRACT: JSON extraction on changed pages only
- **FR-EXTRACT-1** (US-6). For every new `changes` row with `kind: "modified"`, schedule `internal.extractActions.extractChange`. It re-scrapes that single URL with `formats: [{ type: "json", schema: BREAKING_CHANGE_SCHEMA, prompt: EXTRACT_PROMPT }]` (no `changeTracking`, so the stored snapshot is not touched). Cost is 1 + 4 = 5 credits per page [V].
- **FR-EXTRACT-2.** Extraction is NEVER run for `new`, `same` or suppressed results. It never uses `/extract`.
- **FR-EXTRACT-3.** The prompt includes the unified diff text (truncated to 6,000 chars) so the model focuses on what changed instead of the whole page. **[U]** Whether the JSON format accepts a long prompt without a documented cap. Keep it under 8,000 chars to be safe.
- **FR-EXTRACT-4.** `BREAKING_CHANGE_SCHEMA` (JSON Schema, draft-07 subset, `additionalProperties: false` on every object):

```json
{
  "type": "object",
  "properties": {
    "summary": { "type": "string", "description": "One sentence, max 200 chars" },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": { "enum": ["breaking", "deprecation", "new_api", "behavior_change", "docs_only"] },
          "severity": { "enum": ["high", "medium", "low"] },
          "title": { "type": "string" },
          "affectedApi": { "type": "string", "description": "Function, endpoint, option or flag name" },
          "versionFrom": { "type": "string" },
          "versionTo": { "type": "string" },
          "removalDate": { "type": "string", "description": "ISO date if stated" },
          "evidenceQuote": { "type": "string", "description": "Verbatim line from the page" },
          "suggestedFix": { "type": "string" }
        },
        "required": ["kind", "severity", "title", "evidenceQuote"]
      }
    }
  },
  "required": ["summary", "items"]
}
```

- **FR-EXTRACT-5.** Validation. The action validates the response with the same shape (Convex `v` validators in `convex/lib/extractSchema.ts`). `evidenceQuote` must be a substring of the diff text or page excerpt after whitespace normalization. Items that fail are dropped and counted in `changes.droppedItems`. This blocks invented claims.
- **FR-EXTRACT-6.** Fallback. If extraction fails or returns no valid items, the change is saved with `kind: "other"`, `severity: "low"`, `extractionStatus: "failed"`, and the raw diff is still shown. A rules-based classifier (`convex/lib/rules.ts`) can still raise severity from diff keywords (`removed`, `deprecated`, `no longer`, `breaking`, `must now`, `renamed`) when the model fails.
- **FR-EXTRACT-7.** Change severity = max severity over valid items. `changes.kind` = kind of the highest-severity item.

#### FR-MIGRATE: Migration guide search
- **FR-MIGRATE-1** (US-11). For a change with a `deprecation` or `breaking` item and a known `affectedApi`, run one Firecrawl `search` with query `"<library> <affectedApi> migration guide"`, `limit: 5`, `includeDomains` set to the site's registered domain first. Cost: 2 credits per 10 results, rounded up per 10 [V]. Search without `scrapeOptions` adds no per-page cost **[U]**: confirm on first call by reading the credits delta.
- **FR-MIGRATE-2.** Results stored on the change as `migrationLinks: [{ url, title, description }]`, max 3. At most one search per change. A global cap of `MAX_SEARCHES_PER_DAY = 6` applies.

#### FR-RANK: Candidate page ranking during discovery
- **FR-RANK-1.** Score = sum of: +5 path contains `changelog`, `release-notes`, `releases`, `whats-new`; +4 contains `migrat`, `upgrade`, `breaking`, `deprecat`; +2 contains `blog` with a year; +1 title or description mentions those words; -3 depth greater than 4; -5 path contains `/api/` reference leaf pages with more than 40 siblings (too many to watch). Top 12 are shown.

#### FR-STACK: My stack
- **FR-STACK-1** (US-7). `stacks` holds the user's libraries: `{ ownerKey, items: [{ siteId, versionRange?, keywords: string[] }] }`. A change is "relevant" when its site is in the stack and (`keywords` is empty or any keyword appears in the item's `title`, `affectedApi` or the diff).
- **FR-STACK-2.** The timeline has a toggle "Only my stack" and shows a relevance badge. Relevance is computed in a query, not stored, so editing the stack updates the feed reactively.

#### FR-ALERT: Alerts via Composio
- **FR-ALERT-1** (US-8, US-9). A change is alert-eligible when `severity == "high"`, `relevant == true` (or the site has `alertAll: true`), and the user has an enabled `alertChannels` row.
- **FR-ALERT-2.** `alertChannels` row: `{ ownerKey, type: "github" | "slack", target, enabled, composioUserId, connectedAccountId?, lastError? }`. `target` is `owner/repo` for GitHub and a channel id or name for Slack.
- **FR-ALERT-3.** `internal.notifyActions.sendAlert` (Node action, `@composio/core`) executes the toolkit action for the channel type. GitHub: create-issue action. Slack: send-message action. **[U]** Exact slugs (expected `GITHUB_CREATE_AN_ISSUE` and `SLACK_SEND_MESSAGE`) and the argument names (`owner`, `repo`, `title`, `body`, `labels`; `channel`, `text`). The Slack slug `SLACK_SEND_MESSAGE` appears in the current Composio docs [V], but its parameters were not read. Verify with the dashboard tool browser on day 3 and pin a `version`.
- **FR-ALERT-4.** Issue body template: title `[Driftwatch] <library>: <item.title>`, body has severity, page URL, detection time, summary, the first 40 lines of diff in a `diff` fenced block, evidence quote, suggested fix, migration links, and a footer with the Driftwatch change URL. Labels: `driftwatch`, `breaking-change` (labels are best-effort, a missing label must not fail the issue).
- **FR-ALERT-5.** `alerts` table row per (change, channel) with `status: "pending" | "sent" | "failed" | "skipped"`, `attempts`, `externalUrl` (issue URL), `error`. Unique index `by_change_channel` prevents duplicates. A retry reads the row and no-ops when `status == "sent"`.
- **FR-ALERT-6.** Retries: up to 3 attempts with backoff 1 min, 5 min, 30 min using `ctx.scheduler.runAfter`. After the third failure the row is `failed` and the UI shows a banner with a "Reconnect" action. Actions are not auto-retried by Convex [V], so retry logic is ours.
- **FR-ALERT-7.** Rate limit: at most `MAX_ALERTS_PER_DAY = 10` per channel. Extra alerts are `skipped` with reason `rate_limited`.
- **FR-ALERT-8.** Connect flow: the UI calls `notify.startConnect` (action) which asks Composio for a Connect Link for the given toolkit and `composioUserId` and returns the redirect URL. Connection state is polled by `notify.refreshConnection`. **[U]** Exact SDK method names: current docs show `connectedAccounts.link()` for managed OAuth in TypeScript [V], while the session API (`composio.create(userId)`) is the recommended path for new apps and direct execution is marked legacy [V]. Pick one on day 3 after reading the TypeScript tab of the docs. Both paths are supported by `@composio/core` (v0.35.0 on npm [V]).

#### FR-SEARCH: Search and filters
- **FR-SEARCH-1** (US-10). `changes` has a search index `search_text` on field `searchText` (concatenated title, summary, affected API, diff excerpt, `string`) with filter fields `siteId`, `severity`, `kind`. Query `changes.search` uses `withSearchIndex` and `take(25)` [V pattern].
- **FR-SEARCH-2.** Search is reactive. Empty query falls back to the normal timeline index query.
- **FR-SEARCH-3.** Edge cases: query shorter than 2 chars returns the timeline; punctuation is ignored by the engine; a result set above 1,024 is not possible (search returns at most 1,024 results **[U]** confirm on the text search limits page).

#### FR-FEED: Timeline UI
- **FR-FEED-1** (US-4, US-5). Route `/` lists `changes` by `detectedAt` desc using `usePaginatedQuery` (page size 20). Each card: library logo/name, severity chip, kind chip, title, one-line summary, relative time, relevance badge, alert status icon.
- **FR-FEED-2.** Route `/c/:changeId` shows the unified diff with add/del colouring (from `diffJson` structured chunks; falls back to `diffText`), evidence quote, suggested fix, migration links, alert history and "acknowledge" / "mute page" buttons.
- **FR-FEED-3.** Route `/sites` lists sites with status, page count, last scan, credits spent, and "Rescan". Route `/stack` edits "my stack". Route `/settings` shows alert channels, budget meter and the demo controls.
- **FR-FEED-4.** Empty, loading and error states are required on every route. The first-run state offers "Load demo workspace".
- **FR-FEED-5.** Accessibility baseline: keyboard focusable cards, severity not conveyed by colour alone (text label), diff colours with contrast ratio at least 4.5:1.

#### FR-BUDGET: Credit budget guard
- **FR-BUDGET-1** (US-13). `creditLedger` appends one row per Firecrawl call: `{ op, credits, reportedCredits?, siteId?, runId?, at }`. `op` is one of `map`, `crawl`, `scrape`, `batchScrape`, `jsonExtract`, `search`.
- **FR-BUDGET-2.** Settings hold `creditCap = 1000`, `creditReserve = 150`, `creditsUsed` (derived by summing the ledger). Before each Firecrawl call, `budget.reserve` (mutation) checks `used + estimate + reserve <= cap`. If false, the call is refused with `BUDGET_EXCEEDED`, the site shows "Paused: budget" and a Sentry breadcrumb is added.
- **FR-BUDGET-3.** Estimates: map 1; scrape or batch item 1; json 5; search 2 per 10 results; crawl 1 per page up to `limit`. Reported credits from the API response (`creditsUsed` on batch status [V]) replace estimates when available.
- **FR-BUDGET-4.** Adaptive cadence: when remaining credits fall below 300, the cron interval for non-demo sites doubles (24 h); below 150, only manual rescans are allowed.
- **FR-BUDGET-5.** **[V]** The 1,000 free credits are a monthly allotment with no rollover (docs.firecrawl.dev/billing, 2026-12-15). The next reset date is read on Day 0. Treat the 1,000 as one pool for the event and the judging window (CREDIT_BUDGET 1.1).

#### FR-AUTH: Identity
- **FR-AUTH-1.** MVP has no accounts. The first visit creates an anonymous `ownerKey` (random UUID stored in `localStorage` and in the `owners` table). All user data (`stacks`, `alertChannels`, acknowledgements) is keyed by `ownerKey`. The public timeline of preset sites is readable by everyone.
- **FR-AUTH-2.** Because anonymous keys are bearer secrets, mutations that spend credits (`sites.add`, `sites.requestRescan`) are limited per `ownerKey` (5 adds, 20 rescans per day) and the whole app is capped by FR-BUDGET. A real auth provider (WorkOS or Convex Auth) is a post-MVP upgrade and not claimed as part of the stack.

#### FR-DEMO: Deterministic demo
- **FR-DEMO-1** (US-16). `seed.loadDemo` (internal mutation exposed through a guarded public action) inserts 4 preset sites, about 30 pages, and 12 to 20 precomputed `changes` with `origin: "seed"`, flagged in the UI with a "demo data" chip.
- **FR-DEMO-2.** A controllable demo page: a static page `public/demo-docs/changelog.html` deployed with the app on the same host, registered as site `preset:demo`. Editing it and redeploying (or editing a text file served through a Convex HTTP action `GET /demo/changelog` backed by the `demoPages` table) produces a real `changed` result on the next manual rescan. Using the Convex HTTP action means no redeploy: the operator edits a row from the settings page ("Simulate breaking change" button) and the next rescan detects it end to end through Firecrawl.
- **FR-DEMO-3.** The demo route is excluded from the daily cron and rescans only on demand, so scripted demos never burn the budget.

### 6.2 Non-functional requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-1 | Cost | Total Firecrawl spend over the build week at most 600 credits (reserve at least 400). Hard stop at 850. All other services free tier, $0 spend, no payment card entered. |
| NFR-2 | Cost | Convex stays under Free limits [V]: 1M function calls per month, 20 GB-hours action compute per month, 0.5 GB database (see Architecture capacity estimate). |
| NFR-3 | Latency | Reactive timeline reflects a new `changes` row within 2 s of the mutation commit (Convex subscription push). Initial feed render under 1.5 s on broadband with 100 changes. |
| NFR-4 | Latency | Single-site manual rescan of up to 10 pages completes within 90 s at the Free tier rate of 10 scrapes/min [V] and 2 concurrent browsers [V]. Larger sites run in the background with progress shown. |
| NFR-5 | Reliability | Every external call has a timeout (Firecrawl 60 s per scrape, 120 s per crawl poll window; Composio 15 s). Convex actions have a 10-minute ceiling [V], so batch polling is split into resumable steps through the scheduler (poll every 10 s up to 5 min, then reschedule). |
| NFR-6 | Reliability | All writes triggered by an action are idempotent (dedupe keys, unique indexes). Re-running any action must not create duplicate changes or alerts. |
| NFR-7 | Reliability | A failure in one site or one page never aborts the rest of a scan. Errors are recorded per page. |
| NFR-8 | Security | No secret in the repo. Keys live in Convex environment variables (server side) and `.env.local` (gitignored) for local dev. `.env.example` lists placeholders only. Client bundle contains only the Convex URL and the public Sentry DSN. |
| NFR-9 | Security | SSRF guard: user-supplied URLs must be http(s), not an IP literal, not `localhost`, `*.local`, `*.internal`, or private ranges. Firecrawl performs the fetch, but the guard still prevents wasted credits and abuse. |
| NFR-10 | Security | Diff text and extracted fields are untrusted. Render as text, never as HTML. Strip control characters. Truncate before putting into GitHub issues or Slack to avoid prompt-like content being interpreted by tools. |
| NFR-11 | Privacy | No personal data collected beyond the anonymous `ownerKey`. Sentry: `dataCollection` off for user info, cookies and query params, replay masks all text and inputs. |
| NFR-12 | Observability | Sentry in client and Node actions. Each scan emits structured logs (`runId`, `siteId`, counts). Tags: `siteId`, `runId`, `op`. |
| NFR-13 | Quality | TypeScript `strict: true`. Convex argument and return validators on every function. Unit tests for URL normalization, diff noise filter, rules classifier, severity merge, dedupe key, budget guard. |
| NFR-14 | Usability | A new user reaches the first visible diff in under 2 minutes using the demo workspace. |
| NFR-15 | Compatibility | Latest Chrome, Safari and Firefox. Responsive down to 360 px. |
| NFR-16 | Compliance | Be a polite crawler: no more than the configured cadence, honour Firecrawl's own handling of robots, user-visible list of watched URLs. |

## 7. Success metrics

Metrics are measured from Convex tables and the Sentry dashboard. Targets apply at submission time (Dec 20) unless noted.

| Metric | Definition | Target |
|---|---|---|
| Detection recall (demo) | Of 10 scripted edits to the controllable demo page (adds, removals, rewording, deprecation notices), share that produce a `changes` row | at least 9 of 10 |
| False-positive rate | Share of `changes` on non-demo real pages that are only noise (dates, nav) after a manual review of the first 30 | at most 20% |
| Classification accuracy | On 15 hand-labelled real diffs, share where `kind` and `severity` match the label | at least 70% overall, at least 80% recall on `breaking` |
| Evidence integrity | Share of stored items whose `evidenceQuote` is a substring of the source | 100% (enforced by FR-EXTRACT-5) |
| Alert delivery | Share of eligible changes that produce exactly one sent alert per channel | at least 95%, zero duplicates |
| Time to alert | Detection (`changes.detectedAt`) to alert sent (`alerts.sentAt`) | median under 60 s |
| Time to first diff | New visitor to first visible diff with the demo workspace | under 2 minutes |
| Credit efficiency | Total Firecrawl credits at submission | at most 600 of 1,000 |
| Extraction savings | Share of scans where extraction ran only on changed pages | 100% (extraction calls count equals `changed` count) |
| Reliability | Cron runs finishing without an unhandled error over the final 48 h | at least 95% |
| Sentry hygiene | Unresolved Sentry issues at submission | 0 unexplained |
| Build Break proof | Partner evidence lines each backed by a checked-in file | 4 of 4 (Convex, Firecrawl, Composio, Sentry) |

## 8. Release plan (4 days)

| Day | Date | Scope |
|---|---|---|
| 1 | Dec 17 | Vite + React + TS shell. Convex project, `schema.ts`, `sites`/`pages` functions. `firecrawlActions.map`, baseline scrape with `changeTracking`. Verify option shapes against the live API. Sentry client init. |
| 2 | Dec 18 | `crons.ts`, `scanActions.runSite` with batch scrape, noise filter, `changes` creation, diff view, reactive feed. JSON extraction on changed pages. Credit ledger. |
| 3 | Dec 19 | Severity/rules, stack relevance, Composio GitHub + Slack alert, search for migration guides, text search UI. Retry logic. Sentry in actions. |
| 4 | Dec 20 | Polish, demo seed and controllable page, deploy, `hackathon.md`, README, submit before 11:59 PM PT (target 6:00 PM PT). |

Dates for days 1 to 4 assume work begins Dec 17. Today is Dec 15, so Dec 15 and 16 are for docs, scaffolding and account setup (free tiers only). The `/extract` removal on Dec 17 is irrelevant because we never call it.

## 9. Build Break rule compliance

Source: `idea-research.md` (research notes gathered Dec 15) plus Build Break site data. Items marked [U] could not be confirmed.

| Rule | How Driftwatch complies | Evidence |
|---|---|---|
| Entrant 18+, not an excluded person or region | Builder responsibility. Confirm before submitting. | n/a |
| Team size | Solo. The site FAQ says max 2 and the GitHub README says up to 4 [U]. Solo satisfies both. | n/a |
| One app per person per week | One submission: Driftwatch. | n/a |
| Deadline Sun Dec 20, 11:59 PM PT | Release plan targets 6 PM PT on Dec 20 and a submission edit buffer (edits allowed until close, per the site). | section 8 |
| Convex plus at least one partner | Convex plus Firecrawl, Composio, Sentry (three partners). | table below |
| Live URL | Convex-hosted frontend or a free static host. **[U]** Final host choice: Convex self-hosting of static files is supported by Convex but not verified here. Fallback: any free static host. No deploy is done as part of this documentation task. | ARCHITECTURE.md section 6 |
| Public GitHub repo | Repo is created and pushed by the builder at submission. This document set does not add a remote or push. | n/a |
| Build log in repo | `hackathon.md` at repo root, public, exact header and section order from `log-format.md`. Log entries are `### YYYY-MM-DD - <short sha>`, oldest first, 2 to 6 lines, at most about 3 per day, skip docs-only commits. | section 9.2 |
| Proof must be checked-in source, not a dependency or README mention | Each partner has an import or SDK call in a named file. | table below |
| No secrets, emails, phone numbers or private hosts in the log | `.env.example` has placeholders. Env var names only. | NFR-8 |
| Judging: judges and agents confirm real partner stack use | Keep proof files small, obvious and named in `hackathon.md`. | table below |
| No payment pages | Free tiers only. No signup was performed as part of this documentation task. | NFR-1 |

### 9.1 Partner proof map

| Partner id | Detection signal (from `partners.md`) | What the app does | Proof file(s) |
|---|---|---|---|
| `convex` | `convex` package | Schema with search indexes, crons, actions, scheduler, reactive queries | `convex/schema.ts`, `convex/crons.ts`, `convex/scanActions.ts` |
| `firecrawl` | `@mendable/firecrawl-js` | map, crawl baseline, scrape with `changeTracking`, `json` format, search, batch scrape | `convex/firecrawlClient.ts` (SDK import and every call), `convex/scanActions.ts` |
| `composio` | `@composio/core` | Files a GitHub issue and posts a Slack message for high severity changes | `convex/notifyActions.ts` |
| `sentry` | `@sentry/*` | Error capture in browser and Node actions | `src/sentry.ts`, `convex/lib/sentryNode.ts` |

Package name note [V]: npm shows `@mendable/firecrawl-js` and `firecrawl` both at 4.60.0 on 2026-12-15, and the current docs import from `firecrawl` (`import { Firecrawl } from 'firecrawl'`). `partners.md` in the Build Break skill lists both `firecrawl` and `@mendable/firecrawl-js` as signals [V], so either is detectable. This plan uses `@mendable/firecrawl-js`. Its class export is still `Firecrawl` on v4 **[U]**: check the package README after install. Do not install both.

### 9.2 `hackathon.md` plan
- Project: Driftwatch. Event: `Build Break`. Partner stack (lowercase ids in list order): `convex, firecrawl, composio, sentry`.
- Partner evidence: one line each, bold partner name, what it does, proof files in backticks (`(convex/schema.ts)` style). No line for a partner without a file.
- Docs-only commits (including these two docs) are skipped in the log.

## 10. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Free-credit pool exhausted | Medium | High | Budget guard, ledger, adaptive cadence, demo route excluded from cron, 150 reserve |
| Quiet week, no real changes | High | Medium | Seeded history and controllable demo page |
| Noisy diffs on JS-heavy docs | Medium | Medium | Ignore patterns, minimum diff size, `onlyMainContent` default [U] confirm default, manual mute |
| Composio setup time or OAuth issues | Medium | High | Budget a half day. Fallback: Slack-only via incoming webhook is NOT allowed to replace Composio for proof. If blocked, ship in-app alert plus Composio GitHub only |
| Firecrawl API shape differs from docs | Medium | Medium | Isolate all calls in `convex/firecrawlClient.ts`, day-1 smoke test, typed wrappers |
| Rate limit 10 scrapes/min | High | Low | `maxConcurrency: 2`, per-site pages cap 12, scans staggered through the scheduler |
| Convex action 10-minute limit | Low | Medium | Resumable polling steps (NFR-5) |
| LLM hallucinated breaking change | Medium | High | Evidence quote substring check, diff-grounded prompt, human-readable raw diff always shown |
| Anonymous key abuse | Low | Medium | Per-key rate limits, global budget guard |
| Terms of service of scraped sites | Low | Medium | Public docs only, low cadence, preset allowlist |

## 11. Open questions (all marked [U])

1. Firecrawl change tracking surcharge: docs say `git-diff` mode has no extra cost [V], so it is 1 credit per page. The `json` change-tracking mode costs 5 per page [V] and is NOT used.
2. Does `changeTracking` inside `crawl.scrapeOptions` work in SDK v4 (docs say /crawl is supported [V], shape untested)?
3. Free-plan credit refresh behaviour.
4. Composio free plan limits for toolkit calls: pricing page shows Free at 10,000 tool calls per month, 3 members, no credit card [V]. Alert volume here is tiny. Whether managed OAuth for GitHub works on Free without own OAuth app is not verified.
5. Convex Sentry integration (exception reporting) is Pro-only [V], so the app reports errors itself from Node actions with the Sentry SDK. Behaviour of Sentry flush inside a short-lived Convex action must be tested.
6. Live URL hosting choice.

## 12. Sources checked (2026-12-15)

- Firecrawl change tracking: https://docs.firecrawl.dev/features/change-tracking [V]
- Firecrawl map: https://docs.firecrawl.dev/features/map [V]
- Firecrawl batch scrape: https://docs.firecrawl.dev/features/batch-scrape [V]
- Firecrawl billing and credit costs: https://docs.firecrawl.dev/billing [V]
- Firecrawl rate limits: https://docs.firecrawl.dev/rate-limits [V]
- Firecrawl /extract deprecation: https://docs.firecrawl.dev/features/extract [V]
- Firecrawl Node SDK: https://docs.firecrawl.dev/sdks/node [V]
- Convex cron jobs: https://docs.convex.dev/scheduling/cron-jobs [V]
- Convex text search: https://docs.convex.dev/search/text-search [V]
- Convex actions: https://docs.convex.dev/functions/actions [V]
- Convex limits: https://docs.convex.dev/production/state/limits [V]
- Convex exception reporting: https://docs.convex.dev/production/integrations/exception-reporting [V]
- Composio quickstart, authentication, direct execution: https://docs.composio.dev/docs/quickstart , /docs/authentication , /docs/tools-direct/executing-tools [V]
- Composio pricing: https://composio.dev/pricing [V]
- Sentry React and Node: https://docs.sentry.io/platforms/javascript/guides/react/ , /guides/node/ [V]
- npm registry for `@mendable/firecrawl-js`, `firecrawl`, `@composio/core` [V]
