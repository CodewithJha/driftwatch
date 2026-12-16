# Hackathon log

- **Project:** Driftwatch
- **Event:** Build Break
- **What it does:** Watches developer docs and changelogs with Firecrawl, flags breaking changes as diffs with severity, and files GitHub issues and Slack alerts.
- **Live app:** not deployed
- **Repo:** https://github.com/CodewithJha/driftwatch
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** none
- **Partner stack:** convex, firecrawl, composio, sentry
- **Convex features:** schema, indexes, full-text search, queries, mutations, actions, crons, scheduled functions, realtime queries, paginated queries
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-15T04:10:05Z
- **Last updated:** 2026-12-15T06:08:10Z

## Partner evidence

- **Convex:** schema with a full-text search index, queries, mutations, actions, crons and scheduled functions, consumed by the app through realtime and paginated queries (`convex/schema.ts`, `convex/crons.ts`, `convex/scanActions.ts`, `convex/changes.ts`, `src/routes/Feed.tsx`)
- **Firecrawl:** map for discovery, crawl for baselines, scrape with change tracking and batch scrape for rescans, JSON extraction on changed pages only, search for migration guides (`convex/firecrawlClient.ts`, `convex/discoveryActions.ts`, `convex/scanActions.ts`, `convex/extractActions.ts`)
- **Composio:** files a GitHub issue and posts a Slack message for high severity changes, with an OAuth connect flow per channel (`convex/composioClient.ts`, `convex/notifyActions.ts`)
- **Sentry:** error capture in the browser and in Node actions (`src/sentry.ts`, `src/main.tsx`, `convex/lib/sentryNode.ts`, `convex/lib/withSentry.ts`)

Verification note: the pipeline was run end to end on a local Convex deployment against a mock Firecrawl server. Real Firecrawl, Composio and Sentry calls have not been made yet; the evidence above shows where each is used in code, not that it has run live.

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
