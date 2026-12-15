# Driftwatch: Testing and Verification

Status: design, written 2026-12-15. Extends ARCHITECTURE section 9, BACKEND section 16 and SECURITY section 13. Where those files already list a test, this file says how to build it. It adds the harness, the mocks, the severity ranking cases, CI, coverage targets and the manual checklist.

Tags: **[V]** verified on 2026-12-15 against the page named; **[U]** unverified, with a day-1 check in section 13; **[P]** proposal or amendment to another file; **[D]** design decision made here.

Names match the other files: functions such as `scan.applyPageResult`, `budget.reserve`, `notify.createAlertIfNeeded`, `extractActions.extractChange`; tables `sites`, `pages`, `snapshots`, `changes`, `changeDiffs`, `alerts`, `alertChannels`, `scanRuns`, `creditLedger`, `settings`, `demoPages`; scripts `scripts/check-no-extract.sh` and `scripts/check-secrets.sh`.

Time budget: one builder, four days. The plan below puts the cheap, high-value tests first (pure libraries, budget, `applyPageResult`) and the expensive ones (browser, live services) last and manual.

---

## 1. Strategy

| Layer | Tool | Runs where | Spends Firecrawl credits | Day |
|---|---|---|---|---|
| Pure libraries | Vitest | CI, local | no | 1 to 2 |
| Convex function tests | Vitest + `convex-test` | CI, local | no | 2 to 3 |
| Node action tests (mocked Firecrawl, Composio, Sentry) | Vitest, `vi.mock` | CI, local | no | 2 to 3 |
| Client wrapper tests (`firecrawlClient.ts`) | Vitest, mocked SDK | CI, local | no | 2 |
| Frontend component tests | Vitest + jsdom + Testing Library **[U]** version | CI, local | no | 3 |
| Typecheck, lint, repo guards | `tsc`, ESLint, shell | CI, local | no | 1 onward |
| Contract smoke (live Firecrawl, Composio, Sentry) | manual script and checklist | local only | about 13 credits | 1 |
| End-to-end demo rehearsal | manual checklist | deployed app | up to about 20 credits per run | 3 to 5 |

Rules:
1. CI never touches the network and never needs a secret. No test calls a real Firecrawl, Composio or Sentry endpoint. A test that needs one is a manual check (section 10).
2. The only module a test mocks for Firecrawl is `convex/firecrawlClient.ts`, because it is the only importer of the SDK (BACKEND section 2, rule 1). Composio and Sentry are mocked at the package boundary.
3. Every business rule that decides money (budget), data integrity (idempotency, dedupe) or user-facing ranking (severity) has a table-driven test. Tables live in the test file next to the assertion, one row per behaviour.
4. A manual test is recorded in the build log (`hackathon.md`) with the date and result, never with secrets or inbox text.

---

## 2. Tooling

### 2.1 Dependencies (dev)
```
npm install --save-dev vitest convex-test @edge-runtime/vm @vitest/coverage-v8 \
  typescript eslint typescript-eslint eslint-plugin-react-hooks \
  jsdom @testing-library/react @testing-library/user-event
```
`convex-test`, `vitest` and `@edge-runtime/vm` are the install line from docs.convex.dev/testing/convex-test [V]. Coverage provider `@vitest/coverage-v8` and the exact versions of the rest are **[U]**; pin exact versions in `package.json` after install (same rule as the SDKs).

### 2.2 `package.json` scripts **[D]**
```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "typecheck": "tsc -b --noEmit && tsc -p convex/tsconfig.json --noEmit",
    "lint": "eslint . --max-warnings 0",
    "test": "vitest",
    "test:once": "vitest run",
    "test:coverage": "vitest run --coverage",
    "guards": "bash scripts/check-no-extract.sh && bash scripts/check-secrets.sh",
    "verify": "npm run typecheck && npm run lint && npm run guards && npm run test:once && npm run build"
  }
}
```
`test`, `test:once` and `test:coverage` follow the names in the Convex docs [V]. `npm run verify` is the single command to run before every commit and what CI runs.

### 2.3 `vitest.config.ts`
The Convex docs show a multi-environment setup: with Vitest 4, use the `projects` array with `extends: true` and an `edge-runtime` environment for `convex/**` and `jsdom` for the frontend [V docs.convex.dev/testing/convex-test, "Set up multiple test environments"]. Driftwatch needs a third project because some Convex-side modules are Node-only (`lib/hash.ts` uses `node:crypto`, `lib/alertBody.ts`, `firecrawlClient.ts`, `lib/withSentry.ts`).

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "convex",                                   // functions + pure libs, Convex-like runtime
          include: ["convex/**/*.test.ts"],
          exclude: ["convex/**/*.node.test.ts"],
          environment: "edge-runtime",
          server: { deps: { inline: ["convex-test"] } },    // [U] shown in the convex-test README; confirm on day 1
        },
      },
      {
        extends: true,
        test: {
          name: "convex-node",                              // Node-only modules and "use node" action logic
          include: ["convex/**/*.node.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "web",
          include: ["src/**/*.test.{ts,tsx}"],
          environment: "jsdom",
          setupFiles: ["./src/test/setup.ts"],
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["convex/**/*.ts", "src/**/*.{ts,tsx}"],
      exclude: ["convex/_generated/**", "convex/**/*.test.ts", "src/test/**", "src/main.tsx"],
      reporter: ["text", "lcov"],
      thresholds: { /* section 9 */ },
    },
  },
});
```
If the installed Vitest is older than 4, use `environmentMatchGlobs` instead (also shown in the Convex docs for older versions) **[V]**. The convex-test page says the `modules` glob must match every Convex function file and be passed as the second argument to `convexTest(schema, modules)`.

File naming: `*.test.ts` runs in the Convex-like runtime; `*.node.test.ts` runs in Node. Rule of thumb: a test that imports `node:crypto`, `firecrawlClient`, `withSentry`, `alertBody` or a `"use node"` file is a `.node.test.ts`.

### 2.4 What `convex-test` is, and what it is not [V docs.convex.dev/testing/convex-test "Limitations"]
It is a JavaScript mock of the backend. Consequences for this project:

| Limitation of the mock | Effect | What Driftwatch does |
|---|---|---|
| No size or time limits | The 1 MiB document, 16,384 writes per transaction and 10-minute action limits are not tested | Pure-function tests of the truncation constants (`MAX_DIFF_CHARS`, `MAX_DIFF_JSON_BYTES`); manual check of one big diff |
| Text search returns all documents with at least one word that has a prefix match; no relevance order | `changes.search` ranking and the 1,024 scanned-result cap cannot be tested here | Assert the filters (visibility, owner, severity), not the order; one manual search check |
| No cron support | `crons.ts` is not executed | Test each cron target by calling it (`internal.scan.enqueueDueSites`, `budget.rollup`, `maintenance.prune`, `notify.sweepStalled`) and test `crons.ts` for names and intervals as data |
| Default runtime is a mock of the edge runtime | Node built-ins may differ | `.node.test.ts` for Node-only code; day-1 manual deploy catches the rest |
| Error message text differs | Do not assert on message strings | Assert on the error `code` in `ConvexError.data` (`QUOTA_EXCEEDED`, `COOLDOWN`, `BUSY`, ...), which Driftwatch controls (BACKEND section 3) |
| Document and storage ID formats differ | | Never parse IDs |

Useful facts from the same page [V]: `t.query`, `t.mutation`, `t.action`, with `api.` and `internal.` references; inline functions `t.run(async (ctx) => ...)` and, since 0.0.42, inline functions passed to `t.query`, `t.mutation` and `t.action`; `t.withIdentity(...)`; `t.fetch("/path")` calls HTTP actions (and mocking global `fetch` does not affect `t.fetch`); scheduled functions run with Vitest fake timers (`vi.useFakeTimers()`, `vi.advanceTimersByTime`, `vi.runAllTimers`), `t.finishInProgressScheduledFunctions()` and `t.finishAllScheduledFunctions(vi.runAllTimers)` wait for scheduled work, including recursively scheduled work.

Driftwatch has no user authentication (anonymous `ownerKey`, FR-AUTH), so tests do not use `withIdentity`; "being owner A" means passing `ownerKey: "A"`.

---

## 3. Repository layout for tests

```
convex/
  lib/
    normalizeUrl.test.ts   diffFilter.test.ts   rules.test.ts   relevance.test.ts
    retry.test.ts   creditCosts.test.ts   searchText.test.ts   errors.test.ts   time.test.ts
    hash.node.test.ts   alertBody.node.test.ts   extractSchema.test.ts   demoTemplates.test.ts
  scan.test.ts   budget.test.ts   changes.test.ts   sites.test.ts   notify.test.ts
  stacks.test.ts   seed.test.ts   maintenance.test.ts   http.test.ts   crons.test.ts
  scanActions.node.test.ts   discoveryActions.node.test.ts   extractActions.node.test.ts
  notifyActions.node.test.ts   firecrawlClient.node.test.ts   withSentry.node.test.ts
  test/                     helpers shared by tests only (not a Convex function directory, see 3.1)
    modules.ts   fixtures.ts   fakeFirecrawl.ts   fakeComposio.ts   sentryMock.ts   clock.ts
