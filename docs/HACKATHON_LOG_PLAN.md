# Driftwatch: Hackathon Log Plan

Status: design, 2026-12-15. This file plans `hackathon.md` at the repository root. It does not create that file: a partner can only be listed once its checked-in proof exists, so the file starts on the day the first proof lands (BUILD_PLAN 0.3).

Format source: `log-format.md` in the Build Break skill, https://raw.githubusercontent.com/waynesutton/buildbreak/main/skills/buildbreak/references/log-format.md, fetched 2026-12-15 **[V]**. Rules from `idea-research.md` (partner detection signals, accepted proof) and PRD 9 and SECURITY 11 are applied on top. `references/partners.md` itself was **not** fetched; partner ids and their order come from the research note's table **[U]** (see section 3).

Notation: **[V]** verified, **[U]** unverified, **[D]** design decision, **[P]** proposed amendment.

---

## 1. Header, field by field

Labels and order are fixed by `log-format.md`. Do not rename, reorder or add a field. Event is the literal `Build Break`.

| Label | Planned value | Rule applied | Fill when |
|---|---|---|---|
| `# Hackathon log` | heading | exact | Day 1 |
| **Project:** | `Driftwatch` | product name from manifest or app copy | Day 1 |
| **Event:** | `Build Break` | literal | Day 1 |
| **What it does:** | `Watches developer docs and changelogs with Firecrawl, flags breaking changes as diffs with severity, and files GitHub issues and Slack alerts.` | one factual sentence grounded in the app | Day 1, check it still describes the app on Day 4 |
| **Live app:** | `https://<site-name>.netlify.app` until the host exists: `not deployed` | one public URL, `not deployed` if absent | After DEPLOYMENT 6 and 4.2 |
| **Repo:** | `https://github.com/<owner>/driftwatch` or `private` until it is public | normalised public remote, `private`, or `none` | After you push (DEPLOYMENT 5, step 8). The repo must be public for the event |
| **Frontend:** | `Netlify` | one of `Codex Sites`, `Convex static hosting`, `Vercel`, `Netlify`, `Other`, `not deployed`; the active host is the one the project's own settings mark: `netlify.toml` (DEPLOYMENT 4.1). Only one host config is checked in | After the Netlify deploy. Before: `not deployed` |
| **Convex deployment:** | the **prod** `https://<prod-name>.convex.cloud` URL | public `*.convex.cloud`; `.convex.site` only if no `.cloud` visible; `not deployed` only if nothing shows a deployment. Never a **dev** hostname (SECURITY 11.1) | After DEPLOYMENT 6.1 |
| **Components:** | `none` | every component registered in `convex/convex.config.ts` by package name; `none` if none | Day 1. Driftwatch registers no component **[D]**. If one is added (for example a rate limiter), list it only when `app.use(` is in `convex/convex.config.ts` |
| **Partner stack:** | `convex, firecrawl, composio, sentry` | lowercase ids, comma separated, in `partners.md` order, only partners that have an evidence line; `none yet` when nothing is proven | Grow it as proof lands (section 4) |
| **Convex features:** | see 1.1 | short names backed by code, or `none yet` | Grow with the code |
| **Auth:** | `none` | The app has no sign-in, only an anonymous `ownerKey` in `localStorage` (ARCHITECTURE 2.1). `none` is a listed value | Day 1 |
| **AI models:** | `none` | model identifiers backed by evidence. We name no model: extraction is a Firecrawl `json` format call and we pass a schema, not a model id (FR-EXTRACT-1). No `convexGateway(` call | Day 1. Revisit only if code names a model |
| **Started:** | `2026-12-15T04:10:05Z` | first meaningful commit, UTC ISO 8601 | see note below |
| **Last updated:** | UTC ISO 8601 of the latest logged evidence | change only when a new entry is logged | Every entry |

Note on **Started** **[D]**: the first commit in this repo (`749d3a4`, 2026-12-15T04:10:05Z) is a docs commit. `log-format.md` says to skip docs-only commits as log *entries*, but it defines Started as the "first meaningful commit time" without saying whether docs count. I take the planning commits as part of Build Break (they are dated after Dec 14, the first day of the event), so there is **no** `### before Build Break` entry and Started is that first commit. If you prefer the first code commit, replace the value with the time of the scaffold commit (BUILD_PLAN 0.2). Get the value with:

