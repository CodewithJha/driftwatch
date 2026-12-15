# Driftwatch: Build Plan

Status: plan, 2026-12-15. One builder, about four working days, free tiers only. Deadline Sun 2026-12-20, 11:59 PM PT (2026-12-21 07:59 UTC). Submission target 6:00 PM PT on Dec 20, which leaves almost six hours of buffer.

Notation: **[V]** verified, **[U]** unverified, **[D]** decision, **[P]** proposal.

Read with: PRD 8 (release plan, which this file refines), TESTING 13.1 (order of tests), CREDIT_BUDGET 8 (credits per day), DEPLOYMENT, DEMO_PLAN, HACKATHON_LOG_PLAN. Names of tables, functions and fields are the ones in DATA_MODEL, BACKEND, API and ARCHITECTURE 2.2.

---

## 1. How to use this plan

- An **increment** is 1 to 3 hours of work that ends in a commit with a pass/fail acceptance check. If an increment grows past 3 hours, split it before continuing.
- Every increment ends with `npm run verify` green (TESTING 2.2) and a commit, except those marked "no commit".
- Commit message style: lowercase type prefix like the existing history (`docs: ...`), so `feat:`, `fix:`, `test:`, `chore:`. Commit titles are given per increment. No secrets, no co-author trailers, no mention of tooling.
- Log entries (`hackathon.md`) are written at the end of a work session from the commits made, not per commit (HACKATHON_LOG_PLAN 5). Docs-only commits are skipped.
- Credits: each increment states the Firecrawl credits it spends. Running total at the end of each day must stay at or under the line in CREDIT_BUDGET 8 (20, 125, 252, 342 or less, 412 total; hard stop 850).
- Hours are my estimates **[U]**; the plan is about 38 hours of increments for one person over Day 1 to Day 4 plus Day 0, so expect to need the cut list (section 9). Nothing in the stretch list (9.1) is counted in those hours: no velocity data exists yet. Day totals aim at 9 to 10 productive hours. Re-estimate at each checkpoint (section 8).

---

## 2. Calendar

| Day | Date (PT) | Theme | End-of-day gate |
|---|---|---|---|
| 0 | Tue Dec 16 | Accounts, scaffold, schema, pure libraries, contract smoke | Real Firecrawl response shapes are saved and every `[U]` about them is resolved |
| 1 | Wed Dec 17 | Budget guard, Firecrawl client, discovery, baseline, add-site UI | A preset site is baselined through the UI on dev |
| 2 | Thu Dec 18 | Scan loop, changes, feed, extraction, demo page, **first prod deploy** | The demo change goes through the whole pipeline on **prod** |
| 3 | Fri Dec 19 | Severity, stack, Composio alerts, search, Sentry in actions, rehearsal and recording | Two timed demo runs under 3:00 and a saved recording |
| 4 | Sat Dec 20 | Fixes only, polish, final checks, submit | Submitted by 6:00 PM PT |

About four days: Dec 17 to 20 are the four build days. Day 0 (Dec 16) is a fifth, lighter block for accounts, scaffold and the contract smoke. If Dec 16 is not available, move 0.2 to 0.5 into the first half of Day 1 and cut by the stretch list (section 9.1) first. **[D]**

Dec 15 (today) is documentation. PRD 8 numbers the build days 1 to 4 as Dec 17 to 20 and uses Dec 15 and 16 for docs, scaffolding and account setup; this plan keeps that and calls the Dec 16 block Day 0.

Why the first production deploy is on Day 2, not Day 4 **[D]**: the demo page must be public for Firecrawl, and CSP, `APP_URL`, Composio consent and Netlify rewrites only break on the real host. Discovering that on Dec 20 would be fatal.

---

## 3. Day 0: Tuesday Dec 16 (about 9 h)

### 0.1 Accounts and keys (1 h, you, no commit)
DEPLOYMENT 5 steps 1 to 7 and 11 (only the account and key parts).
- Accept: Convex project with a prod deployment exists; Firecrawl key, Composio key and the two auth config ids, two Sentry DSNs exist; a scratch GitHub repo and a test Slack channel exist. No card entered anywhere.
- Credits: 0.

