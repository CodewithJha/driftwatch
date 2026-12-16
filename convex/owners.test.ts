import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { OTHER, OWNER, errorCode, newT } from "./test/fixtures.helper";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("owners.ensure", () => {
  it("creates an owner with zero counters, then reports created: false", async () => {
    const t = newT();
    expect(await t.mutation(api.owners.ensure, { ownerKey: OWNER })).toEqual({ created: true });
    expect(await t.mutation(api.owners.ensure, { ownerKey: OWNER })).toEqual({ created: false });
    const rows = await t.run((ctx) => ctx.db.query("owners").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ownerKey: OWNER,
      addsToday: 0,
      rescansToday: 0,
      quotaDay: "2026-12-15",
    });
  });

  it("touches lastSeenAt only when it is older than one hour", async () => {
    const t = newT();
    await t.mutation(api.owners.ensure, { ownerKey: OWNER });
    const seen = () => t.run(async (ctx) => (await ctx.db.query("owners").first())!.lastSeenAt);
    const first = await seen();
    vi.setSystemTime(new Date("2026-12-15T10:30:00Z"));
    await t.mutation(api.owners.ensure, { ownerKey: OWNER });
    expect(await seen()).toBe(first);
    vi.setSystemTime(new Date("2026-12-15T11:30:00Z"));
    await t.mutation(api.owners.ensure, { ownerKey: OWNER });
    expect(await seen()).toBeGreaterThan(first);
  });

  it("keeps owners apart", async () => {
    const t = newT();
    await t.mutation(api.owners.ensure, { ownerKey: OWNER });
    await t.mutation(api.owners.ensure, { ownerKey: OTHER });
    expect(await t.run((ctx) => ctx.db.query("owners").collect())).toHaveLength(2);
  });

  it.each(["", "not-a-uuid", "system", "11111111-1111-1111-8111-111111111111"])(
    "rejects the key %j",
    async (key) => {
      expect(await errorCode(newT().mutation(api.owners.ensure, { ownerKey: key }))).toBe(
        "INVALID_ARGUMENT",
      );
    },
  );
});
