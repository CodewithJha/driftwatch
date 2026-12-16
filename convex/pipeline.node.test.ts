import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { FirecrawlError } from "./firecrawlClient";
import { fake } from "./test/fakeFirecrawl.helper";
import {
  OWNER,
  TAG,
  insertOwner,
  insertPage,
  insertRun,
  insertSite,
  newT,
  scheduledNames,
} from "./test/fixtures.helper";

vi.mock("./firecrawlClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./firecrawlClient")>()),
  ...(await import("./test/fakeFirecrawl.helper")).fake.surface,
}));

const ROOT = "https://docs.example.com/";
const LOG = "https://docs.example.com/changelog";
const BLOG = "https://docs.example.com/blog/release-notes";
const API = "https://docs.example.com/api/migration";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
  vi.stubEnv("CHANGE_TAG", TAG);
  vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-placeholder");
  fake.reset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function world() {
  const t = newT();
  await insertOwner(t);
  await t.mutation(internal.budget.init, {});
  return t;
}
const site = (t: Awaited<ReturnType<typeof world>>, id: Id<"sites">) => t.run((c) => c.db.get(id));
const pagesOf = (t: Awaited<ReturnType<typeof world>>, id: Id<"sites">) =>
  t.run((c) =>
    c.db
      .query("pages")
      .withIndex("by_site", (q) => q.eq("siteId", id))
      .collect(),
  );
const runsOf = (t: Awaited<ReturnType<typeof world>>) =>
  t.run((c) => c.db.query("scanRuns").collect());
const changesOf = (t: Awaited<ReturnType<typeof world>>) =>
  t.run((c) => c.db.query("changes").collect());

describe("discoverSite", () => {
  it("maps, ranks same-site links and moves the site to needs_selection", async () => {
    const t = await world();
    fake.mapLinks = [
      { url: LOG, title: "Changelog" },
      { url: BLOG },
      { url: "https://other.org/changelog" },
      { url: "not a url" },
    ];
    const { siteId } = await t.mutation(api.sites.add, { ownerKey: OWNER, url: ROOT });
    await t.action(internal.discoveryActions.discoverSite, { siteId });
    expect((await site(t, siteId))?.status).toBe("needs_selection");
    const urls = (await pagesOf(t, siteId)).map((p) => p.url).sort();
    expect(urls).toEqual([BLOG, LOG].sort());
    expect(fake.count("mapSite")).toBe(1);
  });

  it("falls back to the root page with a note when nothing is found", async () => {
    const t = await world();
    const { siteId } = await t.mutation(api.sites.add, { ownerKey: OWNER, url: ROOT });
    await t.action(internal.discoveryActions.discoverSite, { siteId });
    const s = await site(t, siteId);
    expect(s?.status).toBe("needs_selection");
    expect(s?.lastError ?? s?.discoveryNote).toBeDefined();
    expect((await pagesOf(t, siteId)).map((p) => p.url)).toEqual([ROOT]);
  });

  it("marks discovery failed and records zero credits on a network error", async () => {
    const t = await world();
    const { siteId } = await t.mutation(api.sites.add, { ownerKey: OWNER, url: ROOT });
    fake.failNext("mapSite", new FirecrawlError("network", "offline"));
    await t.action(internal.discoveryActions.discoverSite, { siteId });
    expect((await site(t, siteId))?.status).toBe("error");
    const ledger = await t.run((c) => c.db.query("creditLedger").collect());
    expect(ledger.every((l) => l.state === "settled" && l.reportedCredits === 0)).toBe(true);
  });

  it.each([
    ["timeout", new FirecrawlError("timeout", "timed out")],
    ["5xx", new FirecrawlError("server", "bad gateway", { status: 502 })],
  ])("refunds the reserved credit on a %s error", async (_name, err) => {
    const t = await world();
    const { siteId } = await t.mutation(api.sites.add, { ownerKey: OWNER, url: ROOT });
    fake.failNext("mapSite", err);
    await t.action(internal.discoveryActions.discoverSite, { siteId });
    expect((await site(t, siteId))?.status).toBe("error");
    const ledger = await t.run((c) => c.db.query("creditLedger").collect());
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ state: "settled", reportedCredits: 0 });
    const status = await t.query(api.budget.status, {});
    expect(status.used).toBe(0);
    expect(status.creditsToday).toBe(0);
  });

  it("keeps the credit spent when Firecrawl rejects the request", async () => {
    const t = await world();
    const { siteId } = await t.mutation(api.sites.add, { ownerKey: OWNER, url: ROOT });
    fake.failNext("mapSite", new FirecrawlError("bad_request", "nope", { status: 400 }));
    await t.action(internal.discoveryActions.discoverSite, { siteId });
    const ledger = await t.run((c) => c.db.query("creditLedger").collect());
    expect(ledger[0]).toMatchObject({ state: "reserved", credits: 1 });
    expect((await t.query(api.budget.status, {})).used).toBe(1);
  });

  it("does nothing for a site that is not discovering", async () => {
    const t = await world();
    const siteId = await insertSite(t);
    await t.action(internal.discoveryActions.discoverSite, { siteId });
    expect(fake.count("mapSite")).toBe(0);
  });
});

