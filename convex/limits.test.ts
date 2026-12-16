import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import {
  OTHER,
  OWNER,
  TAG,
  errorCode,
  insertOwner,
  insertPage,
  insertSite,
  newT,
} from "./test/fixtures.helper";
import { dailyCreditCap, publicAddsAllowed } from "./lib/limits";

const THIRD = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
  vi.stubEnv("CHANGE_TAG", TAG);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function setup() {
  const t = newT();
  for (const key of [OWNER, OTHER, THIRD]) await insertOwner(t, key);
  return t;
}

describe("env-configurable limits", () => {
  it("defaults to 60 credits a day and honours DAILY_CREDIT_CAP", () => {
    expect(dailyCreditCap()).toBe(60);
    vi.stubEnv("DAILY_CREDIT_CAP", "25");
    expect(dailyCreditCap()).toBe(25);
    vi.stubEnv("DAILY_CREDIT_CAP", "lots");
    expect(dailyCreditCap()).toBe(60);
  });

  it("treats only an explicit false as switching URL adds off", () => {
    expect(publicAddsAllowed()).toBe(true);
    vi.stubEnv("ALLOW_PUBLIC_ADDS", "false");
    expect(publicAddsAllowed()).toBe(false);
  });
});

describe("add limits", () => {
  it("lets one visitor add 2 sites a day and refuses the 3rd", async () => {
    const t = await setup();
    await t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://a.example.com" });
    await t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://b.example.com" });
    const err = await t
      .mutation(api.sites.add, { ownerKey: OWNER, url: "https://c.example.com" })
      .catch((e: { data: { code: string; message: string } }) => e.data);
    expect(err).toMatchObject({ code: "QUOTA_EXCEEDED" });
    expect((err as { message: string }).message).toContain("2 new sites per day");
    // Another visitor is unaffected.
    await t.mutation(api.sites.add, { ownerKey: OTHER, url: "https://c.example.com" });
  });

  it("caps adds across all visitors and resets the next UTC day", async () => {
    vi.stubEnv("GLOBAL_ADDS_PER_DAY", "3");
    const t = await setup();
    await t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://a.example.com" });
    await t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://b.example.com" });
    await t.mutation(api.sites.add, { ownerKey: OTHER, url: "https://c.example.com" });
    const err = await t
      .mutation(api.sites.add, { ownerKey: THIRD, url: "https://d.example.com" })
      .catch((e: { data: { code: string; message: string } }) => e.data);
    expect(err).toMatchObject({ code: "QUOTA_EXCEEDED" });
    expect((err as { message: string }).message).toContain("All visitors together");
    expect((await t.query(api.budget.status, {})).limits.globalAddsToday).toBe(3);
    // The refused add left no trace on the visitor's own quota.
    expect(await t.query(api.owners.quota, { ownerKey: THIRD })).toMatchObject({ addsLeft: 2 });
    vi.setSystemTime(new Date("2026-12-16T00:00:01Z"));
    await t.mutation(api.sites.add, { ownerKey: THIRD, url: "https://d.example.com" });
    expect((await t.query(api.budget.status, {})).limits.globalAddsToday).toBe(1);
  });

  it("does not count a repeat add of an existing site", async () => {
    const t = await setup();
    await t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://a.example.com" });
    await t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://a.example.com" });
    expect(await t.query(api.owners.quota, { ownerKey: OWNER })).toMatchObject({ addsToday: 1 });
    expect((await t.query(api.budget.status, {})).limits.globalAddsToday).toBe(1);
  });

  it("refuses URL adds when ALLOW_PUBLIC_ADDS is false but still allows presets", async () => {
    vi.stubEnv("ALLOW_PUBLIC_ADDS", "false");
    const t = await setup();
    expect(
      await errorCode(t.mutation(api.sites.add, { ownerKey: OWNER, url: "https://a.example.com" })),
    ).toBe("FORBIDDEN");
    const r = await t.mutation(api.sites.add, { ownerKey: OWNER, presetId: "convex" });
    expect(r.existing).toBe(false);
  });
});

describe("watched page limits", () => {
  const pagesFor = async (
    t: Awaited<ReturnType<typeof setup>>,
    siteId: Parameters<typeof insertPage>[1],
    n: number,
  ) => {
    const ids = [];
    for (let i = 0; i < n; i++) {
      ids.push(
        await insertPage(t, siteId, {
          url: `https://docs.example.com/p${i}`,
          selected: false,
          pageStatus: "pending",
          lastContentHash: undefined,
        }),
      );
    }
    return ids;
  };

  it("refuses a selection beyond the app-wide watched page cap", async () => {
    vi.stubEnv("MAX_WATCHED_PAGES", "6");
    const t = await setup();
    const first = await insertSite(t, { status: "needs_selection", host: "example.com" });
    const second = await insertSite(t, { status: "needs_selection", host: "example.com" });
    const a = await pagesFor(t, first, 4);
    const b = await pagesFor(t, second, 4);
    await t.mutation(api.sites.selectPages, { ownerKey: OWNER, siteId: first, pageIds: a });
    expect(
      await errorCode(
        t.mutation(api.sites.selectPages, { ownerKey: OWNER, siteId: second, pageIds: b }),
      ),
    ).toBe("PAGE_LIMIT");
    await t.mutation(api.sites.selectPages, {
      ownerKey: OWNER,
      siteId: second,
      pageIds: b.slice(0, 2),
    });
    const { limits } = await t.query(api.budget.status, {});
    expect(limits).toMatchObject({ watchedPages: 6, maxWatchedPages: 6, maxPagesPerSite: 5 });
  });

  it("refuses a preset add that would pass the cap", async () => {
    vi.stubEnv("MAX_WATCHED_PAGES", "2");
    const t = await setup();
    expect(
      await errorCode(t.mutation(api.sites.add, { ownerKey: OWNER, presetId: "convex" })),
    ).toBe("PAGE_LIMIT");
    expect(await t.query(api.owners.quota, { ownerKey: OWNER })).toMatchObject({ addsToday: 0 });
  });
});