### 0.2 Scaffold (2 h) | `chore: scaffold vite react typescript app with strict config, lint, tests and ci`
- Vite + React + TypeScript, `tsconfig.json` and `convex/tsconfig.json` strict (TESTING 9.1), ESLint flat config with the import-boundary rules (TESTING 9.2), `vitest.config.ts`, `convex/test/modules.ts`, one passing empty `convexTest` test, `.gitignore` per SECURITY 2.1, `.env.example`, `scripts/check-no-extract.sh`, `scripts/check-secrets.sh` and their own tests, `.github/workflows/ci.yml` (TESTING 11), `netlify.toml` (DEPLOYMENT 4.1), `package.json` scripts from TESTING 2.2, pinned exact versions.
- Accept:
  - `npm run verify` exits 0 on a clean clone after `npm ci`.
  - `bash scripts/check-secrets.test.sh` and `check-no-extract.test.sh` pass (plant, fail, clean, pass).
  - `git ls-files | rg '^\.env'` prints only `.env.example`.
  - Push to the remote (done by you) turns the CI badge green. **[U]** The `uses:` versions in ci.yml (TESTING 11): confirm current majors.
- Credits: 0.

### 0.3 Convex project and schema (2 h) | `feat: define convex schema with indexes and search index`
- `npx convex dev` linked to the dev deployment. `convex/schema.ts` with every table in DATA_MODEL (sites, pages, snapshots, changes, changeDiffs, alertChannels, alerts, stacks, creditLedger, settings, demoPages and the others listed there) and the indexes in DATA_MODEL 5, including `changes.search_text`. `convex/convex.config.ts` is **not** needed (no components). `convex.json` with `node.nodeVersion` `"24"` (API 1.2). `hackathon.md` created (HACKATHON_LOG_PLAN 4, row 0.3).
- Accept: `npx convex dev --once` succeeds and the dashboard shows all tables and indexes; `convex/_generated/` is committed; a `convex-test` smoke test inserts one valid and rejects one invalid document for two tables.
- Credits: 0.

### 0.4 Pure libraries with tests (2.5 h) | `feat: add url normalization, diff filter, severity rules, credit estimator and retry helpers`
- `lib/normalizeUrl.ts` (+ SSRF guard, NFR-9, rank), `lib/diffFilter.ts` (noise, `MIN_DIFF_CHARS = 20`, truncation at hunk boundary), `lib/rules.ts` (`classify`, `mergeSeverity`), `lib/creditCosts.ts` (`estimate`, CREDIT_BUDGET 2.2), `lib/retry.ts` (`withBackoff`), `lib/errors.ts`, `lib/time.ts`.
- Accept: the test files in TESTING 3 for these modules pass; every row of the tables in TESTING 5.1 to 5.4 has a test; `normalizeUrl` rejects `localhost`, `*.local`, `*.internal`, IP literals and private ranges.
- Credits: 0.

### 0.5 Contract smoke against the live APIs (1.5 h) | `test: record firecrawl, composio and sentry contract samples`
- TESTING 10.1 steps 1 to 12 and API 8: credit-usage, map, two tracked scrapes, an edited scrape, a `json` scrape, search, batch of 2, Composio issue and Slack message, a Sentry test event, `convex deploy` of a dev deployment and the `.convex.site` demo route (needs a temporary `http.ts`), `@sentry/node` import check. Save bodies (keys removed) to `docs/firecrawl-samples/` and `convex/__fixtures__/`.
- Accept:
  - Each `[U]` in API 8 is marked resolved in a short table in `docs/firecrawl-samples/README.md`: SDK export name, `changeTracking` option shape, `maxAge`, credit reporting, Composio argument placement, Node version.
  - Spent credits match the ledger within 2 (about 13).
  - `scripts/check-secrets.sh` passes on the new files.
- Credits: about 13. Cumulative about 13 (plan 20).
- If a result contradicts a spec (for example `changeStatus` shape), fix the doc in the same commit set and note it in the day summary.

**Day 0 gate.** If 0.5 is not done, the next day starts with it; descope in 1.x, not here.

---

## 4. Day 1: Wednesday Dec 17 (about 9 h)

