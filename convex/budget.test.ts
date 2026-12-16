import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import type { Id } from "./_generated/dataModel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import schema from "./schema";
import { modules } from "./test/modules.helper";

type Op = "map" | "crawl" | "scrape" | "batchScrape" | "jsonExtract" | "search";
type Priority = "essential" | "standard" | "optional";
type ReserveResult =
  { ok: true; ledgerId: Id<"creditLedger"> } | { ok: false; reason: string; retryAfterMs?: number };

const reserve = makeFunctionReference<
  "mutation",
  { op: Op; estimate: number; priority: Priority; ref?: string },
  ReserveResult
>("budget:reserve");
const record = makeFunctionReference<
  "mutation",
  { ledgerId: Id<"creditLedger">; reportedCredits?: number },
  null
>("budget:record");
const claimSlot = makeFunctionReference<
  "mutation",
  { n: number },
  { ok: true } | { ok: false; retryAfterMs: number }
>("budget:claimSlot");
const init = makeFunctionReference<"mutation", Record<string, never>, { created: boolean }>(
  "budget:init",
);
const status = makeFunctionReference<
  "query",
  Record<string, never>,
  {
    used: number;
    spendable: number;
    state: string;
    dailyCap: number;
    creditsToday: number;
    dailyRemaining: number;
    extractsToday: number;
    searchesToday: number;
    overSoftTarget: boolean;
  }
>("budget:status");

const at = (iso: string) => vi.setSystemTime(new Date(iso));

async function setup(patch: Record<string, unknown> = {}) {
  const t = convexTest(schema, modules);
  await t.mutation(init, {});
  if (Object.keys(patch).length > 0) {
    await t.run(async (ctx) => {
      const s = await ctx.db.query("settings").first();
      await ctx.db.patch(s!._id, patch);
    });
  }
  return t;
}
const settings = (t: Awaited<ReturnType<typeof setup>>) =>
  t.run((ctx) => ctx.db.query("settings").first());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-12-17T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

describe("init", () => {
  it("creates the settings row once", async () => {
    const t = convexTest(schema, modules);
    expect(await t.mutation(init, {})).toEqual({ created: true });
    expect(await t.mutation(init, {})).toEqual({ created: false });
    const s = await settings(t);
    expect(s).toMatchObject({
      key: "global",
      creditCap: 1000,
      creditReserve: 150,
      creditsUsed: 0,
      dayKey: "2026-12-17",
    });
  });
});