src/
  test/setup.ts
  **/*.test.tsx
scripts/
  check-no-extract.sh   check-secrets.sh   check-no-extract.test.sh   check-secrets.test.sh
docs/firecrawl-samples/    real response bodies captured on day 1 (ARCHITECTURE section 9)
```

### 3.1 Helpers in `convex/test/`
Convex treats every file under `convex/` as a module. A helper folder inside it is bundled unless excluded. **[D]** Keep helpers importing only from Vitest and `convex-test` (they are never imported by a function) and exclude them from the `modules` glob:

```ts
// convex/test/modules.ts
/// <reference types="vite/client" />
export const modules = import.meta.glob(["../**/!(*.*.*)*.*s", "!../test/**"]);
```
The pattern `!(*.*.*)*.*s` is the one the Convex docs use to include single-extension files and skip `*.test.ts` [V]. The negated `!../test/**` entry is **[U]** (negation support in `import.meta.glob` is a Vite feature; confirm). If it fails, move helpers to `tests-support/` at the repo root.

### 3.2 Fixtures: real shapes beat invented shapes
`docs/firecrawl-samples/*.json` are real responses captured in the day-1 smoke test (section 10). `convex/test/fixtures.ts` loads them and wraps them in builders:
```ts
export const page = (o: Partial<PageResult> = {}): PageResult => ({ url: "https://docs.example.com/changelog", markdown: "# Changelog\n", ...o });
export const tracked = (status: ChangeStatus, o = {}) => page({ changeTracking: { previousScrapeAt: status === "new" ? null : "2026-12-17T00:00:00.000+00:00", changeStatus: status, visibility: "visible", ...o } });
export const gitDiff = (removed: string[], added: string[]) => ({ text: "...", json: { files: [{ chunks: [{ changes: [ /* del / add entries */ ] }] }] } });
```
Until the samples exist (before day 1) fixtures follow the shape in the change-tracking docs: `changeTracking.changeStatus` in `new | same | changed | removed`, `previousScrapeAt` null on first scrape, `visibility` `visible | hidden`, `diff.text` and `diff.json.files[].chunks[].changes[]` for `git-diff` [V docs.firecrawl.dev/features/change-tracking]. After day 1, if a real sample differs, fix the fixture and the wrapper's shape validation, and record the difference in `docs/firecrawl-samples/README.md`.

---

## 4. Mocks

### 4.1 Firecrawl: a fake with state, not a pile of `mockResolvedValue`
Why: the behaviour that matters (`new`, then `same`, then `changed`, tags separating histories, 404, rate limits, credits) depends on history. A stateful fake exercises the real call sequence in `scanActions`, `discoveryActions` and `extractActions`.

```ts
// convex/test/fakeFirecrawl.ts  (implements the exported surface of firecrawlClient.ts)
export class FakeFirecrawl {
  pages = new Map<string, { markdown: string | null; status?: number; hidden?: boolean }>();   // the "web"
  snapshots = new Map<string, string>();               // `${tag}|${url}` -> last markdown (what Firecrawl stores)
  credits = { used: 0, remaining: 1000 };
  calls: Array<{ fn: string; args: unknown[]; at: number }> = [];
  failures: Array<{ fn: string; kind: FcErrorKind; times: number; retryAfterMs?: number }> = [];
  rate = { scrapesPerMinute: Infinity };               // set to 10 to model the Free limit
  setPage(url, markdown, opts?) {}                     // edit the web
  removePage(url) {}                                   // 404 / gone
  failNext(fn, kind, times = 1, retryAfterMs?) {}      // inject FirecrawlError
  async scrapeWithTracking(url, { tag }) { /* cost 1; new | same | changed | removed; builds git-diff */ }
  async crawlBaseline(root, { includePaths, limit, tag }) { /* returns id; getCrawl pages by script */ }
  async startBatchTracking(urls, { tag }) { /* returns id; getBatch reports creditsUsed = urls.length */ }
  async scrapeJson(url, { schema, prompt }) { /* cost 5; returns programmable JSON */ }
  async searchGuides(query, { limit }) { /* cost 2 */ }
  async mapSite(root) { /* cost 1 */ }
}
```
Behaviour contract of the fake (each line is derived from the verified docs):
- First scrape under a `tag` returns `changeStatus: "new"`, `previousScrapeAt: null`. Same markdown again returns `same`. Different markdown returns `changed` with a `git-diff` built from a simple line diff (`diff.text` and `diff.json.files[].chunks[].changes[]`). A page set to `null` returns `removed`. [V change-tracking page]
- Two different tags on the same URL keep independent histories. [V]
- Snapshots never expire (the fake never forgets them). [V]
- A page with `status: 404` returns a document with `statusCode: 404` and costs 1 credit; a fake network failure costs 0. [V billing "When credits are charged"]
- Batch status reports `creditsUsed` equal to the pages completed; results are paged with a `next` token when more than 10 pages are programmed (to exercise pagination; the real threshold is about 10 MB **[U]**). [V `next` field on the batch docs]
- Credit costs come from `estimate()` in `lib/creditCosts.ts` (CREDIT_BUDGET 2.2), so the fake and the guard cannot disagree silently. A separate hard-coded test of `estimate()` guards the table itself.

Wiring:
```ts
vi.mock("./firecrawlClient", () => fakeFirecrawlModule);      // the fake instance is exported as the module surface
beforeEach(() => fake.reset());
```
Action tests call the real action (for example `t.action(internal.scanActions.runSite, { siteId, runId })`) so the real `withBackoff`, `claimSlot`, `reserve` and `record` run against the fake. Backoff sleeps use fake timers (`vi.useFakeTimers()`, then `await vi.advanceTimersByTimeAsync(ms)`), so the 5, 15 and 45 second retries run instantly.

### 4.2 Testing `firecrawlClient.ts` itself (`firecrawlClient.node.test.ts`)
This is the one file that names the SDK, so its error mapping and shape checks need their own tests with the SDK mocked at the package boundary:
```ts
vi.mock("firecrawl", () => ({ Firecrawl: vi.fn(() => sdkStub), SdkError: class extends Error { status?: number } }));
```
The package name is **[U]**: the Firecrawl Node SDK page now shows `npm install firecrawl` and `import { Firecrawl, SdkError } from 'firecrawl'` [V docs.firecrawl.dev/sdks/node], while BACKEND pins `@mendable/firecrawl-js`, which the same page still mentions for `jobId` on errors from 4.56.0. Use whichever the day-1 install resolves, and change the `vi.mock` path to match. Cases:

| Input from SDK | Expected wrapper result |
|---|---|
| status 429 with `Retry-After: 7` | `FirecrawlError { kind: "rate_limited", retryAfterMs: 7000 }` |
| status 429 `Concurrency limit reached` | `rate_limited` (retryable, [V errors page]) |
| status 402 | `payment_required` |
| status 408, abort at 60 s | `timeout` |
| status 500, 502, 503 | `server` |
| 400 | `bad_request`; 404 | `not_found` |
| DNS or fetch failure | `network` |
| Result with `changeStatus: "weird"` | per-page `{ ok: false, error: "unexpected response shape" }`, other pages unaffected |
| Missing `markdown` | same as above |
| `scrapeWithTracking` request body | `formats` contains `{ type: "changeTracking", modes: ["git-diff"], tag }`, and `maxAge: 0` (CREDIT_BUDGET 4.1), and never `modes` containing `"json"` |
| `searchGuides` request body | no `scrapeOptions` key; `limit` at most 10 |
| Any method | never builds a path containing `/extract` |

### 4.3 Composio (`fakeComposio.ts`)
The SDK is `@composio/core`. Mock it at the package boundary so `notifyActions.node.test.ts` runs the real `sendAlert`:
```ts
vi.mock("@composio/core", () => ({ Composio: vi.fn(() => fakeComposio) }));
```
Surface the fake needs, taken from API.md section 5:
```ts
fakeComposio = {
  connectedAccounts: {
    link: vi.fn(async (userId, authConfigId, opts) => ({ id: "ca_pending", redirectUrl: "https://example.test/consent" })),
    list: vi.fn(async (q) => ({ items: [/* { id, status: "ACTIVE" | "INITIATED" | "EXPIRED" | "FAILED" | "INACTIVE" | "REVOKED" } */] })),
    get:  vi.fn(async (id) => ({ id, status: "ACTIVE" })),
  },
  tools: { execute: vi.fn(async (slug, params, opts) => ({ successful: true, data: { /* issue html_url, slack ts [U] */ } })) },
};
```
Argument placement of `tools.execute`, the tool slugs (`GITHUB_CREATE_AN_ISSUE` and the Slack message tool) and the result shape are **[U]** (API.md); the fake follows API.md and the contract smoke check 9 corrects it. A toolkit version is required for direct execution; a test asserts `execute` receives the version from `COMPOSIO_GITHUB_TOOL_VERSION` and that a missing version fails before any call [V per API.md]. Failure injection helpers: `failNext("execute", { status: 429 | 500 | 401 | 403, message })`, `timeoutNext()` (never resolves, test advances fake timers past 15 s), and `cancelledNext()` which throws `ComposioRequestCancelledError`.

### 4.4 Sentry (`sentryMock.ts`)
```ts
vi.mock("@sentry/node", () => ({ init: vi.fn(), captureException: vi.fn(), captureMessage: vi.fn(), addBreadcrumb: vi.fn(), setTag: vi.fn(), withScope: (cb) => cb(scopeStub), flush: vi.fn(async () => true) }));
```
Assertions: see `withSentry` in section 6.7.

### 4.5 Time and randomness
- Use `vi.useFakeTimers()` and `vi.setSystemTime(...)` for `Date.now()` (the guards read it). Helper `clock.at("2026-12-17T10:00:00Z")`.
- `withBackoff` takes jitter from `Math.random`; tests stub `Math.random` to `0.5` (zero jitter) and assert the base delays 5, 15, 45 s, and once with `Retry-After` longer than the base.
- Mutations in Convex have deterministic `Date.now()` and `Math.random` in the real runtime; actions do not. Keep randomness out of mutations (it is, since mutations never hash or sleep).

---

## 5. Unit tests: pure libraries

Table-driven (`it.each`). Each row is one behaviour. Existing requirements are referenced, new ones are marked.

### 5.1 `normalizeUrl` and the URL guard (SECURITY 6.1, NFR-9)
Reject with `INVALID_URL` and **no** credits and **no** quota: private IPs (10/8, 172.16/12, 192.168/16, 127/8, 169.254/16), `localhost`, `*.local`, `*.internal`, `file:`, `javascript:`, `data:`, `ftp:`, credentials in the URL, IP literals, IPv6 forms, decimal and hex IPv4 (`http://2130706433/`), Unicode digit hosts, long hosts, mixed-case scheme, embedded whitespace, `%2e%2e` path segments. Accept and normalize: uppercase host, default port, trailing slash, fragment removal, tracking parameters (`utm_*`), sorted query, IDN to punycode. Idempotence: `normalize(normalize(x)) === normalize(x)`. Property test (fast-check **[U]**, optional): random valid URLs never normalize to an IP literal or a non-http scheme.

