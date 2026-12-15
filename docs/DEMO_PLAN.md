# Driftwatch: Demo Plan

Status: design, 2026-12-15. A script for a demo that runs in under 3 minutes (target 2:45, hard stop 3:00), the public page we edit live to trigger a change, and a backup for every step that can fail.

Notation: **[V]** verified, **[U]** unverified, **[D]** design decision, **[P]** proposed amendment to another doc.

Read with: FLOWS section 14 (demo end to end), BACKEND 10 (HTTP route, seed), DATA_MODEL 4.14 (`demoPages`), TESTING 10.2 (demo checklist, the pass criteria), CREDIT_BUDGET 8 (credits per run), DEPLOYMENT 3 and 8 (env vars, judging setup).

---

## 1. What the demo has to prove

Judges and agents check that the app really uses the partner stack (research note, judging). The demo therefore shows one real round trip, not slides:

1. **Firecrawl is the engine.** A public page changes. Firecrawl `scrape` with `changeTracking` reports `changed` with a diff. Only then does a `json` format call run (5 credits), then `search` for migration guides (2 credits). Nothing else is spent.
2. **Convex is the nervous system.** The feed updates by itself (reactive query), history search works (text search index), the cron and scheduler drive scans.
3. **Composio delivers.** A GitHub issue and a Slack message appear in accounts we own.
4. **Sentry is watching.** One handled failure is visible in Sentry (shown only if time allows, otherwise in the Q&A).

The sentence to land: "Driftwatch is git log for the web. It watched this page, saw a deprecation appear, told us which API, and opened an issue, for 8 credits."

---

## 2. The controllable page

### 2.1 What it is

A fictional product's changelog, served publicly by the Convex HTTP router. It is the "static changelog page we control".

| Property | Value |
|---|---|
| URL | `https://<prod-name>.convex.site/demo/changelog` (`DEMO_BASE_URL` + `/demo/changelog`) [V docs.convex.dev/functions/http-actions: served at `https://<deployment name>.convex.site`] |
| Served by | `convex/http.ts`, `httpRouter`, `GET /demo/changelog`, reads `demoPages.by_slug("changelog")` (BACKEND 10.1) |
| Headers | `200`, `text/html; charset=utf-8`, `Cache-Control: no-store`, `X-Robots-Tag: noindex` |
| Content | HTML rendered from fixed templates in `convex/lib/demoTemplates.ts`, at most 60,000 chars, no scripts, no user input (DATA_MODEL 4.14, TESTING 5.5) |
| Public? | Yes, no auth. Firecrawl fetches it from its own network, so it must be on the prod deployment, not `localhost` (ARCHITECTURE 6) |
| Tag | Firecrawl `changeTracking` tag `driftwatch-demo` on both environments (ARCHITECTURE 6) |
| Fictional product | **Acme Payments SDK**, a made-up library. Never attribute invented text to a real vendor (BACKEND 10.2) |

Why not a hand-hosted static file on Netlify? A Netlify file needs a Git push and a 30 to 60 second build to edit, which kills the live moment. The Convex-served page changes the instant a mutation commits. It is still "a static page we control" from Firecrawl's point of view: plain HTML at a public URL.

### 2.2 Version 1 (baseline) content

The text below is the contract for `demoTemplates.ts` **[P]** (the exact copy is not yet in BACKEND). Keep the structure so that the diff is clean and short.

```html
<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Acme Payments SDK changelog</title></head>
<body>
<main>
<h1>Acme Payments SDK changelog</h1>
<p>Demo page for Driftwatch. Invented content, not a real product.</p>
<p>Last reviewed: 2026-12-14</p>

<h2>4.2.0 (2026-12-01)</h2>
<ul>
  <li>Added <code>client.paymentIntents.create()</code> for card and bank payments.</li>
  <li>Improved retry behaviour for network timeouts.</li>
</ul>

<h2>4.1.0 (2026-11-10)</h2>
<ul>
  <li>Added the <code>idempotencyKey</code> option to <code>client.charges.create()</code>.</li>
  <li>Fixed a rounding bug in <code>formatAmount()</code>.</li>
</ul>
</main></body></html>
```

The "Last reviewed" line is the **noise** line. The `noise` scenario changes only that date, which `diffFilter` must suppress (FLOWS 14 table, BACKEND 5.2 decision table).

### 2.3 Scenario edits (what changes live)

Each scenario produces version N+1 of the page. Rendered text added or removed:

