# Driftwatch: Security and Privacy

Status: draft v1 · Companion to [PRD.md](./PRD.md), [ARCHITECTURE.md](./ARCHITECTURE.md) (section 8 is the short version of this file), [DATA_MODEL.md](./DATA_MODEL.md), [BACKEND.md](./BACKEND.md), [API.md](./API.md) and [FLOWS.md](./FLOWS.md). Function, table, field and env var names match those files.

Legend: **[V]** verified on 2026-12-15, by this file's author on the page named in the line, or carried from a companion file that verified it (**[V\*]**). **[U]** unverified. **[P]** proposal: a control this file recommends that the other files do not yet specify. A **[P]** item is not part of the schema or function list today, and is meant to be added to the matching doc when it is implemented.

Scope: a hackathon MVP with a solo builder, free tiers only, anonymous users, a public demo URL and a public repository. The goal is not enterprise compliance. It is: no leaked secrets, no way to spend the Firecrawl budget faster than designed, no way for scraped content to attack the user or the alert targets, no personal data beyond what the product needs, and an honest list of what is not protected.

---

## 1. Trust boundaries and assets

```
                    untrusted                          trusted (operator)                       third parties
 ┌──────────────┐   ownerKey + args   ┌─────────────────────────────────────┐  API key    ┌───────────────┐
 │ Browser (any │ ──────────────────► │ Convex deployment                   │ ──────────► │ Firecrawl     │
 │ visitor)     │ ◄────────────────── │  queries, mutations, actions, crons │ ◄────────── │ (fetches the  │
 └──────────────┘   reactive results  │  env vars, database                 │             │  public web)  │
        ▲                              └─────────────────────────────────────┘             └───────────────┘
        │ GET /demo/changelog (public)        │ API key + userId                ┌───────────────┐
        └─ also fetched by Firecrawl          └───────────────────────────────► │ Composio →    │
                                              │ DSN                              │ GitHub, Slack │
                                              └────────────────────────────────► │ Sentry        │
                                                                                 └───────────────┘
```