### 5.2 `diffFilter` (FR-EXTRACT, F4)
Ignore patterns remove lines; fewer than `MIN_DIFF_CHARS` (20) changed characters returns suppressed; hunks over `MAX_DIFF_CHARS` (20,000) truncate with a marker; `diffJson` over `MAX_DIFF_JSON_BYTES` (150,000) is dropped to `diffText` only; a diff that is only dates or build hashes is suppressed (these patterns are the defaults in `sites.ignorePatterns`); an empty diff; CRLF input; a very long single line.

### 5.3 `creditCosts.estimate` (CREDIT_BUDGET 2.2)
`map` 1, `search` 2, `scrape` n, `batchScrape` n, `crawl` n, `jsonExtract` 5n; `n` 0, negative, non-integer throws; `n` ignored for `map` and `search`.

### 5.4 `retry.withBackoff` (BACKEND 11.1)
Delays 5, 15, 45 s with jitter 0; jitter bounds at plus or minus 20% (stub random to 0 and 1); `Retry-After` longer than the next delay wins; `retryOn` false stops at once; the final error is the last attempt's; total sleep at most 65 s plus jitter; zero delays array runs once.

### 5.5 `relevance`, `searchText`, `alertBody`, `extractSchema`, `demoTemplates`
- `relevance`: stack keywords match case-insensitively on title, items, `affectedApi`; short tokens (under 3 chars) ignored; empty stack is "not relevant".
- `searchText`: builds one search field from title, summary, item text; truncates; strips control characters.
- `alertBody` (SECURITY output sanitization): backtick fences in a diff are escaped; `@channel`, `@here`, `<!here>`, `<!channel>` neutralized; HTML shown as text; control characters stripped; truncation limits; `javascript:` and `data:` links dropped; token shapes (`ghp_`, `xoxb-`, `Bearer`) never appear in the output.
- `extractSchema`: the schema is valid JSON Schema, has `items` bounded by `MAX_ITEMS_PER_CHANGE` (20); a valid sample passes; a sample missing `evidence` fails.
- `demoTemplates`: each scenario (`deprecation`, `removal`, `rename`, `new_api`, `noise`) renders under 60,000 chars, contains no `<script>`, and the `noise` scenario changes only a date line (suppressed by `diffFilter`).