| Scenario | What the audience sees on the page | Expected result |
|---|---|---|
| `deprecation` **(the live demo)** | New top section `4.3.0 (2026-12-15)` with: "Deprecated: `client.charges.create()` is deprecated and will be removed in 5.0 on 2027-03-01. Migrate to `client.paymentIntents.create()`." Plus "Added `client.paymentIntents.capture()`." | `changed`, extraction: `kind: deprecation`, `affectedApi: client.charges.create`, severity `high`, evidence quote is an exact substring, one alert |
| `removal` | The `idempotencyKey` bullet in 4.1.0 is deleted, with a new "Removed: `formatAmount()` is gone in 4.3.0." | `high`, alert |
| `rename` | `idempotencyKey` becomes `idempotency_key` | severity from model, may alert |
| `new_api` | New bullet "Added `client.refunds.list()`." | `low` or `medium`, no alert |
| `noise` | Only "Last reviewed" date changes | `suppressed`, no row, no extraction credits |

The first four are at least `MIN_DIFF_CHARS` (20) of real change, so they survive the noise filter (BACKEND constants, `MIN_DIFF_CHARS = 20`).

### 2.4 Two ways to edit live

| Way | How | Pros | Cons | Use |
|---|---|---|---|---|
| **A. Scenario button (default)** | Settings, Demo, pick `deprecation`, press "Simulate a breaking change". Calls `seed.simulateBreakingChange({ ownerKey, scenario })` and returns `{ version, url }` (API seed table) | Deterministic, one click, no typing, validated by tests | Not obviously a "live edit" to someone who does not trust the button | Default in the 3 minute script |
| **B. Free-hand edit** | Convex dashboard (prod), Data, table `demoPages`, row `slug: "changelog"`, edit the `html` string, bump `version` and `updatedAt` [V docs.convex.dev/dashboard/deployments/data: documents can be created, viewed, updated and deleted] | Proves the page is really ours, answers "is it staged?" | Slow to type, risk of broken HTML, risk of showing env vars in the dashboard sidebar, breaks the rule that `html` comes only from templates (DATA_MODEL 4.14) | Only for Q&A or the extended demo **[D]** |

Both need the same rescan afterwards. Option B is an operator action, not a user feature: do not add a UI for it.

Before any live edit, open the page in a browser tab so the audience sees the public URL, then reload it after the edit to show the new text.

### 2.5 Preconditions on the demo site (must be true before recording or presenting)

- `seed.loadDemo` has run on prod (demo rows labelled "demo data") and the `preset:demo` site was added with `sites.add({ presetId: "demo" })`, status `watching`, baseline captured (1 credit).
- `demoPages.version` is the baseline version, i.e. the page shows **no** deprecation text yet. After each rehearsal reset it: there is no "reset" function yet **[P]** add `seed.resetDemoPage` (sets version back to the baseline template). Until it exists, the reset is "Simulate `noise`" twice, which does not restore the old content, so a clean rehearsal needs a new `CHANGE_TAG` or a manual edit of the row (section 2.4 B) back to the version 1 HTML **[U]** whether a re-baseline is needed after a manual revert: Firecrawl compares to the last snapshot, so a revert is itself a change on the next scan. Run one rescan after the revert so the stored snapshot equals the baseline text, and do not demo that change.
- Rescan cooldown is 60 s per site (`RESCAN_COOLDOWN_MS`) and the demo quota is 20 rescans per owner per day (FLOWS 14). Do not press Rescan more than once per minute.
- Firecrawl cache: the scan must request a fresh fetch (`maxAge: 0`) or the old page can be returned (CREDIT_BUDGET 4.1, "a correctness hazard, not a saving"). The scan path already does this; the rehearsal checks it.
- `budget.status` is `ok`, `creditsToday` below 100 (TESTING 10.2 precondition).
- GitHub scratch repo and Slack test channel are connected and the channel status is `Connected` in Settings.

---

## 3. Timeline: 2:45 target

Presenter: solo. Screen: one browser window, 1440 by 900, zoom 110 percent. Tabs prepared in this order (section 5): 1 Driftwatch feed, 2 the public demo page, 3 GitHub scratch repo issues, 4 Slack channel, 5 Sentry issues list.

Spoken text is the minimum, use your own words. Times are cumulative. `T+` is seconds from the start.