`/extract` is removed for everyone today (Dec 17 15:00 UTC) [V CREDIT_BUDGET 1]. We never call it, and `check-no-extract.sh` enforces it.

### 1.1 Budget guard (1.5 h) | `feat: add credit budget guard, ledger and status query`
- `convex/budget.ts`: `reserve` (mutation, daily check, extract cap and the `essential`, `standard`, `optional` priority classes, CREDIT_BUDGET 6), `record`, `status`, `claimSlot` (scrape per minute window), `init`, `rollup`. `settings` singleton. The `operator` priority, `syncFirecrawl` and post-event pacing are stretch (section 9.1).
- Accept: the table tests of TESTING 6.3 pass, including boundaries (`used + estimate + reserve == cap` allowed, `+1` refused), `paused` refuses, search cap 6 per day, daily rollover.
- Credits: 0.

### 1.2 Firecrawl client and fake (2 h) | `feat: add firecrawl client wrapper and stateful fake`
- `convex/firecrawlClient.ts`: the only file importing `@mendable/firecrawl-js`; `mapSite`, `crawlBaseline`, `scrapeWithTracking`, `startBatchTracking`, `getBatch`, `scrapeJson`, `searchGuides`; error mapping to typed errors (402 not retryable, 429 retry with backoff). `convex/test/fakeFirecrawl.ts`.
- Accept: `firecrawlClient.node.test.ts` (TESTING 4.2) passes with recorded samples from 0.5; ESLint forbids importing the SDK anywhere else; every call passes the `changeTag` from `CHANGE_TAG`.
- Credits: 0.

### 1.3 Add site, presets and discovery (2 h) | `feat: add sites.add with presets and discoverSite action`
- `lib/presets.ts` (Convex, WorkOS, Firecrawl, Composio, Sentry, 8 seed pages each, DEFAULT_IGNORE_PATTERNS, allowed hosts), `sites.add` (quota, URL guard, existing preset returns `existing: true`), `discoveryActions.discoverSite` (map, rank, top 12, save candidates), `sites.selectPages`. `hackathon.md` gets `firecrawl` here (HACKATHON_LOG_PLAN 4).
- Accept: BACKEND 3 and 4.x error codes covered by tests (`INVALID_URL`, `QUOTA_EXCEEDED`, `NOT_FOUND`, `BUDGET_EXCEEDED`); one real `discoverSite` run on dev for a real docs site ends in `needs_selection` with at most 12 candidates in 1 credit.
- Credits: about 2. Cumulative about 15.

### 1.4 Baseline (1.5 h) | `feat: capture baselines with change tracking`
- `discoveryActions.captureBaseline`: preset path scrapes with `changeTracking` and the tag, larger sites use `crawl` with `includePaths` (PRD FR-BASE-1). Writes `pages`, a first `snapshots` row. No `changes` row on baseline (FR-BASE-2).
- Accept: after a real baseline for a preset, `pages.pageStatus` is `ok` for each selected URL, `sites.status` is `watching`, and `changes` count for the site is 0. Re-running the baseline is idempotent (no duplicate pages, TESTING 6.2).
- Credits: about 8 (one preset). Cumulative about 23.

### 1.5 Frontend shell and Sentry (1.5 h) | `feat: add react shell with convex provider, routing, owner key and sentry`
- `src/sentry.ts` (imported first), `src/main.tsx`, router, layout with the credit chip (`budget.status`), `src/lib/owner.ts`, `ErrorBoundary` per route (UI 2).
- Accept: the app runs on `localhost:5173` against dev; a thrown error in a test route appears in Sentry `driftwatch-web` with `environment: development`; `owner.ts` creates one UUID and reuses it after reload. `hackathon.md` gets `sentry` here.
- Credits: 0.

### 1.6 Add-site UI (1.5 h) | `feat: add site flow, page selection and site detail`
- `/sites`, `/sites/new`, `/sites/:siteId`, `/sites/:siteId/select` (UI 6, 7), with loading, empty and error states from the matrix in UI 14.
- Accept: preset tile, URL entry with `INVALID_URL` message, selection of at most 8 pages; the status chip follows `discovering` to `needs_selection` to `baselining` to `watching` without reload (reactive).
- Credits: about 10 for the first end-to-end (map plus 8 pages plus one spare). Cumulative about 33 (plan 68 on Dec 17 with 5 sites).