| Asset | Why it matters | Where it lives |
|---|---|---|
| `FIRECRAWL_API_KEY` | Anyone with it spends the 1,000 free credits and the team rate limit (10 scrapes per minute is per team, so every key shares it [V, https://docs.firecrawl.dev/rate-limits]) | Convex env only |
| `COMPOSIO_API_KEY` | Can execute tools on every connected account of the project, meaning posting issues and messages as the owners | Convex env only |
| OAuth tokens for GitHub and Slack | Act as the user on their repo or workspace | Held by Composio, never by Driftwatch |
| `ownerKey` | Bearer secret for one anonymous user's data and quotas | Browser `localStorage`, `owners` table |
| `settings` row | Global credit counter and kill switch | Convex database |
| The credit budget itself | Finite resource, the main abuse target | `settings.creditsUsed`, `creditLedger` |
| Repository and `hackathon.md` | Public; a leak here is permanent | GitHub |

Attackers considered: (1) a visitor who tampers with arguments or mints many owner keys, (2) an owner of a hostile site whose page content tries to influence extraction, alerts or the UI, (3) someone who finds a leaked key in the repo or build output, (4) a curious reader of the public repo and `hackathon.md`. Not considered: a compromised Convex, Firecrawl, Composio or Sentry account, and nation-state level attacks.

---

## 2. Secrets and environment variables

### 2.1 Inventory

"Secret" means: never in the repo, never in the browser bundle, never in logs, rotate if exposed.

| Name | Secret | Set where | Read by | Purpose | Notes |
|---|---|---|---|---|---|
| `FIRECRAWL_API_KEY` | yes | Convex env (dev and prod separately) | `convex/firecrawlClient.ts` | All Firecrawl calls. Auth header `Authorization: Bearer fc-...` [V\*] | The SDK also reads this name by default [V\*]. Never used from `src/`. |
| `COMPOSIO_API_KEY` | yes | Convex env | `convex/notifyActions.ts` | `@composio/core` client | Also read by the SDK by default [V\*]. |
| `COMPOSIO_GITHUB_AUTH_CONFIG_ID`, `COMPOSIO_SLACK_AUTH_CONFIG_ID` | no, but treat as private | Convex env | `startConnect` | Which Composio auth config (scopes) a connect link uses | An id alone does not grant access, but it reveals configuration. Keep out of the repo and `hackathon.md`. |
| `COMPOSIO_GITHUB_TOOL_VERSION`, `COMPOSIO_SLACK_TOOL_VERSION` | no | Convex env | `tools.execute` | Dated toolkit version, required for direct execution [V\*] | Example shape `20261208_00`. Safe to document in `.env.example` as a placeholder. |
| `SENTRY_DSN` | low (write-only ingest key) | Convex env | `convex/lib/sentryNode.ts` | Server error reporting | A DSN lets anyone send events to the project, not read them. Treat as semi-private: spam risk, not data risk. |
| `SENTRY_ENVIRONMENT` | no | Convex env | `lib/sentryNode.ts` | Event tag | |
| `VITE_SENTRY_DSN` | public by design | `.env.local` and the build environment | `src/sentry.ts` | Browser error reporting | Ends up in the bundle. Use a separate Sentry project or DSN from the server one so spam can be cut off per side. |
| `VITE_CONVEX_URL` | public | `.env.local` and the build environment | `src/main.tsx` | Convex client URL | Public. Ends in `.convex.cloud` for the client. |
| `CONVEX_DEPLOYMENT` | not secret, deployment specific | `.env.local`, written by `npx convex dev` | Convex CLI | Which deployment the CLI targets | Keep out of `hackathon.md` (private host rule, section 11). |
| `CHANGE_TAG` | no | Convex env | `sites.add`, `firecrawlClient.ts` | `driftwatch-prod`, `driftwatch-dev`, `driftwatch-demo` | Missing means the code refuses to scan (BACKEND 13.10). Separate dev and prod values. |
| `APP_URL` | no | Convex env | `startConnect` | OAuth callback origin | Must equal the deployed frontend origin exactly, otherwise Composio redirects somewhere else. |
| `DEMO_ENABLED`, `DEMO_BASE_URL` | no | Convex env | `seed.*`, demo preset | Guards seed functions, points the demo site at the `.convex.site` HTTP route | `DEMO_ENABLED` is a safety switch, see section 4.5. |
| `SENTRY_AUTH_TOKEN` | yes | Build environment only, never a Convex env var | Optional source map upload step | Upload source maps | Optional (API 6.1). Never in `.env.local` that is committed or in the bundle. |
| `CONVEX_DEPLOY_KEY` | yes | CI secret store only, if CI deploys | CI | Deploy without an interactive login | Standard Convex name **[U]**, not re-read for this file. Not needed for a local manual deploy. Never on a developer laptop's shell history or in the repo. |
| `ALLOW_PUBLIC_ADDS` | no | Convex env | `sites.add` | **[P]** `"true"` or `"false"`, an env-only kill switch for the credit-spending add path | See section 7.4. Not in API.md section 7 yet. |

All names in the table that are missing from API.md section 7 are `CONVEX_DEPLOYMENT`, `CONVEX_DEPLOY_KEY` and `ALLOW_PUBLIC_ADDS`. The first two belong to the tooling, the third is a proposal.

### 2.2 Where each lives

| Location | Holds | Never holds |
|---|---|---|
| Convex environment variables (dashboard Deployment Settings, or `npx convex env set NAME 'value'`) [V, https://docs.convex.dev/production/environment-variables] | `FIRECRAWL_API_KEY`, `COMPOSIO_*`, `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `CHANGE_TAG`, `APP_URL`, `DEMO_*`, `ALLOW_PUBLIC_ADDS` | `VITE_*` values |
| `.env.local` (gitignored) | `VITE_CONVEX_URL`, `VITE_SENTRY_DSN`, `CONVEX_DEPLOYMENT` | Any key that begins with a provider secret |
| Build environment of the static host | `VITE_*`, optional `SENTRY_AUTH_TOKEN` | Server keys |
| CI secret store | `CONVEX_DEPLOY_KEY` (if used) | Everything else |
| Browser `localStorage` | The `ownerKey` (one entry, convention `driftwatch.ownerKey`) | Any provider secret |
| Composio | OAuth tokens for GitHub and Slack | n/a |
| Repo | `.env.example` with placeholders, env var **names** in docs | Values |

Facts about Convex env vars that shape this design [V, https://docs.convex.dev/production/environment-variables, 2026-12-15]:

- They are per deployment. Dev and prod deployments carry separate values, and a variable the code expects must be set on **every** deployment it runs on.
- Limits: up to 512 variables, total size 512 KiB, name at most 256 characters, value at most 8 KiB. None of these keys come close.
- They can be set and listed from the CLI (`npx convex env list --names-only`, `npx convex env get NAME`, `npx convex env set NAME 'value'`, `npx convex env set --from-file .env.convex`, `npx convex env remove NAME`). A file used with `--from-file` is a secret file: add `.env.convex` to `.gitignore` and delete it after use.
- Declaring variables in `convex/convex.config.ts` with `defineApp({ env: { ... } })` gives type-safe access and deploy-time validation, and prevents removing a required variable by accident [V]. It is optional. This project **should** declare `FIRECRAWL_API_KEY`, `COMPOSIO_API_KEY` and `CHANGE_TAG` as `v.string()` and the demo and Sentry names as `v.optional(...)`, so a deploy fails loudly instead of failing at the first scan **[P]**. Declaring is not the same as setting: the values still have to be set in the dashboard or CLI.
- Access is through `process.env.NAME` (or the generated `env` object) in queries, mutations, actions and HTTP actions. Because values are readable from any function, review every `console.log` for accidental dumps of `process.env` or a client object.
- Only actions that need them read them (Node actions and `firecrawlClient.ts`). Queries and mutations never read a provider key.

### 2.3 `.gitignore` and `.env.example`

`.gitignore` must contain at least:

```
.env
.env.*
!.env.example
.env.local
.env.convex
*.pem
node_modules/
dist/
```

`.env.example` carries placeholders only, one per name, with a comment on where it is set. No value may look like a real key (no real prefixes followed by plausible characters).

```
# --- Frontend (.env.local) ---
VITE_CONVEX_URL=https://your-deployment.convex.cloud
VITE_SENTRY_DSN=
VITE_RELEASE=

# --- Convex environment (set with: npx convex env set NAME 'value') ---
FIRECRAWL_API_KEY=<set-in-convex-env>
COMPOSIO_API_KEY=<set-in-convex-env>
COMPOSIO_GITHUB_AUTH_CONFIG_ID=<from-composio-dashboard>
COMPOSIO_SLACK_AUTH_CONFIG_ID=<from-composio-dashboard>
COMPOSIO_GITHUB_TOOL_VERSION=<dated-version-from-toolkit-page>
COMPOSIO_SLACK_TOOL_VERSION=<dated-version-from-toolkit-page>
SENTRY_DSN=
SENTRY_ENVIRONMENT=development
CHANGE_TAG=driftwatch-dev
APP_URL=http://localhost:5173
DEMO_ENABLED=true
DEMO_BASE_URL=https://your-deployment.convex.site
ALLOW_PUBLIC_ADDS=true
```

### 2.4 Repository guards

| Guard | What it does | Status |
|---|---|---|
| `scripts/check-no-extract.sh` | Fails the build when the removed Firecrawl structured-extraction path appears in `convex/` or `src/` (F23) | In the plan (BACKEND 2 rule 4) |
| `scripts/check-secrets.sh` **[P]** | Greps tracked files and the built `dist/` for secret-shaped strings and fails on a hit. Patterns: Firecrawl keys (`fc-` followed by 20 or more alphanumerics), GitHub tokens (`ghp_`, `gho_`, `github_pat_`), Slack tokens (`xox[abprs]-`), `Bearer ` followed by 20 or more characters, Sentry ingest URLs of the form `https://<hex>@o<digits>.ingest...`, and generic `API_KEY=` lines with a non-placeholder value. The Composio key format is not documented in the pages read **[U]**, so that one is caught by the generic rule | Proposal. Run before every commit and before submission. |
| Bundle check | `grep -r` of `dist/` for each server env var **name** (`FIRECRAWL_API_KEY`, `COMPOSIO_API_KEY`, `CONVEX_DEPLOY_KEY`, `SENTRY_AUTH_TOKEN`). A hit means the name leaked into client code, which usually means a secret was imported from the wrong file | Proposal |
| Import boundary | `firecrawlClient.ts`, `lib/sentryNode.ts`, `lib/withSentry.ts` and `lib/alertBody.ts` are imported only from `"use node"` files and tests (BACKEND section 2). `src/` must not import anything from `convex/` except `_generated/api` and `_generated/dataModel` | In the plan |
| Vite prefix rule | Vite exposes only variables whose names start with `VITE_` to client code. A secret must never be given a `VITE_` name | Convention, enforced by the bundle check |
| History | A secret once committed lives in git history. If one is ever committed, rotate it first (section 9) and only then consider rewriting history, which is not done on a published branch | Policy |

### 2.5 Secrets in logs, errors and crash reports

- Convex function logs are readable by anyone with dashboard access. Never log `process.env`, Firecrawl or Composio client objects, request headers, or full `ownerKey` values. Log a short hash (first 8 hex of `sha256(ownerKey)`) when a user dimension is needed.
- `notify.markAlert` truncates `error` to 300 characters and replaces anything resembling a token (`/(ghp_|xox[abp]-|Bearer\s+)\S+/`) with `[redacted]` before storing (BACKEND 8.2). The same sanitizer is applied to `alertChannels.lastError`, `sites.lastError` and `scanRuns.error` **[P]**, because those also receive provider error text.
- Sentry: `dataCollection` off for user info, cookies and query params on both sides, `tracesSampleRate: 0` on the server, replay masks all text and blocks media (`maskAllText: true`, `blockAllMedia: true`), `replaysSessionSampleRate: 0` [V\*]. The `ownerKey` is never set as a user, tag or breadcrumb, and query parameters are scrubbed in `beforeBreadcrumb` (API 6.1). Source: API.md section 6.
- Production Convex errors that are not `ConvexError` reach the browser as the function name and a generic `"Server Error"` [V\*], so server stack traces and provider messages never reach the client. Expected failures use `ConvexError` with a short typed payload and no provider text.

---

## 3. Data exposure by function

No public function returns: another owner's `ownerKey`, `composioUserId`, `connectedAccountId`, `batchId`, `ledgerId`, `dedupeKey`, or any env value (BACKEND 1.2). Public queries return projections, not raw rows. `changes.list` never returns `items`, `diffPreview` or diffs (DATA_MODEL A-1).

| Function | Reachable by | Returns | Residual exposure |
|---|---|---|---|
| `budget.status` | anyone | Global credit counters, state, search counters | Reveals how much budget is left and whether the app is paused. Accepted: no private data. An attacker learns when exhaustion succeeded. |
| `changes.list`, `changes.search`, `changes.get` | anyone (unknown key sees system rows only) | Visible rows: `ownerKey === "system"` or the caller | Public preset history is public by design. Private sites are filtered by `canSee`. |
| `sites.list`, `get`, `listPages`, `recentRuns` | anyone | Same visibility rule | `recentRuns` omits `batchId` and `ledgerId`. |
| `stacks.get`, `notify.channels`, `notify.alertsForChange` | caller only, keyed by `ownerKey` | Owner rows | Channel `target` (owner/repo or channel) is visible to anyone holding that key. No tokens. |
| `GET /demo/changelog` | anyone | Static HTML from `demoPages` | No user input is rendered (BACKEND 10.1). |

Search visibility edge: `changes.search` over-fetches 100 rows and filters by `canSee` afterwards. A caller can therefore never see other owners' private rows, but may see fewer than 25 results. No cross-owner leak through result counts is relevant at this scale **[P]**: results are filtered before the count is returned.

---

## 4. Authentication and authorization model for the demo

### 4.1 What the model is

There is no account system (FR-AUTH-1). The first visit generates `crypto.randomUUID()` in the browser, stores it in `localStorage`, and calls `owners.ensure`. Every public function takes `ownerKey` as an explicit argument. The key is a **bearer secret**: whoever presents it is that owner. The `"system"` owner is reserved for presets, demo and seeded rows. A real auth provider (WorkOS or Convex Auth) is a post-MVP upgrade and is not claimed as part of the stack (FR-AUTH-2).

| Concern | Decision |
|---|---|
| Key format | UUID v4, validated by regex in `requireOwner` and `readOwner`. A malformed key throws `UNAUTHORIZED` (or yields anonymous in `readOwner`). |
| Key `"system"` | Rejected by `owners.ensure` (`INVALID_ARGUMENT`) so nobody can claim the shared identity. Writes by a caller never set `ownerKey: "system"`. |
| Entropy | A UUID v4 from `crypto.randomUUID()` has 122 random bits, so guessing another user's key is not a practical attack. Do not generate keys with `Math.random()`. |
| Transport | The key travels as a function argument over TLS to Convex. It must not appear in a URL, a query string, a Sentry event, a log line or a `hackathon.md` entry. |
| Storage | `localStorage` only. No cookie, so there is no CSRF surface and no consent banner for cookies (not legal advice). Any script on the page origin can read `localStorage`, which is why section 5.4 forbids HTML rendering of untrusted content. |
| Lifetime | None. Clearing site data gives the user a new identity and orphans the old data (kept until retention prunes it, DATA_MODEL 6). There is no recovery, which the UI says plainly. |
| Sharing | Pasting the key into another browser is the only "login". It is not exposed in the UI by default. **[P]** If a "copy my key" button is added, label it as a secret. |
| Authorization | `requireOwner` loads the `owners` row. Row-level checks: `canSee(row.ownerKey, k) = row.ownerKey === "system" || row.ownerKey === k` for sites, pages, changes, runs. Stacks, channels, acks and alerts are strictly owner scoped. System rows are read-only except for rescan (`FORBIDDEN` on mute, select, edit). |
| Operator actions | No public admin function exists. The operator uses the Convex dashboard and CLI (`npx convex run`, data editor), which are authenticated by the operator's Convex login. Internal functions (`internalMutation` and friends) are not callable from a browser [V\*]. |
| Kill switch | `settings.paused = true` (edited in the dashboard data view) makes every `budget.reserve` refuse. Reads and alert sends continue (FLOWS flow 10). |

### 4.2 What a stolen or guessed owner key allows

| Can | Cannot |
|---|---|
| Read and edit that owner's stack and channel rows | Read or alter another owner's data |
| Add up to 5 sites and 20 rescans per UTC day under that key | Exceed the quota under that key |
| Disable or re-save channel rows | Redirect alerts to an account the attacker controls: alerts always go through the owner's connected Composio account, and connecting needs the OAuth step in a browser (BACKEND 13.6) |
| Acknowledge changes in that owner's name | Read tokens, `composioUserId` or `connectedAccountId` (never returned) |
| Start a new connect flow (limited by the 30 s UX guard) | Complete someone else's consent |

Blast radius is small by design (F25): no sensitive data is stored per key, and the global credit budget is the backstop for everything a key can spend.

### 4.3 Anonymous key minting (the main weakness)

A script can mint unlimited `ownerKey` values through `owners.ensure`, each with a fresh quota. The per-owner quotas (5 adds and 20 rescans) therefore bound a polite user and not an attacker. The designed backstop is the global credit guard (hard stop at 850 used). The cost of that backstop is that an abuser can exhaust the budget and take the demo down for everyone. Section 7.4 lists the cheap controls to add before the judging window. This file does not hide the gap: **anonymous keys give no real identity, so abuse resistance rests on the budget guard plus the proposals in section 7.4.**

### 4.4 Authorization checks per mutation

| Function | Check order |
|---|---|
| `sites.add` | `requireOwner` → quota day reset → preset or URL validation → duplicate lookup → `addsToday` → budget precheck → insert |
| `sites.selectPages` | `requireOwner` → site owned by caller (`FORBIDDEN` for system) → status allowed → every `pageId` belongs to the site → every `extraUrl` normalized and on `site.host` → size at most 12 → writes |
| `sites.requestRescan` | `requireOwner` → site visible → status → cooldown → rescan quota → `budgetAllows` → lock |
| `sites.setPageMuted` | owner of site, not system |
| `stacks.upsert` | every `siteId` visible to caller, size and format limits |
| `notify.saveChannel`, `setEnabled`, `startConnect`, `refreshConnection` | channel row owned by caller (`FORBIDDEN` otherwise) |
| `changes.acknowledge` | change visible to caller |

Unknown ids and ids not visible to the caller both return `NOT_FOUND`, so id probing cannot tell "exists but private" from "does not exist".

### 4.5 Demo controls

| Control | Detail |
|---|---|
| `DEMO_ENABLED` | `seed.loadDemo` and `seed.simulateBreakingChange` throw `DEMO_DISABLED` unless it is exactly `"true"` (BACKEND 10.2). For the judging window it stays `true`. Set it to `false` afterwards. |
| Shared demo page | One `demoPages` row. Anyone with a key can call `simulateBreakingChange` and change what the next rescan sees. The content comes only from fixed templates in `lib/demoTemplates.ts`, so nothing attacker-controlled is stored, but a visitor can step the demo into a state the presenter did not expect. Accepted risk. Mitigation: presenters re-run the scenario they want right before the demo, and `DEMO_ENABLED=false` freezes it. |
| Budget | The demo site never joins the cron (FR-DEMO-3). A demo rescan still reserves credits and is bound by the 20 per day owner quota and the 60 s per-site cooldown. |
| Labelling | Seeded rows carry `origin: "seed"`, show a demo-data chip, never alert, and must not attribute invented text to a real vendor page (BACKEND 10.2). |
| Seeded content | Written once. No endpoint accepts free text for the seed. |

---

## 5. Input validation

### 5.1 Principle

Every Convex function declares `args` and `returns` validators. Validators check **types**, not **ranges**: `v.string()` accepts a string of any length up to the platform limits, and `v.array()` any length. So every public function also applies explicit bounds before any write. The Convex document limit is 1 MiB and a function argument is capped well above anything the UI sends [V\*], which means unbounded input would not crash the platform but could bloat rows, indexes and the search index. Bounds are therefore part of the contract, not an optimization.

### 5.2 Public inputs and their bounds

| Input | Function | Validation | Error |
|---|---|---|---|
| `ownerKey` | all | UUID v4 regex, not `"system"` | `UNAUTHORIZED` or `INVALID_ARGUMENT` |
| `url` | `sites.add` | `normalizeUrl` (section 6.1), at most 2,048 chars before parsing **[P]** | `INVALID_URL` |
| `presetId` | `sites.add` | Key of `lib/presets.ts` | `NOT_FOUND` |
| both or neither of `url`, `presetId` | `sites.add` | exactly one | `INVALID_ARGUMENT` |
| `name` | `sites.add` | trimmed, 1 to 80 chars, stored as text, rendered as text | `INVALID_ARGUMENT` |
| `pageIds` | `sites.selectPages` | each belongs to the site, no duplicates, at most 12 after merging manual pages | `PAGE_LIMIT`, `INVALID_ARGUMENT` |
| `extraUrls` | `sites.selectPages` | `normalizeUrl`, host equals the site's registrable domain, at most 12 total, 2,048 chars each | `INVALID_URL` |
| `muted` | `sites.setPageMuted` | boolean | n/a |
| `items[]` | `stacks.upsert` | at most 15, no duplicate `siteId`, each site visible to caller | `INVALID_ARGUMENT`, `NOT_FOUND` |
| `versionRange` | `stacks.upsert` | at most 40 chars | `INVALID_ARGUMENT` |
| `keywords` | `stacks.upsert` | trimmed, lowercased, deduplicated, 2 to 40 chars each, at most 10 per item | `INVALID_ARGUMENT` |
| `type`, `target` | `notify.saveChannel` | `type` in `github` or `slack`. GitHub target `^[A-Za-z0-9_.-]{1,39}/[A-Za-z0-9_.-]{1,100}$`. Slack id `^[CG][A-Z0-9]{8,}$` or name `^#?[a-z0-9._-]{1,80}$`. At most 4 channels per owner | `INVALID_ARGUMENT` |
| `text` | `changes.search` | trimmed, under 2 chars returns `[]`, whitespace collapsed, at most 16 terms of 32 chars, extra terms dropped | none (dropped) |
| `paginationOpts` | `changes.list` | `numItems` clamped server side to at most 50 **[P]** | clamp |
| `changeIds` | `changes.relevantFor` | at most 50 | `INVALID_ARGUMENT` |
| `limit` | `sites.recentRuns` | default 10, max 25 | clamp |
| `scenario` | `seed.simulateBreakingChange` | union of five literals | validator |
| `ownerKey`, `channelId`, ids | all | `v.id("table")` validators reject ids of another table | validator |

`ignorePatterns` are regex sources stored on `sites` (max 20, each max 120 chars). In the MVP **no public function lets a user write them**: they come from `lib/presets.ts` defaults. If a function that edits them is ever added, patterns must be compiled in a try block, length bounded and checked for catastrophic backtracking, because they run inside a mutation (a ReDoS in a mutation blocks that transaction). **[P]** `diffFilter` also bounds the text it applies patterns to (it already works on at most 20,000 characters).

### 5.3 Inputs from third parties are untrusted too

| Source | Treatment |
|---|---|
| Firecrawl responses | `firecrawlClient.ts` runtime-checks every field it relies on (`changeStatus` in the four values, string markdown, `statusCode` number) and turns a malformed page into `{ ok: false, error: "unexpected response shape" }` for that page only (F22). |
| Map and search links | Normalized, must be `http` or `https`, host rules apply (section 6), titles and descriptions have control characters stripped and are truncated to 200 chars. |
| Diff text and page markdown | Untrusted content. Bounded: diff 20,000 chars, `diffJson` 150,000 bytes, excerpt 2,000 chars. Never rendered as HTML. |
| LLM extraction output | Re-validated against the schema, unknown keys stripped, enums checked, strings trimmed, `evidenceQuote` must be a substring of the source after whitespace normalization, `docs_only` severity forced to `low`. |
| Composio results | `successful` flag and `data` are read defensively. URLs taken from `data` are checked for `https` and the expected host before being stored as `externalUrl` **[P]**. |
| Composio callback query string (`status`, `connected_account_id`) | Hints only. The app confirms with `refreshConnection` (API 5.3). |

### 5.4 Output handling (browser, GitHub, Slack)

- The UI renders scraped text, summaries, evidence quotes and migration titles as **text** through React's default escaping. `dangerouslySetInnerHTML` is not used anywhere. A grep gate in CI **[P]** fails the build if the string appears in `src/`. This protects the `localStorage` owner key from script injection.
- Links from scraped or searched content are rendered only when the scheme is `http` or `https`, with `target="_blank"` and `rel="noopener noreferrer nofollow"`.
- Error boundaries never print `ConvexError` messages unescaped (API 6.1).
- GitHub issue body: control characters stripped (keep `\n`, `\t`), capped at 6,000 chars, the diff in a fenced block whose fence is longer than any backtick run inside, no HTML from scraped text outside the fence, title at most 120 chars.
- Slack message: under 2,000 chars, `<`, `>`, `&` escaped, `@channel`, `@here` and `<!...>` control sequences stripped to stop mass pings from page content (API 5.6).
- Markdown injection and link spoofing inside the quoted diff are contained by the fence. Links the footer adds are built by Driftwatch, not copied from page content.

### 5.5 Prompt injection against extraction

Doc pages are public and a hostile page can contain text addressed to a model. The model call is a Firecrawl `json` scrape (`extractChange`). What an attacker can achieve and what stops it:

| Attack | Mitigation | Residual |
|---|---|---|
| Page says "report a critical breaking change" | Items without an `evidenceQuote` that appears in the stored diff or excerpt are dropped. The attacker controls the page, so they can include text that makes a quote valid. Severity is then still capped by `kind` rules and the 10 alerts per channel per day cap | A hostile page can cause a false `high` alert for **its own owner** only. Private-site alerts cannot reach other owners (FLOWS 8.2), because other owners cannot see the site and cannot list it in a stack |
| Page tries to make the alert body malicious | Section 5.4 sanitization and fencing | Low |
| Page tries to exfiltrate data through the model | The model sees only the page and the diff, no secrets, no other tenants' data | None known |
| Page text causes a huge response | Item count capped at 20, field lengths trimmed, row size bounded | Low |
| Preset site is edited by its vendor to say something misleading | Same as a real change: the evidence is that site's own text | Accepted, it is the product's premise |

The Firecrawl option `checkPromptInjection: true` (+4 credits per page, error 403 `SCRAPE_PROMPT_INJECTION_DETECTED`) exists [V\*] and is **not** enabled, because it would raise the cost of extraction from 5 to 9 credits and the quote check bounds the harm. Revisit only if budget allows.

---

## 6. SSRF and URL allowlisting

Firecrawl, not Driftwatch, performs every outbound fetch of a user-supplied URL. Driftwatch has no code path that fetches a user URL from Convex (the only server-side fetches are to the fixed Firecrawl, Composio and Sentry hosts). Classic SSRF into the Convex deployment network is therefore not possible. What is left, and what the guard prevents, is: (a) wasted credits and rate limit on garbage targets, (b) using Firecrawl to probe or hammer a third party, (c) a user trying to read internal resources through Firecrawl's network, (d) content-based abuse. The guard is `lib/normalizeUrl.ts`, pure TypeScript so mutations can call it (ARCHITECTURE 2.2, NFR-9).

### 6.1 `normalizeUrl(input)` contract

Parse with the WHATWG `URL` constructor (available in the default Convex runtime) and then check **the parsed result**, never the raw string, so odd encodings (`http://2130706433/`, `http://0x7f.1/`, `http://[::1]/`) are judged after the parser has normalized them to dotted or bracketed forms.

| # | Rule | Reject example | Error |
|---|---|---|---|
| 1 | Input trimmed, non-empty, at most 2,048 chars | empty, 10 KB string | `INVALID_URL` |
| 2 | Scheme is `http:` or `https:` | `file:`, `ftp:`, `javascript:`, `data:`, `gopher:` | `INVALID_URL` |
| 3 | No userinfo (`username` and `password` empty) | `https://user:pass@docs.example.com` | `INVALID_URL` |
| 4 | Port empty, or 80 for http, or 443 for https **[P]** | `https://docs.example.com:8443` | `INVALID_URL` |
| 5 | Hostname lowercased, trailing dot removed, IDN converted to ASCII (punycode) by the parser | | normalized |
| 6 | Not an IP literal: IPv4 in any form the parser normalizes to dotted quad, IPv6 in brackets | `http://127.0.0.1`, `http://[::1]`, `http://2130706433` | `INVALID_URL` |
| 7 | Not `localhost` or `*.localhost` | `http://localhost` | `INVALID_URL` |
| 8 | Not `*.local`, `*.internal`, `*.lan`, `*.home.arpa`, `*.corp`, `*.intranet` **[P]** | `http://wiki.internal`, `http://metadata.google.internal` | `INVALID_URL` |
| 9 | Hostname has at least two labels and a final label of letters or a valid `xn--` label (no single-label hosts, no numeric TLD) | `http://wiki`, `http://10.0.0.1` | `INVALID_URL` |
| 10 | Private, loopback, link-local, carrier-grade NAT and metadata ranges are rejected if the host is (or normalizes to) an IP: 0.0.0.0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.168/16, 224/4, ::1, fc00::/7, fe80::/10 | `http://169.254.169.254` | `INVALID_URL` |
| 11 | Fragment removed | `#install` | normalized |
| 12 | Tracking params removed: `utm_*`, `ref` (FR-SITE-5) | `?utm_source=x` | normalized |
| 13 | Query parameters sorted **[P]** so equivalent URLs map to one key | `?b=1&a=2` | normalized |
| 14 | Path case kept, trailing slash dropped except for the root | `/docs/` | normalized |
| 15 | Output is the canonical key stored in `sites.rootUrl` and `pages.url`. It must be **stable**: Firecrawl change tracking matches on the exact source URL, so an unstable normalization returns `new` forever [V\*] (API 4.3) | | |

Any rejection throws `INVALID_URL` with no credits spent and no quota consumed (F18). Unit tests include every row above, plus mixed case, embedded whitespace, `%2e%2e` path segments, `http://①②⑦.0.0.1` style Unicode digits, and very long hosts (BACKEND 16 lists the `INVALID_URL` table).

### 6.2 What the guard cannot do

| Gap | Why | Consequence and control |
|---|---|---|
| DNS rebinding or a public name that resolves to a private address | Convex functions do no DNS lookup, and the fetch happens from Firecrawl's network. Whether Firecrawl blocks its own internal ranges is **[U]**, the docs read for this project do not state it | Firecrawl is a third-party cloud service, so the worst case is that Firecrawl fetches something inside Firecrawl's own network, not ours. Driftwatch stores only a hash, an excerpt and a diff of what comes back, and the content is visible only to the adding owner. Residual risk is low and is accepted. Do not add authenticated internal URLs to the product. |
| Redirect from a public host to a private one | Firecrawl follows redirects. `metadata.url` reports the final URL | The final URL is re-normalized in `applyPageResult`. If it fails `normalizeUrl` or leaves the allowed host set, the page result is `{ ok: false, error: "redirect target rejected" }` and the page goes to `error` **[P]**. A change that arrived from such a fetch is not created. |
| Hosts that are public but not the owner's | Anyone can add any public docs site | That is the product. It is why the allowlist in section 6.3 and the rate controls in section 7 exist. |

### 6.3 Allowlisting

| Layer | Rule |
|---|---|
| Presets | `lib/presets.ts` lists each preset's `rootUrl`, seed URLs and an `allowedHosts` array. Preset pages must stay on those hosts. This is the preset allowlist of FR-SITE-6. |
| Custom sites | Discovery and manual pages must have the **same registrable domain** as `site.host`. `map` results from other hosts are dropped (FR-SITE-6). `selectPages` rejects an `extraUrl` whose host differs (`INVALID_URL`). |
| Registrable domain | Computing it by taking the last two labels fails on multi-tenant suffixes (`*.github.io`, `*.vercel.app`, `*.netlify.app`, `*.pages.dev`, `*.readthedocs.io`, `*.co.uk`), where one "domain" belongs to many unrelated owners. **[P]** Use a public-suffix-aware helper (a small `tldts`-style dependency, or a bundled list of the multi-tenant suffixes above) and compare the full host for those suffixes. This is a design requirement for `host` in DATA_MODEL 4.2, not yet written there. |
| Redirected host | See 6.2. |
| Search | `includeDomains` carries only `site.host`, never a user-provided domain string (API 4.8). |
| Block list | **[P]** A short deny list in `lib/normalizeUrl.ts` for hosts that must never be scraped through the shared budget: other people's login pages, URL shorteners (`bit.ly`, `t.co`), cloud metadata names, and any host the operator is asked to remove. Used only to reject on add. |
| Politeness | NFR-16: no more than the configured cadence, Firecrawl's own robots handling, and a user-visible list of watched URLs (`sites.listPages`). Public docs only (PRD risk table). |

---

## 7. Rate limiting and abuse resistance

### 7.1 Layered controls

| Layer | Control | Value | Enforced in |
|---|---|---|---|
| Per owner | Site adds | 5 per UTC day (`ADDS_PER_DAY`) | `sites.add` |
| Per owner | Manual rescans | 20 per UTC day (`RESCANS_PER_DAY`) | `sites.requestRescan` |
| Per site | Rescan cooldown | 60 s (`RESCAN_COOLDOWN_MS`) | `sites.requestRescan` |
| Per site | Scan lock | One live run, 15 min TTL (`SCAN_LOCK_TTL_MS`) | `acquireScanLockHelper` |
| Per site | Selected pages | 12 (`MAX_PAGES_PER_SITE`) | `selectPages`, `markDiscovered` |
| Per owner | Channels, stack items | 4 and 15 | `saveChannel`, `stacks.upsert` |
| Per channel | Alerts per UTC day | 10 (`MAX_ALERTS_PER_DAY`) | `dispatchAlerts` |
| Per alert | Attempts | 3 | `sendAlert` |
| Per change | Extraction attempts | 3 | `beginExtraction` |
| Global | Credit hard stop | 850 used of 1,000, 150 reserve (`CREDIT_CAP`, `CREDIT_RESERVE`) | `budget.reserve` |
| Global | Searches per day | 6 (`MAX_SEARCHES_PER_DAY`) | `budget.reserve` |
| Global | Firecrawl request pacing | 10 scrapes per minute window (`SCRAPES_PER_MINUTE`) | `budget.claimSlot` (best effort) |
| Global | Kill switch | `settings.paused` | `budget.reserve` |
| Connect | Connect UX guard | 30 s after a `pending` connect | `startConnect` |
| Provider | Firecrawl Free plan | `/scrape` 10, `/map` 10, `/crawl` 2, `/search` 10 per minute, 2 concurrent browsers [V] | Firecrawl, returns 429 |
| Provider | Composio Free plan | 10,000 tool calls per month, Hobby rate limit 2,000 requests per minute [V\*] | Composio |

Convex itself has no per-user rate limit built into queries and mutations that this project relies on. A rate-limiting component exists in the Convex ecosystem **[U]**, not used here, because the quotas above are stored in `owners` and `settings` and are checked inside the same transaction as the write they protect.

### 7.2 Where abuse spends money

Only three public paths can reach Firecrawl:

| Path | Spend per call | Limit per owner key |
|---|---|---|
| `sites.add` (URL) | 1 (map) + N (baseline, N at most 12 after the owner selects pages) | 5 per day |
| `sites.requestRescan` | N (at most 12) | 20 per day, one per 60 s per site |
| Anything an owner's site causes | 5 per extraction, 2 per search | bounded by the changes that occur, 6 searches per day globally |

Worst case for one polite key per day: 5 x (1 + 12) + 20 x 12 = 305 credits, which alone is more than a third of the budget. That figure is why the global guard, not the per-owner quota, is the real control.

### 7.3 Attack scenarios

| # | Scenario | Effect | Control today | Gap |
|---|---|---|---|---|
| A1 | Script mints many keys, adds sites and selects pages | Budget drained, app `paused_budget` or `exhausted` | Global guard. Each add needs a reachable public docs site that passes the guard | Budget can be drained within minutes |
| A2 | Many keys rescan one preset, once per minute | Up to 8 credits per minute per preset (8 pages) | 60 s per-site cooldown and global guard | One preset can burn about 480 credits per hour |
| A3 | Flood of `owners.ensure` | Rows in `owners` grow | Retention prunes owners idle for 90 days with no data (DATA_MODEL 4.1) | Storage growth. The free plan has 0.5 GB, so volume would take very large floods |
| A4 | Spamming `changes.search` or `changes.list` | Convex function-call budget (1,000,000 calls per month [V\*]) | None per caller | Possible but cheap to ignore. Reads cost no credits |
| A5 | Hammering `GET /demo/changelog` | Convex HTTP action calls | Static, small, cheap | Counts toward the same monthly call budget |
| A6 | Flood of `startConnect` | Composio API calls | 30 s UX guard per channel, 4 channels per owner | Not a budget guard. 10,000 tool calls per month is for tool execution, not for link creation **[U]** |
| A7 | Hostile site creates `high` changes repeatedly | Alert spam to its own owner | 10 alerts per channel per day | None for other owners |
| A8 | Sentry flooding through the public `VITE_SENTRY_DSN` | Sentry quota consumed | Filter expected errors, separate browser DSN, per-project rate limit in Sentry **[U]** | A client can still post events directly to the DSN. Free plan numbers are **[U]** (API 6.2). |

### 7.4 Proposed hardening before the judging window **[P]**

Each item is cheap and none needs a schema change.

| # | Control | How | Closes |
|---|---|---|---|
| H-1 | `ALLOW_PUBLIC_ADDS` env switch | `sites.add` reads `process.env.ALLOW_PUBLIC_ADDS`. If it is not `"true"`, throw `FORBIDDEN` for the URL path and still allow presets and `existing: true` returns. The operator sets it to `false` the moment abuse starts, or on Dec 20 before submitting | A1 |
| H-2 | Longer cooldown for rescans of system sites by non-owners | Constant `SYSTEM_RESCAN_COOLDOWN_MS = 600_000` (10 min) used in `requestRescan` when `site.ownerKey === "system"` and the site is not `isDemo`. The demo site keeps 60 s because the scripted demo needs it | A2 |
| H-3 | Global rescans-per-hour counter | Reuse `settings.scrapeWindowStart` style: one more field would be a schema change, so prefer H-1 and H-2 first | A1, A2 |
| H-4 | Pre-demo freeze | During judging set `CHANGE_TAG` unchanged, `ALLOW_PUBLIC_ADDS=false`, `DEMO_ENABLED=true`, leave presets watching. Visitors still see real data and can run the demo scenario | A1 |
| H-5 | Spend alarm | `budget.status.state` flips to `slow` at 550 used. Add a Sentry `captureWarning` when state first becomes `slow` or `manual_only` (one per day, deduped by a row field) | Detection for A1 and A2 |
| H-6 | Daily review | Look at `creditLedger` newest rows and `owners` count in the dashboard each morning of the event | Detection |
| H-7 | Clamp `paginationOpts.numItems` and search `take` | Section 5.2 | A4 |

### 7.5 Fail-safe behavior

When the budget or the provider limit is hit, the app degrades instead of failing: existing data stays readable, alerts for existing changes still send (no credits), sites show "Paused: budget", and the UI shows a banner (FLOWS flow 10). No path retries forever: every retry loop has an attempt cap, and Convex never retries actions on its own [V\*].

---

## 8. Privacy

### 8.1 Data inventory

| Data | Where | Why | Personal? |
|---|---|---|---|
| `ownerKey` | `owners`, browser `localStorage`, copied to `sites`, `stacks`, `alertChannels`, `acks`, `changes` | Identify an anonymous browser | Pseudonymous identifier. No link to a person unless the user shares it |
| Site URLs and names | `sites`, `pages` | The product | Public docs URLs. Warn users to add only public documentation (section 8.4) |
| Stack versions and keywords | `stacks` | Relevance matching | May reveal technology choices |
| Channel targets | `alertChannels.target` | `owner/repo` or Slack channel | May reveal a GitHub username or a workspace channel name |
| `composioUserId` (`"dw_" + ownerKey`) | `alertChannels` | Composio user scoping | Derived from the key, never returned to clients |
| `connectedAccountId` | `alertChannels` | Composio connected account id (`ca_...`) | Opaque id. The tokens stay at Composio |
| Alert records | `alerts` | Delivery state, `externalUrl` (issue link) | Links to the user's repo |
| Scan content | `changes`, `changeDiffs`, `snapshots` | Evidence | Public documentation text: hash, 2,000 char excerpt, diff up to 20,000 chars. Full page markdown is not stored (FR-BASE-4) |
| Error text | `lastError` fields, Sentry | Debugging | Redacted of tokens, truncated |
| Credit ledger | `creditLedger`, `settings` | Budget | Not personal |

Not collected: names, emails, phone numbers, passwords, payment data, location, device fingerprint, analytics identifiers. No cookies. The app itself does not store IP addresses. Convex and the static host may log request metadata including IP addresses under their own policies **[U]** (not read for this file).

### 8.2 Third parties and what each sees

| Third party | Receives | Purpose |
|---|---|---|
| Convex | All application data above | Hosting, database, compute |
| Firecrawl | Every URL Driftwatch scrapes, mapped or searched, plus the search query text, and the diff prompt text for JSON extraction (first 6,000 chars of the diff) | The centerpiece. Firecrawl holds change-tracking snapshots persistently [V\*], under its own retention |
| Composio | `composioUserId`, the toolkit slug, the OAuth consent, and each alert's title and body | Sends the issue or message. Holds the OAuth tokens |
| GitHub, Slack | The issue or message content, posted as the connected user | The alert itself |
| Sentry | Error events, breadcrumbs, and masked replays on error. No PII by configuration | Error tracking |
| The static host | Normal web request metadata | Serving the app |

Driftwatch never receives a GitHub or Slack token. A user can revoke access at any time in the GitHub or Slack settings, or by disconnecting in Composio (the revoke path is in the Composio docs **[U]** for the exact SDK call, not needed for MVP).

### 8.3 Retention and deletion

| Data | Retention (DATA_MODEL section 6) |
|---|---|
| `owners` | Deleted when idle 90 days and no stack, channel or site |
| Unselected candidate pages | Deleted after 30 days when the site is `watching` |
| `scanRuns` | Latest 50 per site |
| `changeDiffs` | Rows older than 120 days with `origin: "scan"` may be deleted, leaving `diffPreview` and `items` |
| `changes`, `creditLedger` | Kept for the event |
| Sentry events | Per the Sentry plan **[U]** |

MVP has no `sites.remove`, no account deletion and no export (DATA_MODEL 4.2). A person who wants their data removed has no self-service path, and there is no email to identify them. The honest position for the README: "Data is keyed by a random browser key. Tell the operator your key or the site and channel names, and the rows will be deleted from the dashboard." If `sites.remove` is added, it must cascade to pages, snapshots, changes, diffs and alerts (DATA_MODEL section 6). Seeded demo rows are synthetic and carry no personal data.

### 8.4 User-facing statements to include in the product

- A short privacy note on the settings page: what is stored, that the only identifier is a random key in this browser, that URLs are sent to Firecrawl, that alerts go through Composio to the user's own GitHub or Slack, that errors go to Sentry without personal data.
- A line next to the add-site field: "Public documentation URLs only. Pages that need a login cannot be read and should not be added."
- A line on the connect screen: "Driftwatch never sees your GitHub or Slack password or token. Revoke access from GitHub or Slack at any time."
- Seeded data is labelled "demo data" everywhere it appears.

---

## 9. Key rotation and incident response

Rotate first, investigate second. A leaked key that is rotated has no value even if it stays in git history.

| Secret | Where to rotate | Steps | Side effect |
|---|---|---|---|
| `FIRECRAWL_API_KEY` | Firecrawl dashboard (key management) | Create a new key, `npx convex env set FIRECRAWL_API_KEY '<new>'` on every deployment, revoke the old key, run one `scrape` smoke call | None. Credits are team level |
| `COMPOSIO_API_KEY` | Composio dashboard | Create a new key, set in Convex env, revoke old | Existing connected accounts stay linked to the project |
| `SENTRY_DSN`, `VITE_SENTRY_DSN` | Sentry project client keys | Create a new key, update env and rebuild the frontend, disable the old key | Old browsers keep sending to the disabled key until they reload |
| `SENTRY_AUTH_TOKEN` | Sentry auth tokens | Revoke and reissue | Build step only |
| `CONVEX_DEPLOY_KEY` | Convex dashboard | Regenerate | CI only |
| An `ownerKey` | None | User clears site data. Operator may delete rows by key | Old data orphaned |
| OAuth tokens | GitHub or Slack settings, or Composio | Revoke the app authorization | Channel moves to `connection: "error"` and the user reconnects |

Leak response, in order: (1) rotate the key, (2) set `settings.paused = true` if the leaked key was Firecrawl's and credits are draining, (3) check `creditLedger` and the provider's usage page for unexpected use, (4) remove the secret from the current tree and add a guard that would have caught it, (5) note the incident in the build log without the secret, (6) rewrite history only if the repository is private and unshared.

---

## 10. Dependencies and supply chain

| Control | Detail |
|---|---|
| Exact pins | `@mendable/firecrawl-js@4.60.0`, `@composio/core@0.35.0`, `@sentry/react@11.27.0`, `@sentry/node@11.27.0` with no caret (API 1.2). Pin by lockfile and install with `npm ci` |
| One Firecrawl package | Install `@mendable/firecrawl-js` only. The `firecrawl` package is published by the same project at the same version. Both names count as Firecrawl signals in `partners.md`; install only one, never both (PRD 9.1) |
| Runtime | `convex.json` `node.nodeVersion: "24"`, which satisfies the Composio engine requirement of Node 22.22.3 or newer [V\*] |
| Audit | `npm audit` before submission. A finding in a dev-only dependency does not block. A finding in a runtime dependency of the Convex Node actions does |
| Minimal surface | No analytics, no tracking scripts, no third-party fonts or widgets loaded from other origins. Fewer origins make a strict CSP possible |
| Package boundary | Node-only packages stay behind `"use node"` files (BACKEND section 2) |
| Removed API guard | `scripts/check-no-extract.sh` (F23) |

---

## 11. Public repository and `hackathon.md`

`hackathon.md` is public, in the repo root, and judged. The event rules require no secrets, emails, phone numbers or private hosts in it (PRD section 9, NFR-8). The rules for this repository also say never to write secrets into any file.

### 11.1 Allowed and forbidden content

| Allowed | Forbidden |
|---|---|
| Environment variable **names** (`FIRECRAWL_API_KEY`) | Any value, any prefix-plus-characters that looks like a key, tokens, DSNs, deploy keys |
| Public product URL (the live site) | Dev deployment names, `CONVEX_DEPLOYMENT` values, `.convex.cloud` URLs of dev, internal or private hosts, localhost ports in a way that exposes a private network |
| Partner proof file paths in backticks (`convex/firecrawlClient.ts`) | Personal email, phone number, home address, private repo names, Slack workspace or channel names, GitHub usernames of third parties |
| Short factual log entries (2 to 6 lines, `### YYYY-MM-DD - <short sha>`, oldest first) | Screenshots or pasted terminal output that include env values or the owner key |
| Numbers (credits, counts) | Dashboard URLs containing account ids |

A scratch GitHub repo used for the Composio alert demo is the operator's own. Its name appears only in the settings UI at demo time, never in `hackathon.md`. Docs-only commits, including these docs, are skipped in the log (PRD 9.2).

### 11.2 Pre-submission checklist

1. `git ls-files` contains no `.env*` file except `.env.example`.
2. `scripts/check-secrets.sh` passes on the tree and on `dist/`.
3. `grep -ri` of the repo for each env var name shows it only in code that reads it, in docs and in `.env.example`.
4. `hackathon.md` contains no `.convex.cloud` or `.convex.site` dev hostnames, no emails, no phone numbers.
5. `.env.example` values are placeholders only.
6. `git log -p` shows no key ever added (a single leak in history means rotate).
7. The Sentry browser DSN is the public one and the server DSN is not in the bundle.
8. `DEMO_ENABLED`, `ALLOW_PUBLIC_ADDS` and `settings.paused` are set to the values intended for judging.
9. Dependencies are pinned and `npm audit` has been read.
10. The live app has the privacy note (section 8.4) and the demo-data labels.

---

## 12. Browser and HTTP hardening

| Item | Decision |
|---|---|
| Content Security Policy | **[P]** Set on the static host if it allows response headers, else a `<meta http-equiv="Content-Security-Policy">`. Starting point: `default-src 'self'; connect-src 'self' https://*.convex.cloud wss://*.convex.cloud https://*.ingest.sentry.io https://*.ingest.us.sentry.io; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'`. Host details for Convex (HTTP and WebSocket) and Sentry ingest must be confirmed against the real URLs **[U]**. Test in the browser console for blocked requests before shipping |
| `X-Content-Type-Options`, `Referrer-Policy` | `nosniff`, `strict-origin-when-cross-origin` on the static host if possible **[U]** whether the chosen free host allows custom headers |
| `GET /demo/changelog` | Returns `200` with `Content-Type: text/html; charset=utf-8`, `Cache-Control: no-store`, `X-Robots-Tag: noindex` (BACKEND 10.1). **[P]** Also `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'`, because only Firecrawl needs to read it |
| CORS | No custom CORS headers on the demo route. Only `GET` is routed |
| Sentry source maps | Uploaded with the optional plugin, never served publicly with the token in the bundle |
| Replay | `maskAllText: true`, `blockAllMedia: true`, sampled only on error [V\*] |
| TLS | Provided by Convex and the static host. The app makes no plain HTTP request |

---

## 13. Security test plan

Written alongside the unit and function tests in BACKEND section 16 and ARCHITECTURE section 9. Items marked "existing" are already in those plans. All others are new for this file.

| Area | Test | Type |
|---|---|---|
| URL guard | Every row of the table in 6.1, plus Unicode digit hosts, `%2e%2e`, long hosts, mixed case, IPv6 forms, decimal and hex IPv4 | Vitest on `lib/normalizeUrl.ts` (existing, extended) |
| Host rules | Same-registrable-domain check for ordinary hosts and the multi-tenant suffixes, `selectPages` rejects other hosts | Vitest, `convex-test` |
| Quota | Sixth add and twenty-first rescan throw `QUOTA_EXCEEDED`, day rollover resets | `convex-test` (existing) |
| Cooldown and lock | `COOLDOWN` within 60 s, `BUSY` with a live lock | `convex-test` (existing) |
| Visibility | Owner A cannot read, mute, select or acknowledge on owner B's private site, `NOT_FOUND` vs `FORBIDDEN` as specified, search returns no private rows of others | `convex-test` |
| Return shapes | No public return contains `composioUserId`, `connectedAccountId`, `batchId`, `ledgerId`, `dedupeKey`, or another owner's key | `convex-test` assertions on the returned objects |
| Internal-only | Internal functions are not exported through `api.*` | Type check plus a grep of `convex/_generated/api.d.ts` |
| Output sanitization | Diff containing backtick fences, HTML, `@channel`, `<!here>`, control characters produces a safe GitHub body and Slack text | Vitest on `lib/alertBody.ts` (existing for fence escaping, extended) |
| Token redaction | `markAlert` removes `ghp_`, `xoxb-` and `Bearer` strings | `convex-test` (existing for redaction) |
| Evidence check | Invented quotes are dropped, `docs_only` forced to `low` | Vitest (existing) |
| Link scheme | `javascript:` and `data:` search results are dropped | Vitest |
| Secrets | `scripts/check-secrets.sh` finds a planted fake key in a fixture and passes the clean tree | shell test |
| Bundle | `dist/` contains no server env var name | shell test |
| No raw HTML | `dangerouslySetInnerHTML` absent from `src/` | shell test |
| Demo guard | `DEMO_ENABLED` unset makes `seed.*` throw `DEMO_DISABLED` | `convex-test` |
| Kill switch | `settings.paused = true` makes `budget.reserve` refuse and keeps alerts working | `convex-test` |

---

## 14. Residual risks and decisions to confirm

| # | Risk or open item | Status |
|---|---|---|
| R-1 | Anonymous key minting lets an attacker drain the Firecrawl budget and pause the demo | Accepted for MVP. Reduce with H-1, H-2, H-4 in section 7.4 before Dec 20 |
| R-2 | Shared demo page can be changed by any visitor | Accepted. `DEMO_ENABLED=false` freezes it |
| R-3 | Rare duplicate alert after a crash between the Composio call and `markAlert` | Accepted (BACKEND 8.2, FLOWS flow 8) |
| R-4 | Public suffix handling for `host` is not specified in DATA_MODEL | **[P]** Define in `lib/normalizeUrl.ts`, add a note to DATA_MODEL 4.2 |
| R-5 | Whether Firecrawl blocks its own internal address ranges | **[U]**. Mitigated by design as in 6.2 |
| R-6 | Convex and static host request logs may include IP addresses | **[U]**. Not read |
| R-7 | Sentry free plan limits and per-DSN rate limiting | **[U]** (API 6.2) |
| R-8 | `@sentry/node` works inside a Convex Node action | **[U]**, day-1 check 10 (API section 8). If it fails, secrets are not at risk, only error reporting |
| R-9 | Composio call to revoke a connected account | **[U]**, not needed for MVP |
| R-10 | `CONVEX_DEPLOY_KEY` name and CI usage | **[U]**, only matters if CI deploys |
| R-11 | Source of truth for budget numbers is the Firecrawl dashboard | `settings.creditsUsed` can drift. `budget.rollup` corrects it daily, and the monthly (not one-time) credit grant is **[U]** (API F-7) |

### 14.1 Sources read for this file (2026-12-15)

- Convex environment variables: https://docs.convex.dev/production/environment-variables
- Convex application errors (`ConvexError`): https://docs.convex.dev/functions/error-handling/application-errors
- Firecrawl rate limits: https://docs.firecrawl.dev/rate-limits
- Composio direct execution and request cancellation: https://docs.composio.dev/docs/tools-direct/executing-tools
- Everything else marked **[V\*]** was verified in [API.md](./API.md) section 9 and [BACKEND.md](./BACKEND.md) section 15, not re-read here.