```sh
git log --reverse --format=%cI | head -1      # offset form, convert to UTC (Z)
git log --reverse --date=iso-strict --format=%cd | head -1
```
Write it as `YYYY-MM-DDTHH:MM:SSZ`. The first commit above was written at a UTC offset of zero, so `04:10:05Z` can be copied as is.

### 1.1 Convex features line

Use only features with proof, matching the detection table in `log-format.md`. Final planned value:

`schema, indexes, full-text search, queries, mutations, actions, HTTP actions, crons, scheduled functions, realtime queries, paginated queries`

| Feature | Proof to have checked in before it is listed |
|---|---|
| schema | `defineSchema`, `defineTable` in `convex/schema.ts` |
| indexes | `.index(` in `convex/schema.ts` |
| full-text search | `.searchIndex("search_text", ...)` in `convex/schema.ts`, `withSearchIndex` in `convex/changes.ts` |
| queries | `query` or `internalQuery` in `convex/changes.ts`, `convex/sites.ts` |
| mutations | `mutation` or `internalMutation` in `convex/sites.ts`, `convex/scan.ts` |
| actions | `internalAction` in `convex/scanActions.ts` |
| HTTP actions | `httpRouter`, `httpAction` in `convex/http.ts` |
| crons | `cronJobs()` and `crons.interval(` in `convex/crons.ts` |
| scheduled functions | `ctx.scheduler.runAfter` in `convex/scanActions.ts` (poll, extraction, alert dispatch) |
| realtime queries | `useQuery` in `src/routes/Feed.tsx` |
| paginated queries | `usePaginatedQuery` in `src/routes/Feed.tsx` |

Not listed: vector search, file storage, components, auth. None is planned. Do not add any of them to the log.

---

## 2. Partner stack and the exact evidence lines

One line per partner in the `Partner stack` field, same order, with this shape, per `log-format.md`: partner name in bold as written in `partners.md`, a few words on what the app does with it, then the proof files in backticks inside parentheses.

The research note's detection list says a dependency alone is **not** proof; accepted proof is an import or SDK call, a registered component, a checked-in partner config, a CI workflow, or an API-host call, and an env var name counts only together with code that reads it. Each line below therefore points to files that contain the call, and I list `package.json` only where the format sample itself does so.

### 2.1 Final text (to be pasted when all files exist)

```markdown
## Partner evidence

- **Convex:** schema with a full-text search index, queries, mutations, actions, crons, scheduled functions and an HTTP route for the demo page (`convex/schema.ts`, `convex/crons.ts`, `convex/scanActions.ts`, `convex/http.ts`, `convex/changes.ts`)
- **Firecrawl:** map for discovery, crawl for baselines, scrape with change tracking and batch scrape for rescans, JSON extraction on changed pages only, search for migration guides (`convex/firecrawlClient.ts`, `convex/scanActions.ts`, `convex/discoveryActions.ts`, `convex/extractActions.ts`)
- **Composio:** files a GitHub issue and posts a Slack message for high severity changes (`convex/notifyActions.ts`)
- **Sentry:** error capture in the browser and in Node actions (`src/sentry.ts`, `src/main.tsx`, `convex/lib/sentryNode.ts`, `convex/lib/withSentry.ts`)
```

