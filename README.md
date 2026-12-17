# Driftwatch

Git log for the web. Driftwatch watches developer docs and changelogs, turns page edits into diffs, flags breaking changes and deprecations with a severity, and alerts you on GitHub or Slack before an upgrade breaks your build.

Live app: https://codewithjha.github.io/driftwatch/ (static build on GitHub Pages, production backend on Convex).

The public feed shows system-owned changes plus the viewer's own. The sample changelog site is published as a system preset (`driftwatch-sample`) by the internal mutation `admin:publishSampleSite`, which also marks the operator's two alert channels as `showcase` so their delivery proof is visible on that change. Nothing else is shared.

> Status (2026-12-17): deployed and verified on the live site. One real breaking change has been detected, extracted and graded end to end: v3.0.0 of our own public sample changelog (https://codewithjha.github.io/driftwatch/demo-page/changelog.html) opened GitHub issue [#1](https://github.com/CodewithJha/driftwatch/issues/1) and posted a Slack alert (ts 1797480373.173549, #driftwatch-alerts). That change is public: every first-time visitor sees it in the feed, labelled as a sample page we control, next to 8 public changelog presets. No third-party site has changed since its baseline yet, and unattended cron scans have not yet produced a change. Details are in [Sponsors: what runs and what is verified](#sponsors-what-runs-and-what-is-verified) and [What a first-time visitor sees](#what-a-first-time-visitor-sees). The docs are the source of truth; work follows [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md).

## Why

Breaking changes are usually announced in a changelog, a migration page or a quiet docs edit. Nobody reads all of them, and not every library publishes an RSS feed. Driftwatch reads them for you, keeps the evidence (the exact diff and a quote from the page), and tells you only about what matters for your stack.

## How Firecrawl is used

Firecrawl is the only component that touches the web. Each capability has one job:

| Capability                     | Used for                                                     |
| ------------------------------ | ------------------------------------------------------------ |
| `map`                          | Find changelog, release and migration URLs on a site         |
| `crawl`                        | Bulk baseline of a larger page set                           |
| `scrape` with `changeTracking` | Baseline and page-level `git-diff` snapshots                 |
| batch scrape                   | Rescan the watched page list in one job                      |
| `scrape` with `json` format    | Structured breaking-change extraction, on changed pages only |
| `search`                       | Find migration guides for a detected change                  |

Detection costs 1 credit per page; the more expensive extraction runs only when Firecrawl reports a change. All calls live in one module, `convex/firecrawlClient.ts`. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) section 3.3 and [`docs/CREDIT_BUDGET.md`](docs/CREDIT_BUDGET.md).

## Sponsors: what runs and what is verified

Dates are UTC. "Live" means seen on https://codewithjha.github.io/driftwatch/ with the production backend. The full log is in [`hackathon.md`](hackathon.md).