### 1.7 End to end on dev (30 min) | no commit, or `docs: update samples` if shapes changed
- Add one preset from the UI on dev and watch it baseline.
- Accept: matches the day gate: baselined site visible, ledger rows match credits within 2.

**Day 1 gate.** Preset site baselined via UI. If not by 8 PM PT, cut: URL-based discovery UI (keep presets only), and leave `sites/new` URL path behind `ALLOW_PUBLIC_ADDS`.

Slack for the day: about 1 hour. Day total about 10 h; if over, push 1.6 polish to Day 2 morning.

---

## 5. Day 2: Thursday Dec 18 (about 10 h)

### 2.1 Apply page results (2 h) | `feat: apply scan results idempotently with decision table`
- `scan.applyPageResult` per BACKEND 5.2 (rows for `changed`, `same`, `new`, `removed`, error, suppressed), `snapshots`, `changes`, `changeDiffs`, `dedupeKey` (24 h window), unique guards.
- Accept: one test per row of the decision table (TESTING 6.1) passes; replaying the same result twice creates one row (NFR-6); A to B to A to B inside 24 h yields a duplicate on the third event (FLOWS 4 edge).
- Credits: 0.

### 2.2 Run site and polling (2.5 h) | `feat: add scan action with batch tracking, locks and resumable polling`
- `scanActions.runSite` and `pollBatch`, `sites.acquireScanLock` / `releaseScanLock`, `RUN_STALE_MS` recovery, `claimSlot` stagger, `scan.recordRun`, `finishRun`. Use `ctx.scheduler.runAfter` for polling every `POLL_INTERVAL_MS`.
- Accept: `scanActions.node.test.ts` with `fakeFirecrawl`: happy path, 429 then success, 402 stops with a clear status, one page failing does not fail the run (NFR-7); a manual run on dev for the baselined preset ends `lastScanStatus: ok` with `same` for all pages (about 8 credits).
- Credits: about 8. Cumulative about 41 for the day so far.

### 2.3 Crons (30 min) | `feat: schedule scans and daily budget rollup`
- `convex/crons.ts`: four jobs as in BACKEND 10.3: `crons.interval("scan watched sites", { hours: 12 }, internal.scan.enqueueDueSites)`, `crons.daily("budget rollup", { hourUTC: 6, minuteUTC: 17 })`, `crons.daily("prune old rows", { hourUTC: 7, minuteUTC: 43 })` and `crons.interval("sweep stalled work", { minutes: 15 }, internal.notify.sweepStalled)`. The last two can land with their functions (`maintenance.prune` Day 2, `notify.sweepStalled` Day 3); the file ends the week with all four. Cron functions are mutations or actions [V].
- Accept: `crons.test.ts` asserts the job names and intervals present at that point (final form: TESTING 6.6, four jobs); the dashboard Crons page lists them after `convex dev --once`; `enqueueDueSites` skips `isDemo` sites, paused settings and sites with a live lock.
- Credits: 0.

### 2.4 Feed and change detail (2 h) | `feat: add reactive change feed and diff detail view`
- `changes.list` (paginated by `detectedAt`), `changes.get`, `Feed.tsx` with `usePaginatedQuery`, `ChangeDetail.tsx`, `Diff.tsx` (text only, never HTML), `acknowledge`.
- Accept: a seeded `changes` row appears and its unread badge drops after acknowledge without reload (NFR-3); the diff view renders `diffJson` hunks and falls back to `diffText`; `rg dangerouslySetInnerHTML src` finds nothing. `hackathon.md` gets `realtime queries, paginated queries` features here.
- Credits: 0.

### 2.5 JSON extraction on changed pages (1.5 h) | `feat: extract structured breaking-change items only for changed pages`
- `lib/extractSchema.ts` (`BREAKING_CHANGE_SCHEMA` and validators), `extractActions.extractChange`, `changes.saveExtraction` (evidence quote must be a substring of the source, FR-EXTRACT-5; invalid items dropped, status recorded).
- Accept: unit tests for validation and the evidence rule (TESTING 6.5); on dev, edit the demo page text once, rescan, one `json` call ran (5 credits) and zero for unchanged pages; the extraction count equals the `changed` count (PRD 7, extraction savings).
- Credits: about 6. Cumulative about 55 for the day (plan 127 on Dec 18 total day spend).

