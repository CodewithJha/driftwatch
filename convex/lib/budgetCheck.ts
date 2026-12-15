import type { QueryCtx } from "../_generated/server";
import { CREDIT_CAP, CREDIT_RESERVE } from "./constants";
import {
  budgetState,
  decideReserve,
  utcDay,
  type BudgetNumbers,
  type BudgetState,
  type Priority,
} from "./budgetState";

/** Read-only view of the settings row with day counters rolled to today. */
export async function budgetNumbers(
  ctx: Pick<QueryCtx, "db">,
  now: number,
): Promise<BudgetNumbers> {
  const s = await ctx.db
    .query("settings")
    .withIndex("by_key", (q) => q.eq("key", "global"))
    .unique();
  const today = utcDay(now);
  return {
    creditCap: s?.creditCap ?? CREDIT_CAP,
    creditReserve: s?.creditReserve ?? CREDIT_RESERVE,
    creditsUsed: s?.creditsUsed ?? 0,
    creditsToday: s?.dayKey === today ? s.creditsToday : 0,
    extractsToday: s?.dayKey === today ? s.extractsToday : 0,
    searchesToday: s?.searchDay === today ? s.searchesToday : 0,
    dailyCapOverride: s?.dailyCapOverride,
    paused: s?.paused ?? false,
  };
}

export async function currentBudgetState(
  ctx: Pick<QueryCtx, "db">,
  now: number,
): Promise<BudgetState> {
  return budgetState(await budgetNumbers(ctx, now));
}

/** The same arithmetic as budget.reserve, without writing. Advisory only. */
export async function budgetAllows(
  ctx: Pick<QueryCtx, "db">,
  estimate: number,
  now: number,
  priority: Priority = "standard",
): Promise<boolean> {
  const decision = decideReserve(
    await budgetNumbers(ctx, now),
    { op: "batchScrape", estimate, priority },
    now,
  );
  return decision.ok;
}
