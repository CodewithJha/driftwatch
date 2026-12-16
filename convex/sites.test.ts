import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import {
  OTHER,
  OWNER,
  TAG,
  errorCode,
  insertOwner,
  insertPage,
  insertRun,
  insertSite,
  newT,
  scheduledNames,
} from "./test/fixtures.helper";

const NOW = "2026-12-15T10:00:00Z";
// convex-test advances the fake clock by a millisecond per call.
const near = (actual: number | undefined, expected: number) =>
  expect(Math.abs((actual ?? Infinity) - expected)).toBeLessThanOrEqual(10);
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
  vi.stubEnv("CHANGE_TAG", TAG);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function setup() {
  const t = newT();
  await insertOwner(t, OWNER);
  await insertOwner(t, OTHER);
  return t;
}
const sitesOf = (t: Awaited<ReturnType<typeof setup>>) =>
  t.run((ctx) => ctx.db.query("sites").collect());
const owner = (t: Awaited<ReturnType<typeof setup>>, key = OWNER) =>
  t.run(
    async (ctx) =>
      (await ctx.db
        .query("owners")
        .withIndex("by_key", (q) => q.eq("ownerKey", key))
        .unique())!,
  );

describe("sites.add", () => {
  it("creates a discovering site from a url and schedules discovery", async () => {
    const t = await setup();
    const r = await t.mutation(api.sites.add, {
      ownerKey: OWNER,
      url: "https://Docs.Foo.com/?utm_source=x",
    });
    expect(r.existing).toBe(false);
    const [site] = await sitesOf(t);
    expect(site).toMatchObject({
      ownerKey: OWNER,
      rootUrl: "https://docs.foo.com/",
      host: "foo.com",
      name: "docs.foo.com",
      status: "discovering",
      changeTag: TAG,
      isDemo: false,
      scanIntervalHours: 12,
    });
    near(site!.nextScanAt, Date.now() + 12 * 3_600_000);
    expect(site!.ignorePatterns.length).toBeGreaterThan(0);
    expect(await scheduledNames(t)).toEqual(["discoveryActions:discoverSite"]);
    expect((await owner(t)).addsToday).toBe(1);
  });

  it("uses a trimmed custom name", async () => {
    const t = await setup();
    await t.mutation(api.sites.add, {
      ownerKey: OWNER,
      url: "https://docs.foo.com",
      name: "  Foo  ",
    });
    expect((await sitesOf(t))[0]!.name).toBe("Foo");
    expect(
      await errorCode(
        t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://a.bar.com", name: "  " }),
      ),
    ).toBe("INVALID_ARGUMENT");
  });

  it("returns the same site on a double submit and charges the quota once", async () => {
    const t = await setup();
    const a = await t.mutation(api.sites.add, {
      ownerKey: OWNER,
      url: "https://docs.foo.com/a/../",
    });
    const b = await t.mutation(api.sites.add, { ownerKey: OWNER, url: "HTTPS://docs.foo.com" });
    expect(b).toEqual({ siteId: a.siteId, existing: true });
    expect(await sitesOf(t)).toHaveLength(1);
    expect((await owner(t)).addsToday).toBe(1);
    expect(await scheduledNames(t)).toHaveLength(1);
  });

  it("gives two owners separate sites for the same url", async () => {
    const t = await setup();
    const a = await t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://docs.foo.com" });
    const b = await t.mutation(api.sites.add, { ownerKey: OTHER, url: "https://docs.foo.com" });
    expect(b.siteId).not.toBe(a.siteId);
    expect(b.existing).toBe(false);
  });

  it.each([
    "http://localhost",
    "http://127.0.0.1/",
    "file:///etc/passwd",
    "https://user:pw@docs.foo.com",
    "http://10.0.0.1",
    "https://wiki.internal",
    "not a url",
  ])("rejects %s with INVALID_URL and spends no quota", async (url) => {
    const t = await setup();
    expect(await errorCode(t.mutation(api.sites.add, { ownerKey: OWNER, url }))).toBe(
      "INVALID_URL",
    );
    expect((await owner(t)).addsToday).toBe(0);
    expect(await sitesOf(t)).toHaveLength(0);
  });

  it("requires exactly one of url and presetId", async () => {
    const t = await setup();
    expect(await errorCode(t.mutation(api.sites.add, { ownerKey: OWNER }))).toBe(
      "INVALID_ARGUMENT",
    );
    expect(
      await errorCode(
        t.mutation(api.sites.add, {
          ownerKey: OWNER,
          url: "https://docs.foo.com",
          presetId: "convex",
        }),
      ),
    ).toBe("INVALID_ARGUMENT");
  });

  it("rejects unknown owners and unknown presets", async () => {
    const t = await setup();
    expect(
      await errorCode(
        t.mutation(api.sites.add, {
          ownerKey: "33333333-3333-4333-8333-333333333333",
          url: "https://docs.foo.com",
        }),
      ),
    ).toBe("UNAUTHORIZED");
    expect(await errorCode(t.mutation(api.sites.add, { ownerKey: OWNER, presetId: "nope" }))).toBe(
      "NOT_FOUND",
    );
  });

  it("refuses to run without a change tag", async () => {
    const t = await setup();
    vi.stubEnv("CHANGE_TAG", "");
    expect(
      await errorCode(t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://docs.foo.com" })),
    ).toBe("INVALID_ARGUMENT");
  });

  it("enforces the daily add quota and resets it the next UTC day", async () => {
    const t = await setup();
    for (let i = 0; i < 5; i++) {
      await t.mutation(api.sites.add, { ownerKey: OWNER, url: `https://docs${i}.foo.com` });
    }
    const err = await t
      .mutation(api.sites.add, { ownerKey: OWNER, url: "https://docs9.foo.com" })
      .catch((e: { data: { code: string; retryAfterMs: number } }) => e.data);
    expect(err).toMatchObject({ code: "QUOTA_EXCEEDED" });
    near((err as { retryAfterMs: number }).retryAfterMs, 14 * 3_600_000);
    // An existing site is still returned at the limit.
    expect(
      (await t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://docs0.foo.com" })).existing,
    ).toBe(true);
    vi.setSystemTime(new Date("2026-12-16T00:00:01Z"));
    expect(
      (await t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://docs9.foo.com" })).existing,
    ).toBe(false);
    expect((await owner(t)).addsToday).toBe(1);
  });

  it("refuses when the budget is paused or exhausted", async () => {
    const t = await setup();
    await t.mutation(internal.budget.init, {});
    await t.run(async (ctx) => {
      const s = await ctx.db.query("settings").first();
      await ctx.db.patch(s!._id, { paused: true });
    });
    expect(
      await errorCode(t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://docs.foo.com" })),
    ).toBe("BUDGET_EXCEEDED");
    await t.run(async (ctx) => {
      const s = await ctx.db.query("settings").first();
      await ctx.db.patch(s!._id, { paused: false, creditsUsed: 850 });
    });
    expect(
      await errorCode(t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://docs.foo.com" })),
    ).toBe("BUDGET_EXCEEDED");
    expect((await owner(t)).addsToday).toBe(0);
  });

  describe("preset path", () => {
    it("creates a shared system site with preset pages and schedules the baseline", async () => {
      const t = await setup();
      const { siteId, existing } = await t.mutation(api.sites.add, {
        ownerKey: OWNER,
        presetId: "convex",
      });
      expect(existing).toBe(false);
      const site = (await sitesOf(t))[0]!;
      expect(site).toMatchObject({
        _id: siteId,
        ownerKey: "system",
        presetId: "convex",
        status: "baselining",
        name: "Convex",
        host: "convex.dev",
      });
      const pages = await t.run((ctx) => ctx.db.query("pages").collect());
      expect(pages.length).toBeGreaterThan(0);
      expect(
        pages.every((p) => p.source === "preset" && p.selected && p.pageStatus === "pending"),
      ).toBe(true);
      expect(await scheduledNames(t)).toEqual(["discoveryActions:captureBaseline"]);
    });

    it("returns the existing preset site to every owner without charging quota", async () => {
      const t = await setup();
      const a = await t.mutation(api.sites.add, { ownerKey: OWNER, presetId: "convex" });
      const b = await t.mutation(api.sites.add, { ownerKey: OTHER, presetId: "convex" });
      expect(b).toEqual({ siteId: a.siteId, existing: true });
      expect((await owner(t, OTHER)).addsToday).toBe(0);
      expect(await scheduledNames(t)).toHaveLength(1);
    });
  });
});

describe("sites.selectPages", () => {
  async function discovered() {
    const t = await setup();
    const siteId = await insertSite(t, { status: "needs_selection", host: "example.com" });
    const pages = [];
    for (let i = 0; i < 14; i++) {
      pages.push(
        await insertPage(t, siteId, {
          url: `https://docs.example.com/p${i}`,
          selected: false,
          pageStatus: "pending",
          lastContentHash: undefined,
        }),
      );
    }
    return { t, siteId, pages };
  }

  it("selects pages, starts baselining and schedules one baseline", async () => {
    const { t, siteId, pages } = await discovered();
    const r = await t.mutation(api.sites.selectPages, {
      ownerKey: OWNER,
      siteId,
      pageIds: pages.slice(0, 3),
    });
    expect(r).toEqual({ selectedCount: 3, newBaselines: 3 });
    const rows = await t.run((ctx) => ctx.db.query("pages").collect());
    expect(rows.filter((p) => p.selected)).toHaveLength(3);
    expect((await t.run((ctx) => ctx.db.get(siteId)))!.status).toBe("baselining");
    expect(await scheduledNames(t)).toEqual(["discoveryActions:captureBaseline"]);
  });

  it("derives the selection from the arguments, so a repeat call is safe", async () => {
    const { t, siteId, pages } = await discovered();
    await t.mutation(api.sites.selectPages, {
      ownerKey: OWNER,
      siteId,
      pageIds: pages.slice(0, 3),
    });
    await t.run((ctx) => ctx.db.patch(siteId, { status: "needs_selection" }));
    const r = await t.mutation(api.sites.selectPages, {
      ownerKey: OWNER,
      siteId,
      pageIds: pages.slice(1, 3),
    });
    expect(r.selectedCount).toBe(2);
    const rows = await t.run((ctx) => ctx.db.query("pages").collect());
    expect(
      rows
        .filter((p) => p.selected)
        .map((p) => p._id)
        .sort(),
    ).toEqual(pages.slice(1, 3).sort());
    expect(rows).toHaveLength(14);
  });

  it("allows exactly 12 and rejects 13 with PAGE_LIMIT before writing", async () => {
    const { t, siteId, pages } = await discovered();
    expect(
      await errorCode(
        t.mutation(api.sites.selectPages, { ownerKey: OWNER, siteId, pageIds: pages.slice(0, 13) }),
      ),
    ).toBe("PAGE_LIMIT");
    expect((await t.run((ctx) => ctx.db.query("pages").collect())).some((p) => p.selected)).toBe(
      false,
    );
    expect(
      (
        await t.mutation(api.sites.selectPages, {
          ownerKey: OWNER,
          siteId,
          pageIds: pages.slice(0, 12),
        })
      ).selectedCount,
    ).toBe(12);
  });

  it("counts manual pages toward the limit", async () => {
    const { t, siteId, pages } = await discovered();
    expect(
      await errorCode(
        t.mutation(api.sites.selectPages, {
          ownerKey: OWNER,
          siteId,
          pageIds: pages.slice(0, 12),
          extraUrls: ["https://docs.example.com/extra"],
        }),
      ),
    ).toBe("PAGE_LIMIT");
  });

  it("rejects an empty selection", async () => {
    const { t, siteId } = await discovered();
    expect(
      await errorCode(t.mutation(api.sites.selectPages, { ownerKey: OWNER, siteId, pageIds: [] })),
    ).toBe("INVALID_ARGUMENT");
  });

  it("adds normalized manual pages once and reuses an existing page for the same url", async () => {
    const { t, siteId, pages } = await discovered();
    const r = await t.mutation(api.sites.selectPages, {
      ownerKey: OWNER,
      siteId,
      pageIds: [],
      extraUrls: [
        "https://docs.example.com/new/?utm_source=x#frag",
        "https://docs.example.com/new",
        "https://docs.example.com/p1",
      ],
    });
    expect(r).toEqual({ selectedCount: 2, newBaselines: 2 });
    const rows = await t.run((ctx) => ctx.db.query("pages").collect());
    const manual = rows.filter((p) => p.source === "manual");
    expect(manual).toHaveLength(1);
    expect(manual[0]).toMatchObject({
      url: "https://docs.example.com/new",
      selected: true,
      pageStatus: "pending",
    });
    expect(rows.find((p) => p._id === pages[1])!.selected).toBe(true);
  });

  it("rejects extra urls on another site or with an invalid shape", async () => {
    const { t, siteId, pages } = await discovered();
    for (const url of ["https://evil.com/x", "http://localhost/x", "ftp://docs.example.com"]) {
      expect(
        await errorCode(
          t.mutation(api.sites.selectPages, {
            ownerKey: OWNER,
            siteId,
            pageIds: pages.slice(0, 1),
            extraUrls: [url],
          }),
        ),
      ).toBe("INVALID_URL");
    }
    expect(await t.run((ctx) => ctx.db.query("pages").collect())).toHaveLength(14);
  });

  it("rejects page ids from another site", async () => {
    const { t, siteId } = await discovered();
    const otherSite = await insertSite(t, { rootUrl: "https://docs.other.com/" });
    const foreign = await insertPage(t, otherSite);
    expect(
      await errorCode(
        t.mutation(api.sites.selectPages, { ownerKey: OWNER, siteId, pageIds: [foreign] }),
      ),
    ).toBe("INVALID_ARGUMENT");
  });

  it("does not let another owner or anyone edit a system site", async () => {
    const { t, siteId, pages } = await discovered();
    expect(
      await errorCode(
        t.mutation(api.sites.selectPages, { ownerKey: OTHER, siteId, pageIds: pages.slice(0, 1) }),
      ),
    ).toBe("NOT_FOUND");
    const sys = await insertSite(t, {
      ownerKey: "system",
      status: "watching",
      rootUrl: "https://docs.sys.com/",
    });
    const p = await insertPage(t, sys);
    expect(
      await errorCode(
        t.mutation(api.sites.selectPages, { ownerKey: OWNER, siteId: sys, pageIds: [p] }),
      ),
    ).toBe("FORBIDDEN");
  });

  it.each(["discovering", "baselining", "error", "paused_budget"] as const)(
    "refuses a %s site with STATE_CONFLICT",
    async (status) => {
      const { t, siteId, pages } = await discovered();
      await t.run((ctx) => ctx.db.patch(siteId, { status }));
      expect(
        await errorCode(
          t.mutation(api.sites.selectPages, {
            ownerKey: OWNER,
            siteId,
            pageIds: pages.slice(0, 1),
          }),
        ),
      ).toBe("STATE_CONFLICT");
    },
  );

  it("schedules nothing for a watching site whose selection is already baselined", async () => {
    const t = await setup();
    const siteId = await insertSite(t, { status: "watching" });
    const a = await insertPage(t, siteId, { url: "https://docs.example.com/a" });
    await insertPage(t, siteId, { url: "https://docs.example.com/b", selected: false });
    const r = await t.mutation(api.sites.selectPages, { ownerKey: OWNER, siteId, pageIds: [a] });
    expect(r).toEqual({ selectedCount: 1, newBaselines: 0 });
    expect((await t.run((ctx) => ctx.db.get(siteId)))!.status).toBe("watching");
    expect(await scheduledNames(t)).toEqual([]);
  });

  it("resets newly selected removed and error pages to pending", async () => {
    const t = await setup();
    const siteId = await insertSite(t, { status: "watching" });
    const removed = await insertPage(t, siteId, {
      url: "https://docs.example.com/r",
      selected: false,
      pageStatus: "removed",
      consecutiveErrors: 3,
    });
    const errored = await insertPage(t, siteId, {
      url: "https://docs.example.com/e",
      selected: false,
      pageStatus: "error",
      consecutiveErrors: 3,
    });
    const r = await t.mutation(api.sites.selectPages, {
      ownerKey: OWNER,
      siteId,
      pageIds: [removed, errored],
    });
    expect(r.newBaselines).toBe(2);
    for (const id of [removed, errored]) {
      expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
        pageStatus: "pending",
        consecutiveErrors: 0,
        selected: true,
      });
    }
    expect((await t.run((ctx) => ctx.db.get(siteId)))!.status).toBe("baselining");
  });
});

describe("sites.requestRescan", () => {
  it("takes the lock, creates a run, schedules runSite and counts the quota", async () => {
    const t = await setup();
    const siteId = await insertSite(t);
    await insertPage(t, siteId);
    const { runId } = await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId });
    const run = await t.run((ctx) => ctx.db.get(runId!));
    expect(run).toMatchObject({ trigger: "manual", status: "running", siteId });
    const site = await t.run((ctx) => ctx.db.get(siteId));
    expect(site).toMatchObject({ activeRunId: runId });
    near(site!.scanLockUntil, Date.now() + 15 * 60_000);
    expect(await scheduledNames(t)).toEqual(["scanActions:runSite"]);
    expect((await owner(t)).rescansToday).toBe(1);
  });

  it("gives COOLDOWN with the remaining time for a second click within 60 seconds", async () => {
    const t = await setup();
    const siteId = await insertSite(t);
    await insertPage(t, siteId);
    const { runId } = await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId });
    await t.mutation(internal.scan.finishRun, { runId: runId!, status: "done" });
    vi.setSystemTime(Date.now() + 20_000);
    const err = await t
      .mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId })
      .catch((e: { data: { code: string; retryAfterMs: number } }) => e.data);
    expect(err).toMatchObject({ code: "COOLDOWN" });
    near((err as { retryAfterMs: number }).retryAfterMs, 40_000);
    vi.setSystemTime(Date.now() + 41_000);
    expect(
      (await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId })).runId,
    ).not.toBeNull();
  });

  it("gives BUSY while a live lock is held", async () => {
    const t = await setup();
    const siteId = await insertSite(t);
    await insertPage(t, siteId);
    await insertRun(t, siteId, { startedAt: Date.now() - 120_000 });
    expect(await errorCode(t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId }))).toBe(
      "BUSY",
    );
    expect((await owner(t)).rescansToday).toBe(0);
  });

  it("enforces 20 rescans per day", async () => {
    const t = await setup();
    await t.run(async (ctx) => {
      const o = await ctx.db.query("owners").first();
      await ctx.db.patch(o!._id, { rescansToday: 20 });
    });
    const siteId = await insertSite(t);
    await insertPage(t, siteId);
    expect(await errorCode(t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId }))).toBe(
      "QUOTA_EXCEEDED",
    );
  });

  it("lets any owner rescan a system site but hides other owners' sites", async () => {
    const t = await setup();
    const sys = await insertSite(t, { ownerKey: "system", rootUrl: "https://docs.sys.com/" });
    await insertPage(t, sys);
    const mine = await insertSite(t, { rootUrl: "https://docs.mine.com/" });
    await insertPage(t, mine);
    expect(
      (await t.mutation(api.sites.requestRescan, { ownerKey: OTHER, siteId: sys })).runId,
    ).not.toBeNull();
    expect(
      await errorCode(t.mutation(api.sites.requestRescan, { ownerKey: OTHER, siteId: mine })),
    ).toBe("NOT_FOUND");
  });

  it("refuses a paused-for-budget site and sites in other states", async () => {
    const t = await setup();
    const paused = await insertSite(t, { status: "paused_budget" });
    expect(
      await errorCode(t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId: paused })),
    ).toBe("BUDGET_EXCEEDED");
    const busy = await insertSite(t, { status: "baselining", rootUrl: "https://docs.b.com/" });
    expect(
      await errorCode(t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId: busy })),
    ).toBe("STATE_CONFLICT");
  });

  it("refuses when the budget cannot cover the scan", async () => {
    const t = await setup();
    await t.mutation(internal.budget.init, {});
    await t.run(async (ctx) => {
      const s = await ctx.db.query("settings").first();
      await ctx.db.patch(s!._id, { creditsUsed: 845 });
    });
    const siteId = await insertSite(t);
    for (let i = 0; i < 6; i++)
      await insertPage(t, siteId, { url: `https://docs.example.com/${i}` });
    expect(await errorCode(t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId }))).toBe(
      "BUDGET_EXCEEDED",
    );
    expect((await owner(t)).rescansToday).toBe(0);
  });

  it("re-runs discovery for an error site without pages", async () => {
    const t = await setup();
    const siteId = await insertSite(t, { status: "error", lastError: "map failed" });
    expect(await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId })).toEqual({
      runId: null,
      restarted: "discovery",
    });
    const site = await t.run((ctx) => ctx.db.get(siteId));
    expect(site).toMatchObject({ status: "discovering" });
    expect(site).not.toHaveProperty("lastError");
    expect(await scheduledNames(t)).toEqual(["discoveryActions:discoverSite"]);
  });

  it("re-runs the baseline for an error site whose selected pages have none", async () => {
    const t = await setup();
    const siteId = await insertSite(t, { status: "error" });
    await insertPage(t, siteId, { pageStatus: "pending", lastContentHash: undefined });
    expect(await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId })).toEqual({
      runId: null,
      restarted: "baseline",
    });
    expect((await t.run((ctx) => ctx.db.get(siteId)))!.status).toBe("baselining");
    expect(await scheduledNames(t)).toEqual(["discoveryActions:captureBaseline"]);
  });

  it("refuses an error site that has pages but none selected", async () => {
    const t = await setup();
    const siteId = await insertSite(t, { status: "error" });
    await insertPage(t, siteId, { selected: false });
    expect(await errorCode(t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId }))).toBe(
      "STATE_CONFLICT",
    );
    expect((await t.run((ctx) => ctx.db.get(siteId)))!.status).toBe("error");
  });

  it("scans an error site that already has baselines", async () => {
    const t = await setup();
    const siteId = await insertSite(t, { status: "error" });
    await insertPage(t, siteId);
    expect(
      (await t.mutation(api.sites.requestRescan, { ownerKey: OWNER, siteId })).runId,
    ).not.toBeNull();
  });
});