The names of the partners in bold must match `partners.md` ("Convex", "Firecrawl", "Composio", "Sentry" in the research note's partner table). If `partners.md` writes any of them differently, use its spelling **[U]**.

### 2.2 Per-partner proof table (what must be true in the file)

| Partner id | File | What the file must contain (greppable) | Source of the file name |
|---|---|---|---|
| `convex` | `convex/schema.ts` | `defineSchema(`, `defineTable(`, `.searchIndex(` | ARCHITECTURE 2.2 |
| `convex` | `convex/crons.ts` | `cronJobs()`, `crons.interval(` | ARCHITECTURE 2.2 |
| `convex` | `convex/scanActions.ts` | `"use node"`, `internalAction`, `ctx.scheduler` | ARCHITECTURE 2.2 |
| `convex` | `convex/http.ts` | `httpRouter(`, `httpAction(` | ARCHITECTURE 2.2 |
| `convex` | `convex/changes.ts` | `withSearchIndex(` | ARCHITECTURE 2.2 |
| `firecrawl` | `convex/firecrawlClient.ts` | `from "@mendable/firecrawl-js"` and calls: map, crawl, scrape with `changeTracking`, batch scrape, `json` format, search | PRD 9.1, ARCHITECTURE 2.2 |
| `firecrawl` | `convex/scanActions.ts` | calls to `scrapeWithTracking` or `startBatchTracking` | ARCHITECTURE 2.2 |
| `firecrawl` | `convex/discoveryActions.ts` | calls to `mapSite`, `crawlBaseline` | ARCHITECTURE 2.2 |
| `firecrawl` | `convex/extractActions.ts` | calls to `scrapeJson`, `searchGuides` | ARCHITECTURE 2.2 |
| `composio` | `convex/notifyActions.ts` | `from "@composio/core"`, `GITHUB_CREATE_AN_ISSUE`, `SLACK_SEND_MESSAGE` | PRD 9.1, API 6 |
| `sentry` | `src/sentry.ts` | `from "@sentry/react"`, `Sentry.init(` | ARCHITECTURE 2.1 |
| `sentry` | `src/main.tsx` | `import "./sentry"` first, `Sentry` error boundary | ARCHITECTURE 2.1 |
| `sentry` | `convex/lib/sentryNode.ts` | `from "@sentry/node"`, `Sentry.init(`, `flush` | ARCHITECTURE 2.2 |
| `sentry` | `convex/lib/withSentry.ts` | wraps every action handler | BACKEND layout |

Package-name note: the Firecrawl package name is `@mendable/firecrawl-js`, which is the detection signal in the research note, so that is the one the import must use (PRD 9.1: "Do not install both" `firecrawl` and `@mendable/firecrawl-js`).

### 2.3 What is deliberately not claimed

| Candidate | Why not |
|---|---|
| WorkOS, Daytona, Treg, Photon, Mastra, AssemblyAI, Revyl, Supermemory, Entire | No code or config for them. A partner named without evidence is left out (`log-format.md`: "Never list a partner on the builder's word alone") |
| `.github/workflows/ci.yml` as proof of anything | It is CI for our own tests. It calls no partner and runs without secrets (TESTING 11) |
| Netlify as a "partner" | Not a Build Break partner. It only appears in `Frontend` |
| Coding-agent config (`.mcp.json` or similar) | None is checked in, so no `build tooling` line |

---

## 3. Partner ids and order

From the research note's table (the site's partner list) **[U]**, since `partners.md` was not fetched:

`convex`, `workos`, `firecrawl`, `daytona`, `treg`, `photon`, `composio`, `mastra`, `assemblyai`, `revyl`, `supermemory`, `entire`, `sentry`

Keep only ours, in that order: `convex, firecrawl, composio, sentry`. This is the same string as in PRD 9.2. Before submitting, re-fetch `references/partners.md` and compare the order and the ids. These ids are what the Build Break submit form asks for.

---

## 4. Growing the file: which commit adds which partner and feature

Rule: change `Partner stack`, the evidence section and `Last updated` in the **same commit-sized edit** that adds the proof, or in the next log entry. Never list ahead of the code.

| Increment (BUILD_PLAN) | Proof lands | Header change |
|---|---|---|
| 0.3 Convex project and schema | `convex/schema.ts` | create the file. `Partner stack: convex`, features `schema, indexes` |
| 1.5 Sentry browser | `src/sentry.ts`, `src/main.tsx` | add `sentry`, evidence line (browser only at first) |
| 1.3 site discovery (first real Firecrawl call reachable from the app) | `convex/firecrawlClient.ts`, `convex/discoveryActions.ts` | add `firecrawl`, not on the 1.2 client alone |
| 2.2 and 2.3 scan actions and crons | `convex/scanActions.ts`, `convex/crons.ts` | features add `crons, scheduled functions, actions` |
| 2.7 demo page route | `convex/http.ts` | features add `HTTP actions` |
| 3.2 Composio | `convex/notifyActions.ts` | add `composio` |
| 3.4 search | search index used in `convex/changes.ts` | features add `full-text search` |
| 3.5 Sentry in actions | `convex/lib/sentryNode.ts`, `convex/lib/withSentry.ts` | extend the Sentry line |
| 2.8 first production deploy | `netlify.toml` | fill Live app, Repo, Frontend, Convex deployment |

