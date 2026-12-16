# Real integrations

Spec for moving Driftwatch from mock/demo data to live services. Current API facts were checked against the official docs on 2026-12-16 (docs.convex.dev, docs.firecrawl.dev, docs.composio.dev, docs.sentry.io). Items marked **[verify live]** are not yet exercised against the real service.

## 1. Goals and order

1. Deploy the Convex production backend, with the frontend pointed at it (demo mode off).
2. Firecrawl live: discovery, baseline, rescan, extraction, within the free-plan credit budget.
3. Composio live: GitHub and Slack connected through Connect Links; alerts delivered.
4. Sentry live: browser and Convex events, releases, cron check-ins.
5. Fix the E2E gaps in section 6.

Secrets live only in the deployment environment (Convex env, CI secrets) and a gitignored `.env.local`. `.env.example` lists names with placeholders.

## 2. Convex

- **Deploy:** `npx convex deploy` with `CONVEX_DEPLOY_KEY` (prod). Provider keys go in with `npx convex env set --prod`. The frontend gets `VITE_CONVEX_URL` at build time.
- **Crons** (`convex/crons.ts`, already defined): scan due sites every 12 h, sweep stalled work every 15 min. Add a daily cleanup of old scan events and a daily credit-ledger rollover. Avoid minute 0 for hourly/daily jobs (Convex advises it is the busiest minute); use `crons.cron` or `minuteUTC`.
- **Scheduled actions:** `ctx.scheduler.runAfter` for the pipeline stages (discover, scrape, extract, notify) and for notification retries. Actions that call Firecrawl or Composio are `"use node"`.
- **Realtime feed:** the feed and site status use reactive queries (`useQuery`), so a scan finishing updates the open page with no polling.
- **Indexes and search:** existing indexes (`by_due`, `by_site_detected`, `by_dedupe`, `by_severity_detected`, `by_owner_detected`) cover the feed. The `search_text` search index backs feed search. Check each production query uses an index, not a filter scan.
- **File storage (fits):** store full page markdown for each snapshot with `ctx.storage.store` and keep the storage ID on the snapshot row. This keeps documents small and lets the diff view load the body on demand. Small snapshots can stay inline.

## 3. Firecrawl

Base: v2 API, SDK already in use. The docs now show a package named `firecrawl`; the repo uses `@mendable/firecrawl-js`. Confirm it still tracks v2 before relying on newer options.

| Use | Call | Credits (billing page) |
|---|---|---|
| Find doc/changelog pages | `map` on the site root | 1 per call |
| Discover migration guides and changelogs elsewhere | `search` (small limit) | 2 per 10 results |
| Baseline a page | `scrape` formats `markdown` + `changeTracking` | 1 per page |
| Structured change extraction | `scrape` with JSON format (schema + prompt) | +4 per page |
| Rescan many pages | `batch/scrape` (async start, poll or webhook) | 1 per page |
| Large doc trees | `crawl` with a path limit, only when more than about 3 pages are selected | 1 per page |

Change tracking: pass `markdown` and `changeTracking` together. Status is `new`, `same`, `changed` or `removed`; `git-diff` mode adds a line diff. It is scoped to the team and optional tag, so pass a tag per owner and site. Snapshots persist.

**Budget (about 1,025 credits until Jan 16):**
- Hard daily cap (already in the credit guard) plus a total live cap for this phase; default 150 credits per verification run.
- Run JSON extraction only when `changeStatus` is `changed`. Unchanged pages cost 1 credit, not 5.
- Cache: skip a scrape when the page was fetched within the cooldown; reuse the map result for 24 h; never re-map on rescan.
- Reserve credits before a call and refund on failure (see gap 3).
- Log credits used per run to the ledger and show it in Settings.

## 4. Composio

The platform now documents four key types: project (`x-api-key`), organization (`x-org-api-key`), scoped project and user keys. I did not find `ck_` workspace keys in the docs pages I read, so the first live step is to confirm which key format `COMPOSIO_API_KEY` is and which header works. **[verify live]**

- REST base `https://backend.composio.dev/api/v3.1`.
- Create Composio-managed auth configs for `github` and `slack` through the API (once per project); store the IDs in Convex env.
- Connect: `POST /connected_accounts/link` with `user_id` (the stable owner key, never `default`), `auth_config_id`, `callback_url`. The user finishes OAuth in the browser; Settings polls the connection status reactively.
- Slack: post to a channel the user picks when severity is **high**.
- GitHub: open an issue for **breaking** changes on a repo the user picks (e.g. `CodewithJha/driftwatch`). Title and body come from the change and cite the evidence quote and source URL. Dedupe by change key so a rescan never opens a second issue.
- Delivery is attempted from a scheduled action with retry and backoff; the result (message link or issue URL) is stored on the delivery row.
- Pin tool versions as the SDK requires. Verify by reading the created issue and the Slack message back.

## 5. Sentry

- **Browser (`@sentry/react`):** `Sentry.init` with the DSN, an error boundary around routes, `browserTracingIntegration`, and `replayIntegration` with low sample rates (for example traces 0.1, replay-on-error 1.0, session replay 0.0) to stay inside the free plan.
- **Convex actions (`@sentry/node`):** init per action invocation, wrap Firecrawl and Composio calls in spans (`Sentry.startSpan`), capture exceptions with the run and site IDs, and `await Sentry.flush()` before the action returns. Never attach page content, keys or user text.
- **Releases and source maps:** the Pages build uploads source maps with the Sentry Vite plugin using `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and the project; release = git SHA. Delete maps from the deployed output after upload.
- **Cron check-ins:** `Sentry.captureCheckIn` (or `withMonitor`) around the scan and sweep cron actions with the monitor schedule in the payload. `cronJobIntegration` only wraps the `cron` npm library, so it does not apply to Convex crons.

## 6. E2E report gaps to fix (E2E_REPORT.md section 2)

1. **Budget panel says "Everything is on" after the cap.** Derive the headline from the guard state; when the daily cap is reached say scans and adds are paused until reset.
2. **Unread count only counts stack matches.** Count all unacknowledged changes for the owner; show the stack-match count as a separate figure. Confirm against the PRD.
3. **Credit not refunded on failed discovery.** Reproduce with a failing call, refund the reservation on network and 5xx errors, add a test.
4. **Rescan of an errored site returns `null` silently.** Return a typed error (or retry the site and say so) and show it in the UI.
5. **Bundle ~519 kB.** Lazy-load routes with `React.lazy`, split Sentry replay and the shader hero into separate chunks, check with the build output.
6. **Demo mode off in production.** Leave `VITE_DEMO_DATA` unset in the production build and add a build check that fails when it is set for a production deploy.

## 7. Verification plan

Live checks, each with non-secret evidence recorded in the log: Convex prod function call and cron registered; Firecrawl map, scrape with changeTracking, JSON extraction, batch (credits used per step); Composio connected account IDs and the created issue/message; Sentry event IDs, release and check-in visible. Anything not reached is reported as unverified.