describe("reserve", () => {
  it("allows 840 + 10 and refuses 841 + 10 without changing anything", async () => {
    const ok = await setup({ creditsUsed: 840, creditsToday: 0 });
    expect(
      (await ok.mutation(reserve, { op: "batchScrape", estimate: 10, priority: "essential" })).ok,
    ).toBe(true);
    expect((await settings(ok))?.creditsUsed).toBe(850);

    const refused = await setup({ creditsUsed: 841 });
    const r = await refused.mutation(reserve, {
      op: "batchScrape",
      estimate: 10,
      priority: "essential",
    });
    expect(r).toEqual({ ok: false, reason: "exhausted" });
    expect((await settings(refused))?.creditsUsed).toBe(841);
    expect(await refused.run((ctx) => ctx.db.query("creditLedger").collect())).toHaveLength(0);
  });

  it("writes a reserved ledger row and bumps both counters", async () => {
    const t = await setup();
    const r = await t.mutation(reserve, {
      op: "scrape",
      estimate: 3,
      priority: "standard",
      ref: "x".repeat(300),
    });
    expect(r.ok).toBe(true);
    const rows = await t.run((ctx) => ctx.db.query("creditLedger").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ op: "scrape", credits: 3, state: "reserved" });
    expect(rows[0]?.ref).toHaveLength(200);
    expect(await settings(t)).toMatchObject({ creditsUsed: 3, creditsToday: 3 });
  });

  it("of two concurrent reserves at 840 exactly one succeeds", async () => {
    const t = await setup({ creditsUsed: 840 });
    const results = await Promise.all([
      t.mutation(reserve, { op: "batchScrape", estimate: 6, priority: "essential" }),
      t.mutation(reserve, { op: "batchScrape", estimate: 6, priority: "essential" }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect((await settings(t))?.creditsUsed).toBe(846);
  });

  it("refuses while paused", async () => {
    const t = await setup({ paused: true });
    expect(await t.mutation(reserve, { op: "map", estimate: 1, priority: "essential" })).toEqual({
      ok: false,
      reason: "paused",
    });
  });

  it("applies the daily cap per priority", async () => {
    const t = await setup({ creditsToday: 47 });
    expect(
      (await t.mutation(reserve, { op: "scrape", estimate: 2, priority: "standard" })).ok,
    ).toBe(false);
    expect(
      (await t.mutation(reserve, { op: "scrape", estimate: 1, priority: "standard" })).ok,
    ).toBe(true);
    const o = await setup({ creditsToday: 29 });
    expect(
      await o.mutation(reserve, { op: "search", estimate: 2, priority: "optional" }),
    ).toMatchObject({ ok: false, reason: "daily_cap" });
    expect(
      (await o.mutation(reserve, { op: "scrape", estimate: 1, priority: "essential" })).ok,
    ).toBe(true);
  });

  it("reports the time to UTC midnight on a daily refusal", async () => {
    const t = await setup({ creditsToday: 60 });
    const r = await t.mutation(reserve, { op: "scrape", estimate: 1, priority: "essential" });
    expect(r).toMatchObject({ ok: false, reason: "daily_cap" });
    const ms = r.ok ? 0 : (r.retryAfterMs ?? 0);
    expect(Math.abs(ms - 14 * 3600_000)).toBeLessThan(1000);
  });

  it("honours dailyCapOverride", async () => {
    const t = await setup({ dailyCapOverride: 30, creditsToday: 30 });
    expect(
      await t.mutation(reserve, { op: "scrape", estimate: 1, priority: "essential" }),
    ).toMatchObject({ ok: false, reason: "daily_cap" });
  });

  it("rolls the day counters over at UTC midnight inside reserve", async () => {
    const t = await setup();
    at("2026-12-17T23:59:59Z");
    await t.mutation(reserve, { op: "batchScrape", estimate: 30, priority: "essential" });
    expect((await settings(t))?.creditsToday).toBe(30);
    at("2026-12-18T00:00:01Z");
    expect(
      (await t.mutation(reserve, { op: "batchScrape", estimate: 30, priority: "essential" })).ok,
    ).toBe(true);
    expect(await settings(t)).toMatchObject({
      dayKey: "2026-12-18",
      creditsToday: 30,
      creditsUsed: 60,
    });
  });

  it("caps searches at 6 per day and resets on the next day", async () => {
    const t = await setup();
    for (let i = 0; i < 6; i++) {
      expect(
        (await t.mutation(reserve, { op: "search", estimate: 2, priority: "essential" })).ok,
      ).toBe(true);
    }
    expect(await t.mutation(reserve, { op: "search", estimate: 2, priority: "essential" })).toEqual(
      { ok: false, reason: "search_cap" },
    );
    at("2026-12-18T00:00:01Z");
    expect(
      (await t.mutation(reserve, { op: "search", estimate: 2, priority: "essential" })).ok,
    ).toBe(true);
  });

  it("caps json extractions at 15 per day (the 16th gets extract_cap)", async () => {
    const t = await setup({ dailyCapOverride: 1000 });
    for (let i = 0; i < 15; i++) {
      expect(
        (await t.mutation(reserve, { op: "jsonExtract", estimate: 5, priority: "essential" })).ok,
      ).toBe(true);
    }
    expect(
      await t.mutation(reserve, { op: "jsonExtract", estimate: 5, priority: "essential" }),
    ).toEqual({ ok: false, reason: "extract_cap" });
  });

  it("lets a full 60-credit day through and refuses the next credit", async () => {
    const t = await setup();
    for (const n of [20, 20, 20]) {
      expect(
        (await t.mutation(reserve, { op: "batchScrape", estimate: n, priority: "essential" })).ok,
      ).toBe(true);
    }
    expect((await settings(t))?.creditsToday).toBe(60);
    expect(
      await t.mutation(reserve, { op: "batchScrape", estimate: 1, priority: "essential" }),
    ).toMatchObject({ ok: false, reason: "daily_cap" });
  });
});

describe("record", () => {
  async function reserved(t: Awaited<ReturnType<typeof setup>>, estimate: number) {
    const r = await t.mutation(reserve, { op: "batchScrape", estimate, priority: "essential" });
    if (!r.ok) throw new Error("reserve refused");
    return r.ledgerId;
  }

  it("replaces the estimate with the reported value", async () => {
    const t = await setup();
    const id = await reserved(t, 8);
    await t.mutation(record, { ledgerId: id, reportedCredits: 6 });
    expect(await settings(t)).toMatchObject({ creditsUsed: 6, creditsToday: 6 });
    expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
      state: "settled",
      reportedCredits: 6,
    });
  });

  it("charges the difference when the report is higher", async () => {
    const t = await setup();
    const id = await reserved(t, 2);
    await t.mutation(record, { ledgerId: id, reportedCredits: 5 });
    expect((await settings(t))?.creditsUsed).toBe(5);
  });

  it("refunds on 0 and keeps the estimate when omitted", async () => {
    const t = await setup();
    const a = await reserved(t, 5);
    const b = await reserved(t, 3);
    await t.mutation(record, { ledgerId: a, reportedCredits: 0 });
    await t.mutation(record, { ledgerId: b });
    expect(await settings(t)).toMatchObject({ creditsUsed: 3, creditsToday: 3 });
  });

  it("is idempotent", async () => {
    const t = await setup();
    const id = await reserved(t, 5);
    await t.mutation(record, { ledgerId: id, reportedCredits: 1 });
    await t.mutation(record, { ledgerId: id, reportedCredits: 0 });
    expect((await settings(t))?.creditsUsed).toBe(1);
  });

  it("does not refund yesterday's reservation to today's counter", async () => {
    const t = await setup();
    const id = await reserved(t, 10);
    at("2026-12-18T01:00:00Z");
    await t.mutation(reserve, { op: "scrape", estimate: 4, priority: "essential" });
    await t.mutation(record, { ledgerId: id, reportedCredits: 0 });
    expect(await settings(t)).toMatchObject({ creditsUsed: 4, creditsToday: 4 });
  });

  it("patches scanRuns.settled when the row belongs to a run", async () => {
    const t = await setup();
    const { siteId, runId } = await t.run(async (ctx) => {
      const siteId = await ctx.db.insert("sites", {
        ownerKey: "o",
        name: "n",
        rootUrl: "https://a.test",
        host: "a.test",
        status: "watching",
        ignorePatterns: [],
        alertAll: false,
        scanIntervalHours: 12,
        nextScanAt: 0,
        changeTag: "t",
        isDemo: false,
      });
      const runId = await ctx.db.insert("scanRuns", {
        pagesTotal: 1,
        appliedCount: 0,
        creditsEstimated: 2,
        counts: { new: 0, same: 0, changed: 0, removed: 0, error: 0 },
        siteId,
        trigger: "cron",
        status: "running",
        startedAt: 0,
      });
      return { siteId, runId };
    });
    const ledgerId = await t.run((ctx) =>
      ctx.db.insert("creditLedger", {
        op: "batchScrape",
        credits: 2,
        state: "reserved",
        siteId,
        runId,
        at: Date.now(),
      }),
    );
    await t.mutation(record, { ledgerId });
    expect((await t.run((ctx) => ctx.db.get(runId)))?.settled).toBe(true);
  });
});