---

## 6. Convex function tests

Standard setup:
```ts
import { convexTest } from "convex-test";
import schema from "./schema";
import { modules } from "./test/modules";
const t = () => convexTest(schema, modules);
```
Seed helpers (`convex/test/fixtures.ts`) insert rows directly with `t.run(async ctx => ctx.db.insert(...))`: `seedSettings`, `seedOwner`, `seedSite({ status, owner })`, `seedPages(siteId, n)`, `seedRun`, `seedChange({ severity })`.

### 6.1 `scan.applyPageResult`: one test per row of the decision table (BACKEND 5.2)
Each row is run three times: first call, replay of the same call, and, for `changed`, a call with the same `dedupeKey` after 25 hours.

| Case | Assert |
|---|---|
| Run not `running` | outcome `error`, no writes (row counts unchanged) |
| `ok: false` | `consecutiveErrors` +1, `lastError`; at 3, `pageStatus: "error"`; 404 or 410 at 3 becomes `removed` page plus a `removed` change; `counts.error` +1 |
| `mode: "baseline"` | `baseline` outcome, hash stored, one `snapshots` row `kind: "baseline"`, no `changes` row; second call creates no second snapshot |
| `new` in scan mode | same as baseline |
| `same` | `lastCheckedAt` updated, `consecutiveErrors: 0`, `counts.same` +1 |
| `removed` | `pageStatus: "removed"`, `removed` change with empty diff, severity `high`, `extractionStatus: "skipped"` |
| `changed` suspect (`contentLength < 0.3 x lastContentLength`, status 200) | `suspect`, hash not updated, `lastError` set |
| `changed` suppressed (under 20 chars) | `suppressedChanges` +1, hash updated, no change row |
| `changed` duplicate within 24 h | `duplicate`, same `changeId`, `needsExtraction` equals "existing is pending" |
| `changed` normal | one `changes` row with provisional severity from `rules.classify`, `extractionStatus: "pending"`, `changeDiffs` row, `snapshots` `kind: "scan"`, `needsExtraction: true` |
| `hidden` visibility | page `visibility` patched, `low` change, `skipped` extraction; together with `changed`, two rows |
| Counters | `appliedCount` equals `counts.new + same + changed + removed + error`; replaying a page does not double count; never exceeds `pagesTotal` (DATA_MODEL 4.11 invariant) |

### 6.2 Locks, runs, stale recovery
Busy lock (`BUSY`), expired lock (`SCAN_LOCK_TTL_MS` 15 min) is taken over, `extendScanLock` after supersede returns false, stale run recovery at `RUN_STALE_MS` 20 min with and without `batchId`, `finishRun` idempotent (second call no-ops), `finishRun` releases only a matching `activeRunId`, `enqueueDueSites` twice back to back enqueues nothing the second time, stagger `i x SITE_STAGGER_MS` visible in `_scheduled_functions` (inspect with `t.run(ctx => ctx.db.system.query("_scheduled_functions").collect())` **[U]** system-table access in `convex-test`; otherwise assert through `finishAllScheduledFunctions`).

