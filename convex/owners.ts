import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { ownerAddsPerDay } from "./lib/limits";
import { fail } from "./lib/errors";
import { isOwnerKey } from "./lib/auth";
import { utcDay } from "./lib/budgetState";

const TOUCH_AFTER_MS = 60 * 60_000;

export const ensure = mutation({
  args: { ownerKey: v.string() },
  returns: v.object({ created: v.boolean() }),
  handler: async (ctx, { ownerKey }) => {
    if (!isOwnerKey(ownerKey)) throw fail("INVALID_ARGUMENT", "ownerKey must be a UUID v4");
    const now = Date.now();
    const row = await ctx.db
      .query("owners")
      .withIndex("by_key", (q) => q.eq("ownerKey", ownerKey))
      .unique();
    if (!row) {
      await ctx.db.insert("owners", {
        ownerKey,
        createdAt: now,
        lastSeenAt: now,
        addsToday: 0,
        rescansToday: 0,
        quotaDay: utcDay(now),
      });
      return { created: true };
    }
    if (now - row.lastSeenAt > TOUCH_AFTER_MS) await ctx.db.patch(row._id, { lastSeenAt: now });
    return { created: false };
  },
});

/** How many new sites this visitor may still add today. */
export const quota = query({
  args: { ownerKey: v.string() },
  handler: async (ctx, { ownerKey }) => {
    const limit = ownerAddsPerDay();
    const row = isOwnerKey(ownerKey)
      ? await ctx.db
          .query("owners")
          .withIndex("by_key", (q) => q.eq("ownerKey", ownerKey))
          .unique()
      : null;
    const used = row && row.quotaDay === utcDay(Date.now()) ? row.addsToday : 0;
    return { addsToday: used, addsPerDay: limit, addsLeft: Math.max(0, limit - used) };
  },
});
