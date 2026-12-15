import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";

export type BudgetStatus = FunctionReturnType<typeof api.budget.status>;

/**
 * Why paid actions (add site, rescan, save picks) are blocked right now, or
 * null. While the status is loading or failed the server decides, so the
 * buttons stay enabled (UI 13.4).
 */
export function spendBlockedReason(budget: BudgetStatus | undefined): string | null {
  if (!budget) return null;
  if (budget.state === "paused") return "Scanning is paused by the operator.";
  if (budget.state === "exhausted") return "Credits are used up for now.";
  return null;
}

/** Hours between scans at the current budget state (UI 6.4). */
export function scanCadenceHours(base: number, budget: BudgetStatus | undefined): number {
  return budget && budget.state !== "ok" ? Math.max(base, 24) : base;
}