| Partner   | What it does in the running app                                                                                                                                                                                                                                   | Verified live (2026-12-17)                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Not verified yet                                                                                                                    |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Convex    | Database, reactive queries, search index, scheduler, crons, actions, credit budget. The browser talks only to Convex.                                                                                                                                             | Production deployment `hearty-raccoon-478`. A fresh browser sees the public feed, 9 watched sites, the change detail and the budget panel, all read live. The two crons check in to Sentry as `ok` (sweep 2026-12-17 14:07Z, rescan 05:37Z).                                                                                                                                                                                                                                      | A cron-triggered scan that finds a change. The first one is due 12 h after the preset baselines (about 15:55Z).                     |
| Firecrawl | `map` finds pages, change-tracking scrapes and batch scrapes take baselines and rescans, `scrape` JSON extraction and `search` run on changed pages only. Centerpiece of the app.                                                                                 | A change-tracking rescan of the sample changelog returned `changed 1`, and JSON extraction returned 2 breaking items (`limit` renamed to `page_size`, `sort_by` removed) with evidence quotes. Maps found pages on docs.astral.sh/uv and vite.dev. 9 sites are baselined. Firecrawl's credit API shows 961 of 1,000 credits remaining.                                                                                                                                            | Migration-guide `search` on a real change (none found links for this one). Baselines above 3 pages. A change on a third-party site. |
| Composio  | OAuth connect per alert channel, then a labelled GitHub issue or a Slack message (site, page, severity, summary, diff excerpt, link) for high severity changes. Pinned tool versions, one alert per change and channel, retries check for an issue already filed. | GitHub issue [#1](https://github.com/CodewithJha/driftwatch/issues/1) and Slack message [ts 1797480373.173549](https://driftwatch-group.slack.com/archives/C0CSU2XHY4F/p1797480373173549) were both created from the real detected change, 1 attempt each, both `sent`. The Slack link opens only for members of that workspace. A first-time visitor can add a channel and press Connect: Composio's approval page opens and the card stays "Waiting for you to approve access". | Completing an OAuth approval as a second, unrelated person.                                                                         |
| Sentry    | Browser and Node error capture, traces around Firecrawl and Composio calls, cron monitors, source maps.                                                                                                                                                           | Browser and Convex projects hold events (including one real Convex error from the Composio connect path, since fixed). Cron monitors `driftwatch-rescan` and `driftwatch-sweep` are active with `ok` check-ins. Releases are named by commit.                                                                                                                                                                                                                                     | Errors from sessions of other users.                                                                                                |

The real change was caused by us: we edited our own sample changelog page to add v3.0.0 and ran a rescan from the app. It is a controlled sample, not a change a third party made, and the app labels the site "Driftwatch sample changelog (our own page)". An earlier labelled Slack test message (ts 1797446620.333379) came from a test row that was deleted and does not count as evidence.

## What a first-time visitor sees

Checked with a fresh Chromium profile (empty storage) on 2026-12-17:

- Hero: a WebGL torn-page graphic. The "payments-api", "cloud-cli" and "sms-gateway" lines in it are illustrative artwork, not detected changes.
- Timeline: 1 change, high severity, "Renamed `limit` to `page_size`" from the sample changelog. The detail page shows the real diff (+13 −2), the 2 extracted breaking items with evidence quotes, and the alert proof with links to GitHub issue #1 and the Slack message.
- Sites: 9 shared sites. These are the sample changelog and 8 public changelog presets (GitHub, Vercel, Cloudflare, Stripe, Firecrawl, Linear, OpenAI API, Node.js Blog). Each has one watched page and was baselined on 2026-12-17. None of the 8 has changed since.
- Settings: no channels, an add-channel form, and the live credit budget. Channels are private per browser. Visitors cannot see the operator's channels, only the delivery proof on the public sample change.
- Limits: each browser may add 2 sites a day and all visitors 10 a day. At the time of checking the 10 a day were already used, so adding a new site would be refused until 00:00 UTC.

## Stack

- Vite, React and TypeScript (strict) for the frontend
- [Convex](https://convex.dev) for database, reactive queries, scheduler, crons and actions
- [Firecrawl](https://firecrawl.dev) for crawling, diffing and extraction
- Composio for GitHub issues and Slack messages on your own accounts
- Sentry for error reporting
- Vitest and `convex-test` for tests, ESLint and Prettier for code quality

## Architecture summary

The browser talks only to Convex. All outside work happens in Convex actions, so API keys never reach the client.

```
Browser (Vite + React + TS)
   | reactive queries / mutations
   v
Convex: database, scheduler, crons, HTTP router
   | actions
   +--> Firecrawl: map, crawl, scrape + changeTracking, json, search, batch
   +--> Composio: GitHub issue, Slack message
   +--> Sentry: errors
```

A cron scans due sites every 12 hours. Each scan batch-scrapes the watched pages, stores only hashes and excerpts in Convex, creates a change per changed page, extracts structured items, and sends an alert when the severity and your stack call for it. A credit guard pauses scanning before the free Firecrawl budget runs out.

## Local setup

Requirements: Node.js 22 or newer and npm.

```sh
npm install
cp .env.example .env.local   # fill in VITE_CONVEX_URL after creating a Convex project
npx convex dev               # links a Convex project and syncs convex/ (needs a Convex login)
# Without a login, `CONVEX_AGENT_MODE=anonymous npx convex dev` runs a local backend instead.
npm run dev                  # in a second terminal, starts Vite
```

Tests, type checks and lint need no Convex login and no network. `npm run e2e:live` is the only script that touches the deployed site, and it reads only.

## Environment variables

Placeholders for all of them are in [`.env.example`](.env.example). Never commit real values.

| Variable                                                                             | Where        | Purpose                                                                                                               |
| ------------------------------------------------------------------------------------ | ------------ | --------------------------------------------------------------------------------------------------------------------- |
| `VITE_CONVEX_URL`                                                                    | `.env.local` | Convex client URL                                                                                                     |
| `VITE_SENTRY_DSN`, `VITE_RELEASE`                                                    | `.env.local` | Browser error reporting and release tag                                                                               |
| `FIRECRAWL_API_KEY`                                                                  | Convex env   | Firecrawl API                                                                                                         |
| `COMPOSIO_API_KEY`                                                                   | Convex env   | Composio API                                                                                                          |
| `COMPOSIO_GITHUB_AUTH_CONFIG_ID`, `COMPOSIO_SLACK_AUTH_CONFIG_ID`                    | Convex env   | Composio auth configs for the connect links                                                                           |
| `COMPOSIO_GITHUB_TOOL_VERSION`, `COMPOSIO_SLACK_TOOL_VERSION`                        | Convex env   | Pinned toolkit versions                                                                                               |
| `SLACK_CHANNEL_IDS`, `SLACK_WORKSPACE_URL`                                           | Convex env   | Optional: map a channel name to its id (`name=C123`) and build message permalinks                                     |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT`                                                   | Convex env   | Server error reporting                                                                                                |
| `CHANGE_TAG`                                                                         | Convex env   | Firecrawl change-tracking tag per environment                                                                         |
| `APP_URL`                                                                            | Convex env   | OAuth callback origin                                                                                                 |
| `DEMO_ENABLED`, `DEMO_BASE_URL`                                                      | Convex env   | Demo workspace switch and public demo page URL                                                                        |
| `ALLOW_PUBLIC_ADDS`                                                                  | Convex env   | Kill switch for the credit-spending add path                                                                          |
| `DAILY_CREDIT_CAP`, `OWNER_ADDS_PER_DAY`, `GLOBAL_ADDS_PER_DAY`, `MAX_WATCHED_PAGES` | Convex env   | Optional spend limits: 60 credits/day, 2 new sites per visitor/day, 10 per day overall, 40 watched pages (5 per site) |

Server-side variables are set with `npx convex env set NAME 'value'`. See [`docs/SECURITY.md`](docs/SECURITY.md) section 2.

## Scripts

| Script                        | What it does                                            |
| ----------------------------- | ------------------------------------------------------- |
| `npm run dev`                 | Start the Vite dev server                               |
| `npm run build`               | Type check and build the frontend into `dist/`          |
| `npm run typecheck`           | Strict type check of `src/` and `convex/`               |
| `npm run lint`                | ESLint with zero warnings allowed                       |
| `npm test`                    | Vitest in watch mode                                    |
| `npm run test:once`           | Run all tests once                                      |
| `npm run test:coverage`       | Run tests with coverage                                 |
| `npm run e2e`                 | Browser walk of every route in demo mode (Playwright)   |
| `E2E_LIVE=1 npm run e2e:live` | Read-only smoke test of the live site, no credits spent |
| `npm run format`              | Format with Prettier                                    |
| `npm run guards`              | Repo guards: no removed Firecrawl endpoint, no secrets  |
| `npm run verify`              | Typecheck, lint, guards, tests and build (what CI runs) |

## Testing

Tests use Vitest, with `convex-test` for Convex functions. Firecrawl, Composio and Sentry are always mocked; no test makes a network call or needs an API key. Test files named `*.node.test.ts` run in Node, other `convex/` tests run in an edge-runtime environment, and `src/` tests run in jsdom. The strategy is in [`docs/TESTING.md`](docs/TESTING.md). CI (`.github/workflows/ci.yml`) runs typecheck, lint, guards, tests with coverage and the build.

## Documentation

| File                                             | Topic                                     |
| ------------------------------------------------ | ----------------------------------------- |
| [`docs/README.md`](docs/README.md)               | Index and reading order                   |
| [`docs/PRD.md`](docs/PRD.md)                     | Requirements and user stories             |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)   | System design and file layout             |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md)       | Convex tables and indexes                 |
| [`docs/BACKEND.md`](docs/BACKEND.md)             | Convex functions                          |
| [`docs/API.md`](docs/API.md)                     | Client API and external service contracts |
| [`docs/FLOWS.md`](docs/FLOWS.md)                 | Sequence diagrams and decision tables     |
| [`docs/UI.md`](docs/UI.md)                       | Screens and components                    |
| [`docs/SECURITY.md`](docs/SECURITY.md)           | Secrets, abuse controls, privacy          |
| [`docs/CREDIT_BUDGET.md`](docs/CREDIT_BUDGET.md) | Firecrawl cost model and budget guard     |
| [`docs/TESTING.md`](docs/TESTING.md)             | Test strategy                             |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)       | Deploying and operating                   |
| [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md)       | Day-by-day build plan                     |

## Build Break

Driftwatch is built for Build Break Week 1 (deadline Sunday 2026-12-20, 11:59 PM PT) on free tiers only. The public build log is `hackathon.md`, and the plan for it is in [`docs/HACKATHON_LOG_PLAN.md`](docs/HACKATHON_LOG_PLAN.md). The live app is https://codewithjha.github.io/driftwatch/ and the production Convex deployment is https://hearty-raccoon-478.convex.cloud.

## License

[MIT](LICENSE), Copyright (c) 2026 Priyanshu Jha.
