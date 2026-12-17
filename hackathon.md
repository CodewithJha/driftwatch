# Hackathon log

- **Project:** Driftwatch
- **Event:** Build Break
- **What it does:** Watches developer docs and changelogs with Firecrawl, flags breaking changes as diffs with severity, and files GitHub issues and Slack alerts.
- **Live app:** https://codewithjha.github.io/driftwatch/
- **Repo:** https://github.com/CodewithJha/driftwatch
- **Frontend:** Other
- **Convex deployment:** https://hearty-raccoon-478.convex.cloud
- **Components:** none
- **Partner stack:** convex, firecrawl, composio, sentry
- **Convex features:** schema, indexes, full-text search, queries, mutations, actions, crons, scheduled functions, realtime queries, paginated queries
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-15T04:10:05Z
- **Last updated:** 2026-12-17T15:00:00Z

Frontend note: the static build is served by GitHub Pages and talks to the production Convex deployment above.

## Partner evidence

What each partner does in the running app, and what has been seen working on the live site. Dates are UTC.

- **Convex:** schema with a full-text search index, queries, mutations, actions, crons (rescan every 12 h, sweep every 15 min) and scheduled functions, consumed by the app through realtime and paginated queries (`convex/schema.ts`, `convex/crons.ts`, `convex/scanActions.ts`, `convex/changes.ts`, `src/routes/Feed.tsx`)
- **Firecrawl:** map for discovery, scrape with change tracking and batch scrape for baselines and rescans, JSON extraction on changed pages only, search for migration guides (`convex/firecrawlClient.ts`, `convex/discoveryActions.ts`, `convex/scanActions.ts`, `convex/extractActions.ts`)
- **Composio:** connects a GitHub or Slack account per alert channel, then files a GitHub issue (labelled, with a diff excerpt) or posts a Slack message (site, page, severity, summary, diff excerpt, link to the change page) for high severity changes. Tool versions are pinned, one alert row exists per change and channel, a retry first looks for an issue it already filed, and delivery status and the issue or message link show on the change detail page (`convex/composioClient.ts`, `convex/notifyActions.ts`)
- **Sentry:** error capture in the browser and in Node actions, traces around Firecrawl and Composio calls, cron monitors for the rescan and sweep crons, source map upload on build (`src/sentry.ts`, `src/main.tsx`, `convex/lib/sentryNode.ts`, `convex/lib/withSentry.ts`)

## Evidence at a glance

Screenshots of the deployed site and GitHub, taken 2026-12-17 with a fresh browser profile. Nothing is edited. The Slack workspace is private, so the Slack delivery is shown by the alert row on the change page (status `sent`, link to the message), not by a Slack screenshot.

| Screenshot                                                                   | Shows                                                                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [`docs/assets/hero.png`](docs/assets/hero.png)                               | First screen: hero and the latest detected change with links to the diff, Slack and GitHub issue |
| [`docs/assets/feed.png`](docs/assets/feed.png)                               | Timeline with the real high severity change                                                      |
| [`docs/assets/change-detail.png`](docs/assets/change-detail.png)             | Change page: before and after view, first extracted item                                         |
| [`docs/assets/diff-and-extraction.png`](docs/assets/diff-and-extraction.png) | Side-by-side diff (+13 -2), second extracted item, alert rows                                    |
| [`docs/assets/github-issue-1.png`](docs/assets/github-issue-1.png)           | GitHub issue #1 filed by Composio                                                                |
| [`docs/assets/settings-budget.png`](docs/assets/settings-budget.png)         | Settings and budget panel for a new visitor                                                      |
| [`docs/assets/connect-pending.png`](docs/assets/connect-pending.png)         | New GitHub channel after Connect: "Waiting for you to approve access"                            |

## Architecture

The browser talks only to Convex. All outside work runs in Convex actions, so API keys never reach the client.

```mermaid
flowchart TB
  V([Visitor]) --> FE["GitHub Pages<br/>Vite + React frontend"]
  FE <-->|"reactive queries, mutations"| CX["Convex production backend<br/>database, search index, crons, credit guard"]
  CX -->|"cron every 12 h or Rescan button"| SC["Convex actions<br/>scan, extract, notify"]
  SC -->|"map, scrape + changeTracking,<br/>batch scrape, JSON extraction"| FC[Firecrawl]
  FC -->|"git-diff and extracted items"| GR["Grade and diff<br/>severity, kind, stack match"]
  GR -->|"stored as a change"| CX
  GR -->|"high severity"| CP[Composio]
  CP --> GH[GitHub issue]
  CP --> SL[Slack alert]
  FE -.->|errors| SN[Sentry]
  SC -.->|"errors, traces, cron check-ins"| SN
```

