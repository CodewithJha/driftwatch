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

export const BUDGET_STATE_COPY: Record<BudgetStatus["state"], string> = {
  ok: "Everything is on. Scans run on their normal schedule.",
  slow: "Credits are getting low. Scans run every 24 hours instead of 12.",
  manual_only:
    "Credits are running low. Automatic scans have stopped. You can still rescan a site yourself.",
  exhausted:
    "Credits are used up. Driftwatch has stopped scanning. You can still read everything, and alerts for existing changes still work.",
  paused: "Scanning is paused by the operator. Reading still works.",
};

/**
 * The state line shown in the budget panel. The pool state only reflects the total
 * credits, so a reached daily cap is reported here as its own guarded state.
 */
export function budgetStateLine(budget: BudgetStatus): {
  label: string;
  copy: string;
  tone: string;
} {
  if (budget.state === "ok" || budget.state === "slow" || budget.state === "manual_only") {
    if (budget.dailyRemaining <= 0) {
      return {
        label: "daily limit",
        tone: "exhausted",
        copy: "The daily credit limit is reached. Scans and new sites wait until 00:00 UTC. You can still read everything.",
      };
    }
  }
  return {
    label: budget.state.replace("_", " "),
    copy: BUDGET_STATE_COPY[budget.state],
    tone: budget.state,
  };
}

export const BUDGET_STATE_TITLE: Record<BudgetStatus["state"], string> = {
  ok: "Credits are fine",
  slow: "Credits are getting low",
  manual_only: "Automatic scans stopped",
  exhausted: "Credits are used up",
  paused: "Scanning is paused",
};

export function budgetTone(state: BudgetStatus["state"]): "info" | "warn" | "error" {
  return state === "exhausted" ? "error" : state === "slow" ? "info" : "warn";
}