describe("captureBaseline", () => {
  it("scrapes up to three pages one by one and starts watching", async () => {
    const t = await world();
    fake.pages.set(LOG, "Changelog v1");
    fake.pages.set(BLOG, "Blog v1");
    const siteId = await insertSite(t, { status: "baselining" });
    await insertPage(t, siteId, { url: LOG, pageStatus: "pending", lastContentHash: undefined });
    await insertPage(t, siteId, { url: BLOG, pageStatus: "pending", lastContentHash: undefined });
    await t.action(internal.discoveryActions.captureBaseline, { siteId });
    expect(fake.count("scrapeWithTracking")).toBe(2);
    expect((await site(t, siteId))?.status).toBe("watching");
    expect((await pagesOf(t, siteId)).every((p) => p.lastContentHash !== undefined)).toBe(true);
    expect(await changesOf(t)).toEqual([]);
    expect((await runsOf(t))[0]).toMatchObject({ status: "done", trigger: "baseline" });
  });

  it("uses a crawl for more than three pages and finishes through pollBatch", async () => {
    const t = await world();
    const siteId = await insertSite(t, { status: "baselining" });
    for (let i = 0; i < 4; i++) {
      const url = ROOT + "changelog/" + String(i);
      fake.pages.set(url, "page " + String(i));
      await insertPage(t, siteId, { url, pageStatus: "pending", lastContentHash: undefined });
    }
    await t.action(internal.discoveryActions.captureBaseline, { siteId });
    expect(fake.count("crawlBaseline")).toBe(1);
    expect(fake.count("scrapeWithTracking")).toBe(0);
    const [run] = await runsOf(t);
    expect(run?.jobKind).toBe("crawl");
    await t.action(internal.scanActions.pollBatch, { runId: run!._id, attempt: 0 });
    expect((await site(t, siteId))?.status).toBe("watching");
    expect(await changesOf(t)).toEqual([]);
  });

  it("fails the baseline when every scrape fails", async () => {
    const t = await world();
    const siteId = await insertSite(t, { status: "baselining" });
    await insertPage(t, siteId, { url: LOG, pageStatus: "pending", lastContentHash: undefined });
    await t.action(internal.discoveryActions.captureBaseline, { siteId });
    expect((await site(t, siteId))?.status).toBe("error");
    expect((await runsOf(t))[0]?.status).toBe("failed");
  });

  it("reschedules once when another scan holds the lock", async () => {
    const t = await world();
    const siteId = await insertSite(t, { status: "baselining" });
    await insertPage(t, siteId, { url: LOG, pageStatus: "pending", lastContentHash: undefined });
    await insertRun(t, siteId);
    await t.action(internal.discoveryActions.captureBaseline, { siteId });
    expect(fake.count("scrapeWithTracking")).toBe(0);
    expect(await scheduledNames(t)).toContain("discoveryActions:captureBaseline");
  });
});