```mermaid
sequenceDiagram
  autonumber
  participant C as Convex cron or Rescan button
  participant F as Firecrawl
  participant X as Convex actions
  participant P as Composio
  participant O as GitHub and Slack
  C->>F: batch scrape watched pages with changeTracking
  F-->>C: per page: same or changed, plus git-diff
  Note over C,F: Unchanged pages cost 1 credit and stop here
  C->>X: store hash and excerpt, create a change per changed page
  X->>F: scrape with json format on the changed page only
  F-->>X: breaking items with evidence quotes
  X->>X: grade severity, check stack match
  X->>P: high severity: one alert per change and channel
  P->>O: file GitHub issue, post Slack message
  O-->>X: issue URL, message link, status sent
```

A cron scans due sites every 12 hours.

### Verified live

Production backend `hearty-raccoon-478` deployed with `npx convex deploy`. Checks used headless Chromium against https://codewithjha.github.io/driftwatch/ at 1440x900. Dates are UTC.

- **The real detected change:** our own public sample changelog (https://codewithjha.github.io/driftwatch/demo-page/changelog.html, a page we control) got a v3.0.0 entry. A manual rescan from the app reported `changed 1`. Firecrawl JSON extraction returned 2 breaking items (`limit` renamed to `page_size`; `sort_by` removed, removal date 2027-01-15), severity high. The change opened GitHub issue https://github.com/CodewithJha/driftwatch/issues/1 and posted Slack message ts 1797480373.173549 in #driftwatch-alerts (https://driftwatch-group.slack.com/archives/C0CSU2XHY4F/p1797480373173549, visible to workspace members only). Both alert rows are `sent` after 1 attempt. This is a controlled sample: we edited the page ourselves, so it shows the pipeline works but is not a third party's change.
- **Public visibility:** the sample site is published as the system preset `driftwatch-sample` (`admin:publishSampleSite`). A fresh browser with empty storage sees the change in the feed (1 change, high; the hero also links to it), 9 shared sites (the sample plus 8 changelog presets: GitHub, Vercel, Cloudflare, Stripe, Firecrawl, Linear, OpenAI API, Node.js Blog), the change detail with the real diff, extracted items, severity and links to the issue and the Slack message, and the budget panel. No owner keys are exposed. There were no console errors and no failed requests on the pages tested, other than the GitHub Pages 404 on direct links.
- **Convex:** schema with search index, queries, mutations, actions, crons, scheduled functions and realtime and paginated queries, all in use on production. The rescan and sweep crons check in to Sentry as `ok` (sweep 14:07Z, rescan 05:37Z).
- **Firecrawl (centerpiece):** `map`, change-tracking `scrape` and batch scrape, and `scrape` with the `json` format for extraction all ran on production data. Firecrawl's credit API shows 961 of 1,000 credits remaining. The 8 preset baselines each cost 1 credit.
- **Composio, GitHub and Slack:** both accounts are connected through Composio and delivered the real alerts above. As a fresh visitor, adding a GitHub channel and pressing Connect opens Composio's approval page (dashboard.composio.dev/link/...). The first test showed a bug: the card flipped to "Needs reconnecting" because Composio reports a new link as `INITIALIZING`, which the app mapped to an error. It is fixed and deployed (the mapping now treats INITIALIZING and INITIATED as pending, with a test). The earlier fix that adopts an already active account (f5cf09f) is part of the published frontend, which was built from a later commit. Re-tested on the deployed site on 2026-12-17 with an empty browser profile: adding a GitHub channel and pressing Connect opened dashboard.composio.dev in a new tab and the card showed "Waiting for you to approve access" with Check again and Open the approval page, and no error.
- **Sentry:** the browser and Convex projects hold events, including one real error from the Composio connect path (`ComposioMultipleConnectedAccountsError`, since fixed) and the deliberate probe events. Cron monitors `driftwatch-rescan` and `driftwatch-sweep` are active with `ok` check-ins. Releases are named after commit SHAs.

### Verification

| Check                         | Result                                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm run verify`              | Passes: 732 tests in 55 files, typecheck, lint, guards, build                                                   |
| CI and Deploy to GitHub Pages | Green on the latest `main` commit                                                                               |
| Firecrawl credits             | 961 of 1,000 left by Firecrawl's credit API; the app's own ledger shows 49 used and the two were not reconciled |

### Not verified yet

- A change on a third-party site. The 8 presets were baselined on 2026-12-17 and none has changed since. The first cron rescan is due about 15:55Z.
- A cron-triggered scan that detects a change. Cron check-ins are `ok`, but the real change came from a manual rescan.
- Migration-guide search finding links: the real change returned none.
- Sentry errors from other users' sessions.
- Batch scrape and crawl baselines above 3 pages, and the daily credit cap tripping in production (covered by unit tests).
- Completing the Composio OAuth approval as an unrelated person. A fresh visitor reaches the approval page, no further.

### Known rough edges

- The hero graphic shows illustrative "payments-api", "cloud-cli" and "sms-gateway" lines. They are artwork, not data from the app.
- The public cap of 10 new sites a day across all visitors was still used up at 14:30Z on 2026-12-17 (Settings shows 10 of 10 today), so a new visitor cannot add a site until 00:00 UTC.
- The page picker shows only the URL path, so pages from different hosts of one site look like duplicates.
- Direct links to inner pages on GitHub Pages first return a 404 and are then served by the app, which logs a 404 in the browser console.
- One extra extracted item is missing: the sample page also lowers the free tier rate limit from 60 to 30 requests a minute, and extraction did not list it. The raw diff shows it.

Tests: `npm run verify` passes (55 test files, 732 tests). `npm run e2e` walks the demo-mode app at both sizes. `E2E_LIVE=1 npm run e2e:live` is a read-only smoke test of the live site that spends no credits.

## Log

### 2026-12-17 - latest change on the first screen

A fresh visitor now sees the newest change with links to its diff, GitHub issue and Slack message under the hero, without scrolling to the timeline (`src/components/landing/LatestProof.tsx`). Docs gained Mermaid diagrams and real screenshots in `docs/assets/`.

### 2026-12-15 - 4ed8614

Scaffolded the app (Vite, React, strict TypeScript, CI, repo guards), defined the
Convex schema with indexes and a full-text search index over change text, and
added the credit budget guard and the pinned Firecrawl client with typed errors,
retries and rate limits. Convex features: schema, indexes, full-text search
(`convex/schema.ts`, `convex/budget.ts`, `convex/firecrawlClient.ts`).

### 2026-12-15 - 3cfd5ff

Site add, page selection, rescan and scan-lock mutations; the scan decision table
and run lifecycle; timeline, search and change-detail queries; the discovery,
baseline, scan, extraction and migration-search actions with crons; alert channels
with Composio delivery; Sentry in Node actions and in the browser. All external
APIs are mocked in tests. Convex features: queries, mutations, actions, crons,
scheduled functions (`convex/sites.ts`, `convex/scan.ts`, `convex/changes.ts`,
`convex/scanActions.ts`, `convex/crons.ts`, `convex/notifyActions.ts`).

### 2026-12-15 - e8ccf16

Placeholder UI that exercises the backend end to end: a timeline fed by paginated
live queries with search and filters, add-site and page selection, change detail
with the raw diff and extracted items, alert channel settings with the Composio
connect flow, and a budget panel. Convex features: realtime queries, paginated
queries (`src/routes/Feed.tsx`, `src/routes/Sites.tsx`, `src/routes/SiteDetail.tsx`,
`src/routes/ChangeDetail.tsx`, `src/routes/Settings.tsx`).

### 2026-12-16 - 76732f3

Production backend on Convex and a static build on GitHub Pages pointed at it. The
timeline query filters by owner so first-visit pagination cursors stay valid, routes
are lazy-loaded, and the map credit is refunded on timeouts and 5xx errors. Convex
features: queries, paginated queries (`convex/changes.ts`, `convex/discoveryActions.ts`).

### 2026-12-16 - 47045e5

Sentry traces around Firecrawl and Composio calls, cron monitors for the rescan and
sweep crons, and source map upload. A credit budget caps daily credits at 60, new
sites at 2 per visitor a day and 10 overall, and watched pages at 40 (5 per site).
Convex features: crons, actions, queries (`convex/budget.ts`, `convex/crons.ts`,
`convex/lib/withSentry.ts`).

### 2026-12-16 - aee14a3

End-to-end run on the live site: two real docs sites discovered, baselined and
rescanned, Slack connected through Composio and one labelled test alert delivered.
Added a read-only live smoke spec and made the demo spec wait for row counts to settle
(`e2e/live.e2e.ts`, `e2e/demo.e2e.ts`).

### 2026-12-17 - sample changelog published, Connect fix

The one real detected change (v3.0.0 on the sample changelog) opened GitHub issue #1 and a Slack alert. It was owned by one visitor, so first-time visitors saw an empty feed. It is now a public system preset with showcase alert proof (`convex/admin.ts`, `convex/changes.ts`, `convex/lib/presets.ts`). A new Composio link is treated as pending while it is INITIALIZING (`convex/notifyActions.ts`). Convex features: queries, mutations (`convex/changes.ts`, `convex/admin.ts`).
