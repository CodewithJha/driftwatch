# Driftwatch

Git log for the web. Driftwatch watches developer docs and changelogs, turns page edits into diffs, flags breaking changes and deprecations with a severity, and alerts you on GitHub or Slack before an upgrade breaks your build.

Live app: https://codewithjha.github.io/driftwatch/ (static build on GitHub Pages, production backend on Convex).

> Status (2026-12-17): deployed and exercised on the live site. Discovery, baselines and a rescan ran against the real Firecrawl API. Slack and GitHub are connected through Composio, and one labelled Slack test message was sent on 2026-12-16. The test change row and its alert row have since been deleted from production, so the live backend holds 13 sites, 0 changes and 0 alerts. No real change has been detected yet, so no real GitHub issue or Slack alert exists. Real extraction and grading, and unattended cron runs, are not verified live. Details are in [Sponsors: what runs and what is verified](#sponsors-what-runs-and-what-is-verified). The docs are the source of truth; work follows [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md).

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

| Partner   | What it does in the running app                                                                                                                                                                                                                                   | Verified live (2026-12-16)                                                                                                                                                                                                                 | Not verified yet                                                                                                                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Convex    | Database, reactive queries, search index, scheduler, crons, actions, credit budget. The browser talks only to Convex.                                                                                                                                             | Production deploy. Sites added, pages picked, scans run and feed, detail, settings and budget pages read live data.                                                                                                                        | The 12 h and 15 min crons firing on their own in production.                                                                                                     |
| Firecrawl | `map` finds pages, change-tracking scrapes and batch scrapes take baselines and rescans, JSON extraction and `search` run on changed pages only.                                                                                                                  | Map found 2 pages on docs.astral.sh/uv and 5 on vite.dev. Baselines for 2 and 3 pages. One rescan: same 3, changed 0. Firecrawl's credit API showed 10 credits used for the run.                                                           | JSON extraction, severity grading and migration search on a real change. Baselines above 3 pages.                                                                |
| Composio  | OAuth connect per alert channel, then a labelled GitHub issue or a Slack message (site, page, severity, summary, diff excerpt, link) for high severity changes. Pinned tool versions, one alert per change and channel, retries check for an issue already filed. | Slack and GitHub (CodewithJha/driftwatch) were both connected and enabled. One labelled test message was delivered to #driftwatch-alerts on 2026-12-16 (Slack ts 1797446620.333379). Its alert row has since been deleted from production. | Any GitHub issue (none has been filed, there is no issue URL) and any Slack message from a real detected change. The richer Slack format has not been sent live. |
| Sentry    | Browser and Node error capture, traces around Firecrawl and Composio calls, cron monitors, source maps.                                                                                                                                                           | Probe events in the browser and Convex projects, two cron monitors defined, releases named by commit.                                                                                                                                      | Errors from real sessions and cron check-ins from production runs.                                                                                               |

The one Slack message sent so far came from a test change row, inserted directly and sent through the normal dispatch path. That row and its alert row were deleted from production on 2026-12-17 (the live feed is empty of it), but the message itself remains in the Slack channel history. It does not show that a real page change was detected and graded.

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
