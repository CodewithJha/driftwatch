import { PRIORITY_SHARE } from "./constants";
import { dailyCreditCap } from "./limits";

export type Priority = keyof typeof PRIORITY_SHARE;
export type BudgetState = "ok" | "slow" | "manual_only" | "exhausted" | "paused";
export type RefusalReason = "paused" | "exhausted" | "search_cap" | "daily_cap" | "extract_cap";

export type BudgetNumbers = {
  creditCap: number;
  creditReserve: number;
  creditsUsed: number;
  creditsToday: number;
  extractsToday: number;
  searchesToday: number;
  dailyCapOverride?: number;
  paused: boolean;
};

export const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export function msUntilNextUtcDay(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - ms;
}

export const spendable = (s: Pick<BudgetNumbers, "creditCap" | "creditReserve" | "creditsUsed">) =>
  s.creditCap - s.creditsUsed - s.creditReserve;

/** Thresholds are on spendable credits (cap - used - reserve), see BACKEND 11.2. */
export function budgetState(s: BudgetNumbers): BudgetState {
  if (s.paused) return "paused";
  const left = spendable(s);
  if (left < 1) return "exhausted";
  if (left < 150) return "manual_only";
  if (left < 300) return "slow";
  return "ok";
}

export const dailyCap = (s: Pick<BudgetNumbers, "dailyCapOverride">): number =>
  s.dailyCapOverride ?? dailyCreditCap();

export type ReserveDecision =
  { ok: true } | { ok: false; reason: RefusalReason; retryAfterMs?: number };

/** Order of checks follows CREDIT_BUDGET 6.4. Counters must already belong to today. */
export function decideReserve(
  s: BudgetNumbers,
  a: { op: string; estimate: number; priority: Priority },
  now: number,
): ReserveDecision {
  if (s.paused) return { ok: false, reason: "paused" };
  if (s.creditsUsed + a.estimate + s.creditReserve > s.creditCap) {
    return { ok: false, reason: "exhausted" };
  }
  const todayLimit = Math.floor(dailyCap(s) * PRIORITY_SHARE[a.priority]);
  if (s.creditsToday + a.estimate > todayLimit) {
    return { ok: false, reason: "daily_cap", retryAfterMs: msUntilNextUtcDay(now) };
  }
  return { ok: true };
}