describe("claimSlot", () => {
  it("passes 10 in a window, refuses the 11th with retryAfterMs, resets after 60 s", async () => {
    const t = await setup();
    for (let i = 0; i < 10; i++)
      expect(await t.mutation(claimSlot, { n: 1 })).toEqual({ ok: true });
    at("2026-12-17T10:00:20Z");
    expect(await t.mutation(claimSlot, { n: 1 })).toEqual({ ok: false, retryAfterMs: 40_000 });
    at("2026-12-17T10:01:00Z");
    expect(await t.mutation(claimSlot, { n: 1 })).toEqual({ ok: true });
  });

  it("refuses 3 after 8 in the same window", async () => {
    const t = await setup();
    expect(await t.mutation(claimSlot, { n: 8 })).toEqual({ ok: true });
    expect(await t.mutation(claimSlot, { n: 3 })).toMatchObject({ ok: false });
    expect(await t.mutation(claimSlot, { n: 2 })).toEqual({ ok: true });
  });

  it.each([0, 11, 1.5])("rejects n = %s", async (n) => {
    const t = await setup();
    await expect(t.mutation(claimSlot, { n })).rejects.toThrow("claimSlot");
  });
});

describe("status", () => {
  it("reports defaults before init", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(status, {})).toMatchObject({
      used: 0,
      spendable: 850,
      state: "ok",
      dailyCap: 60,
      dailyRemaining: 60,
    });
  });

  it("reflects spend, state and soft target", async () => {
    const t = await setup({
      creditsUsed: 701,
      creditsToday: 20,
      extractsToday: 2,
      searchesToday: 1,
    });
    expect(await t.query(status, {})).toMatchObject({
      used: 701,
      spendable: 149,
      state: "manual_only",
      overSoftTarget: true,
      creditsToday: 20,
      dailyRemaining: 40,
      extractsToday: 2,
      searchesToday: 1,
    });
  });

  it("shows zero day counters when the stored day is stale", async () => {
    const t = await setup({ creditsToday: 50 });
    at("2026-12-18T00:00:01Z");
    expect(await t.query(status, {})).toMatchObject({
      creditsToday: 0,
      dailyRemaining: 60,
      dayKey: "2026-12-18",
    });
  });
});