describe("sites.setPageMuted", () => {
  it("mutes and unmutes a page and excludes it from scan targets", async () => {
    const t = await setup();
    const siteId = await insertSite(t);
    const a = await insertPage(t, siteId, { url: "https://docs.example.com/a" });
    await insertPage(t, siteId, { url: "https://docs.example.com/b" });
    await t.mutation(api.sites.setPageMuted, { ownerKey: OWNER, pageId: a, muted: true });
    expect(
      (await t.query(internal.sites.scanTargets, { siteId }))!.pages.map((p) => p.url),
    ).toEqual(["https://docs.example.com/b"]);
    await t.mutation(api.sites.setPageMuted, { ownerKey: OWNER, pageId: a, muted: false });
    expect((await t.query(internal.sites.scanTargets, { siteId }))!.pages).toHaveLength(2);
  });

  it("refuses system sites and hides other owners' pages", async () => {
    const t = await setup();
    const sys = await insertSite(t, { ownerKey: "system", rootUrl: "https://docs.sys.com/" });
    const sysPage = await insertPage(t, sys);
    const mine = await insertSite(t);
    const myPage = await insertPage(t, mine);
    expect(
      await errorCode(
        t.mutation(api.sites.setPageMuted, { ownerKey: OWNER, pageId: sysPage, muted: true }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await errorCode(
        t.mutation(api.sites.setPageMuted, { ownerKey: OTHER, pageId: myPage, muted: true }),
      ),
    ).toBe("NOT_FOUND");
  });
});

describe("sites queries", () => {
  async function world() {
    const t = await setup();
    const mine = await insertSite(t, { name: "Mine", rootUrl: "https://docs.mine.com/" });
    const theirs = await insertSite(t, {
      ownerKey: OTHER,
      name: "Theirs",
      rootUrl: "https://docs.theirs.com/",
    });
    const sys = await insertSite(t, {
      ownerKey: "system",
      name: "Shared",
      rootUrl: "https://docs.sys.com/",
    });
    const low = await insertPage(t, mine, { url: "https://docs.mine.com/z", rankScore: 1 });
    await insertPage(t, mine, { url: "https://docs.mine.com/b", rankScore: 5 });
    await insertPage(t, mine, { url: "https://docs.mine.com/a", rankScore: 5, selected: false });
    await insertPage(t, theirs);
    return { t, mine, theirs, sys, low };
  }

  it("lists own and shared sites only, with counts", async () => {
    const { t, mine, sys } = await world();
    const list = await t.query(api.sites.list, { ownerKey: OWNER });
    expect(list.map((s) => s._id).sort()).toEqual([mine, sys].sort());
    expect(list.find((s) => s._id === mine)).toMatchObject({
      pageCount: 3,
      selectedCount: 2,
      creditsSpent: 0,
    });
    expect(JSON.stringify(list)).not.toContain(OTHER);
    const anon = await t.query(api.sites.list, { ownerKey: "bogus" });
    expect(anon.map((s) => s._id)).toEqual([sys]);
  });

  it("sums credits over recent runs, preferring reported credits", async () => {
    const { t, mine } = await world();
    await insertRun(t, mine, { status: "done", creditsEstimated: 5, creditsReported: 3 });
    await insertRun(t, mine, { status: "done", creditsEstimated: 4 });
    const s = (await t.query(api.sites.list, { ownerKey: OWNER })).find((x) => x._id === mine)!;
    expect(s.creditsSpent).toBe(7);
  });

  it("counts unread medium and high changes and drops acknowledged ones", async () => {
    const { t, mine, low } = await world();
    const high = (await import("./test/fixtures.helper")).insertChange;
    const c1 = await high(t, mine, low, { severity: "high" });
    await high(t, mine, low, { severity: "medium" });
    await high(t, mine, low, { severity: "low" });
    const unread = async () =>
      (await t.query(api.sites.list, { ownerKey: OWNER })).find((x) => x._id === mine)!
        .unreadChanges;
    expect(await unread()).toBe(2);
    await t.mutation(api.changes.acknowledge, { ownerKey: OWNER, changeId: c1 });
    expect(await unread()).toBe(1);
  });

  it("get returns details with the active run, and null when not visible", async () => {
    const { t, mine, theirs, sys } = await world();
    const runId = await insertRun(t, mine, { pagesTotal: 3, appliedCount: 1 });
    const site = await t.query(api.sites.get, { ownerKey: OWNER, siteId: mine });
    expect(site).toMatchObject({
      name: "Mine",
      alertAll: false,
      scanIntervalHours: 12,
      activeRun: { _id: runId, status: "running", pagesTotal: 3, appliedCount: 1 },
    });
    expect(site!.ignorePatterns.length).toBeGreaterThan(0);
    expect(await t.query(api.sites.get, { ownerKey: OWNER, siteId: theirs })).toBeNull();
    expect(await t.query(api.sites.get, { ownerKey: OWNER, siteId: sys })).not.toBeNull();
    expect(await t.query(api.sites.get, { ownerKey: "bogus", siteId: mine })).toBeNull();
  });

  it("listPages sorts by rank then url and hides invisible sites", async () => {
    const { t, mine, theirs } = await world();
    const pages = await t.query(api.sites.listPages, { ownerKey: OWNER, siteId: mine });
    expect(pages.map((p) => p.url)).toEqual([
      "https://docs.mine.com/a",
      "https://docs.mine.com/b",
      "https://docs.mine.com/z",
    ]);
    expect(await t.query(api.sites.listPages, { ownerKey: OWNER, siteId: theirs })).toEqual([]);
  });

  it("recentRuns is newest first, capped, and omits internal fields", async () => {
    const { t, mine, theirs } = await world();
    for (let i = 0; i < 30; i++) {
      vi.setSystemTime(Date.now() + 1000);
      await insertRun(t, mine, { status: "done", batchId: "secret-batch" });
    }
    const runs = await t.query(api.sites.recentRuns, { ownerKey: OWNER, siteId: mine });
    expect(runs).toHaveLength(10);
    expect(runs[0]!.startedAt).toBeGreaterThan(runs[9]!.startedAt);
    expect(JSON.stringify(runs)).not.toContain("secret-batch");
    expect(
      await t.query(api.sites.recentRuns, { ownerKey: OWNER, siteId: mine, limit: 100 }),
    ).toHaveLength(25);
    expect(await t.query(api.sites.recentRuns, { ownerKey: OWNER, siteId: theirs })).toEqual([]);
  });
});

describe("sites internal helpers", () => {
  it("markDiscovered inserts candidates once and only while discovering", async () => {
    const t = await setup();
    const siteId = await insertSite(t, { status: "discovering" });
    const pages = [
      { url: "https://docs.example.com/changelog", title: "Changelog", rankScore: 5 },
      { url: "https://docs.example.com/migrate", rankScore: 4 },
    ];
    expect(
      await t.mutation(internal.sites.markDiscovered, { siteId, pages, note: "note" }),
    ).toEqual({ inserted: 2 });
    expect(await t.run((ctx) => ctx.db.get(siteId))).toMatchObject({
      status: "needs_selection",
      discoveryNote: "note",
    });
    const rows = await t.run((ctx) => ctx.db.query("pages").collect());
    expect(rows.every((p) => p.source === "map" && !p.selected && p.pageStatus === "pending")).toBe(
      true,
    );
    expect(
      await t.mutation(internal.sites.markDiscovered, { siteId, pages, note: undefined }),
    ).toEqual({ inserted: 0 });
    expect(await t.run((ctx) => ctx.db.query("pages").collect())).toHaveLength(2);
  });

  it("markDiscovered skips existing urls", async () => {
    const t = await setup();
    const siteId = await insertSite(t, { status: "discovering" });
    await insertPage(t, siteId, { url: "https://docs.example.com/changelog" });
    const r = await t.mutation(internal.sites.markDiscovered, {
      siteId,
      pages: [{ url: "https://docs.example.com/changelog", rankScore: 5 }],
    });
    expect(r.inserted).toBe(0);
  });

  it("markDiscoveryFailed truncates the error", async () => {
    const t = await setup();
    const siteId = await insertSite(t, { status: "discovering" });
    await t.mutation(internal.sites.markDiscoveryFailed, { siteId, error: "x".repeat(900) });
    const s = (await t.run((ctx) => ctx.db.get(siteId)))!;
    expect(s.status).toBe("error");
    expect(s.lastError).toHaveLength(500);
  });

  it("markWatching schedules the next scan one interval out, doubled when the budget is slow", async () => {
    const t = await setup();
    const siteId = await insertSite(t, { status: "baselining" });
    await t.mutation(internal.sites.markWatching, { siteId });
    const watching = await t.run((ctx) => ctx.db.get(siteId));
    expect(watching!.status).toBe("watching");
    near(watching!.nextScanAt, Date.now() + 12 * 3_600_000);
    await t.mutation(internal.budget.init, {});
    await t.run(async (ctx) => {
      const s = await ctx.db.query("settings").first();
      await ctx.db.patch(s!._id, { creditsUsed: 600 });
    });
    await t.mutation(internal.sites.markWatching, { siteId });
    near((await t.run((ctx) => ctx.db.get(siteId)))!.nextScanAt, Date.now() + 24 * 3_600_000);
  });

  it("markBaselineFailed errors the site without baselines and keeps watching with them", async () => {
    const t = await setup();
    const none = await insertSite(t, { status: "baselining" });
    await insertPage(t, none, { pageStatus: "pending", lastContentHash: undefined });
    await t.mutation(internal.sites.markBaselineFailed, { siteId: none, error: "boom" });
    expect(await t.run((ctx) => ctx.db.get(none))).toMatchObject({
      status: "error",
      lastError: "boom",
    });
    const some = await insertSite(t, { status: "baselining", rootUrl: "https://docs.some.com/" });
    await insertPage(t, some);
    await t.mutation(internal.sites.markBaselineFailed, { siteId: some, error: "partial" });
    expect(await t.run((ctx) => ctx.db.get(some))).toMatchObject({
      status: "watching",
      lastError: "partial",
    });
  });

  it("scanTargets returns selected, unmuted, non-removed pages", async () => {
    const t = await setup();
    const siteId = await insertSite(t);
    await insertPage(t, siteId, { url: "https://docs.example.com/ok", lastContentLength: 42 });
    await insertPage(t, siteId, { url: "https://docs.example.com/unsel", selected: false });
    await insertPage(t, siteId, { url: "https://docs.example.com/muted", muted: true });
    await insertPage(t, siteId, { url: "https://docs.example.com/gone", pageStatus: "removed" });
    await insertPage(t, siteId, { url: "https://docs.example.com/err", pageStatus: "error" });
    const r = await t.query(internal.sites.scanTargets, { siteId });
    expect(r!.pages.map((p) => p.url).sort()).toEqual([
      "https://docs.example.com/err",
      "https://docs.example.com/ok",
    ]);
    expect(r!.pages.find((p) => p.url.endsWith("/ok"))!.lastContentLength).toBe(42);
  });

  describe("scan lock", () => {
    it("acquires once and reports busy while live", async () => {
      const t = await setup();
      const siteId = await insertSite(t);
      const a = await t.mutation(internal.sites.acquireScanLock, { siteId, trigger: "cron" });
      expect(a).toHaveProperty("runId");
      expect(await t.mutation(internal.sites.acquireScanLock, { siteId, trigger: "cron" })).toEqual(
        { busy: true },
      );
      expect(await t.run((ctx) => ctx.db.query("scanRuns").collect())).toHaveLength(1);
    });

    it("fails an expired run without a batch and starts a new one", async () => {
      const t = await setup();
      const siteId = await insertSite(t);
      const old = await insertRun(t, siteId, { startedAt: Date.now() - 3_600_000 });
      await t.run((ctx) => ctx.db.patch(siteId, { scanLockUntil: Date.now() - 1 }));
      const r = await t.mutation(internal.sites.acquireScanLock, { siteId, trigger: "manual" });
      expect(r).toHaveProperty("runId");
      expect(await t.run((ctx) => ctx.db.get(old))).toMatchObject({
        status: "failed",
        error: "lock expired",
      });
    });

    it("keeps an expired run with a batch for recovery and reports busy", async () => {
      const t = await setup();
      const siteId = await insertSite(t);
      const old = await insertRun(t, siteId, { batchId: "b1", startedAt: Date.now() - 3_600_000 });
      await t.run((ctx) => ctx.db.patch(siteId, { scanLockUntil: Date.now() - 1 }));
      expect(
        await t.mutation(internal.sites.acquireScanLock, { siteId, trigger: "manual" }),
      ).toEqual({ busy: true });
      expect((await t.run((ctx) => ctx.db.get(old)))!.status).toBe("running");
    });

    it("extendScanLock is false for a superseded run, release only clears its own lock", async () => {
      const t = await setup();
      const siteId = await insertSite(t);
      const a = (await t.mutation(internal.sites.acquireScanLock, { siteId, trigger: "cron" })) as {
        runId: never;
      };
      expect(await t.mutation(internal.sites.extendScanLock, { siteId, runId: a.runId })).toBe(
        true,
      );
      vi.setSystemTime(Date.now() + 60_000);
      await t.mutation(internal.sites.extendScanLock, { siteId, runId: a.runId });
      near((await t.run((ctx) => ctx.db.get(siteId)))!.scanLockUntil, Date.now() + 15 * 60_000);
      const other = await insertRun(t, siteId, { status: "done" });
      expect(await t.mutation(internal.sites.extendScanLock, { siteId, runId: other })).toBe(false);
      await t.mutation(internal.sites.releaseScanLock, { siteId, runId: other });
      expect((await t.run((ctx) => ctx.db.get(siteId)))!.activeRunId).toBe(a.runId);
      await t.mutation(internal.sites.releaseScanLock, { siteId, runId: a.runId });
      const released = await t.run((ctx) => ctx.db.get(siteId));
      expect(released).not.toHaveProperty("activeRunId");
      expect(released).not.toHaveProperty("scanLockUntil");
    });
  });
});
