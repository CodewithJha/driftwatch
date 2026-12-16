import { v } from "convex/values";
import { internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  CREDIT_CAP,
  CREDIT_RESERVE,
  MAX_EXTRACTS_PER_DAY,
  MAX_PAGES_PER_SITE,
  MAX_SEARCHES_PER_DAY,
  SCRAPES_PER_MINUTE,
  SOFT_TARGET,
} from "./lib/constants";
import { globalAddsPerDay, maxWatchedPages, ownerAddsPerDay } from "./lib/limits";
import { budgetState, dailyCap, decideReserve, spendable, utcDay } from "./lib/budgetState";

const op = v.union(
  v.literal("map"),
  v.literal("crawl"),
  v.literal("scrape"),
  v.literal("batchScrape"),
  v.literal("jsonExtract"),
  v.literal("search"),
);
const priority = v.union(v.literal("essential"), v.literal("standard"), v.literal("optional"));

export async function getOrCreateSettings(ctx: MutationCtx, now: number): Promise<Doc<"settings">> {
  const existing = await ctx.db
    .query("settings")
    .withIndex("by_key", (q) => q.eq("key", "global"))
    .unique();
  if (existing) return existing;
  const id = await ctx.db.insert("settings", {
    key: "global",
    creditCap: CREDIT_CAP,
    creditReserve: CREDIT_RESERVE,
    creditsUsed: 0,
    searchesToday: 0,
    searchDay: utcDay(now),
    dayKey: utcDay(now),
    creditsToday: 0,
    extractsToday: 0,
    paused: false,
    scrapeWindowStart: 0,
    scrapeWindowCount: 0,
  });
  return (await ctx.db.get(id))!;
}

/** Resets the day counters inside the calling mutation, so a reserve just after midnight never sees yesterday's. */
async function rolledSettings(ctx: MutationCtx, now: number): Promise<Doc<"settings">> {
  const s = await getOrCreateSettings(ctx, now);
  const today = utcDay(now);
  if (s.dayKey === today && s.searchDay === today) return s;
  const patch = {
    dayKey: today,
    searchDay: today,
    creditsToday: 0,
    extractsToday: 0,
    searchesToday: 0,
  };
  await ctx.db.patch(s._id, patch);
  return { ...s, ...patch };
}

/** Sites that spend credits on a schedule: every selected page of every non-demo site. */
export async function watchedPageCount(
  ctx: Pick<QueryCtx, "db">,
  excludeSiteId?: Id<"sites">,
): Promise<number> {
  const sites = await ctx.db.query("sites").take(1000);
  let total = 0;
  for (const site of sites) {
    if (site.isDemo || site._id === excludeSiteId) continue;
    const rows = await ctx.db
      .query("pages")
      .withIndex("by_site_selected", (q) => q.eq("siteId", site._id).eq("selected", true))
      .take(100);
    total += rows.length;
  }
  return total;
}

/** Counts one new site against the app-wide daily limit. False when the limit is reached. */
export async function takeGlobalAdd(ctx: MutationCtx, now: number, cap: number): Promise<boolean> {
  const s = await getOrCreateSettings(ctx, now);
  const today = utcDay(now);
  const used = s.addsDay === today ? (s.addsToday ?? 0) : 0;
  if (used >= cap) return false;
  await ctx.db.patch(s._id, { addsDay: today, addsToday: used + 1 });
  return true;
}

export const init = internalMutation({
  args: {},
  handler: async (ctx) => {
    const before = await ctx.db
      .query("settings")
      .withIndex("by_key", (q) => q.eq("key", "global"))
      .unique();
    await getOrCreateSettings(ctx, Date.now());
    return { created: before === null };
  },
});

export const reserve = internalMutation({
  args: {
    op,
    estimate: v.number(),
    priority,
    siteId: v.optional(v.id("sites")),
    runId: v.optional(v.id("scanRuns")),
    ref: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const now = Date.now();
    const s = await rolledSettings(ctx, now);
    const decision = decideReserve(s, a, now);
    if (!decision.ok) return decision;
    if (a.op === "search" && s.searchesToday >= MAX_SEARCHES_PER_DAY) {
      return { ok: false as const, reason: "search_cap" as const };
    }
    if (a.op === "jsonExtract" && s.extractsToday >= MAX_EXTRACTS_PER_DAY) {
      return { ok: false as const, reason: "extract_cap" as const };
    }
    const ledgerId = await ctx.db.insert("creditLedger", {
      op: a.op,
      credits: a.estimate,
      state: "reserved",
      siteId: a.siteId,
      runId: a.runId,
      ref: a.ref?.slice(0, 200),
      at: now,
    });
    await ctx.db.patch(s._id, {
      creditsUsed: s.creditsUsed + a.estimate,
      creditsToday: s.creditsToday + a.estimate,
      ...(a.op === "search" ? { searchesToday: s.searchesToday + 1 } : {}),
      ...(a.op === "jsonExtract" ? { extractsToday: s.extractsToday + 1 } : {}),
    });
    return { ok: true as const, ledgerId };
  },
});