### 6.3 Budget (CREDIT_BUDGET sections 5 to 8, BACKEND 9, 11.2)
| Test | Cases |
|---|---|
| `budgetState` thresholds | used = 549 `ok`, 550 `ok` (spendable 300 is not below 300), 551 `slow`, 700 `slow` (spendable 150), 701 `manual_only`, 849 `manual_only` (spendable 1), 850 `exhausted` (spendable 0); `paused` wins over all. The 549, 550, 700, 849, 850 points from BACKEND 16 are all in this table |
| `reserve` guard | `creditsUsed + estimate + reserve <= cap`: 840 + 10 allowed, 841 + 10 refused; refusal leaves counters and ledger unchanged |
| Concurrency | `await Promise.all([reserve(5), reserve(5)])` at used = 840: exactly one succeeds |
| `record` | `reportedCredits` replaces estimate (delta applied); `0` refunds; second call no-ops; omitted value keeps estimate; patches `scanRuns.settled` |
| Search cap | 6 searches pass, 7th refused `search_cap`; day change resets |
| `claimSlot` | 10 in a window pass; the 11th refused with `retryAfterMs`; after 60 s the window resets; `n` of 8 then `n` of 3 refused |
| `rollup` | recomputes `creditsUsed` from the ledger, drift corrected; `reserved` rows older than 2 h settled at estimate; reactivates `paused_budget` sites when state is `ok` or `slow`; paging over 500 rows reschedules with a cursor |
| Daily guard **[P]** | `creditsToday` rolls at UTC midnight inside `reserve` (set the clock 23:59:59 then 00:00:01); `standard` refused above 144, `essential` allowed to 180, `optional` refused above 90; `operator` ignores the daily cap but not the total ceiling (`cap - 20`); `extract_cap` at the 16th `jsonExtract`; refund of yesterday's reservation does not lower today's counter; `dailyCapOverride` honoured; after `BUILD_PHASE_ENDS_AT` the cap is `min(30, ceil(spendable / daysLeft))`; the heaviest planned day (127 credits) passes without refusal |
| Kill switch | `paused` refuses `reserve`; alerts still send (SECURITY 13) |
| Balance sync **[P]** | `applyBalance` sets `effectiveUsed = max(creditsUsed, plan - remaining)`; stale sync (older than 36 h) ignored; `externalUsed` above 25 logs a breadcrumb; sync skipped when a run is `running` |

### 6.4 Alerts (BACKEND 8, SECURITY)
Eligibility matrix: only `severity === "high"` and `origin` `scan` or `demo`; seed origin never alerts; relevant to stack or `alertAll`; owner of the site; channel enabled and `connection: "active"`. Dedupe: `createAlertIfNeeded` twice creates one `alerts` row (unique index). Rate limit: 10 per owner per day (`MAX_ALERTS_PER_DAY`), the 11th is `skipped`. Retry ladder: attempt 1 now, 1 minute, 5 minutes, then `failed` (`MAX_ALERT_ATTEMPTS` 3). `sent` never regresses to `failed` or `pending` on a late replay. `sweepStalled` picks up stuck `pending` rows. `markAlert` redacts `ghp_`, `xoxb-`, `Bearer`.

### 6.5 Extraction (FLOWS 7)
Evidence quotes that are not substrings of the diff are dropped; `docs_only` forced to `low`; zero valid items falls back to `mergeSeverity(classify(diffText), "low")` with `extractionStatus: "failed"` and a fixed summary; severity is the max of items; `kind` of the top item with tie break `breaking`, `deprecation`, `behavior_change`, `new_api`, `docs_only`; `saveExtraction` replay is a no-op; items over `MAX_ITEMS_PER_CHANGE` truncated; a budget refusal leaves `pending` and the rules severity.