### 2.6 Seed data and demo templates (1.5 h) | `feat: add demo seed data and scenario templates`
- `seed.loadDemo` (4 sites, about 30 pages, 12 to 20 labelled changes, at most 100 documents), `seed.simulateBreakingChange`, `lib/demoTemplates.ts` with the copy in DEMO_PLAN 2.2 and 2.3, `demoPages` row. Optional `seed.resetDemoPage` (DEMO_PLAN 10).
- Accept: `demoTemplates.test.ts`: each scenario under 60,000 chars, contains no `<script>`, `noise` changes only the date line and `diffFilter` suppresses it; `DEMO_ENABLED` unset makes both functions throw `DEMO_DISABLED`; first visible diff within 2 minutes from a fresh `ownerKey` (NFR-14).
- Credits: 0.

### 2.7 Demo page route (30 min) | `feat: serve controllable demo changelog over http`
- `convex/http.ts` with `GET /demo/changelog` and the headers in BACKEND 10.1. `hackathon.md` gets `HTTP actions`.
- Accept: `http.test.ts` (200, headers, 404 without a row); on the dev `.convex.site` URL `curl -sI` shows 200 and `cache-control: no-store`.
- Credits: 0.

### 2.8 First production deploy and demo checklist (2 h) | `chore: add production deploy config` (if files change)
- DEPLOYMENT 6.1 to 6.3, then section 7 checks 1 to 5 and 8 to 9. TESTING 10.2 steps 1 to 6 on prod.
- Accept: prod demo run creates a `changes` row with an extracted item in under 90 s; the Netlify URL loads, deep links reload; `npx convex env list --names-only --prod` shows 13 names; `check-secrets.sh dist` passes. `hackathon.md` Live app, Repo, Frontend, Convex deployment filled in.
- Credits: about 10 (demo baseline 1, rescan 1, extraction 5, buffer). The day's total stays under 127.

**Day 2 gate.** Demo change goes through the full path on prod (without alerts yet). If not by 9 PM PT, cut order: (1) `rename`, `new_api` scenarios (keep `deprecation`, `removal`, `noise`), (2) seed breadth to 2 sites, (3) any cadence logic beyond the `slow` doubling (the 24 h and 72 h steps are manual edits, DEPLOYMENT 8). Never cut the first prod deploy.

---

## 6. Day 3: Friday Dec 19 (about 10 h)

### 3.1 Severity, stack and relevance (2 h) | `feat: rank severity with rules and extraction, add my stack`
- `rules.classify`, `mergeSeverity`, `lib/relevance.ts`, `stacks.get` / `upsert`, `changes.relevantFor`, `Stack.tsx`, "Only my stack" toggle.
- Accept: layer and override tests (TESTING 7.1 to 7.3); a stack keyword that matches one change filters the feed to it and shows the relevance badge; severity never downgrades through merge.
- Credits: 0.

### 3.2 Composio alerts (3 h) | `feat: deliver github issue and slack alerts through composio`
- `notifyActions.startConnect`, `refreshConnection`, `sendAlert`, `notify.createAlertIfNeeded` with idempotent dedupe, bounded retries (`MAX_ALERT_ATTEMPTS`), `lib/alertBody.ts` (truncation, escaping, no mentions), `Settings.tsx` alerts section. `hackathon.md` gets `composio`.
- Accept: `notifyActions.node.test.ts` with `fakeComposio`; on dev: connect a scratch GitHub repo and a test Slack channel, trigger a `high` change, exactly one issue and one message appear, the issue body has no raw HTML and no pings; re-running `sendAlert` creates no duplicate (NFR-6). **[U]** Composio argument placement and consent redirect: resolved on Day 0, 0.5.
- Credits: about 6 for the test run. Cumulative for the day about 6.