/** Settles a reservation. A refund of yesterday's reservation must not hand credits back to today. */
export async function settleLedger(
  ctx: MutationCtx,
  ledgerId: Id<"creditLedger">,
  reportedCredits?: number,
): Promise<void> {
  const row = await ctx.db.get(ledgerId);
  if (!row || row.state === "settled") return;
  const now = Date.now();
  const s = await rolledSettings(ctx, now);
  const reported = reportedCredits ?? row.credits;
  const delta = reported - row.credits;
  await ctx.db.patch(ledgerId, { reportedCredits: reported, state: "settled" });
  const sameDay = utcDay(row.at) === s.dayKey;
  await ctx.db.patch(s._id, {
    creditsUsed: Math.max(0, s.creditsUsed + delta),
    ...(sameDay ? { creditsToday: Math.max(0, s.creditsToday + delta) } : {}),
  });
  if (row.runId) await ctx.db.patch(row.runId, { settled: true });
}

export const record = internalMutation({
  args: { ledgerId: v.id("creditLedger"), reportedCredits: v.optional(v.number()) },
  handler: async (ctx, { ledgerId, reportedCredits }) => {
    await settleLedger(ctx, ledgerId, reportedCredits);
    return null;
  },
});

export const claimSlot = internalMutation({
  args: { n: v.number() },
  handler: async (ctx, { n }) => {
    if (!Number.isInteger(n) || n < 1 || n > SCRAPES_PER_MINUTE) {
      throw new Error(`claimSlot: n must be an integer from 1 to ${SCRAPES_PER_MINUTE}`);
    }
    const now = Date.now();
    const s = await getOrCreateSettings(ctx, now);
    const fresh = now - s.scrapeWindowStart >= 60_000;
    const start = fresh ? now : s.scrapeWindowStart;
    const count = fresh ? 0 : s.scrapeWindowCount;
    if (count + n > SCRAPES_PER_MINUTE) {
      return { ok: false as const, retryAfterMs: start + 60_000 - now };
    }
    await ctx.db.patch(s._id, { scrapeWindowStart: start, scrapeWindowCount: count + n });
    return { ok: true as const };
  },
});

export const status = query({
  args: {},
  handler: async (ctx) => {
    const s = await ctx.db
      .query("settings")
      .withIndex("by_key", (q) => q.eq("key", "global"))
      .unique();
    const now = Date.now();
    const cap = s?.creditCap ?? CREDIT_CAP;
    const reserve = s?.creditReserve ?? CREDIT_RESERVE;
    const used = s?.creditsUsed ?? 0;
    const sameDay = s?.dayKey === utcDay(now);
    const creditsToday = sameDay ? (s?.creditsToday ?? 0) : 0;
    const limit = dailyCap({ dailyCapOverride: s?.dailyCapOverride });
    return {
      cap,
      reserve,
      used,
      spendable: spendable({ creditCap: cap, creditReserve: reserve, creditsUsed: used }),
      state: budgetState({
        creditCap: cap,
        creditReserve: reserve,
        creditsUsed: used,
        creditsToday,
        extractsToday: 0,
        searchesToday: 0,
        paused: s?.paused ?? false,
      }),
      softTarget: SOFT_TARGET,
      overSoftTarget: used > SOFT_TARGET,
      searchesToday: s && s.searchDay === utcDay(now) ? s.searchesToday : 0,
      searchCap: MAX_SEARCHES_PER_DAY,
      dailyCap: limit,
      creditsToday,
      dayKey: utcDay(now),
      dailyRemaining: Math.max(0, limit - creditsToday),
      extractsToday: sameDay ? (s?.extractsToday ?? 0) : 0,
      limits: {
        ownerAddsPerDay: ownerAddsPerDay(),
        globalAddsPerDay: globalAddsPerDay(),
        globalAddsToday: s?.addsDay === utcDay(now) ? (s.addsToday ?? 0) : 0,
        maxPagesPerSite: MAX_PAGES_PER_SITE,
        maxWatchedPages: maxWatchedPages(),
        watchedPages: await watchedPageCount(ctx),
      },
      lastRollupAt: s?.lastRollupAt,
    };
  },
});