While a partner's proof is only a stub (an import with no real call), leave it out. The research note's rule is "an import or SDK call"; I read that as a call that is reachable from the app **[D]**.

Wording is plural when the stack has several entries, and each evidence line stays under about 40 words.

---

## 5. Log entries

Format, exactly as in `log-format.md`:

```markdown
### 2026-12-17 - 3f2a91c
<2 to 6 lines. What the app now does, then the main files and Convex features.>
```

Rules applied:

- Oldest first, `### YYYY-MM-DD - <short sha>`; `working tree` instead of a SHA only for uncommitted work, and only one such entry for the same unchanged diff.
- Date in UTC of the **newest** commit of a grouped entry. Late work on Dec 20 PT can fall on Dec 21 UTC: use the UTC date.
- At most about 3 entries a day, one per work session. Group commits that form one unit and keep the newest SHA in the heading.
- Skip: docs-only commits (the whole `docs/` set, including this one), generated output (`convex/_generated/`), lockfile-only commits, format-only commits, agent or tooling installs.
- Behaviour first, then files and Convex features in parentheses. No secrets, no emails, no personal names, no dashboard URLs with account ids, no Slack or GitHub names of third parties, no dev hostnames. Env var **names** are fine, values never. Address-shaped text is replaced by `[redacted inbox]` (not expected here).
- Numbers are fine (credits, counts).
- No claim without local evidence: do not write "deployed" before the Netlify URL answers.

### 5.1 Planned entries (drafts to adapt; real SHAs and dates are filled at commit time)

| Day | Entry theme | Files named | Convex features named |
|---|---|---|---|
| Dec 16 | Project scaffold, strict TypeScript, CI, guards, schema with indexes | `convex/schema.ts`, `scripts/check-secrets.sh` | schema, indexes |
| Dec 16 | Contract smoke against live Firecrawl, sample bodies saved | `docs/firecrawl-samples/`, `convex/firecrawlClient.ts` | actions |
| Dec 17 | Budget guard, Firecrawl client, discovery and baseline, add-site flow | `convex/budget.ts`, `convex/discoveryActions.ts`, `src/routes/Sites.tsx` | mutations, actions, queries |
| Dec 18 | Scan loop with change tracking, noise filter, change rows, reactive feed | `convex/scanActions.ts`, `convex/scan.ts`, `convex/crons.ts`, `src/routes/Feed.tsx` | crons, scheduled functions, realtime queries, paginated queries |
| Dec 18 | JSON extraction on changed pages, demo page and seed | `convex/extractActions.ts`, `convex/http.ts`, `convex/seed.ts` | HTTP actions |
| Dec 19 | Severity rules, stack relevance, Composio alerts, migration search, text search | `convex/notifyActions.ts`, `convex/lib/rules.ts`, `convex/changes.ts` | full-text search |
| Dec 19 | Sentry in actions, first production deploy, demo rehearsal | `convex/lib/withSentry.ts`, `netlify.toml` | n/a |
| Dec 20 | Polish, accessibility pass, final checks, submission | `src/components/`, `hackathon.md` | n/a |

A sample, in the required style (SHA illustrative only):

```markdown
### 2026-12-18 - 9c41e0b
Rescans now compare each watched page against its stored Firecrawl snapshot, drop
date and navigation noise, and create a change row with a diff. The feed updates
without a refresh. Convex features: crons, scheduled functions, actions, realtime
queries (`convex/scanActions.ts`, `convex/scan.ts`, `convex/crons.ts`, `src/routes/Feed.tsx`).
```