describe("runSite and pollBatch", () => {
  async function watched() {
    const t = await world();
    fake.pages.set(LOG, "The /v1/users endpoint is live");
    fake.pages.set(BLOG, "Blog v1");
    const siteId = await insertSite(t, { status: "baselining" });
    await insertPage(t, siteId, { url: LOG, pageStatus: "pending", lastContentHash: undefined });
    await insertPage(t, siteId, { url: BLOG, pageStatus: "pending", lastContentHash: undefined });
    await t.action(internal.discoveryActions.captureBaseline, { siteId });
    return { t, siteId };
  }
  const rescan = async (t: Awaited<ReturnType<typeof world>>, siteId: Id<"sites">) => {
    vi.advanceTimersByTime(120_000);
    const { runId } = await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId });
    await t.action(internal.scanActions.runSite, { siteId, runId: runId! });
    await t.action(internal.scanActions.pollBatch, { runId: runId!, attempt: 0 });
    return runId!;
  };

  it("records no change when nothing moved", async () => {
    const { t, siteId } = await watched();
    const runId = await rescan(t, siteId);
    expect(fake.count("startBatchTracking")).toBe(1);
    expect(await changesOf(t)).toEqual([]);
    expect(await t.run((c) => c.db.get(runId))).toMatchObject({
      status: "done",
      counts: { same: 2 },
    });
  });

  it("records a change for a changed page and schedules extraction", async () => {
    const { t, siteId } = await watched();
    fake.pages.set(LOG, "The /v1/users endpoint is deprecated and removed on 2027-01-01");
    await rescan(t, siteId);
    const changes = await changesOf(t);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ extractionStatus: "pending", pageUrl: LOG });
    expect(await scheduledNames(t)).toContain("extractActions:extractChange");
  });

  it("does not start a second batch for a run that already has one", async () => {
    const { t, siteId } = await watched();
    vi.advanceTimersByTime(120_000);
    const { runId } = await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId });
    await t.action(internal.scanActions.runSite, { siteId, runId: runId! });
    await t.action(internal.scanActions.runSite, { siteId, runId: runId! });
    expect(fake.count("startBatchTracking")).toBe(1);
  });

  it("fails the run with 'batch lost' when the job is unknown", async () => {
    const { t, siteId } = await watched();
    vi.advanceTimersByTime(120_000);
    const { runId } = await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId });
    await t.action(internal.scanActions.runSite, { siteId, runId: runId! });
    fake.jobs.clear();
    await t.action(internal.scanActions.pollBatch, { runId: runId!, attempt: 0 });
    expect(await t.run((c) => c.db.get(runId!))).toMatchObject({
      status: "failed",
      error: "batch lost",
    });
  });

  it("reschedules polling while the job is still scraping", async () => {
    const { t, siteId } = await watched();
    vi.advanceTimersByTime(120_000);
    const { runId } = await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId });
    await t.action(internal.scanActions.runSite, { siteId, runId: runId! });
    for (const job of fake.jobs.values()) job.status = "scraping";
    const poll = t.action(internal.scanActions.pollBatch, { runId: runId!, attempt: 0 });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await poll;
    expect((await t.run((c) => c.db.get(runId!)))?.status).toBe("running");
    expect(await scheduledNames(t)).toContain("scanActions:pollBatch");
  });

  it("fails the run when the batch job failed", async () => {
    const { t, siteId } = await watched();
    vi.advanceTimersByTime(120_000);
    const { runId } = await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId });
    await t.action(internal.scanActions.runSite, { siteId, runId: runId! });
    for (const job of fake.jobs.values()) job.status = "failed";
    await t.action(internal.scanActions.pollBatch, { runId: runId!, attempt: 0 });
    expect((await t.run((c) => c.db.get(runId!)))?.status).toBe("failed");
  });
});

