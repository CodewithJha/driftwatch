# Driftwatch

Git log for the web. Driftwatch watches developer docs and changelogs, turns page edits into diffs, flags breaking changes and deprecations with a severity, and alerts you on GitHub or Slack before an upgrade breaks your build.

Live app: https://codewithjha.github.io/driftwatch/ (static build on GitHub Pages, production backend on Convex). Public build log: [`hackathon.md`](hackathon.md).

![Driftwatch landing page with the latest detected change and links to its GitHub issue and Slack alert](docs/assets/hero.png)

## Status (2026-12-17)

Deployed and verified on the live site. One real breaking change has been detected, extracted, graded and alerted end to end. It is v3.0.0 of our own public sample changelog ([page](https://codewithjha.github.io/driftwatch/demo-page/changelog.html)). It opened GitHub issue [#1](https://github.com/CodewithJha/driftwatch/issues/1) and posted a Slack alert (ts 1797480373.173549, #driftwatch-alerts).

Known gaps, stated plainly:

- The change came from a page we control: we edited the sample changelog ourselves and ran a manual rescan from the app. It proves the pipeline, not that a third party shipped a breaking change.
- No third-party site has changed since its baseline, and no unattended cron scan has produced a change yet.
- Extraction returned 2 breaking items and missed a third edit on the same page: the free tier rate limit dropping from 60 to 30 requests a minute. The raw diff shows it.
- Migration-guide search found no links for this change.
- The Slack workspace is private, so there is no Slack screenshot here. The delivery is evidenced by the alert row on the change page (status `sent`, 1 attempt, link to the message).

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

A cron scans due sites every 12 hours. Scans store only hashes and excerpts in Convex. A credit guard pauses scanning before the free Firecrawl budget runs out.

## What the live app shows

All images are screenshots of the deployed site or of GitHub, taken on 2026-12-17 with a fresh browser profile (empty storage). Nothing is edited.

| Screen                                                                                                   | What it proves                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [![Timeline](docs/assets/feed.png)](docs/assets/feed.png)                                                | The public timeline lists the real high severity change from the sample changelog, labelled as our own page. The site filter lists the 9 shared sites.                                                                                      |
| [![Change detail](docs/assets/change-detail.png)](docs/assets/change-detail.png)                         | The change page: severity, kind, the before and after view of the page and the first extracted item.                                                                                                                                        |
| [![Diff and extraction](docs/assets/diff-and-extraction.png)](docs/assets/diff-and-extraction.png)       | The raw side-by-side diff (+13 -2 lines), the second extracted item with its removal date, and, in the right column, the alert rows: Slack #driftwatch-alerts and GitHub CodewithJha/driftwatch, both `sent` after 1 try, each with a link. |
| [![GitHub issue #1](docs/assets/github-issue-1.png)](https://github.com/CodewithJha/driftwatch/issues/1) | The issue Composio filed on the real change, with the `breaking-change` and `driftwatch` labels and the diff excerpt.                                                                                                                       |
| [![Settings](docs/assets/settings-budget.png)](docs/assets/settings-budget.png)                          | Settings for a new visitor: no channels, an add-channel form and the live credit budget with the public limits.                                                                                                                             |
| [![Connect pending](docs/assets/connect-pending.png)](docs/assets/connect-pending.png)                   | A new GitHub channel after pressing Connect: the card shows "Waiting for you to approve access" while Composio's approval page is open. The repo name is a throwaway.                                                                       |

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

Dates are UTC. "Live" means seen on https://codewithjha.github.io/driftwatch/ with the production backend.

| Partner   | Role in the app                                                                                                                     | Used for                                                                                                                     | Verified live (2026-12-17)                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Firecrawl | Centerpiece: the only component that reads the web                                                                                  | `map`, change-tracking scrape, batch scrape, JSON extraction on changed pages, `search`                                      | Rescan of the sample changelog returned `changed 1`. JSON extraction returned 2 breaking items with evidence quotes. 9 sites baselined. Credit API: 961 of 1,000 credits remaining.                                                                                                                                                                                                                                                       |
| Convex    | Whole backend: database, reactive queries, search index, scheduler, crons, actions, credit budget                                   | Production deployment `hearty-raccoon-478`. The browser reads only from Convex                                               | A fresh browser sees the public feed, 9 sites, the change detail and the budget panel, all live. The two crons check in to Sentry as `ok`.                                                                                                                                                                                                                                                                                                |
| Composio  | OAuth connect per alert channel, then delivery. Pinned tool versions, one alert per change and channel, retries reuse an open issue | GitHub issue (labelled, with diff excerpt) and Slack message (site, page, severity, summary, link) for high severity changes | GitHub issue [#1](https://github.com/CodewithJha/driftwatch/issues/1) and Slack message [ts 1797480373.173549](https://driftwatch-group.slack.com/archives/C0CSU2XHY4F/p1797480373173549) were both created from the real change, 1 attempt each, status `sent`. The Slack link opens only for workspace members. A fresh visitor can add a channel and press Connect: Composio's approval page opens and the card shows a pending state. |
| Sentry    | Error capture and monitoring in browser and Convex                                                                                  | Browser and Node errors, traces around Firecrawl and Composio calls, cron monitors, source maps                              | Both projects hold events, including one real Convex error from the Composio connect path (since fixed). Monitors `driftwatch-rescan` and `driftwatch-sweep` are active with `ok` check-ins. Releases are named by commit.                                                                                                                                                                                                                |

Not verified yet:

| Item                                                    | State                                                              |
| ------------------------------------------------------- | ------------------------------------------------------------------ |
| A cron-triggered scan that finds a change               | Cron check-ins are `ok`; the real change came from a manual rescan |
| A change on a third-party site                          | The 8 presets were baselined on 2026-12-17; none has changed       |
| Migration-guide `search` returning links                | Returned none for the real change                                  |
| Completing Composio OAuth as a second, unrelated person | A fresh visitor reaches the approval page, no further              |
| Errors from other users' sessions in Sentry             | None seen                                                          |

An earlier labelled Slack test message (ts 1797446620.333379) came from a test row that was deleted and does not count as evidence.

## Verification

| Check                  | Result (2026-12-17)                                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run verify`       | Typecheck, lint, repo guards, 732 tests in 55 files, production build: all pass                                                                                                          |
| CI (`ci.yml`)          | Typecheck, lint, guards, tests with coverage, build and a secret scan of `dist`: green on every pushed commit                                                                            |
| Deploy to GitHub Pages | Green; the live site is built from the latest `main` commit                                                                                                                              |
| Live smoke test        | `E2E_LIVE=1 npm run e2e:live` reads the deployed site and spends no credits                                                                                                              |
| Firecrawl credits      | 961 of 1,000 left by Firecrawl's own credit API. The app's ledger (budget panel) counts 49 used; the two meters were not reconciled                                                      |
| Public limits          | 2 new sites per visitor a day and 10 overall, 5 pages per site, 40 watched pages, 60 credits a day. The 10 a day were used up on 2026-12-17, so adding a site is refused until 00:00 UTC |
| Console on live pages  | No errors on the feed and detail pages. Direct links to inner pages return a GitHub Pages 404 first, then the app serves them                                                            |

## What a first-time visitor sees

Checked with a fresh Chromium profile (empty storage) on 2026-12-17:

- Hero: a WebGL torn-page graphic. The "payments-api", "cloud-cli" and "sms-gateway" lines in it are illustrative artwork, not detected changes. Under the headline, a "Latest detected change" strip links to the change page, the GitHub issue and the Slack message.
- Timeline: 1 change, high severity, "Renamed `limit` to `page_size`" from the sample changelog. The detail page shows the real diff (+13 -2), the 2 extracted breaking items with evidence quotes, and the alert proof.
- Sites: 9 shared sites. These are the sample changelog and 8 public changelog presets (GitHub, Vercel, Cloudflare, Stripe, Firecrawl, Linear, OpenAI API, Node.js Blog). Each has one watched page and was baselined on 2026-12-17. None of the 8 has changed since.
- Settings: no channels, an add-channel form, and the live credit budget. Channels are private per browser. Visitors cannot see the operator's channels, only the delivery proof on the public sample change.

The public feed shows system-owned changes plus the viewer's own. The sample changelog is published as the system preset `driftwatch-sample` by the internal mutation `admin:publishSampleSite`, which also marks the operator's two alert channels as `showcase` so their delivery proof is visible on that change. Nothing else is shared.

## Why

Breaking changes are usually announced in a changelog, a migration page or a quiet docs edit. Nobody reads all of them, and not every library publishes an RSS feed. Driftwatch reads them for you, keeps the evidence (the exact diff and a quote from the page), and tells you only about what matters for your stack.

## Stack

- Vite, React and TypeScript (strict) for the frontend
- [Convex](https://convex.dev) for database, reactive queries, scheduler, crons and actions
- [Firecrawl](https://firecrawl.dev) for crawling, diffing and extraction
- Composio for GitHub issues and Slack messages on your own accounts
- Sentry for error reporting
- Vitest and `convex-test` for tests, ESLint and Prettier for code quality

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