### 6.6 Queries and mutations
- Queries: visibility filter (owner A cannot see owner B's private site rows, `NOT_FOUND` vs `FORBIDDEN` as specified); `changes.list` by severity uses `by_severity_detected`; `stackOnly` with keywords and short pages; `changes.search` filters apply, empty and one-character queries return `[]`; `changes.get` without `changeDiffs`; `changes.unreadCount` counts `high` and `medium`, relevant, not acknowledged, among the latest 100 visible rows (see section 7).
- Mutations: quotas (6th add and 21st rescan throw `QUOTA_EXCEEDED`; day rollover resets), `COOLDOWN` within 60 s, `PAGE_LIMIT` at 13 selected pages, `INVALID_URL` table, `stacks.upsert` limits, `STATE_CONFLICT`, `seed.*` with `DEMO_ENABLED` unset throws `DEMO_DISABLED`, `seed.loadDemo` idempotent and at most 100 documents, `seed.simulateBreakingChange` returns the next `version` for each scenario.
- Return shapes (SECURITY 13): no public return contains `composioUserId`, `connectedAccountId`, `batchId`, `ledgerId`, `dedupeKey` or another owner's key. Test by walking each returned object recursively for those key names.
- Cron registry: `crons.ts` exports four jobs named `scan watched sites`, `budget rollup`, `prune old rows`, `sweep stalled work` with intervals 12 h, daily 06:17, daily 07:43, 15 min (the mock has no cron support [V], so this is a data check).
- HTTP: `t.fetch("/demo/changelog")` returns 200 with `Content-Type: text/html; charset=utf-8`, `Cache-Control: no-store`, `X-Robots-Tag: noindex`; 404 without a row; the body contains no user input.
- `maintenance.prune`: the retention table (DATA_MODEL 6), at most 500 rows per table per run, reschedules itself while work remains, never touches `running` runs, never deletes `creditLedger`.

### 6.7 Action tests with the fakes (`*.node.test.ts`)
| Action | Scenarios |
|---|---|
| `discoveryActions.discoverSite` | map result becomes selectable pages (candidate cap, same-registrable-domain filter); map failure marks `markDiscoveryFailed`; budget refusal ends `paused_budget` without a call |
| `discoveryActions.captureBaseline` | 1 to 3 pages use single scrapes; more than 3 use crawl with `includePaths`; crawl 429 backs off; result application is `mode: "baseline"`, so no `changes` rows (FR-BASE-2); ends `watching` |
| `scanActions.runSite` | normal scan: reserve estimate = page count, batch started with `maxConcurrency: 2`, `maxAge: 0`, tag; unchanged pages cost nothing more; changed pages schedule extraction spaced by `EXTRACT_STAGGER_MS`; one bad page does not abort the rest (NFR-7); `payment_required` sets exhausted and fails the run; a 429 then success consumes backoff time on fake timers; batch lost (404 on poll) fails the run (F11) |
| `scanActions.pollBatch` | poll window `POLL_WINDOW_MS` 4 min then reschedule `POLL_RESCHEDULE_MS`; follows the `next` URL; 3 consecutive poll failures end the invocation; `RUN_DEADLINE_MS` 30 min gives `partial` |
| `extractActions.extractChange` | success path; schema-invalid response is `failed`, no retry; timeouts retried in-action twice then through the sweeper; budget refusal keeps `pending`; request is a JSON scrape with no `changeTracking` format |
| `extractActions.findMigrationGuides` | only for `deprecation`, `breaking` with `affectedApi`, or `removed`; no `scrapeOptions`; `javascript:` and `data:` results dropped; at most `MAX_MIGRATION_LINKS` (3) saved; empty result is not an error; reuse of links within 7 days costs 0 **[P]** |
| `notifyActions.sendAlert` | GitHub issue and Slack message with the fake; toolkit version passed; 15 s timeout; 429 and 5xx rescheduled; 401 or 403 is `failed` with no retry; token redaction; body passes `alertBody` |
| `notifyActions.startConnect` and `refreshConnection` | link URL returned; status mapping table from API.md 5.4 (`ACTIVE`, `INITIATED`, `EXPIRED`, `FAILED`, `INACTIVE`, `REVOKED`); a second connect for the same owner and toolkit does not set `allowMultiple` |
| `withSentry` | a thrown error calls `captureException` once with tags `op`, `siteId`, `runId`, calls `flush(2000)`, and rethrows; a failing `flush` is swallowed; `BUDGET_EXCEEDED`, `RATE_LIMITED` after retries, `INVALID_URL` add a breadcrumb but are not captured as errors; budget trips send one `captureMessage` warning per site per day (checked against `sites.lastError`) |

---

## 7. Severity ranking tests

Severity has three layers (FLOWS 7.1): provisional rules, model result, fallback. Ranking is where users judge the product, so each rule is pinned.

### 7.1 Order and merge
`SEVERITY_ORDER = low < medium < high`. `mergeSeverity(a, b)` is the max: all 9 pairs; commutative; idempotent; `mergeSeverity(x, "low") === x`. The ranking helper used for sorting (`high` first, then `medium`, then `low`; ties by `detectedAt` descending) is tested with shuffled input, including equal timestamps.

### 7.2 `rules.classify(diffText)` (FLOWS 7.2, a design that is still **[U, design]**)
Input is the added and removed lines, lowercased. Precedence **[D]**: evaluate the more specific phrase first, so `will be removed` is `medium` (it is a warning, not a removal), and a bare `removed` is `high`. Without this, `will be removed` would match `removed` and rank high, which contradicts the table in FLOWS 7.2.

| Diff text (excerpt) | Expected | Reason |
|---|---|---|
| `+ **Breaking change:** the v1 endpoint now returns 410` | high | `breaking change` |
| `+ The /v1/users endpoint has been removed` | high | `removed` |
| `+ Basic auth is no longer supported` | high | `no longer supported` |
| `+ The legacy SDK is no longer available` | high | `no longer available` |
| `+ Clients must now send the API version header` | high | `must now` |
| `+ The /v1/users endpoint is deprecated` | medium | `deprecated` |
| `+ The /v1/users endpoint will be removed in March` | medium | `will be removed` (specific beats `removed`) |
| `+ \`userId\` is renamed to \`user_id\`` | medium | `renamed` |
| `+ We no longer recommend polling` | medium | `no longer` other use |
| `+ Added a new endpoint /v2/export` | low | no keyword |
| `+ Fixed a typo in the removed-items table header` | **[D]** medium or high, pick one and pin it | substring false positive; the first implementation will match; decide on day 2 whether `removed` needs word boundaries, then pin |
| `- Deprecated: use v2` (a removed line) | **[D]** pin | the PRD says matched on added and removed lines; a line that stops saying "deprecated" might mean the opposite; pin whichever you implement |
| `+ DEPRECATED` upper case | medium | lowercased |
| `+ Deprecation notice` | **[D]** low or medium | `deprecated` is not a substring of `deprecation`; decide on stems, then pin |
| `+ Breaking` + `+ deprecated` in one diff | high | highest wins |
| empty string | low | |
| 20,000 characters, keyword at the end | high | truncation does not hide it, or pin the opposite |
| keyword only inside context lines (unchanged) | low | context lines are not matched |

Run each case through `it.each`. Add a test that guards the three `**[D]**` rows so a later change to the matching rule fails loudly and the decision is written down.

### 7.3 Layers and overrides (FLOWS 7.1 to 7.4)
| Scenario | Expected severity and state |
|---|---|
| Insert a `changed` row | provisional `classify` result, `extractionStatus: "pending"`, never unrated |
| Valid extraction with items low, medium | change severity `medium` (max), all items still stored |
| Item `docs_only` and `high` from the model | forced to `low` |
| Item `high` with invented evidence quote | item dropped before the max is taken; severity from remaining items, or fallback |
| No valid items | `mergeSeverity(classify(diff), "low")` = the rules value, never below `low`; `kind: "other"`; `extractionStatus: "failed"` |
| Rules `low`, model `high` (valid evidence) | `high` (the model can raise) |
| Rules `high`, model `low` | **[D]** pin: `saveExtraction` takes the model value (layer 2), so the severity goes down; if the intent is that rules never lower, use `mergeSeverity`. FLOWS 7.1 says layer 2 is `max(items.severity)`; test what FLOWS says and flag the question |
| `removed` page | `high` by construction, skips all layers |
| `hidden` | `low` by construction |
| Extraction never completes (budget exhausted) | rules value, `pending`; an alert only if the rules value is `high` **and** `markExtractionFailed(final: true)` has run |
| Severity changes after first render | the same row updates in place (same `_id`), `by_severity_detected` reflects it |

### 7.4 What severity controls (FLOWS 7.3)
- Alerts: only `high`.
- `changes.list` with `severity` filter uses `by_severity_detected`; order `high` first.
- `changes.unreadCount`: relevant, not acknowledged, `high` or `medium`, among the latest 100 visible rows; the number is the real count (the UI caps the display at `99+`, tested in the component test, section 8).
- Migration search: triggered by `kind` (`deprecation`, `breaking`) with `affectedApi`, or by a `removed` change, not by severity alone: a `high` `new_api` change does not search.
- Relevance is independent of severity: a `low` relevant row and a `high` irrelevant row are both returned as the data says, and the badge reads `relevant`.

---

## 8. Frontend tests (Vitest + jsdom)
Kept small; the UI is mostly presentational.
- Convex client mocked with a stub provider that serves canned `useQuery` results.
- Components: severity badge (text and icon, not colour alone, FR-FEED-5), `SiteStatusChip` copy for each `SiteStatus` (UI 7.4), budget meter states (`ok`, `slow`, `manual_only`, `exhausted`, `daily_cap` **[P]**), unread badge `99+`, "demo data" label on seeded rows (FR-DEMO-1), diff view renders text only (a diff containing `<img onerror=...>` produces no element), keyboard shortcuts on `event.key` and `event.code` (UI accessibility section).
- Accessibility: axe on the 6 main routes in light and dark, zero serious violations (UI test plan; axe through Vitest, **[U]** which package).
- No `dangerouslySetInnerHTML` in `src/` (shell guard, section 11).
- Bundle: `dist/` contains no server-only variable name (SECURITY 13).

---

## 9. Typecheck, lint, guards

### 9.1 TypeScript
`strict: true` (NFR-13). Two projects: `tsconfig.json` for `src/` and `convex/tsconfig.json` for the backend. `convex/_generated` is committed, so `tsc` runs in CI with no Convex login [V BACKEND file layout]. Extra flags **[D]**: `noUncheckedIndexedAccess`, `noImplicitOverride`, `exactOptionalPropertyTypes` off (it fights Convex validators). Test files are typechecked too.

### 9.2 ESLint
Flat config, `typescript-eslint` recommended-type-checked, `eslint-plugin-react-hooks`, `max-warnings 0`. Project rules **[D]** (`no-restricted-imports` and `no-restricted-syntax`):

| Rule | Why |
|---|---|
| `src/**` must not import `convex/firecrawlClient`, `convex/lib/sentryNode`, `convex/lib/withSentry`, `convex/lib/alertBody`, `convex/lib/hash` | SECURITY import boundary, BACKEND layout rule 1 and 2 |
| Only `convex/firecrawlClient.ts` may import `firecrawl` or `@mendable/firecrawl-js` | single partner proof file; one place to change |
| Only `convex/notifyActions.ts` (and its helpers) may import `@composio/core` | same |
| Queries and mutations must not import Node-only modules | rule 1 and 2; also caught by Convex bundling, lint gives an earlier error |
| `console.log` forbidden in `convex/` except `console.warn` and `console.error` | logs must be structured (NFR-12) **[D]** |
| No `.skip` or `.only` in tests | keep CI honest |

### 9.3 Repo guards (shell, run in `npm run guards`)
| Script | Passes when | Own test |
|---|---|---|
| `scripts/check-no-extract.sh` | The removed structured-extraction path does not appear in `convex/` or `src/` (F23) | `check-no-extract.test.sh` plants the string in a temp tree and expects a non-zero exit, then runs on a clean tree and expects 0 |
| `scripts/check-secrets.sh` | Tracked files and `dist/` have no secret-shaped strings (Firecrawl `fc-` keys, `ghp_`, `xoxb-`, Sentry auth tokens, private keys) | `check-secrets.test.sh` plants a fake key in a fixture and expects failure; the clean tree passes. The planted value is built from parts in the test, so the test file itself does not trip the guard |
| No raw HTML | `dangerouslySetInnerHTML` absent in `src/` | inline `rg` check |
| Bundle | `dist/` has no server env var name (`FIRECRAWL_API_KEY`, `COMPOSIO_API_KEY`, `SENTRY_AUTH_TOKEN`) | runs after `npm run build` |
| `.env.example` | has placeholders only, every variable read by code has an entry | small Vitest test comparing `process.env.X` names found by `rg` against the file **[D]** |

---

## 10. Manual tests

### 10.1 Contract smoke (day 1, about 13 credits, set `settings.paused` to avoid scans)
Follows ARCHITECTURE 9 and API.md section 8; extends it with the credit checks in CREDIT_BUDGET section 12. Record real bodies in `docs/firecrawl-samples/`, keys removed.

| # | Step | Expected | Credits |
|---|---|---|---|
| 1 | `GET /v2/team/credit-usage` | `remainingCredits`, `planCredits`, period dates | 0 **[U]** |
| 2 | Map the demo site root | list of URLs | 1 |
| 3 | Scrape the demo page with `changeTracking` (tag `driftwatch-demo`), twice | `new` then `same`, `previousScrapeAt` null then set | 2 |
| 4 | `seed.simulateBreakingChange("deprecation")`, scrape again with `maxAge: 0` | `changed`, `diff.text` and `diff.json` present | 1 |
| 5 | JSON scrape of the changed page | items matching the schema | 5 |
| 6 | Search `"<library> migration guide"`, `limit: 5` | links, `data.web` | 2 |
| 7 | Batch scrape 2 URLs, poll status | `creditsUsed` 2, shape recorded | 2 |
| 8 | Credit usage again | drop of 13 (ledger drift visible) | 0 |
| 9 | Composio: issue in a scratch repo, message in a test channel | record `data` shape: issue `html_url`, Slack `ts` | 0 |
| 10 | Sentry: throw inside a test action | one event arrives; else apply the API.md 6.2 fallback | 0 |
| 11 | `convex deploy` to a dev deployment, call `GET /demo/changelog` on the `.convex.site` URL | 200 HTML | 0 |
| 12 | Static check that `@sentry/node` initializes in a Node action | no import error | 0 |

### 10.2 Demo checklist (run on Dec 18 and again on Dec 20; at most about 20 credits per run)
Precondition: deployed app, demo enabled, all environment variables set, `budget.status` state `ok`, `creditsToday` below 100.

1. Open the live URL in a clean browser profile. First paint of the feed under 1.5 s with seeded data (NFR-3); the "demo data" label is visible (FR-DEMO-1).
2. Load the demo workspace: the first visible diff in under 2 minutes from a fresh `ownerKey` (NFR-14).
3. Add a real documentation site. Discovery returns candidate pages; select up to 8; baseline completes; status shows `watching`. No change rows appear for the baseline (FR-BASE-2).
4. Open settings: the credit meter shows the month figure and today's figure; the numbers match `npx convex run budget:status '{}'`.
5. On the demo site, run each scenario in turn through the UI or `seed.simulateBreakingChange`, then press "Rescan": `deprecation`, `removal`, `rename`, `new_api`, `noise`. Expect: first four create a change within 90 s (NFR-4); `noise` creates none ("suppressed").
6. A `high` change: severity badge, summary, evidence quote is visible in the diff, migration links appear after the search step, and a GitHub issue and a Slack message arrive (open both). The issue body has no raw HTML and no mention syntax that pings a channel.
7. Re-press "Rescan" immediately: `COOLDOWN` message, no new credits (ledger unchanged).
8. Acknowledge a change: the unread badge drops without a reload (NFR-3, reactive).
9. Stack filter: set a stack with a keyword that matches one change; "Only my stack" filters to it; the relevance badge shows.
10. Search the feed for a word in a summary; a one-character query shows the empty state.
11. Open the page on a 360 px viewport and with keyboard only; tab order, focus ring, `/` and `[` shortcuts work (UI accessibility).
12. Failure drills (each must show a friendly state and no crash; check Sentry gets an event where expected):
    - set `settings.paused = true`: rescan shows the budget message, alerts for an existing change still send;
    - set `dailyCapOverride` to 1 **[P]**: rescan shows "daily limit";
    - disconnect the Slack channel in Composio: alert is `failed`, GitHub still sent, the UI shows the failed channel;
    - rename the Firecrawl key in the environment to a wrong value: scan ends `failed`, status chip shows the error, Sentry receives the event, then restore the key.
13. After the run: `creditLedger` rows match the credits drop in the Firecrawl dashboard within a few credits; `settings.creditsUsed` below the plan figure for the day (CREDIT_BUDGET 8).
14. Write the result into the build log (date, steps passed, credits spent, no secrets).

### 10.3 Pre-submission (Dec 20, before 11:59 PM PT)
- `npm run verify` is green on the commit being deployed; the deployed commit equals `main`.
- The repo is public, `hackathon.md` exists with all labels in order, the partner evidence lines point at real files (`convex/firecrawlClient.ts` for Firecrawl, `convex/notifyActions.ts` for Composio, `lib/sentryNode.ts` and `src/main.tsx` for Sentry, `convex/schema.ts` for Convex), no secrets, no emails.
- `scripts/check-secrets.sh` passes on the tree and on `dist/`.
- The live URL loads in a private window with no extension; the demo path in 10.2 steps 2 to 6 works one more time.
- Spend: `budget.status` says used is under 600 (the soft target), with the hard stop at 850.

---

## 11. CI workflow

`.github/workflows/ci.yml` (it counts as partner evidence only for tooling; it deploys nothing, needs no secrets, and never calls a partner API):

```yaml
name: ci
on:
  push:
    branches: [main]
  pull_request:
permissions:
  contents: read
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true
jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run typecheck
      - run: npm run lint
      - run: bash scripts/check-no-extract.test.sh && bash scripts/check-secrets.test.sh
      - run: npm run guards
      - run: npm run test:coverage
      - run: npm run build
      - run: bash scripts/check-secrets.sh dist
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: coverage
          path: coverage
          retention-days: 7
```
Notes:
- Node 22 matches `node.nodeVersion` in `convex.json`, which accepts `"22"`, `"24"`, `"26"` [V per API.md]. Composio needs Node 22.22.3 or newer [V per API.md]; use `node-version: "22"` and confirm the resolved version is at least that, or pin `22.22.3` **[U]**.
- Action versions (`@v4`) are **[U]**; check the current major versions when creating the file.
- No secrets and no `CONVEX_DEPLOY_KEY`: CI does not deploy. Deploys are manual (`npx convex deploy` from the builder's machine), which keeps secrets out of automation. `convex-test` needs no backend.
- The fork-PR case is safe because the workflow reads no secret.
- Run time target: under 4 minutes (install about 1 minute, tests about 1 minute, build about 1 minute).
- Failing the build on the removed endpoint string (F23) and on secrets are CI steps, not only local ones.
- If the free GitHub minutes are a concern **[U]** (public repos are free, private repos have a monthly limit): the repo must be public for the event, so minutes are not a constraint.

---

## 12. Coverage targets

Measured with `vitest run --coverage` (v8). Numbers are targets for the event, not a vanity metric: the goal is that every money, integrity and ranking path is covered.

| Area | Lines | Branches | Why |
|---|---|---|---|
| `convex/lib/**` pure libraries (`normalizeUrl`, `diffFilter`, `rules`, `relevance`, `retry`, `creditCosts`, `alertBody`, `extractSchema`) | 95% | 90% | cheap, deterministic, security relevant |
| `convex/budget.ts` | 95% | 90% | credits are the only thing that can stop the demo |
| `convex/scan.ts` (`applyPageResult`, `finishRun`, locks) | 90% | 85% | every row of the decision table |
| `convex/changes.ts`, `convex/sites.ts`, `convex/notify.ts`, `convex/stacks.ts`, `convex/seed.ts` | 85% | 75% | visibility and quota rules |
| `convex/*Actions.ts`, `firecrawlClient.ts`, `withSentry.ts` | 80% | 70% | exercised with fakes; branches for network failures are hard to reach |
| `src/**` | 60% | 50% | UI is exercised manually (10.2); focus on logic components |
| Overall | 80% | 70% | |

Thresholds in `vitest.config.ts` (`coverage.thresholds`, per glob for the first four rows) fail CI when missed. If a target blocks the deadline, lower the number in the config in the same commit as the reason in the message; do not delete the test. Exclusions: `_generated`, test helpers, `main.tsx`. Not measurable here: cron wiring, text search ranking and real limits (the mock does not implement them, section 2.4), which the manual checks cover.

Mutation of the budget rules by hand: after writing the budget tests, change each boundary constant by one (`CREDIT_RESERVE` 150 to 149, `<=` to `<`, `MAX_SEARCHES_PER_DAY` 6 to 7) and confirm a test fails. That is a five-minute check and is worth more than another percent of coverage.

---

## 13. Order of work and open items

### 13.1 Order
| Day | Write first |
|---|---|
| Dec 16 | Scaffold with `vitest.config.ts`, `convex/test/modules.ts`, a passing empty `convexTest` test, the CI file, `check-no-extract.sh`, `check-secrets.sh`; `normalizeUrl`, `rules`, `creditCosts`, `retry`; the contract smoke and the captured samples |
| Dec 17 | `applyPageResult` table, locks, budget (with the daily guard), `fakeFirecrawl`, `scanActions` happy path and 429, `firecrawlClient` mapping |
| Dec 18 | Extraction and severity layers, alerts with `fakeComposio`, `withSentry`, queries and quotas, first demo checklist run |
| Dec 19 | Frontend component tests and axe, coverage gaps, budget boundary mutation check |
| Dec 20 | Pre-submission checks (10.3), final demo run, `npm run verify` green |

### 13.2 Unverified in this file
- `convex-test` helper details beyond the cited page: the `server.deps.inline` setting and whether `import.meta.glob` accepts a negated pattern in the installed Vite.
- Package name of the Firecrawl SDK (`firecrawl` vs `@mendable/firecrawl-js`).
- Composio `tools.execute` argument placement, slugs and result shapes.
- Whether system tables (`_scheduled_functions`) can be read inside `convex-test`.
- Vitest major version (the `projects` form needs Vitest 4 [V Convex docs]; older versions use `environmentMatchGlobs`).
- Versions of GitHub Actions and the exact Node 22 patch.
- Which accessibility test package, and `fast-check` for property tests.
- Keyword rules in section 7.2 that depend on decisions not yet made (marked **[D]**).

### 13.3 Questions this file raises for the other specs
1. FLOWS 7.1 says layer 2 is `max(items.severity)` with no floor from the rules. Should a model result below the rules value be allowed to lower the provisional severity? Section 7.3 pins what FLOWS says.
2. `rules.classify` precedence between `will be removed` and `removed` (section 7.2) is not stated in FLOWS 7.2.
3. Hard-coded sleeps inside actions are driven by fake timers in tests. `withBackoff` must take its sleep function from `setTimeout` (not a captured reference at import time) or fake timers will not see it.

Sources read on 2026-12-15: docs.convex.dev/testing/convex-test (setup, limitations, scheduled functions, HTTP actions, multiple environments), docs.firecrawl.dev/features/change-tracking, /billing, /api-reference/errors, /sdks/node; the other files in `docs/`.