### 3.3 Migration search (1 h) | `feat: find migration guides with firecrawl search`
- `extractActions.findMigrationGuides`, `changes.saveMigrationLinks`, daily cap `MAX_SEARCHES_PER_DAY = 6`.
- Accept: runs only for items with `deprecation` or `breaking` and a known `affectedApi`; cap test (TESTING 6.3); links are `https:` only and shown as text links (UI 8).
- Credits: about 2 per run, test 4. Cumulative about 10.

### 3.4 History search UI (1 h) | `feat: search change history with filters`
- `changes.search`, search box, severity and library filters, empty state for a one-character query. `hackathon.md` gets `full-text search`.
- Accept: query "deprecated" returns the seeded rows, filters combine, results stay in the order of relevance; at most 25 rows.
- Credits: 0.

### 3.5 Sentry in actions (1 h) | `feat: capture action errors in sentry with tags`
- `lib/sentryNode.ts`, `lib/withSentry.ts`, wrap every action. `@sentry/node` in a Convex Node action is **[U]**: if it fails to init, set `node.externalPackages: ["@sentry/node"]` in `convex.json` (API 6.2).
- Accept: a deliberate failure drill in dev yields one event in `driftwatch-convex` with tags `runId`, `siteId`, `op`; expected `ConvexError` codes are not sent (API 6.3).
- Credits: 0.

### 3.6 Settings: budget meter and demo controls (1 h) | `feat: add budget meter and demo controls to settings`
- Budget meter, demo workspace, scenario select, "Add the live demo page" (UI 12, 13).
- Accept: the meter equals `npx convex run budget:status '{}'`; controls hidden after the first `DEMO_DISABLED`.
- Credits: 0.

### 3.7 Second production deploy (45 min) | no commit
- DEPLOYMENT 6.5 and 7. Take a backup first (DEPLOYMENT 9.3). Set the Composio consent redirect to the prod `APP_URL` and connect the scratch repo and channel on prod. Tag the commit `release-ok` locally.
- Accept: prod demo run creates a `changes` row, a GitHub issue and a Slack message.
- Credits: about 9.

### 3.8 Rehearsal and recording (2 h) | no commit
- DEMO_PLAN 8: two timed runs, the 10-edit recall check, the failure drills of TESTING 10.2 step 12, then the recording and the pre-staged change for backup B1. Update CREDIT_BUDGET 8 with the actual spend.
- Accept: both runs under 3:00; at least 9 of 10 scripted edits produce a change (the `noise` ones suppressed correctly); recording saved outside the repo.
- Credits: about 40. Cumulative for the day about 75 (plan 90 for Dec 19 in CREDIT_BUDGET 8 plus the 15 extra noted in DEMO_PLAN 8).

**Day 3 gate (feature freeze).** At 11 PM PT, no new features after this point. Items not done go on the cut list (section 9).

---

## 7. Day 4: Saturday Dec 20 (about 8 h, code freeze at 3 PM PT)

### 4.1 Fixes from rehearsal (2.5 h) | `fix: ...` per bug
- Only bugs from the Dec 19 run and Sentry issues. Each with a regression test where the cause is in logic.
- Accept: Sentry issue list has 0 unexplained issues (PRD 7 "Sentry hygiene"); no new feature code.

### 4.2 Polish and accessibility (2 h) | `fix: polish layout, empty states and keyboard access`
- 360 px viewport, keyboard-only path, focus rings, `/` and `[` shortcuts, empty and error states (TESTING 10.2 step 11); privacy note and demo-data labels (SECURITY 8.4).
- Accept: step 11 passes; axe checks on the feed and the change detail find no serious violations **[U]** which package (TESTING 13.2).

### 4.3 Documentation and log (1 h) | `docs: add readme and hackathon log`
- Root `README.md` (what it is, how to run, partner list, live link, environment table by name only) and the final `hackathon.md` (HACKATHON_LOG_PLAN 6, 7).
- Accept: the 9 validation steps of HACKATHON_LOG_PLAN 7 pass. The log commit itself is skipped in the log as docs-only; the code commits are already listed.

### 4.4 Pre-submission checks (1 h)
- TESTING 10.3 in full, and SECURITY 11.2 items 1 to 10. Repo is public (you), `git log -p` search for key shapes shows none.
- Accept: every box ticked; `npm run verify` green on the deployed commit.