| T+ | Segment | On screen | Say (about) | Firecrawl or Convex action behind it |
|---|---|---|---|---|
| 0:00 to 0:20 | **Problem** | Feed (tab 1), seeded history visible, demo-data banner | "Docs change under you. A deprecation notice is buried in a changelog you read once. Driftwatch is git log for the web: it watches the pages you depend on, flags breaking changes, and files the issue for you." | Reactive `changes.list` |
| 0:20 to 0:45 | **History and stack** | Search "deprecated", filter severity `high`, toggle "Only my stack" | "Every change is a row with a diff. Full text search over the history, and my stack puts what hits me first." | Convex text search index `search_text`, `usePaginatedQuery` |
| 0:45 to 1:00 | **The page we control** | Tab 2: the Acme changelog, "no deprecations" | "This is a public page we control. Firecrawl has a baseline of it. Right now it says nothing is deprecated." | Baseline stored by Firecrawl under tag `driftwatch-demo` |
| 1:00 to 1:15 | **Edit live** | Settings, Demo, `deprecation`, press Simulate. Reload tab 2: the 4.3.0 deprecation appears | "I edit the page: `charges.create` is deprecated, removed March 1." | `seed.simulateBreakingChange` |
| 1:15 to 1:25 | **Rescan** | Sites, Acme (demo), press Rescan. Status chip: scanning | "Rescan." | `runSite`, batch scrape with `changeTracking`, tag `driftwatch-demo` |
| 1:25 to 2:00 | **While it runs (35 s of narration)** | The site's run panel and credits chip | "Firecrawl compares against its stored snapshot and returns `changed` with a diff. Only a changed page goes to the second step, a JSON extraction with a schema: which API, what kind, which version. Unchanged pages cost one credit and nothing more. I never call `/extract`, it is being removed." | Firecrawl `scrape` `changeTracking`, then `json` format (5 credits) |
| 2:00 to 2:20 | **The change lands** | Feed updates by itself, new top row with a `high` badge. Open it: diff, summary, evidence quote highlighted, migration links | "No refresh. Convex pushed the row. High severity, deprecation of `client.charges.create`, the evidence is a quote from the page, and Firecrawl search found migration links." | `applyPageResult`, `saveExtraction`, `findMigrationGuides` (search, 2 credits) |
| 2:20 to 2:40 | **The alert** | Tab 3 (GitHub issue with link back and the quote), then tab 4 (Slack message) | "Composio files the issue in our repo and posts to Slack. Titles are truncated and escaped, no pings." | `notifyActions.sendAlert`, Composio `GITHUB_CREATE_AN_ISSUE`, `SLACK_SEND_MESSAGE` |
| 2:40 to 2:45 | **Close** | Credits chip, then the URL | "That whole loop cost about 8 credits. Convex, Firecrawl, Composio and Sentry, free tiers. Try it at the live URL." | `budget.status` |

If there are 15 seconds spare, show tab 5 (Sentry) with the pre-seeded handled error from the failure drill (TESTING 10.2 step 12) and say "errors from the client and from Node actions land here".

### 3.1 Credit cost of one run [V by arithmetic from CREDIT_BUDGET 2]

| Step | Credits |
|---|---|
| Rescan: 1 page, `changeTracking` | 1 |
| JSON extraction on the changed page | 5 |
| Migration search | 2 |
| **Run total** | **8** (plus 1 for the baseline once) |

Matches FLOWS 14 ("about 8 + 5 + 2" is the table there for the three ops; the run total of 8 is the rescan 1, extraction 5 and search 2). Rehearsals on Dec 18, 19 and 20 are already in the daily budget (CREDIT_BUDGET 8: 18, 26 and 13 credits).

### 3.2 Timing risks inside the script

| Risk | Expectation | Handling |
|---|---|---|
| Rescan plus extraction plus search takes longer than 35 s | NFR-4 says a single-site rescan up to 10 pages finishes in 90 s. One page should be much faster, but the extraction and search are sequential | Rehearse and time it. If the median is over 45 s, move "history and stack" after the wait (section 3.3) |
| Firecrawl queue wait (2 concurrent browsers, rate limit 10 scrapes per minute) | Queue time counts against the request timeout (CREDIT_BUDGET 1) | Do not run anything else against Firecrawl in the 2 minutes before the demo, including dashboard playground runs: the counters are per team (CREDIT_BUDGET 1) |
| 60 s rescan cooldown | A second press shows `COOLDOWN` | Say nothing, wait; pre-press nothing |

### 3.3 Reordering if the scan is slow (decision at 1:25)

