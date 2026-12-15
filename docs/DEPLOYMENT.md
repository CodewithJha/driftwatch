# Driftwatch: Deployment

Status: design, written 2026-12-15 for Build Break Week 1 (deadline Sun 2026-12-20, 11:59 PM PT = 2026-12-21 07:59 UTC). Nothing in this file has been executed. No account was created, no key was generated, no deploy was run.

Notation, same as the other docs: **[V]** verified against the current official docs on 2026-12-15 (source named), **[U]** not verified, **[D]** a design decision made here, **[P]** a proposed amendment to another doc (collected in section 13).

Read with: ARCHITECTURE section 6 (topology), SECURITY section 2 (secrets and `.env.example`), API section 7 (environment variables), TESTING section 11 (CI) and section 10.3 (pre-submission), CREDIT_BUDGET section 6.8 (operator controls).

---

## 1. Decisions in one table

| Question | Decision | Why |
|---|---|---|
| Backend host | Convex Cloud, Free plan, one **production** deployment plus one personal **dev** deployment per project [V docs.convex.dev/production]. | Convex is the required base partner. |
| Frontend host | **Netlify** free plan, Git-connected, static Vite build **[D]**. Fallback: Vercel Hobby (section 4.4). | Both are the documented hosts in the Convex hosting guide [V docs.convex.dev/production/hosting/]. Free-plan terms of both hosts were not read in full **[U]** (Vercel's Hobby page was fetched, its usage-terms wording was not checked). One config file (`netlify.toml`) marks the active host, as `log-format.md` requires. |
| Convex static hosting | **Not used.** | Support exists as a `Frontend` value in `log-format.md`, but I could not fetch a Convex docs page for it (`/production/hosting/static-hosting` failed) **[U]**. Do not depend on it. |
| Who deploys Convex | **The builder, by hand**, with `npx convex deploy` from a laptop **[D]**. | Matches TESTING 11 ("CI does not deploy", no `CONVEX_DEPLOY_KEY` anywhere) and SECURITY 2.2. The Netlify-runs-deploy pattern from the Convex guide needs a production deploy key stored in Netlify; skip it (section 4.3). |
| How the frontend learns the prod Convex URL | `VITE_CONVEX_URL` set in the Netlify site settings to the prod `.convex.cloud` URL **[D]**. | Netlify only runs `npm run build`, so nothing rewrites the URL for you. |
| Demo page host | `GET /demo/changelog` on the prod deployment's `.convex.site` URL (BACKEND 10.1). | Firecrawl fetches from its own network, so the page must be public. `localhost` cannot work. [V docs.convex.dev/functions/http-actions: HTTP actions are served at `https://<deployment name>.convex.site`] |
| Environments | Two: `dev` and `prod`. No staging, no preview deployments **[D]**. | Solo, 4 days. Preview deployments exist on the Free plan [V convex.dev/pricing] but each one is a fresh empty backend with its own env vars to set. Not worth it. |

---

## 2. Environments

| | `dev` | `prod` |
|---|---|---|
| Convex deployment | Personal dev deployment, created by `npx convex dev` (writes `CONVEX_DEPLOYMENT` and `VITE_CONVEX_URL` into `.env.local`) [V docs.convex.dev/cli] | The project's one production deployment, created in the Convex dashboard [V Vercel/Netlify hosting guides: "create a production deployment ... if one does not exist"] |
| Frontend | `npm run dev` (Vite, `http://localhost:5173`) | Netlify site, `https://<site-name>.netlify.app` |
| Code reaches it by | `npx convex dev` watching `convex/` | `npx convex deploy` (manual, section 6) |
| Firecrawl `CHANGE_TAG` | `driftwatch-dev` | `driftwatch-prod` |
| Demo page URL | `https://<dev-name>.convex.site/demo/changelog` | `https://<prod-name>.convex.site/demo/changelog` |
| Sentry environment | `development` | `production` |
| Data | Disposable | Real. Back up before risky changes (section 9.3) |

Isolation facts that matter:

- Dev and prod share **one Firecrawl team and one credit pool**. A dev scan spends the same 1,000 credits. Keep `settings.paused = true` on dev except while testing (TESTING 10.1 does this).
- Change tracking is keyed by team, URL and tag [V per ARCHITECTURE 3.3 and API section 3]. Dev and prod use different tags and different demo hosts, so a dev rescan cannot overwrite prod baselines. If someone adds the same real docs URL in both environments, the two tags keep the histories apart. This is why `CHANGE_TAG` must be set on both, and why a missing tag makes scans refuse to run (API section 7, BACKEND 13.10).
- Deleting a Convex deployment's data does not delete Firecrawl's stored snapshots. After wiping `pages` rows in prod, the next scrape with the same tag returns `changed` against Firecrawl's old snapshot, not `new`. Change the tag suffix (for example `driftwatch-prod-2`) when a clean baseline is needed **[D]**.

---

## 3. Environment variables per environment

Where each value lives (SECURITY 2.2, restated): Convex deployment env (server), `.env.local` (local, gitignored), Netlify site env (build time, public values only), nowhere else. No value is ever written into a tracked file or into `hackathon.md`.

Convex env limits [V docs.convex.dev/production/environment-variables]: up to 512 variables, 512 KiB total, a value up to 8 KiB, names start with a letter and contain only letters, digits and underscores. Variables are read through `process.env.NAME`; an unset one is `undefined`. Dashboard edits and `npx convex env set` take effect without a deploy, but functions read the value at call time, so a long-running action keeps the value it already read **[U]**.

### 3.1 Convex deployment variables (set separately on dev and on prod)

| Name | Secret | `dev` value | `prod` value | Read by | If missing |
|---|---|---|---|---|---|
| `FIRECRAWL_API_KEY` | yes | the one team key (`fc-...`) | same key, or a second key from the same team **[D]** | `convex/firecrawlClient.ts` | Every Firecrawl call fails `UPSTREAM_FAILED`; Sentry gets an event |
| `CHANGE_TAG` | no | `driftwatch-dev` | `driftwatch-prod` | `sites.add`, `firecrawlClient.ts` | Scans refuse to run (BACKEND 13.10) |
| `COMPOSIO_API_KEY` | yes | Composio key | Composio key (same or second) **[U]** whether Composio separates dev and prod projects | `convex/notifyActions.ts` | Alerts end `failed`, UI shows "Reconnect" |
| `COMPOSIO_GITHUB_AUTH_CONFIG_ID` | no (an id, still keep it out of git) | from Composio dashboard | same | `startConnect` | GitHub connect button errors |
| `COMPOSIO_SLACK_AUTH_CONFIG_ID` | no | from Composio dashboard | same | `startConnect` | Slack connect button errors |
| `COMPOSIO_GITHUB_TOOL_VERSION` | no | dated version, example `20261208_00` (API 6) | same | `tools.execute` | Composio rejects direct execution without a version **[V per API 6]** |
| `COMPOSIO_SLACK_TOOL_VERSION` | no | dated version, example `20261211_01` | same | `tools.execute` | same |
| `APP_URL` | no | `http://localhost:5173` | `https://<site-name>.netlify.app`, exact origin, no trailing slash | `startConnect` callback | The consent flow returns the user to the wrong place (SECURITY 2.2) |
| `DEMO_ENABLED` | no | `true` | `true` through the judging window, then `false` | `seed.*` | `seed.*` throw `DEMO_DISABLED` |
| `DEMO_BASE_URL` | no | dev `.convex.site` URL | prod `.convex.site` URL, no trailing slash | demo preset | Demo preset points at the wrong host or nowhere |
| `ALLOW_PUBLIC_ADDS` | no | `true` | `true` until Dec 20 final checks, then `false` (SECURITY H-1) **[P]** | `sites.add` | Treated as `false`: URL adds forbidden, presets still allowed |
| `SENTRY_DSN` | no (public by design, but treat as config) | server DSN or empty | server DSN | `convex/lib/sentryNode.ts` | The SDK stays off, no events (API 6.2) |
| `SENTRY_ENVIRONMENT` | no | `development` | `production` | same | Defaults to `"production"` per API 6.2 sample, which would mislabel dev events: always set it |

Not env vars: credit cap (1,000), reserve (150), daily caps and similar live in `settings` and constants (CREDIT_BUDGET 6, BACKEND constants), not in the environment.

### 3.2 `.env.local` (your laptop, gitignored)

| Name | Value | Written by |
|---|---|---|
| `CONVEX_DEPLOYMENT` | dev deployment reference, for example `dev:<name>` | `npx convex dev` (do not hand-edit) |
| `VITE_CONVEX_URL` | dev `.convex.cloud` URL | `npx convex dev` on first run |
| `VITE_SENTRY_DSN` | browser DSN (public) | you |
| `VITE_RELEASE` | blank locally | you |

`CONVEX_DEPLOYMENT` is not a secret but identifies a dev deployment. It must not appear in `hackathon.md` (SECURITY 11.1).

Important side effect [V docs.convex.dev/cli/reference/deploy]: with `CONVEX_DEPLOYMENT` set (the normal state on your laptop), `npx convex deploy` targets the project's **production** deployment. That is what we want for section 6, and it is why you must read the confirmation prompt each time.

### 3.3 Netlify site environment (public values only)

| Name | Value | Notes |
|---|---|---|
| `VITE_CONVEX_URL` | prod `.convex.cloud` URL | Required. Without it the app has no backend |
| `VITE_SENTRY_DSN` | browser DSN | Public by design [V API 6.1]. Empty disables the SDK |
| `VITE_RELEASE` | `$COMMIT_REF` or a short SHA **[U]** whether Netlify exposes `COMMIT_REF` to the build as an env var (it is documented as a build variable, not re-read today) | Only useful with source maps |
| `SENTRY_AUTH_TOKEN` | Sentry organization token | **Optional.** Only if you do source map upload. Build-time only, never `VITE_`-prefixed, never in the bundle |
| `SENTRY_ORG`, `SENTRY_PROJECT` | slugs | Only with source map upload **[U]** exact option names of `@sentry/vite-plugin` |
| `NODE_VERSION` | `22` | Also set in `netlify.toml` |

Source maps [V docs.sentry.io/platforms/javascript/guides/react/sourcemaps/uploading/vite/]: the plugin reads the token from the `authToken` option, from `SENTRY_AUTH_TOKEN`, or from an `.env.sentry-build-plugin` file; an organization token is recommended; add that file to `.gitignore` if you use it. Skip this whole item if Day 4 is tight (API 6.1 already says optional). Without it, Sentry shows minified stack traces.

Never set `FIRECRAWL_API_KEY`, `COMPOSIO_API_KEY` or `CONVEX_DEPLOY_KEY` in Netlify. The guard `scripts/check-secrets.sh dist` and the bundle name check (SECURITY 2.4) fail the build if their names leak into `dist/`.

### 3.4 Variables that do not exist (to avoid confusion)

- `CONVEX_URL` (no `VITE_` prefix): the Convex guides use it when `npx convex deploy --cmd` injects the URL. We read `VITE_CONVEX_URL`, and `--cmd-url-env-var-name VITE_CONVEX_URL` is only relevant to the manual local-build path in section 6.4.
- `CONVEX_DEPLOY_KEY`: not used anywhere in this plan (section 4.3).

### 3.5 Quick check that every name is accounted for

```sh
# names the code reads
rg -o "process\.env\.[A-Z0-9_]+|import\.meta\.env\.[A-Z0-9_]+" convex src | sort -u
# names the example file declares
rg -o "^[A-Z0-9_]+(?==)" -P .env.example | sort -u
```
Every `process.env` name read in `convex/` must have a row in 3.1 and a line in `.env.example` (TESTING 9.3 has a test for this). `import.meta.env.MODE` and `.DEV` are built in and need no entry.

---

## 4. Frontend hosting

### 4.1 `netlify.toml` (checked in, makes Netlify the active host)

```toml
[build]
  command = "npm run build"
  publish = "dist"

[build.environment]
  NODE_VERSION = "22"

# Single-page app: every path serves index.html so /sites/:id reloads work.
[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200
```
The `200` status makes the rule a rewrite, so the address bar keeps the path [V docs.netlify.com/routing/redirects/rewrites-proxies/, `/*  /index.html  200`]. Real files in `dist/` win over a `200` rule unless it is forced with `200!`; that is the behaviour we want **[V same page, the forced form is documented as the override]**.

`npm run build` is `tsc -b && vite build` (TESTING 2.2). The build must not run tests; CI does that.

Security headers (CSP, `X-Content-Type-Options`, `Referrer-Policy`) go into `[[headers]]` blocks in this same file, using the values in SECURITY section 12. The CSP `connect-src` must allow `https://*.convex.cloud`, `wss://*.convex.cloud` (the sync WebSocket) and the Sentry ingest host from the DSN **[U]** exact Sentry ingest host pattern: read it off the DSN. Test the CSP in the browser console on the first prod deploy; a wrong CSP shows up as a blank feed with a WebSocket error.

### 4.2 Netlify steps (you do these, section 5)

1. Push the repo to GitHub (public, needed for Build Break anyway).
2. Netlify: Add new site, Import from Git, pick the repo. Build command `npm run build`, publish directory `dist`. These come from `netlify.toml` and the UI should show them.
3. Site configuration, Environment variables: add the rows of 3.3.
4. Deploy. The site gets `https://<site-name>.netlify.app` [V Netlify hosting guide]. Rename the site in Site configuration, Site details if you want a nicer name.
5. Copy the exact origin into Convex prod `APP_URL`.

Netlify then redeploys the frontend on every push to the production branch. It does **not** deploy Convex. A backend change needs section 6 on your laptop. This split is the cost of keeping deploy keys out of the host; a frontend that is ahead of or behind the backend is the main failure mode, so section 7 lists the order of operations.

### 4.3 Why not the one-command Convex-on-Netlify pattern

The Convex guide sets the Netlify build command to `npx convex deploy --cmd 'npm run build'` and stores a **Production deploy key** (with `deployment:deploy` permission) in Netlify as `CONVEX_DEPLOY_KEY` [V Netlify hosting guide]. It keeps frontend and backend in lockstep. We do not use it because:

- It puts a key that can push arbitrary code to the production backend into a third party's settings. SECURITY 2.2 and R-10 keep that key out.
- TESTING 11 says CI has no secrets and no deploy.
- A failed Convex typecheck would then fail the Netlify build, which is good, but we already run `npm run verify` before every push.

If, on Dec 19, lockstep deploys prove more valuable than the isolation, switching is: generate the key, add it to Netlify scoped to the Production context only, change the build command, delete nothing else. Record the switch in SECURITY section 2.2 **[P]**.

### 4.4 Fallback host: Vercel Hobby

Same flow [V docs.convex.dev/production/hosting/vercel]: import the repo, Build command `npm run build`, output `dist` (auto-detected for Vite), the same env vars, and a `vercel.json` with `{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }` **[U]** exact rewrite syntax, check Vercel's docs when needed. Do **not** check both `netlify.toml` and `vercel.json` into the repo: `log-format.md` says the active host is the one the project's own settings mark, and two configs make that ambiguous. If you switch, delete `netlify.toml` in the same commit and change the `Frontend` field in `hackathon.md`.

---

## 5. Steps only you can do

Every step here is outside what the repository can automate. Free tiers only. If any page asks for a card, stop and tell me; that is outside the plan (research note: Convex Free needs no card named on the page, confirm at sign-up **[U]**). No step below is performed by this documentation.

Do them in this order. Target: all done by end of Dec 16 (BUILD_PLAN day 0).

| # | Do | Result you need to keep | Used in |
|---|---|---|---|
| 1 | Confirm eligibility on buildbreak.sh (18+, not an excluded person or place) and that you submit solo | none | PRD 9 |
| 2 | Create a Convex account, create the project `driftwatch`. In the project, create the **production deployment** | prod `.convex.cloud` and `.convex.site` URLs (dashboard, Deployment Settings, URL and Deploy Key page **[U]** exact page name) | sections 3, 6 |
| 3 | Create a Firecrawl account (free, no card per CREDIT_BUDGET 1), create one API key | `fc-...` key | `FIRECRAWL_API_KEY` |
| 4 | Create a Composio account. Create an auth config for GitHub and one for Slack. Note both ids and the current dated toolkit versions | 2 auth config ids, 2 versions, API key | 3.1 |
| 5 | Create a scratch GitHub repo that receives demo issues and a test Slack channel in a workspace you own | repo and channel names (UI only, never in `hackathon.md`) | DEMO_PLAN |
| 6 | Create a Sentry account (Developer plan is free per research note **[U]** terms). Create two projects: `driftwatch-web` (React) and `driftwatch-convex` (Node) | 2 DSNs; optionally an organization token | 3.1, 3.3 |
| 7 | Create a Netlify account. Do not add a site until the repo exists | none yet | 4.2 |
| 8 | Create the public GitHub repo `driftwatch`, push `main` yourself. (The task rules forbid adding a remote from here) | repo URL | `hackathon.md`, submission |
| 9 | Run section 6.1 (first prod deploy) and 6.2 (prod env vars) | prod URLs verified | section 7 |
| 10 | Connect the Netlify site (4.2), set `APP_URL` on prod | live URL | `hackathon.md` |
| 11 | In the Composio dashboard, authorise GitHub and Slack accounts you own, through the app's own Settings screen, not by pasting tokens | connected channels | DEMO_PLAN |
| 12 | On buildbreak.sh: sign in with GitHub or Google, submit the app before the deadline (target 6:00 PM PT Dec 20) | submission receipt | BUILD_PLAN day 4 |

Things that could surprise you:

- Convex `env set` for a secret puts the value in your shell history. Use the interactive form `npx convex env set FIRECRAWL_API_KEY --prod` (no value, it prompts) or `--from-file` with a file you delete afterwards [V docs.convex.dev/cli/reference/env, "omit a value to set one interactively" and "To keep secrets out of your shell history" section was cut off in the fetch **[U]** exact advice].
- Revoke any key you ever paste into a chat, a screenshot or a commit. SECURITY section on rotation lists where to rotate each.

---

## 6. Deploy runbook

Run from the repo root on the `main` branch, clean working tree, after `npm run verify` passes.

### 6.1 First production deploy of the backend

```sh
# 1. confirm what you are about to ship
git status --short          # must be empty
npm run verify              # typecheck, lint, guards, tests, build

# 2. dry run: prints the generated configuration without deploying
npx convex deploy --dry-run

# 3. deploy to the production deployment (read the prompt: it names the target)
npx convex deploy --message "first prod deploy $(git rev-parse --short HEAD)"
```
Facts [V docs.convex.dev/cli/reference/deploy]: `--dry-run` prints the config without deploying; deploy typechecks, regenerates `convex/_generated`, bundles, and pushes functions, indexes and schema; any failing step stops the rest; `--message` is stored in the deployment audit log, which gives a free deploy history to use in rollback.

Index backfill: creating or changing an index on a large table blocks the deploy until it is backfilled [V same page, `--skip-large-indexes-check`]. Our tables are small at first, so this is a non-issue on the first deploy. It matters later for `changes.search_text` if that table is large: add indexes early (Day 0), not on Day 4.

### 6.2 Set prod environment variables

`--prod` selects the production deployment [V docs.convex.dev/cli/reference/env]. Without it, the command writes to **dev**. That one flag is the most likely mistake, so always check with `list --names-only` afterwards.

```sh
npx convex env set CHANGE_TAG driftwatch-prod --prod
npx convex env set SENTRY_ENVIRONMENT production --prod
npx convex env set DEMO_ENABLED true --prod
npx convex env set ALLOW_PUBLIC_ADDS true --prod
npx convex env set DEMO_BASE_URL 'https://<prod-name>.convex.site' --prod
npx convex env set APP_URL 'https://<site-name>.netlify.app' --prod
npx convex env set COMPOSIO_GITHUB_TOOL_VERSION '<dated version>' --prod
npx convex env set COMPOSIO_SLACK_TOOL_VERSION '<dated version>' --prod
npx convex env set COMPOSIO_GITHUB_AUTH_CONFIG_ID '<id>' --prod
npx convex env set COMPOSIO_SLACK_AUTH_CONFIG_ID '<id>' --prod
npx convex env set SENTRY_DSN '<server dsn>' --prod
# secrets: prompt form, nothing in shell history
npx convex env set FIRECRAWL_API_KEY --prod
npx convex env set COMPOSIO_API_KEY --prod

npx convex env list --names-only --prod     # must show all 13 names from section 3.1
```
Initialise the singleton `settings` row, then pause scans until you are ready:

```sh
npx convex run budget:init '{}' --prod       # BACKEND/DATA_MODEL 4.13, creates settings
```
Then in the dashboard Data tab, set `settings.paused = true` until the smoke test in 7 passes. [V docs.convex.dev/dashboard/deployments/data: the Data page lets you create, view, update and delete documents.]

### 6.3 Frontend

Push `main`. Netlify builds with the env vars of 3.3. If you changed only Convex code, nothing needs to happen on Netlify.

### 6.4 Alternative: manual local build (no Netlify Git integration)

```sh
npx convex deploy --cmd-url-env-var-name VITE_CONVEX_URL --cmd 'npm run build'
```
This sets `VITE_CONVEX_URL` to the prod URL for the build, runs it, then pushes the backend [V Custom Hosting guide, section "Build and deploy to Convex and GitHub Pages"]. Upload `dist/` to Netlify with a manual deploy (Deploys page, drag and drop) **[U]** current UI wording. Use this only if Git integration breaks on Dec 20.

### 6.5 Routine redeploy

| Change | Order |
|---|---|
| Convex only | `npm run verify` then `npx convex deploy --message "<sha> <what>"` |
| Frontend only | `git push`; Netlify builds |
| Both, additive (new optional field, new function) | Convex first, then push. Old frontend keeps working against the new backend |
| Both, breaking (renamed or removed function or field) | Avoid after Dec 19. If unavoidable: add the new function, push the frontend, remove the old function in a later deploy |
| Schema change | New fields `v.optional(...)` only. A deploy fails if existing documents violate the new schema, which is a safe failure but costs time on Day 4 **[U]** Convex's schema validation on push is documented on docs.convex.dev/database/schemas, not re-read for this file |

Freeze rule: after 3:00 PM PT on Dec 20, no schema changes and no Convex deploys except a rollback (section 9).

---

## 7. Post-deploy verification (prod)

Run after the first deploy and after every Dec 19 and Dec 20 deploy. Costs about 1 credit if step 5 is included.

| # | Check | Command or action | Expect |
|---|---|---|---|
| 1 | Backend alive | `npx convex run budget:status '{}' --prod` | JSON with `state: "ok"` or `"paused"`, `cap: 1000` |
| 2 | Demo page public | `curl -sI https://<prod-name>.convex.site/demo/changelog` | `200`, `content-type: text/html; charset=utf-8`, `cache-control: no-store`, `x-robots-tag: noindex` (BACKEND 10.1). `404` before `seed.loadDemo` has made the row |
| 3 | Frontend loads | open the Netlify URL in a private window | feed renders, "demo data" label when seeded, no console CSP errors |
| 4 | Deep link | open `/sites` directly, reload | no Netlify 404 (the rewrite works) |
| 5 | End to end | Settings, Load demo workspace, add the demo site, Simulate, Rescan | a change row within 90 s (NFR-4). About 9 credits |
| 6 | Sentry (server) | temporary test action throws once, or `npx convex logs --prod` plus the failure drill in TESTING 10.2 step 12 | one event in `driftwatch-convex` tagged `production` |
| 7 | Sentry (browser) | `throw` from the devtools console on the prod page is not a real error path; use the app's own test button **[P]** or a throwaway route | one event in `driftwatch-web`; replay text is masked |
| 8 | Env drift | `npx convex env list --names-only --prod` | same 13 names as dev |
| 9 | Bundle clean | `npm run build && bash scripts/check-secrets.sh dist` | exit 0 |

Un-pause (`settings.paused = false`) only after 1 to 5 pass.

---

## 8. Judging window configuration (Dec 20 evening, until about Jan 22)

Judges and agents look at the live app and repo after submission (research note). The app has to survive unattended on Free limits.

| Setting | Value | Reason |
|---|---|---|
| `DEMO_ENABLED` | `true` | Judges need "Load demo workspace" and "Simulate" (US-16) |
| `ALLOW_PUBLIC_ADDS` | `false` | Stops strangers spending credits (SECURITY H-1, H-4) |
| `settings.paused` | `false` | Crons keep scanning presets |
| Cron cadence | `sites.scanIntervalHours` = 72 on non-demo sites (edit in the dashboard Data tab; the app has no UI for it) | 24 h costs about 1,200 credits a month for 40 pages, more than the allotment (CREDIT_BUDGET 8.2) |
| `settings.dailyCapOverride` | `30` | Bounds a runaway day during judging without the stretch pacing code (BUILD_PLAN 9.1) |
| Firecrawl balance | at least 400 credits left | CREDIT_BUDGET 8.2 |
| Sentry alert | email on new issue **[U]** | Know about a break during judging |

The build-week step down from 12 h to 24 h is the same kind of edit: set `scanIntervalHours` to 24 on non-demo sites at the start of Dec 19 (CREDIT_BUDGET 8 assumes it).

After judging ends, set `DEMO_ENABLED=false` (SECURITY section on demo guard).

---

## 9. Rollback

There are five things you can roll back independently. Rule: **roll back the smallest thing that stops the damage**.

### 9.1 Decision table

| Symptom | First action | Time |
|---|---|---|
| Blank page, JS error, broken route after a frontend push | Netlify: Deploys, open the last good deploy, Publish deploy **[U]** current Netlify wording, the "publish a previous deploy" feature exists but I did not re-read its page | 1 min |
| Bad Convex function (wrong result, throws) | Section 9.2 | 5 min |
| Scans misbehave or spend too fast | `settings.paused = true` in the Data tab, or `npx convex run budget:...` **[P]** a pause mutation. Alerts for existing changes still send (CREDIT_BUDGET 6.8) | 1 min |
| Strangers adding sites | `npx convex env set ALLOW_PUBLIC_ADDS false --prod` | 1 min |
| Alert storm | Set `alertChannels.enabled = false` for the channel via `notify.setEnabled`, or remove the Composio connection in its dashboard | 2 min |
| Leaked key | Revoke at the provider first, then set the new value (SECURITY rotation table) | 5 min |
| Bad data (duplicate rows, corrupted `demoPages.html`) | Fix by a one-off mutation or edit in the Data tab. Restore from backup only as a last resort (9.3) | 5 to 60 min |

### 9.2 Backend code rollback

Convex has no "revert deploy" button that I could verify **[U]**. The rollback is a redeploy of known-good code:

```sh
git log --oneline -10                       # find the last good commit
git checkout <good-sha> -- convex/          # or: git revert <bad-sha>
npm run typecheck
npx convex deploy --message "rollback to <good-sha>"
```
Prefer `git revert <bad-sha>` on `main` so history stays honest and Netlify builds the same tree. The deploy audit log (messages from `--message`) tells you which SHA is live.

Limits of a code rollback:

- It does not undo data written by the bad version. Check `changes` and `alerts` for rows created during the bad window.
- It does not undo a schema change that was already applied. Additive schema changes (new optional fields, new tables) are safe to leave in place with older code.
- Scheduled functions already enqueued keep their arguments. A renamed or removed function makes them fail. This is one more reason for the "add, then remove later" rule in 6.5.
- Cron definitions are part of the deploy: reverting `convex/crons.ts` and redeploying changes the schedules.

To stop all background activity at once without touching code: `settings.paused = true`, and remove the cron lines in a deploy if the crons themselves are the problem.

### 9.3 Data backup and restore

- Take a backup before any risky Day 3 and Day 4 change: dashboard, Deployment Settings, Backups, "Backup Now". Manual backups are kept 7 days; Free and Starter plans can store two per deployment at a time; periodic backups need the Pro plan [V docs.convex.dev/database/backup-restore]. A backup holds table data only (and file storage if chosen), not code, env vars or scheduled functions [V same page].
- Command-line copy that does not use a backup slot: `npx convex export --prod --path ./backups/` writes a ZIP, one `<table>/documents.jsonl` per table [V docs.convex.dev/cli/reference/export and backup-restore page]. Keep the ZIP outside the repo (`backups/` is gitignored) because exports hold `ownerKey` values and diffs.
- Restore: dashboard "Restore" on a backup, or `npx convex import --replace-all <zip> --prod` [V docs.convex.dev/cli/reference/import, flags `--replace`, `--append`, `--replace-all`]. Restore is destructive: it replaces current data. Take a fresh backup first. After a restore, redeploy known-good code and re-check env vars (the dashboard guide lists exactly these steps for an emergency) [V backup-restore page, "Restoring in an emergency"].
- Free-plan limits (1M calls, 0.5 GB) are hard caps (research note). A restore of a small database is far below them.

### 9.4 Environment variable rollback

Convex does not keep env var history **[U]**. Keep a local, untracked list of the names and non-secret values (section 3.1) in a password manager note. A wrong non-secret value is a one-line `env set`; a wrong secret is restored from the provider's key page.

### 9.5 Frontend rollback and its pairing with the backend

A frontend rollback to an older build is safe if the backend change since then was additive (6.5). If the older frontend calls a function that no longer exists, the Convex client throws on that query and the nearest `Sentry.ErrorBoundary` shows the fallback. Fix by redeploying the previous backend as well.

### 9.6 Last resort on Dec 20

If prod is broken at 9 PM PT and a fix is not obvious: pause scans, flip `ALLOW_PUBLIC_ADDS=false`, redeploy the last commit tagged `release-ok` **[D]** (tag the commit after each successful section 7 run: `git tag release-ok -f`, local tag only, no push needed), and submit with the demo video from DEMO_PLAN B2 as the evidence of the working flow. The deadline is a hard 11:59 PM PT; a submission with a working but smaller app beats a missed one.

---

## 10. Failure drills for the deploy itself (run once on Dec 19)

| Drill | Do | Pass |
|---|---|---|
| Wrong env flag | `npx convex env list --names-only` (dev) vs `--prod` | You can tell the two apart in under 10 s |
| Bad deploy | Add a deliberate type error, run `npx convex deploy --dry-run` | Fails before pushing, nothing changes |
| Rollback | Deploy a trivial harmless change with a `--message`, then `git revert` and redeploy | Prod back to previous behaviour, audit log shows both |
| Frontend rollback | Publish the previous Netlify deploy, then the latest again | Feed loads both times |
| Backup | "Backup Now" on prod, download | ZIP contains `changes/documents.jsonl` |

---

## 11. Cost and limits of the deployment itself

| Service | Plan | What could run out | Where watched |
|---|---|---|---|
| Convex | Free | 1M function calls, 20 GB-hours action compute, 0.5 GB database, 1 GB egress per month, hard caps (research note) | ARCHITECTURE 6.1 estimates about 30k calls and 4 GB-hours a month |
| Netlify | Free | Build minutes and bandwidth, limits not read **[U]** | A Vite build is about 1 minute; pushes are few |
| Firecrawl | Free | 1,000 credits, 402 when empty | `budget.status`, CREDIT_BUDGET |
| Composio | Free | 3 members, 10,000 tool calls per month, no card [V composio.dev/pricing, 2026-12-15] | Alerts are few |
| Sentry | Developer, free | 5,000 errors per month **[U]** | Sample rates in API 6.1 |

No paid tier, no card. A hard stop on any service is handled by the failure behaviour in CREDIT_BUDGET 9 and FLOWS.

---

## 12. Unverified items in this file

1. Convex static hosting as an option (page not reachable).
2. Whether Composio separates dev and prod projects or keys.
3. Netlify `COMMIT_REF` as an env var in the build, and exact wording of "publish previous deploy" and manual drag-and-drop deploy.
4. Vercel Hobby personal-use clause and exact `vercel.json` syntax.
5. `@sentry/vite-plugin` option names for org and project.
6. Whether Convex offers a one-click deploy revert, and env var history.
7. The advice text after "To keep secrets out of your shell history" on the env CLI page was cut off in my fetch. The interactive prompt (`env set NAME` without a value) is documented on the same page.
8. Free-plan limits for Netlify and Sentry (Composio is verified: 10,000 tool calls per month).
9. Exact dashboard page names for URLs and deploy keys.

## 13. Amendments to other files **[P]**

| File | Change |
|---|---|
| SECURITY 2.1 | Add `ALLOW_PUBLIC_ADDS` to API section 7 (already flagged there). Add `SENTRY_ORG`, `SENTRY_PROJECT` as build-env-only variables if source maps are used |
| API 7 | Add rows for `ALLOW_PUBLIC_ADDS`, `CONVEX_DEPLOYMENT`; state that Netlify only receives `VITE_*` and optional Sentry build variables |
| ARCHITECTURE 6 | Frontend host is decided: Netlify, with `netlify.toml`. Close the `[U]` on hosting |
| BACKEND / API | Add an operator mutation `budget.setPaused({ paused })` so the kill switch does not need a manual document edit, and `budget:init` documented as run once per deployment |
| UI | Optional hidden "Send test error" button on Settings for the Sentry check in section 7 step 7 |