describe("extractChange and findMigrationGuides", () => {
  async function pending() {
    const t = await world();
    const siteId = await insertSite(t);
    const pageId = await insertPage(t, siteId, { url: LOG });
    const changeId = await t.run(async (c) => {
      const id = await c.db.insert("changes", {
        siteId,
        pageId,
        ownerKey: "system",
        siteName: "Example Docs",
        pageUrl: LOG,
        dedupeKey: "d",
        origin: "scan",
        kind: "other",
        severity: "low",
        title: "Content changed on /changelog",
        summary: "",
        items: [],
        droppedItems: 0,
        extractionStatus: "pending",
        extractionAttempts: 0,
        diffPreview: "",
        diffTruncated: false,
        migrationLinks: [],
        searchText: "Content changed on /changelog",
        detectedAt: Date.now(),
      });
      await c.db.insert("changeDiffs", {
        changeId: id,
        diffText: "+ The /v1/users endpoint is removed",
      });
      return id;
    });
    return { t, changeId };
  }
  const goodJson = {
    summary: "Users endpoint removed",
    items: [
      {
        kind: "breaking",
        severity: "high",
        title: "Users endpoint removed",
        affectedApi: "/v1/users",
        evidenceQuote: "The /v1/users endpoint is removed",
      },
      { kind: "new_api", severity: "low", title: "Invented", evidenceQuote: "never on the page" },
    ],
  };

  it("extracts, drops invented quotes and finds migration guides", async () => {
    const { t, changeId } = await pending();
    fake.jsonResult = goodJson;
    fake.guides = [
      { url: "https://docs.example.com/migrate", title: "Migrate" },
      { url: "javascript:alert(1)" },
    ];
    await t.action(internal.extractActions.extractChange, { changeId });
    const c = await t.run((ctx) => ctx.db.get(changeId));
    expect(c).toMatchObject({
      extractionStatus: "ok",
      severity: "high",
      kind: "breaking",
      droppedItems: 1,
    });
    expect(c?.items).toHaveLength(1);
    expect(await scheduledNames(t)).toContain("extractActions:findMigrationGuides");
    await t.action(internal.extractActions.findMigrationGuides, { changeId });
    expect((await t.run((ctx) => ctx.db.get(changeId)))?.migrationLinks).toEqual([
      { url: "https://docs.example.com/migrate", title: "Migrate" },
    ]);
    expect(fake.count("searchGuides")).toBe(1);
  });

  it("extracts only once for repeated calls", async () => {
    const { t, changeId } = await pending();
    fake.jsonResult = goodJson;
    await t.action(internal.extractActions.extractChange, { changeId });
    await t.action(internal.extractActions.extractChange, { changeId });
    expect(fake.count("scrapeJson")).toBe(1);
  });

  it("leaves the change pending after an upstream failure and falls back after the last attempt", async () => {
    const { t, changeId } = await pending();
    fake.failNext("scrapeJson", new FirecrawlError("server", "boom"));
    await t.action(internal.extractActions.extractChange, { changeId });
    expect((await t.run((ctx) => ctx.db.get(changeId)))?.extractionStatus).toBe("pending");
    fake.jsonResult = { summary: "", items: [] };
    await t.action(internal.extractActions.extractChange, { changeId });
    expect((await t.run((ctx) => ctx.db.get(changeId)))?.extractionStatus).toBe("failed");
  });

  it("a failed guide search still saves and does not throw", async () => {
    const { t, changeId } = await pending();
    fake.jsonResult = goodJson;
    await t.action(internal.extractActions.extractChange, { changeId });
    fake.failNext("searchGuides", new FirecrawlError("server", "down"));
    await t.action(internal.extractActions.findMigrationGuides, { changeId });
    expect((await t.run((ctx) => ctx.db.get(changeId)))?.migrationLinks).toEqual([]);
  });
});

describe("end to end", () => {
  it("goes from add to a searchable, extracted change with migration links", async () => {
    const t = await world();
    fake.pages.set(LOG, "The /v1/users endpoint is live");
    fake.pages.set(API, "Migration notes");
    fake.mapLinks = [{ url: LOG, title: "Changelog" }, { url: API }];
    const { siteId } = await t.mutation(api.sites.add, { ownerKey: OWNER, url: ROOT });
    await t.action(internal.discoveryActions.discoverSite, { siteId });
    const pages = await pagesOf(t, siteId);
    await t.mutation(api.sites.selectPages, {
      ownerKey: OWNER,
      siteId,
      pageIds: pages.map((p) => p._id),
    });
    await t.action(internal.discoveryActions.captureBaseline, { siteId });
    expect((await site(t, siteId))?.status).toBe("watching");

    fake.pages.set(LOG, "The /v1/users endpoint is removed on 2027-01-01");
    vi.advanceTimersByTime(120_000);
    const { runId } = await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId });
    await t.action(internal.scanActions.runSite, { siteId, runId: runId! });
    await t.action(internal.scanActions.pollBatch, { runId: runId!, attempt: 0 });
    const [change] = await changesOf(t);
    expect(change).toBeDefined();

    fake.jsonResult = {
      summary: "Users endpoint removed",
      items: [
        {
          kind: "breaking",
          severity: "high",
          title: "Users endpoint removed",
          affectedApi: "/v1/users",
          evidenceQuote: "The /v1/users endpoint is removed on 2027-01-01",
        },
      ],
    };
    fake.guides = [{ url: API, title: "Migration" }];
    await t.action(internal.extractActions.extractChange, { changeId: change!._id });
    await t.action(internal.extractActions.findMigrationGuides, { changeId: change!._id });

    const list = await t.query(api.changes.list, {
      ownerKey: OWNER,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(list.page).toMatchObject([
      { severity: "high", kind: "breaking", extractionStatus: "ok" },
    ]);
    const detail = await t.query(api.changes.get, { ownerKey: OWNER, changeId: change!._id });
    expect(detail?.change.migrationLinks).toEqual([{ url: API, title: "Migration" }]);
    const hits = await t.query(api.changes.search, { ownerKey: OWNER, text: "users" });
    expect(hits.map((h) => h._id)).toEqual([change!._id]);
    expect(fake.count("scrapeJson")).toBe(1);
  });
});
