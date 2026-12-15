# Driftwatch documentation

Driftwatch is "git log for the web": it watches developer docs and changelogs, flags breaking changes as diffs with a severity, and alerts you on GitHub and Slack. It is built solo for Build Break Week 1 (deadline Sun 2026-12-20, 11:59 PM PT) on free tiers only. Firecrawl is the centerpiece: `map`, `crawl` baselines, `scrape` with `changeTracking`, `json` extraction only on changed pages, `search` for migration guides and batch scrape for rescans. The removed `/extract` endpoint is never called. The stack is Vite, React and TypeScript on the front, Convex on the back, Composio for alerts and Sentry for errors.

## Documents

| File | Answers | Read it when |
|---|---|---|
| [PRD.md](PRD.md) | Who it is for, user stories (US-1 to US-18), functional and non-functional requirements (FR-*, NFR-*), success metrics, release plan, Build Break rule compliance, risks | You need to know what to build and why |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System overview, file layout (`src/`, `convex/`), data flow, Firecrawl call map, deployment topology, capacity, failure modes | You need the big picture or a file's job |
| [DATA_MODEL.md](DATA_MODEL.md) | Every Convex table, field, index, validator, retention rule and example document | You write `convex/schema.ts` or a query |
| [BACKEND.md](BACKEND.md) | Every Convex function: arguments, returns, steps, error codes, constants, the HTTP route, seed and crons | You write or call a function |
| [API.md](API.md) | The public function surface for the frontend, plus Firecrawl, Composio and Sentry contracts, environment variables, day-1 contract checks | You integrate with an external service or the client |
| [FLOWS.md](FLOWS.md) | Sequence diagrams and decision tables for add site, baseline, scan, extraction, alerts, severity and the demo | You need exact behaviour across several functions |
| [UI.md](UI.md) | Routes, screens, components, states, copy, accessibility | You build or review a screen |
| [SECURITY.md](SECURITY.md) | Secrets, trust boundaries, abuse controls, content rules for `hackathon.md`, hardening, pre-submission checklist | Before adding a variable, an endpoint or a log entry |
| [CREDIT_BUDGET.md](CREDIT_BUDGET.md) | Verified Firecrawl costs and limits, the budget guard, daily caps, the day-by-day credit table | Before any call that spends credits |
| [TESTING.md](TESTING.md) | Test strategy, mocks, every test list, CI, manual smoke and demo checklists, coverage targets | You write tests or check a release |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Convex deploy, Netlify hosting, variables per environment, the steps only the builder can do, post-deploy checks, rollback | You deploy, rotate a key or recover from a bad release |
| [DEMO_PLAN.md](DEMO_PLAN.md) | The under-3-minute script, the public page edited live to trigger a change, backups for each failure, rehearsal and recording | You rehearse, record or present |
| [HACKATHON_LOG_PLAN.md](HACKATHON_LOG_PLAN.md) | The exact `hackathon.md` header, partner ids and evidence lines pointing at checked-in files, entry rules and validation | You create or update `hackathon.md` |
| [BUILD_PLAN.md](BUILD_PLAN.md) | The four-day plan in small increments with acceptance criteria, credits, commit titles, gates and a cut list | You decide what to do next |

## Reading order

1. **To understand the product:** PRD, ARCHITECTURE, FLOWS.
2. **To build it:** BUILD_PLAN first, then DATA_MODEL, BACKEND, API, UI as each increment calls for them. Keep CREDIT_BUDGET and SECURITY open while you work on anything that touches Firecrawl, secrets or user input.
3. **To check it:** TESTING.
4. **To ship it:** DEPLOYMENT, then DEMO_PLAN, then HACKATHON_LOG_PLAN, then the pre-submission lists in TESTING 10.3 and SECURITY 11.2.

## Notation used in every file

| Mark | Meaning |
|---|---|
| **[V]** | Verified against the current official documentation on the date in the file, with the source named |
| **[U]** | Unverified. Check it before relying on it. Each file ends with its list |
| **[D]** | A design decision made in the docs, open to change |
| **[P]** | A proposed amendment to another document. Not yet applied there |

Section references like "BACKEND 10.1" mean section 10.1 of `BACKEND.md`.

## Who owns which fact

When two files disagree, the owner wins, and the other file gets fixed.

| Fact | Owner |
|---|---|
| Table and field names, indexes | DATA_MODEL |
| Function names, arguments, error codes, constants | BACKEND (public signatures also in API) |
| Firecrawl, Composio and Sentry call shapes | API |
| Credit costs, caps and the daily guard | CREDIT_BUDGET |
| Environment variable names and where each lives | API 7 and DEPLOYMENT 3 (DEPLOYMENT is the more complete list) |
| File layout | ARCHITECTURE 2 |
| Screen behaviour and copy | UI |
| Dates and order of work | BUILD_PLAN |
| Partner proof and `hackathon.md` content | HACKATHON_LOG_PLAN |

## Facts to keep in mind

- **Deadline:** Sun 2026-12-20, 11:59 PM PT (2026-12-21 07:59 UTC). Submission target: 6:00 PM PT.
- **Partners claimed:** `convex`, `firecrawl`, `composio`, `sentry` (ids and order checked against the Build Break `partners.md`; each needs checked-in source as proof, HACKATHON_LOG_PLAN 2).
- **Budget:** Firecrawl free plan, 1,000 credits per month. Planned build-week spend 412 (CREDIT_BUDGET 8), soft target 600, hard stop 850.
- **Never:** call `/extract`, commit a secret, add a git remote, push or deploy from the documentation work, or open a payment page.
- **Not done yet:** no code exists. These files describe the plan. No account has been created and nothing has been deployed.

## Scope and stretch list

The plan fits four build days (Dec 17 to 20) plus a lighter Dec 16 setup day. Items that do not fit are in the stretch list, BUILD_PLAN 9.1, and are marked **[S]** where a file describes them (for example CREDIT_BUDGET 7: automatic balance sync). They are not required for submission.

## Cross-file amendments still open

The daily credit guard from CREDIT_BUDGET 6 (fields `dayKey`, `creditsToday`, `extractsToday`, `dailyCapOverride`, constants `DAILY_CREDIT_CAP`, `MAX_EXTRACTS_PER_DAY`, `PRIORITY_SHARE`, `SITE_STAGGER_MS` 35 s) is now merged into DATA_MODEL and BACKEND. Still marked **[P]** in the files that propose them: the `CONVEX_DEPLOYMENT` row in API 7 (`ALLOW_PUBLIC_ADDS` is now there), a frontend host decision (Netlify) in ARCHITECTURE 6, a `budget.setPaused` mutation and `seed.resetDemoPage` in BACKEND and API, the demo page copy in `lib/demoTemplates.ts` (DEMO_PLAN 2.2), and an optional "send test error" control in UI. DEPLOYMENT 13, DEMO_PLAN 10 and HACKATHON_LOG_PLAN 8 list them with their reasons.