Press Rescan at 1:15 as planned. If the chip still says `scanning` at 2:00, switch to the "history and stack" content (the 0:20 to 0:45 block) while it finishes, then return to the new row. The script stays under 3:00 because the same total content is shown.

---

## 4. Backups

Each backup is a prepared state you can reach in under 10 seconds, with a trigger and what to say. Decide at the clock times, not by feel.

| ID | Trigger | Backup | What to say |
|---|---|---|---|
| **B0** | Anything looks off before starting (page 404, scan status red, budget not `ok`) | Do not go live. Use B2 | "I recorded this earlier today, live is the same code." |
| **B1** | At 2:00 the new row has not appeared | Open the **pre-staged change** from the rehearsal run earlier the same day: a real `origin: "scan"` change from the demo site, already extracted, with its GitHub issue and Slack message already sent. Do not acknowledge or delete it before the demo | "Here is the one it found in my last run an hour ago. Same pipeline, same page." (state that it is from an earlier run) |
| **B2** | Firecrawl error (402, 429, `UPSTREAM_FAILED`), Convex unreachable, or the app does not load | Play the **recorded video** (section 4.1) from the local file, muted narration live | "The live service is not cooperating, here is the recorded run." |
| **B3** | Alerts fail (chip `failed`) | Show tab 3 and tab 4 from the earlier run. Mention that the failed chip is itself the design: retry is bounded and the error is shown (UI alert states) | "Alert delivery has retries and a visible failure state. This is the delivery from the earlier run." |
| **B4** | The public page fails to load for the audience (Convex host down or `404` because the row is missing) | Show the same page via the screenshot taken at rehearsal and the version number in `demoPages` in the Convex dashboard (hide the env var tab first) | "This is the page, served by an HTTP action on Convex." |
| **B5** | Everything works but you are at 2:10 and nothing has happened | Skip the wait narration, jump to the pre-staged change (B1) | none |

Honesty rule **[D]**: whenever a backup is used, say it is a backup. Never present a recording or an earlier run as live.

### 4.1 The recording

- Record the complete run on **Dec 19** after the second rehearsal (BUILD_PLAN 3.8), and re-record on Dec 20 if any visible UI changed.
- Length 2:30 to 3:00, 1080p, screen capture only, with live narration or captions **[D]**. Use the OS screen recorder; no tools or accounts to install.
- Content safety (see 7): no dashboard env var screen, no tokens, no emails, no Slack workspace name, no GitHub username in the frame. Crop to the browser window.
- Keep the file outside the repo (large binary). Upload it to an unlisted link only if the submission form asks for a video **[U]** whether the form has a video field; check on Dec 20.
- Keep a second copy of the final diff screen as a PNG, used by B4.

---

## 5. Setup before each run

### 5.1 T-60 minutes

1. `npx convex run budget:status '{}' --prod`: state `ok`, `creditsToday` under 100.
2. `curl -sI <DEMO_BASE_URL>/demo/changelog`: `200`.
3. Page content is the baseline (no "Deprecated" text). If not, restore per section 2.5.
4. Open the live frontend in a fresh browser profile. First paint of the feed under 1.5 s (NFR-3). The demo-data banner is visible.
5. Settings: GitHub and Slack channels `Connected`, with the correct scratch repo and channel.
6. Rehearsal run now (it spends about 8 credits and creates the **B1 pre-staged change**). Confirm both alerts arrived.
7. After the rehearsal, restore the baseline page again (section 2.5) and run one rescan to realign the snapshot. Do **not** do this within 60 s of a previous rescan.

### 5.2 T-10 minutes

