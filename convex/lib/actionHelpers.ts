import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";

export const MAX_SLOT_WAIT_MS = 60_000;

// Looks up setTimeout at call time so fake timers in tests can drive it.
export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Takes scrape slots from the team-wide per-minute window, waiting once if the window is full. */
export async function claimSlots(ctx: ActionCtx, n: number): Promise<void> {
  const first = await ctx.runMutation(internal.budget.claimSlot, { n });
  if (first.ok) return;
  await sleep(Math.min(first.retryAfterMs, MAX_SLOT_WAIT_MS));
  await ctx.runMutation(internal.budget.claimSlot, { n });
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