### 4.5 Final demo run and judging configuration (45 min)
- One run of DEMO_PLAN 8 (Dec 20 row), then DEPLOYMENT 8: `ALLOW_PUBLIC_ADDS=false`, `DEMO_ENABLED=true`, `settings.paused=false`, remaining credits at least 400. Re-record the video if the UI changed.
- Accept: `budget.status` shows used under 600 (soft target) and well under the hard stop of 850.

### 4.6 Submit (30 min, you) | no commit
- On buildbreak.sh submit with the live URL and public repo and the partner ids `convex, firecrawl, composio, sentry`. Re-open the submission and confirm it saved.
- Accept: submission receipt visible before **6:00 PM PT**. Anything after that is buffer, not plan. The hard deadline is 11:59 PM PT.

---

## 8. Checkpoints and schedule control

| When (PT) | Question | If behind |
|---|---|---|
| Dec 16, 6 PM | Contract smoke done? | Day 1 starts with it; cut `sites/new` URL flow (presets only) |
| Dec 17, 8 PM | Baselined preset visible in UI? | Cut URL-based discovery, keep presets and demo site |
| Dec 18, 9 PM | Whole pipeline on prod? | Cut list step 1 to 3 of Day 2 gate |
| Dec 19, 11 PM | Alerts and rehearsal done? | Ship GitHub only, drop Slack (US-9 is Should) |
| Dec 20, 3 PM | Code freeze | Only revert or fix a P0 after this |
| Dec 20, 6 PM | Submitted? | Submit what works now; improve only inside the edit window |

A P0 bug is one that blocks the demo path in DEMO_PLAN 3. Anything else waits.

---

## 9. Priorities and cut list

Must (PRD Must stories): US-1 to US-8, US-10, US-12, US-13, US-15, US-16. Should: US-9 Slack, US-11 migration links, US-14 mute and acknowledge. Could: US-17, US-18 (not planned).

Cut in this order when time runs out:

1. Slack alert (keep GitHub).
2. Mute page, acknowledge on lists (keep acknowledge on detail).
3. Sentry source map upload (DEPLOYMENT 3.3).
4. `rename` and `new_api` scenarios.
5. Migration search live links (show seeded ones, DEMO_PLAN 10 item 3).
6. URL-based add (presets only).
7. Stack relevance toggle (keep the ranking).

### 9.1 Stretch list (not planned, do only if a day finishes early)

Everything here is outside the 4-day scope. The docs describe some of it so that the design stays coherent. None of it is a Must.

| Stretch item | Where it is described | Why it is out |
|---|---|---|
| `budget.syncFirecrawl`, `budget.applyBalance`, `settings.firecrawl*`, `cycleStartsAt`, `cycleEndsAt` | CREDIT_BUDGET 7 | The ledger plus the daily cap already protect the balance. Read the balance by hand on the dashboard instead |
| `operator` priority and the reserve override | CREDIT_BUDGET 5, 6.3 | Demo rescans use `essential`. The 150 reserve stays unused on purpose |
| Post-event pacing (`POST_EVENT_DAILY_CAP`, `BUILD_PHASE_ENDS_AT`) | CREDIT_BUDGET 6.5, 8.2 | Replaced by manual dashboard edits: `sites.scanIntervalHours` to 24 on Dec 19 and to 72 after submission, and `settings.dailyCapOverride` to 30 after submission (DEPLOYMENT 8). No code |
| Firecrawl Monitor (hosted scheduled checks) | PRD non-goals | Convex crons are the required scheduler. Monitor is on the free plan per the billing page, but costs 1 credit per URL per check and adds a second scheduler |
| Slack alerts | PRD US-9 | GitHub is the floor (cut list item 1) |
| Mute page, stack relevance toggle, keyboard cursor `j`/`k`, `/` and `[` shortcuts beyond focus search | UI 11, 15 | Polish. Only the shortcuts in the Day 4 accessibility pass are planned |
| Source map upload to Sentry | DEPLOYMENT 3.3 | Optional |
| `seed.resetDemoPage`, `budget.setPaused`, `budget.setDailyCap` | BACKEND, DEMO_PLAN 10 | The dashboard Data tab edits the same rows |
| `crawl` baselines for sites above 3 pages | API 4.4 | Presets use 8 pages through batch scrape. Keep crawl only if 0.5 shows it is cheap to wire |
| Axe accessibility run, by-hand mutation check of the budget constants | TESTING 13.2, 12 | Manual keyboard pass is enough for the week |