- Close all other tabs. Disable notifications (OS do-not-disturb).
- Tabs in order: 1 feed, 2 demo page, 3 GitHub issues of the scratch repo, 4 Slack channel, 5 Sentry issues.
- Dashboard tabs closed, unless needed for backup B4. If open, make sure no env var page is visible.
- Browser zoom 110 percent, window 1440 by 900.
- Scroll the feed to the top. Clear the search box.
- Confirm no other Firecrawl use is running (the app's crons are off for the demo: `settings.paused = false` is fine because the demo site is manual only, per ARCHITECTURE 6.2).

### 5.3 T-1 minute

- The recording file is open in a player, paused at 0:00 (for B2).
- Know the credit chip value, so you can say "8 credits" and confirm it by the number change.

---

## 6. Self-serve path for judges (they will not see the presenter)

Judges use the live app alone during the judging window. The path has to work with no instructions beyond the page itself:

1. Land on `/`: seeded changes marked "demo data" and the banner (FR-DEMO-1).
2. Click **Load demo workspace** (the first-run empty state offers it) or it is already loaded.
3. Add the demo site: Settings, Demo, "Add the live demo page".
4. Pick a scenario, press **Simulate**, open the site, press **Rescan**.
5. Watch the row appear, open it.

Constraints to remember: the demo page is **shared**, so a visitor can change what the next rescan sees (SECURITY R-2, accepted). `DEMO_ENABLED` must stay `true` (DEPLOYMENT 8). The 20 rescans per owner per day quota and 60 s cooldown still apply. Alerts need a connected channel, so a judge without GitHub or Slack connected sees the "No alert channel is set up" hint (UI), not an alert. State this on the Settings screen **[P]**: "Alerts need your own GitHub or Slack connection; the issue in our demo repo is shown in the video."

---

## 7. Rules for the recording and the live window

- No secrets on screen: no env var pages, no Sentry DSN, no Firecrawl key, no Composio dashboard keys.
- No third-party personal data: no email addresses, avatars with real names, Slack workspace names, GitHub usernames of others. Use a scratch GitHub repo and a test Slack channel (SECURITY 11.1).
- Public demo URL is safe to show. `CONVEX_DEPLOYMENT` and dev hostnames are not.
- The invented product is labelled invented on its page. Nothing says a real vendor deprecated anything.

---

## 8. Rehearsal and acceptance

| When | What | Pass |
|---|---|---|
| Dec 18 | Full TESTING 10.2 checklist, timed segments | All 14 steps pass; the 8 credit run takes under 90 s total |
| Dec 19 | Two timed runs with the script, then the recording | Both runs under 3:00 with a 10 s buffer; recording saved |
| Dec 20 | One final run after the last deploy | Same, plus B1 pre-staged change exists, plus the pre-submission check (TESTING 10.3) |

Metric check from PRD 7: 10 scripted edits to the demo page produce at least 9 changes rows. Do this on Dec 19 with the five scenarios twice; the `noise` runs must count as correctly suppressed, not as misses. That is 10 rescans at 1 credit and about 6 extractions at 5 credits, which is about 40 credits and already inside the Dec 19 rehearsal line (26) plus margin **[U]**, so budget 15 extra credits on Dec 19 and re-run CREDIT_BUDGET 8 totals.

---

## 9. Likely judge questions (one-line answers)

| Question | Answer |
|---|---|
| Which Firecrawl endpoints do you use? | `map` for discovery, `crawl` for baselines of larger sites, `scrape` with `changeTracking` for rescans (batch scrape for many pages), `json` format only on changed pages, `search` for migration guides. Never `/extract` (removed Dec 17). Everything goes through `convex/firecrawlClient.ts` |
| How do you avoid wasting credits? | Change tracking is the dedupe layer, extraction runs only on `changed`, a daily budget guard stops at the cap, and the ledger is reconciled against Firecrawl's balance (CREDIT_BUDGET) |
| How do you stop false positives? | A noise filter drops date and navigation changes (`diffFilter`), a minimum change size, and the noise scenario shows it |
| Is the evidence real? | Every extracted item must carry a quote that is a substring of the source text, enforced in `saveExtraction` (FR-EXTRACT-5) |
| What if the page is hostile? | Diff text is untrusted: rendered as text, truncated, escaped before it goes into an issue or message (NFR-10) |
| Why Convex? | Reactive queries for the feed, crons and scheduler for the 12 hour scans, full text search for the history, actions for the external calls, all on the free plan |
| What does it cost to run? | About 400 credits for the build week, under 1M Convex calls per month (ARCHITECTURE 6.1, CREDIT_BUDGET 8) |

---

## 10. Open items

1. Exact copy of the baseline and scenario texts in `demoTemplates.ts` (section 2.2 is the proposal) **[P]**.
2. `seed.resetDemoPage` does not exist in BACKEND or API yet **[P]**.
3. Whether the migration search on a fictional library returns useful links. It probably does not **[U]**: test on Dec 18. The plan's fallback is to show migration links on a seeded change for a real library (the seed rows carry `migrationLinks`) and skip the live links, saying so. Do not claim that live search found a guide for a made-up SDK.
4. Whether the submission form accepts a video link **[U]**.
5. The 35 second narration window assumes a one-page scan finishes within about 50 s in total; measure it on Dec 18 and adjust the order (3.3).