`Last updated` is the timestamp of the newest logged evidence, e.g. the committer time of the newest SHA named in the log.

---

## 6. Full target file (what `hackathon.md` should look like on Dec 20)

Values in angle brackets are filled at deploy time. Everything else is final.

```markdown
# Hackathon log

- **Project:** Driftwatch
- **Event:** Build Break
- **What it does:** Watches developer docs and changelogs with Firecrawl, flags breaking changes as diffs with severity, and files GitHub issues and Slack alerts.
- **Live app:** https://<site-name>.netlify.app
- **Repo:** https://github.com/<owner>/driftwatch
- **Frontend:** Netlify
- **Convex deployment:** https://<prod-name>.convex.cloud
- **Components:** none
- **Partner stack:** convex, firecrawl, composio, sentry
- **Convex features:** schema, indexes, full-text search, queries, mutations, actions, HTTP actions, crons, scheduled functions, realtime queries, paginated queries
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-15T04:10:05Z
- **Last updated:** <UTC ISO 8601 of the newest logged evidence>

## Partner evidence

- **Convex:** ... (section 2.1)
- **Firecrawl:** ...
- **Composio:** ...
- **Sentry:** ...

## Log

### 2026-12-16 - <sha>
...
```
Section 2.1 gives the final evidence lines.

---

## 7. Validation before submit

A check you can run by hand (no tool is added to the repo, TESTING 9.3 already has `check-secrets.sh`). Each item must pass.

1. **Header order and labels.** The 14 labels from `# Hackathon log` appear in the order of section 1 (`Project` through `Last updated`) with the exact bold spelling:
   ```sh
   rg -n '^- \*\*(Project|Event|What it does|Live app|Repo|Frontend|Convex deployment|Components|Partner stack|Convex features|Auth|AI models|Started|Last updated):\*\*' hackathon.md
   ```
   14 lines, in order.
2. **One evidence line per partner**, same order as `Partner stack`, none extra:
   ```sh
   rg -c '^- \*\*(Convex|Firecrawl|Composio|Sentry):\*\*' hackathon.md   # 4
   ```
3. **Every named file exists and contains its proof.** For each path in backticks on an evidence line, `test -f path`, and the greppable strings of 2.2 match, for example:
   ```sh
   rg -n '@mendable/firecrawl-js' convex/firecrawlClient.ts
   rg -n '@composio/core' convex/notifyActions.ts
   rg -n '@sentry/react' src/sentry.ts
   rg -n '@sentry/node' convex/lib/sentryNode.ts
   rg -n 'defineSchema' convex/schema.ts
   ```
4. **Only checked-in files** are named: `git ls-files convex/firecrawlClient.ts ...` lists every one.
5. **No secrets or private data.** `bash scripts/check-secrets.sh` passes, and
   ```sh
   rg -n '@[A-Za-z0-9.-]+\.[a-z]{2,}|convex\.site|convex\.cloud|CONVEX_DEPLOYMENT' hackathon.md
   ```
   shows only the one prod `.convex.cloud` URL on the `Convex deployment` line (SECURITY 11.2 item 4 forbids dev hostnames).
6. **Entries.** Each starts `### YYYY-MM-DD - <sha>`, oldest first, 2 to 6 lines, SHAs exist in `git log`, no entry for a docs-only commit.
7. **Fields match reality.** The live app URL loads, the repo URL is public in a private window, the Convex URL is the prod one (the same one in the Netlify `VITE_CONVEX_URL`).
8. **Partner ids** match a fresh fetch of `references/partners.md`.
9. `Last updated` is not newer than the newest logged evidence.

---

## 8. Open items

1. `partners.md` was not fetched: confirm partner spelling and order (section 3) **[U]**.
2. Whether "Started" counts planning commits (section 1) **[D]**.
3. Whether a stub import counts as Firecrawl proof. This plan lists a partner only after a real call exists **[D]**.
4. Whether `Frontend` accepts a free-text host other than the listed values: not needed, `Netlify` is listed.
5. The submit form asks for partner ids; the form fields themselves are not visible without a login **[U]**.