Never cut: Firecrawl change tracking and the JSON extraction on changed pages only, the reactive feed, the GitHub alert, Sentry in actions and the browser (partner proof), the budget guard, the demo page, `hackathon.md`, the public repo and live URL.

---

## 10. Dependency order (what blocks what)

```
0.2 scaffold ─▶ 0.3 schema ─▶ 1.1 budget ─▶ 1.2 client ─▶ 1.3 discovery ─▶ 1.4 baseline ─▶ 1.6 UI
                    │                              │                               │
                    └▶ 0.4 libs ──────────────────┴────────────▶ 2.1 apply ─▶ 2.2 run ─▶ 2.3 crons
                                                                         │
 2.4 feed ◀─ 2.1                        2.5 extraction ◀─ 2.2            └▶ 2.6 seed ─▶ 2.7 http ─▶ 2.8 prod
 3.1 severity ◀─ 2.5      3.2 alerts ◀─ 3.1, 2.8      3.3 search ◀─ 2.5      3.7 prod2 ◀─ all of 3.x ─▶ 3.8 rehearsal
```

Parallelism: a solo builder works serially, but frontend routes (1.5, 1.6, 2.4, 3.4, 3.6) can be done while a Firecrawl-based test is waiting on a response, and Composio consent in 3.2 can wait while a scan runs.

---

## 11. Risks to the plan

| Risk | Likelihood and impact | Early signal | Response |
|---|---|---|---|
| SDK or API shapes differ from specs | Medium, high | 0.5 results | Fix the doc and the wrapper in `firecrawlClient.ts` only; that is why only one file imports the SDK |
| Credits drained by mistakes | Medium, high | ledger drift over 2, daily line exceeded | `settings.paused`, tag-based dev isolation, daily guard (CREDIT_BUDGET 6) |
| `@sentry/node` fails in a Convex action | Medium, medium | 3.5 drill | `node.externalPackages` fallback; if still failing, send errors through the Sentry HTTP envelope endpoint **[U]** or drop to browser-only and say so in `hackathon.md` |
| Composio consent flow differs from the spec | Medium, high | 3.2 | Start 3.2 first thing on Day 3; GitHub only as the floor |
| Firecrawl queue or rate limits slow the demo | Medium, medium | timings in 2.2 and 3.8 | Reorder the script (DEMO_PLAN 3.3), backup B1 |
| CSP or rewrite problems on the real host | Medium, medium | 2.8 | That is why the first deploy is on Day 2 |
| Free-plan limits (Convex 1M calls) | Low, high | dashboard usage page | ARCHITECTURE 6.1 estimates 30k a month |
| Illness or lost evening | Low, high | none | Day 4 buffer of 6 hours; the cut list |
| Deadline mix-up: 11:59 PM PT is 07:59 UTC on Dec 21 | Low, high | none | Target 6 PM PT; the log uses UTC dates |

---

## 12. Definition of done (for submission)

- [ ] Live URL loads on a private window; the demo path works (TESTING 10.2 steps 2 to 6).
- [ ] Public repo with `hackathon.md` at the root, 4 evidence lines, all files exist.
- [ ] `npm run verify` green on the deployed commit; CI green on `main`.
- [ ] No secret in tree, in `dist/`, in history; `.env.example` has placeholders only.
- [ ] Credits used under 600; Firecrawl balance at least 400.
- [ ] Sentry shows events from both the browser and an action, with zero unexplained open issues.
- [ ] Recording and pre-staged change exist for the backup plan.
- [ ] Submission saved before 6:00 PM PT Dec 20.

## 13. Unverified in this file

- Hour estimates (no velocity data).
- GitHub Actions versions in `ci.yml`, accessibility package, Vitest major version (TESTING 13.2).
- Whether `@sentry/node` works inside a Convex Node action (API 6.2).
- Composio consent redirect and argument shapes (API 8).
- The exact form of the Build Break submission and whether it accepts a video link.
