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
- **Last updated:** 2026-12-17T00:00:00Z

Frontend note: the static build is served by GitHub Pages and talks to the production Convex deployment above.

## Partner evidence

What each partner does in the running app, and what has been seen working on the live site. Dates are UTC.

- **Convex:** schema with a full-text search index, queries, mutations, actions, crons (rescan every 12 h, sweep every 15 min) and scheduled functions, consumed by the app through realtime and paginated queries (`convex/schema.ts`, `convex/crons.ts`, `convex/scanActions.ts`, `convex/changes.ts`, `src/routes/Feed.tsx`)
- **Firecrawl:** map for discovery, scrape with change tracking and batch scrape for baselines and rescans, JSON extraction on changed pages only, search for migration guides (`convex/firecrawlClient.ts`, `convex/discoveryActions.ts`, `convex/scanActions.ts`, `convex/extractActions.ts`)
- **Composio:** connects a GitHub or Slack account per alert channel, then files a GitHub issue (labelled, with a diff excerpt) or posts a Slack message (site, page, severity, summary, diff excerpt, link to the change page) for high severity changes. Tool versions are pinned, one alert row exists per change and channel, a retry first looks for an issue it already filed, and delivery status and the issue or message link show on the change detail page (`convex/composioClient.ts`, `convex/notifyActions.ts`)
- **Sentry:** error capture in the browser and in Node actions, traces around Firecrawl and Composio calls, cron monitors for the rescan and sweep crons, source map upload on build (`src/sentry.ts`, `src/main.tsx`, `convex/lib/sentryNode.ts`, `convex/lib/withSentry.ts`)

### Verified live

Production backend deployed on 2026-12-16 with `npx convex deploy`. Checks were run with headless Chromium against https://codewithjha.github.io/driftwatch/ at 1440x900 and 390x844.

- **Convex:** the live pages read and write production data. A fresh browser identity was created, two sites were added, and the feed, site detail, change detail, settings and budget pages rendered with no horizontal overflow and no console errors other than the GitHub Pages 404 on direct links (the host serves the app after a 404 redirect). The budget panel reads the production credit ledger (24 of 1,000 credits used at the end of the run, 24 of 60 for the day).
- **Firecrawl:** discovery (map) on `docs.astral.sh/uv/` found 2 candidate pages and on `vite.dev` found 5. Baselines were taken for 2 and 3 selected pages. One manual rescan of the vite.dev pages returned `new 0, same 3, changed 0, removed 0, error 0`. Credit usage from the Firecrawl API went from 1,004 to 994, which is 10 credits for the whole run (2 maps, 5 baseline pages, 3 rescan pages).
- **Composio, Slack:** a Slack channel (#driftwatch-alerts, workspace Driftwatch) was added in Settings and the connection refreshed to Connected through the OAuth link made for that owner. One test alert was delivered earlier on 2026-12-16. The Slack message history shows the message (ts 1797446620.333379) and the alert row is `sent` after 1 attempt. The richer Slack format (diff excerpt, permalink, channel name mapped to its id) is deployed and covered by mocked tests, but has not been sent live yet.
- **Composio, GitHub:** the account CodewithJha is connected. On 2026-12-16 a GitHub channel for CodewithJha/driftwatch was added in Settings, shown as Connected and enabled. A second connect request exposed a bug (Composio refuses a second link while an account is active), fixed so the existing account is adopted. The fix is deployed to the backend and not yet in the published frontend.
- **Sentry:** the browser project and the Convex project each hold a probe event from this deployment, the two cron monitors (rescan, sweep) exist, and releases are named after commit SHAs.

A second pair of rescans on 2026-12-16 (vite.dev: 3 pages, docs.astral.sh/uv: 2 pages) again found no change. Firecrawl credits went from 994 to 989 for that step. No real change has been detected, so no real alert was dispatched and **no GitHub issue exists** (there is no issue URL to cite).

The one Slack message was a test: a change row labelled `[TEST ALERT]` was inserted directly with the origin `demo` and sent through the normal dispatch and Composio path. That change and its alert row were deleted from production afterwards. It is no longer in the live feed. The message itself stays in the Slack channel history.

Re-checked on 2026-12-17 with read-only queries against production (hearty-raccoon-478): 13 sites (4 from the earlier run, a demo-page site, and 8 public changelog presets), 40 pages, 18 scan runs, 20 snapshots, **0 changes, 0 alerts, 0 diffs**. A fresh visitor's budget panel on the live site showed 40 of 1,000 credits used and 11 of 60 for the day. `npm run e2e:live` passed against the live site (4 assertions, desktop and phone), and `npm run e2e` passed (40 assertions).

### Not verified yet

- A real change detected by a rescan, its JSON extraction, severity grade and migration-guide search. The extraction and search code paths have run only against mocks and recorded response fixtures.
- A GitHub issue and a Slack message from a real detected change. Both channels are connected and enabled, but no real change has happened yet, and no alert was faked.
- Adding more sites: the owner key hit the 2 new sites per day limit, so no further site was added.
- The 12 hour rescan cron and the 15 minute sweep cron firing on their own in production, and the Sentry cron check-ins they should send.
- Sentry errors from real user sessions. Only deliberate probe events have been seen.
- Batch scrape and crawl baselines above 3 pages, and the daily credit cap tripping in production (it is covered by unit tests).

### Known rough edges

- The page picker shows only the URL path, so pages from different hosts of one site (for example `v4.vite.dev/releases` and `vite.dev/releases`) look like duplicates.
- Direct links to inner pages on GitHub Pages first return a 404 and are then served by the app, which logs a 404 in the browser console.

Tests: `npm run verify` passes (54 test files, 727 tests). `npm run e2e` walks the demo-mode app at both sizes. `E2E_LIVE=1 npm run e2e:live` is a read-only smoke test of the live site that spends no credits.

## Log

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
