import { describe, expect, it } from "vitest";
import {
  budgetState,
  dailyCap,
  decideReserve,
  msUntilNextUtcDay,
  utcDay,
  type BudgetNumbers,
} from "./budgetState";

const base: BudgetNumbers = {
  creditCap: 1000,
  creditReserve: 150,
  creditsUsed: 0,
  creditsToday: 0,
  extractsToday: 0,
  searchesToday: 0,
  paused: false,
};

describe("budgetState", () => {
  it.each([
    [0, "ok"],
    [549, "ok"],
    [550, "ok"],
    [551, "slow"],
    [700, "slow"],
    [701, "manual_only"],
    [849, "manual_only"],
    [850, "exhausted"],
    [1000, "exhausted"],
  ] as const)("used %i -> %s", (creditsUsed, state) => {
    expect(budgetState({ ...base, creditsUsed })).toBe(state);
  });

  it("paused wins over everything", () => {
    expect(budgetState({ ...base, paused: true })).toBe("paused");
    expect(budgetState({ ...base, paused: true, creditsUsed: 900 })).toBe("paused");
  });
});

describe("decideReserve", () => {
  const a = (estimate: number, priority: "essential" | "standard" | "optional" = "essential") => ({
    op: "scrape",
    estimate,
    priority,
  });
  const now = Date.UTC(2026, 11, 17, 10, 0, 0);

  it("total guard: 840 + 10 allowed, 841 + 10 refused", () => {
    expect(decideReserve({ ...base, creditsUsed: 840 }, a(10), now).ok).toBe(true);
    expect(decideReserve({ ...base, creditsUsed: 841 }, a(10), now)).toEqual({
      ok: false,
      reason: "exhausted",
    });
  });

  it("daily guard per priority: standard 144, essential 180, optional 90", () => {
    expect(decideReserve({ ...base, creditsToday: 144 }, a(1, "standard"), now)).toMatchObject({
      ok: false,
      reason: "daily_cap",
    });
    expect(decideReserve({ ...base, creditsToday: 143 }, a(1, "standard"), now).ok).toBe(true);
    expect(decideReserve({ ...base, creditsToday: 179 }, a(1, "essential"), now).ok).toBe(true);
    expect(decideReserve({ ...base, creditsToday: 180 }, a(1, "essential"), now).ok).toBe(false);
    expect(decideReserve({ ...base, creditsToday: 89 }, a(1, "optional"), now).ok).toBe(true);
    expect(decideReserve({ ...base, creditsToday: 90 }, a(1, "optional"), now).ok).toBe(false);
  });

  it("daily refusal reports time until UTC midnight", () => {
    const r = decideReserve({ ...base, creditsToday: 180 }, a(1), now);
    expect(r).toEqual({ ok: false, reason: "daily_cap", retryAfterMs: 14 * 3600_000 });
  });

  it("honours dailyCapOverride", () => {
    expect(dailyCap({ dailyCapOverride: 30 })).toBe(30);
    expect(decideReserve({ ...base, dailyCapOverride: 30, creditsToday: 30 }, a(1), now).ok).toBe(
      false,
    );
  });

  it("paused refuses first", () => {
    expect(decideReserve({ ...base, paused: true }, a(1), now)).toEqual({
      ok: false,
      reason: "paused",
    });
  });
});

describe("time helpers", () => {
  it("utcDay and msUntilNextUtcDay", () => {
    expect(utcDay(Date.UTC(2026, 11, 17, 23, 59, 59))).toBe("2026-12-17");
    expect(msUntilNextUtcDay(Date.UTC(2026, 11, 17, 23, 59, 59))).toBe(1000);
    expect(msUntilNextUtcDay(Date.UTC(2026, 11, 31, 12, 0, 0))).toBe(12 * 3600_000);
  });
});
