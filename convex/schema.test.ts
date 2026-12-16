import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "./schema";
import { modules } from "./test/modules.helper";

const TABLES = [
  "owners",
  "sites",
  "pages",
  "snapshots",
  "changes",
  "changeDiffs",
  "acks",
  "stacks",
  "alertChannels",
  "alerts",
  "scanRuns",
  "creditLedger",
  "settings",
  "demoPages",
].sort();

const item = {
  kind: "breaking" as const,
  severity: "high" as const,
  title: "Limit lowered",
  evidenceQuote: "4 MiB",
};

describe("schema", () => {
  it("defines exactly the documented tables", () => {
    expect(Object.keys(schema.tables).sort()).toEqual(TABLES);
  });

  it("loads in convex-test and accepts valid rows across linked tables", async () => {
    const t = convexTest(schema, modules);
    const result = await t.run(async (ctx) => {
      const now = 1797408000000;
      const siteId = await ctx.db.insert("sites", {
        ownerKey: "system",
        name: "Convex",
        rootUrl: "https://docs.convex.dev",
        host: "convex.dev",
        status: "watching",
        ignorePatterns: [],
        alertAll: false,
        scanIntervalHours: 12,
        nextScanAt: now,
        changeTag: "driftwatch-prod",
        isDemo: false,
      });
      const pageId = await ctx.db.insert("pages", {
        siteId,
        url: "https://docs.convex.dev/limits",
        source: "preset",
        rankScore: 0,
        selected: true,
        muted: false,
        pageStatus: "ok",
        suppressedChanges: 0,
        consecutiveErrors: 0,
      });
      const runId = await ctx.db.insert("scanRuns", {
        siteId,
        trigger: "cron",
        status: "running",
        startedAt: now,
        pagesTotal: 1,
        appliedCount: 0,
        counts: { new: 0, same: 0, changed: 0, removed: 0, error: 0 },
        creditsEstimated: 1,
      });
      const changeId = await ctx.db.insert("changes", {
        siteId,
        pageId,
        runId,
        ownerKey: "system",
        siteName: "Convex",
        pageUrl: "https://docs.convex.dev/limits",
        dedupeKey: "abc",
        origin: "scan",
        kind: "breaking",
        severity: "high",
        title: "Limit lowered",
        summary: "",
        items: [item],
        droppedItems: 0,
        extractionStatus: "ok",
        extractionAttempts: 1,
        diffPreview: "",
        diffTruncated: false,
        migrationLinks: [{ url: "https://example.com" }],
        searchText: "Limit lowered scheduler",
        detectedAt: now,
      });
      await ctx.db.insert("changeDiffs", {
        changeId,
        diffText: "@@",
        diffJson: { files: [] },
      });
      await ctx.db.insert("snapshots", {
        pageId,
        siteId,
        kind: "baseline",
        contentHash: "h",
        excerpt: "x",
        changeStatus: "new",
        scannedAt: now,
      });
      const channelId = await ctx.db.insert("alertChannels", {
        ownerKey: "k",
        type: "github",
        target: "a/b",
        composioUserId: "dw_k",
        connection: "none",
        enabled: true,
        alertsToday: 0,
        quotaDay: "2026-12-16",
      });
      await ctx.db.insert("alerts", {
        changeId,
        channelId,
        status: "pending",
        attempts: 0,
        createdAt: now,
      });
      await ctx.db.insert("acks", { ownerKey: "k", changeId, at: now });
      await ctx.db.insert("stacks", {
        ownerKey: "k",
        items: [{ siteId, keywords: ["cron"] }],
        updatedAt: now,
      });
      await ctx.db.insert("owners", {
        ownerKey: "k",
        createdAt: now,
        lastSeenAt: now,
        addsToday: 0,
        rescansToday: 0,
        quotaDay: "2026-12-16",
      });
      const ledgerId = await ctx.db.insert("creditLedger", {
        op: "jsonExtract",
        credits: 5,
        state: "reserved",
        runId,
        at: now,
      });
      await ctx.db.insert("settings", {
        key: "global",
        creditCap: 1000,
        creditReserve: 150,
        creditsUsed: 0,
        searchesToday: 0,
        searchDay: "2026-12-16",
        dayKey: "2026-12-16",
        creditsToday: 0,
        extractsToday: 0,
        paused: false,
        scrapeWindowStart: 0,
        scrapeWindowCount: 0,
      });
      await ctx.db.insert("demoPages", {
        slug: "changelog",
        html: "<html></html>",
        version: 1,
        updatedAt: now,
      });

      const byDedupe = await ctx.db
        .query("changes")
        .withIndex("by_dedupe", (q) => q.eq("dedupeKey", "abc"))
        .unique();
      const byRun = await ctx.db
        .query("creditLedger")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .collect();
      const due = await ctx.db
        .query("sites")
        .withIndex("by_due", (q) => q.eq("status", "watching").lte("nextScanAt", now))
        .collect();
      return {
        found: byDedupe?._id === changeId,
        ledger: byRun[0]?._id === ledgerId,
        due: due.length,
      };
    });
    expect(result).toEqual({ found: true, ledger: true, due: 1 });
  });

  it("supports the search index with filter fields", async () => {
    const t = convexTest(schema, modules);
    const hits = await t.run(async (ctx) => {
      const siteId = await ctx.db.insert("sites", {
        ownerKey: "system",
        name: "S",
        rootUrl: "https://s.dev",
        host: "s.dev",
        status: "watching",
        ignorePatterns: [],
        alertAll: false,
        scanIntervalHours: 12,
        nextScanAt: 0,
        changeTag: "driftwatch-prod",
        isDemo: false,
      });
      const pageId = await ctx.db.insert("pages", {
        siteId,
        url: "https://s.dev/a",
        source: "map",
        rankScore: 1,
        selected: true,
        muted: false,
        pageStatus: "ok",
        suppressedChanges: 0,
        consecutiveErrors: 0,
      });
      await ctx.db.insert("changes", {
        siteId,
        pageId,
        ownerKey: "system",
        siteName: "S",
        pageUrl: "https://s.dev/a",
        dedupeKey: "d",
        origin: "seed",
        kind: "other",
        severity: "low",
        title: "t",
        summary: "",
        items: [],
        droppedItems: 0,
        extractionStatus: "skipped",
        extractionAttempts: 0,
        diffPreview: "",
        diffTruncated: false,
        migrationLinks: [],
        searchText: "scheduler argument limit",
        detectedAt: 1,
      });
      return ctx.db
        .query("changes")
        .withSearchIndex("search_text", (q) =>
          q.search("searchText", "sched").eq("severity", "low").eq("siteId", siteId),
        )
        .take(25);
    });
    expect(hits).toHaveLength(1);
  });

  it("rejects invalid documents", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.run((ctx) =>
        ctx.db.insert("demoPages", {
          slug: "x",
          html: "",
          version: "1" as unknown as number,
          updatedAt: 0,
        }),
      ),
    ).rejects.toThrow();
    await expect(
      t.run((ctx) =>
        ctx.db.insert("alertChannels", {
          ownerKey: "k",
          type: "email" as unknown as "github",
          target: "a",
          composioUserId: "dw_k",
          connection: "none",
          enabled: true,
          alertsToday: 0,
          quotaDay: "d",
        }),
      ),
    ).rejects.toThrow();
  });
});
