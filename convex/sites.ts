import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { canSee, readOwner, requireOwner, SYSTEM_OWNER } from "./lib/auth";
import { takeGlobalAdd, watchedPageCount } from "./budget";
import {
  globalAddsPerDay,
  maxWatchedPages,
  ownerAddsPerDay,
  publicAddsAllowed,
} from "./lib/limits";
import { budgetAllows, currentBudgetState } from "./lib/budgetCheck";
import { utcDay, msUntilNextUtcDay, type BudgetState } from "./lib/budgetState";
import {
  MAX_PAGES_PER_SITE,
  RESCANS_PER_DAY,
  RESCAN_COOLDOWN_MS,
  SCAN_LOCK_TTL_MS,
} from "./lib/constants";
import { fail } from "./lib/errors";
import { hostOf, normalizeUrl, registrableDomain } from "./lib/normalizeUrl";
import { DEFAULT_IGNORE_PATTERNS, PRESETS } from "./lib/presets";

const HOUR_MS = 3_600_000;
const DEFAULT_SCAN_INTERVAL_HOURS = 12;
const MAX_ERROR_CHARS = 500;

type Trigger = Doc<"scanRuns">["trigger"];
const zeroCounts = { new: 0, same: 0, changed: 0, removed: 0, error: 0 };

/** Cadence in ms. Doubled while the budget is in the slow band (FR-BUDGET-4). */
export function effectiveIntervalMs(
  site: Pick<Doc<"sites">, "scanIntervalHours">,
  state: BudgetState,
): number {
  return site.scanIntervalHours * HOUR_MS * (state === "slow" ? 2 : 1);
}

/**
 * Takes the per-site scan lock and inserts the run in the caller's transaction, so two scheduled
 * scans can never both pass a read-then-lock check.
 */
export async function acquireScanLockHelper(
  ctx: MutationCtx,
  siteId: Id<"sites">,
  trigger: Trigger,
): Promise<{ runId: Id<"scanRuns"> } | { busy: true }> {
  const now = Date.now();
  const site = await ctx.db.get(siteId);
  if (!site) throw fail("NOT_FOUND", "Site not found");
  if (site.activeRunId && site.scanLockUntil !== undefined && site.scanLockUntil > now) {
    return { busy: true };
  }
  if (site.activeRunId) {
    const stale = await ctx.db.get(site.activeRunId);
    if (stale && stale.status === "running") {
      // A run with a batch is resumed by recoverStaleRuns, not abandoned.
      if (stale.batchId) return { busy: true };
      await ctx.db.patch(stale._id, { status: "failed", finishedAt: now, error: "lock expired" });
    }
  }
  const runId = await ctx.db.insert("scanRuns", {
    siteId,
    trigger,
    status: "running",
    startedAt: now,
    pagesTotal: 0,
    appliedCount: 0,
    counts: zeroCounts,
    creditsEstimated: 0,
  });
  await ctx.db.patch(siteId, { scanLockUntil: now + SCAN_LOCK_TTL_MS, activeRunId: runId });
  return { runId };
}

/** Sets `watching` and schedules the next scan one full interval from now. */
export async function markWatchingHelper(ctx: MutationCtx, siteId: Id<"sites">): Promise<void> {
  const site = await ctx.db.get(siteId);
  if (!site) return;
  const now = Date.now();
  const state = await currentBudgetState(ctx, now);
  await ctx.db.patch(siteId, {
    status: "watching",
    nextScanAt: now + effectiveIntervalMs(site, state),
  });
}

async function rolledOwner(ctx: MutationCtx, owner: Doc<"owners">, now: number) {
  const today = utcDay(now);
  if (owner.quotaDay === today) return owner;
  const patch = { addsToday: 0, rescansToday: 0, quotaDay: today };
  await ctx.db.patch(owner._id, patch);
  return { ...owner, ...patch };
}

function changeTag(): string {
  const tag = process.env.CHANGE_TAG;
  if (!tag) throw fail("INVALID_ARGUMENT", "CHANGE_TAG is not configured");
  return tag;
}

async function visibleSite(
  ctx: QueryCtx,
  ownerKey: string,
  siteId: Id<"sites">,
): Promise<Doc<"sites"> | null> {
  const site = await ctx.db.get(siteId);
  if (!site) return null;
  const owner = await readOwner(ctx, ownerKey);
  return canSee(site.ownerKey, owner?.ownerKey ?? null) ? site : null;
}

// ---- public mutations ----------------------------------------------------

export const add = mutation({
  args: {
    ownerKey: v.string(),
    url: v.optional(v.string()),
    presetId: v.optional(v.string()),
    name: v.optional(v.string()),
  },
  handler: async (ctx, a): Promise<{ siteId: Id<"sites">; existing: boolean }> => {
    const now = Date.now();
    const owner = await rolledOwner(ctx, await requireOwner(ctx, a.ownerKey), now);
    if ((a.url === undefined) === (a.presetId === undefined)) {
      throw fail("INVALID_ARGUMENT", "Provide exactly one of url or presetId");
    }
    const name = a.name?.trim();
    if (name !== undefined && (name.length < 1 || name.length > 80)) {
      throw fail("INVALID_ARGUMENT", "name must be 1 to 80 characters");
    }

    const preset = a.presetId === undefined ? undefined : PRESETS[a.presetId];
    if (a.presetId !== undefined && !preset) throw fail("NOT_FOUND", "Unknown preset");
    const rootUrl = normalizeUrl(preset ? preset.rootUrl : a.url!);

    const sameRoot = await ctx.db
      .query("sites")
      .withIndex("by_root", (q) => q.eq("rootUrl", rootUrl))
      .collect();
    const found = preset
      ? sameRoot.find((s) => s.ownerKey === SYSTEM_OWNER && !s.isDemo)
      : sameRoot.find((s) => s.ownerKey === owner.ownerKey);
    if (found) return { siteId: found._id, existing: true };

    if (preset === undefined && !publicAddsAllowed()) {
      throw fail("FORBIDDEN", "Adding sites by address is switched off. Presets still work.");
    }
    const tag = changeTag();
    if (owner.addsToday >= ownerAddsPerDay()) {
      throw fail(
        "QUOTA_EXCEEDED",
        `You can add ${ownerAddsPerDay()} new sites per day. The limit resets at 00:00 UTC.`,
        { retryAfterMs: msUntilNextUtcDay(now) },
      );
    }
    if (
      preset &&
      (await watchedPageCount(ctx)) + new Set(preset.seedUrls).size > maxWatchedPages()
    ) {
      throw fail(
        "PAGE_LIMIT",
        `The app-wide limit of ${maxWatchedPages()} watched pages is reached`,
      );
    }
    if (!(await takeGlobalAdd(ctx, now, globalAddsPerDay()))) {
      throw fail(
        "QUOTA_EXCEEDED",
        `All visitors together can add ${globalAddsPerDay()} new sites per day, and that limit is reached. It resets at 00:00 UTC.`,
        { retryAfterMs: msUntilNextUtcDay(now) },
      );
    }
    if (!(await budgetAllows(ctx, 1, now, "essential"))) {
      throw fail("BUDGET_EXCEEDED", "The credit budget does not allow a new site");
    }
    await ctx.db.patch(owner._id, { addsToday: owner.addsToday + 1 });

    const siteId = await ctx.db.insert("sites", {
      ownerKey: preset ? SYSTEM_OWNER : owner.ownerKey,
      name: name ?? preset?.name ?? hostOf(rootUrl),
      rootUrl,
      host: registrableDomain(hostOf(rootUrl)),
      ...(a.presetId ? { presetId: a.presetId } : {}),
      status: preset ? "baselining" : "discovering",
      ignorePatterns: DEFAULT_IGNORE_PATTERNS,
      alertAll: false,
      scanIntervalHours: DEFAULT_SCAN_INTERVAL_HOURS,
      nextScanAt: now + DEFAULT_SCAN_INTERVAL_HOURS * HOUR_MS,
      changeTag: tag,
      isDemo: false,
    });
    if (preset) {
      for (const seed of new Set(preset.seedUrls.map(normalizeUrl))) {
        await ctx.db.insert("pages", {
          siteId,
          url: seed,
          source: "preset",
          rankScore: 0,
          selected: true,
          muted: false,
          pageStatus: "pending",
          suppressedChanges: 0,
          consecutiveErrors: 0,
        });
      }
      await ctx.scheduler.runAfter(0, internal.discoveryActions.captureBaseline, { siteId });
    } else {
      await ctx.scheduler.runAfter(0, internal.discoveryActions.discoverSite, { siteId });
    }
    return { siteId, existing: false };
  },
});

export const selectPages = mutation({
  args: {
    ownerKey: v.string(),
    siteId: v.id("sites"),
    pageIds: v.array(v.id("pages")),
    extraUrls: v.optional(v.array(v.string())),
  },
  handler: async (ctx, a): Promise<{ selectedCount: number; newBaselines: number }> => {
    const owner = await requireOwner(ctx, a.ownerKey);
    const site = await ctx.db.get(a.siteId);
    if (!site || !canSee(site.ownerKey, owner.ownerKey)) throw fail("NOT_FOUND", "Site not found");
    if (site.ownerKey === SYSTEM_OWNER) throw fail("FORBIDDEN", "This site cannot be edited");
    if (site.status !== "needs_selection" && site.status !== "watching") {
      throw fail("STATE_CONFLICT", "The site is not ready for page selection");
    }

    const pages = await ctx.db
      .query("pages")
      .withIndex("by_site", (q) => q.eq("siteId", a.siteId))
      .collect();
    const byId = new Map(pages.map((p) => [p._id as string, p]));
    const byUrl = new Map(pages.map((p) => [p.url, p]));

    const selected = new Set<string>();
    for (const id of a.pageIds) {
      if (!byId.has(id)) throw fail("INVALID_ARGUMENT", "A page does not belong to this site");
      selected.add(id);
    }
    const newManual = new Set<string>();
    for (const raw of a.extraUrls ?? []) {
      const url = normalizeUrl(raw);
      if (registrableDomain(hostOf(url)) !== site.host) {
        throw fail("INVALID_URL", "URL is not on the same site");
      }
      const existing = byUrl.get(url);
      if (existing) selected.add(existing._id);
      else newManual.add(url);
    }
    const total = selected.size + newManual.size;
    if (total > MAX_PAGES_PER_SITE) {
      throw fail("PAGE_LIMIT", `At most ${MAX_PAGES_PER_SITE} pages can be watched`);
    }
    if (total === 0) throw fail("INVALID_ARGUMENT", "Select at least one page");
    if ((await watchedPageCount(ctx, a.siteId)) + total > maxWatchedPages()) {
      throw fail(
        "PAGE_LIMIT",
        `The app-wide limit of ${maxWatchedPages()} watched pages is reached. Unwatch pages elsewhere first.`,
      );
    }

    let pending = 0;
    for (const page of pages) {
      const want = selected.has(page._id);
      const reset =
        want && !page.selected && (page.pageStatus === "removed" || page.pageStatus === "error");
      if (want && (page.pageStatus === "pending" || reset)) pending++;
      if (page.selected !== want || reset) {
        await ctx.db.patch(page._id, {
          selected: want,
          ...(reset
            ? { pageStatus: "pending" as const, consecutiveErrors: 0, lastError: undefined }
            : {}),
        });
      }
    }
    for (const url of newManual) {
      await ctx.db.insert("pages", {
        siteId: a.siteId,
        url,
        source: "manual",
        rankScore: 0,
        selected: true,
        muted: false,
        pageStatus: "pending",
        suppressedChanges: 0,
        consecutiveErrors: 0,
      });
      pending++;
    }

    if (pending > 0) {
      await ctx.db.patch(a.siteId, { status: "baselining" });
      await ctx.scheduler.runAfter(0, internal.discoveryActions.captureBaseline, {
        siteId: a.siteId,
      });
    } else if (site.status === "needs_selection") {
      const state = await currentBudgetState(ctx, Date.now());
      await ctx.db.patch(a.siteId, {
        status: "watching",
        nextScanAt: Date.now() + effectiveIntervalMs(site, state),
      });
    }
    return { selectedCount: total, newBaselines: pending };
  },
});

export const requestRescan = mutation({
  args: { ownerKey: v.string(), siteId: v.id("sites") },
  handler: async (
    ctx,
    a,
  ): Promise<{ runId: Id<"scanRuns"> | null; restarted?: "discovery" | "baseline" }> => {
    const now = Date.now();
    const owner = await rolledOwner(ctx, await requireOwner(ctx, a.ownerKey), now);
    const site = await ctx.db.get(a.siteId);
    if (!site || !canSee(site.ownerKey, owner.ownerKey)) throw fail("NOT_FOUND", "Site not found");
    if (site.status === "paused_budget") throw fail("BUDGET_EXCEEDED", "Scanning is paused");
    if (site.status !== "watching" && site.status !== "error") {
      throw fail("STATE_CONFLICT", "The site cannot be scanned right now");
    }
    const [latest] = await ctx.db
      .query("scanRuns")
      .withIndex("by_site_started", (q) => q.eq("siteId", a.siteId))
      .order("desc")
      .take(1);
    if (latest && latest.startedAt > now - RESCAN_COOLDOWN_MS) {
      throw fail("COOLDOWN", "A scan ran a moment ago", {
        retryAfterMs: latest.startedAt + RESCAN_COOLDOWN_MS - now,
      });
    }
    if (owner.rescansToday >= RESCANS_PER_DAY) {
      throw fail("QUOTA_EXCEEDED", "Daily rescan limit reached", {
        retryAfterMs: msUntilNextUtcDay(now),
      });
    }

    const pages = await ctx.db
      .query("pages")
      .withIndex("by_site", (q) => q.eq("siteId", a.siteId))
      .collect();
    const targets = pages.filter((p) => p.selected && !p.muted && p.pageStatus !== "removed");
    const needsBaseline = targets.some(
      (p) => p.pageStatus === "pending" || p.lastContentHash === undefined,
    );
    const rediscover = site.status === "error" && pages.length === 0;
    const rebaseline = site.status === "error" && !rediscover && needsBaseline;

    if (!(await budgetAllows(ctx, Math.max(1, targets.length), now))) {
      throw fail("BUDGET_EXCEEDED", "The credit budget does not allow a scan");
    }
    if (rediscover || rebaseline) {
      await ctx.db.patch(owner._id, { rescansToday: owner.rescansToday + 1 });
      await ctx.db.patch(site._id, {
        status: rediscover ? "discovering" : "baselining",
        lastError: undefined,
      });
      if (rediscover) {
        await ctx.scheduler.runAfter(0, internal.discoveryActions.discoverSite, {
          siteId: site._id,
        });
      } else {
        await ctx.scheduler.runAfter(0, internal.discoveryActions.captureBaseline, {
          siteId: site._id,
        });
      }
      return { runId: null, restarted: rediscover ? "discovery" : "baseline" };
    }
    if (targets.length === 0) {
      throw fail("STATE_CONFLICT", "No pages are selected for this site. Select pages first.");
    }

    const lock = await acquireScanLockHelper(ctx, a.siteId, "manual");
    if ("busy" in lock) throw fail("BUSY", "A scan is already in progress");
    await ctx.db.patch(owner._id, { rescansToday: owner.rescansToday + 1 });
    await ctx.scheduler.runAfter(0, internal.scanActions.runSite, {
      siteId: a.siteId,
      runId: lock.runId,
    });
    return { runId: lock.runId };
  },
});

export const setPageMuted = mutation({
  args: { ownerKey: v.string(), pageId: v.id("pages"), muted: v.boolean() },
  handler: async (ctx, a): Promise<null> => {
    const owner = await requireOwner(ctx, a.ownerKey);
    const page = await ctx.db.get(a.pageId);
    const site = page ? await ctx.db.get(page.siteId) : null;
    if (!page || !site || !canSee(site.ownerKey, owner.ownerKey)) {
      throw fail("NOT_FOUND", "Page not found");
    }
    if (site.ownerKey !== owner.ownerKey) throw fail("FORBIDDEN", "This site cannot be edited");
    if (page.muted !== a.muted) await ctx.db.patch(page._id, { muted: a.muted });
    return null;
  },
});

// ---- public queries ------------------------------------------------------

async function siteView(ctx: QueryCtx, site: Doc<"sites">, ownerKey: string | null) {
  const pages = await ctx.db
    .query("pages")
    .withIndex("by_site", (q) => q.eq("siteId", site._id))
    .collect();
  const runs = await ctx.db
    .query("scanRuns")
    .withIndex("by_site_started", (q) => q.eq("siteId", site._id))
    .order("desc")
    .take(50);
  const recent = await ctx.db
    .query("changes")
    .withIndex("by_site_detected", (q) => q.eq("siteId", site._id))
    .order("desc")
    .take(20);
  let unreadChanges = 0;
  for (const c of recent) {
    if (c.severity === "low") continue;
    const ack = ownerKey
      ? await ctx.db
          .query("acks")
          .withIndex("by_owner_change", (q) => q.eq("ownerKey", ownerKey).eq("changeId", c._id))
          .unique()
      : null;
    if (!ack) unreadChanges++;
  }
  return {
    _id: site._id,
    name: site.name,
    rootUrl: site.rootUrl,
    host: site.host,
    status: site.status,
    isDemo: site.isDemo,
    presetId: site.presetId,
    pageCount: pages.length,
    selectedCount: pages.filter((p) => p.selected).length,
    lastScanAt: site.lastScanAt,
    nextScanAt: site.nextScanAt,
    scanLockUntil: site.scanLockUntil,
    lastScanStatus: site.lastScanStatus,
    lastError: site.lastError,
    creditsSpent: runs.reduce((n, r) => n + (r.creditsReported ?? r.creditsEstimated), 0),
    unreadChanges,
  };
}

export const list = query({
  args: { ownerKey: v.string() },
  handler: async (ctx, { ownerKey }) => {
    const owner = await readOwner(ctx, ownerKey);
    const keys = owner ? [owner.ownerKey, SYSTEM_OWNER] : [SYSTEM_OWNER];
    const sites: Doc<"sites">[] = [];
    for (const k of keys) {
      sites.push(
        ...(await ctx.db
          .query("sites")
          .withIndex("by_owner", (q) => q.eq("ownerKey", k))
          .collect()),
      );
    }
    return Promise.all(sites.map((s) => siteView(ctx, s, owner?.ownerKey ?? null)));
  },
});

export const get = query({
  args: { ownerKey: v.string(), siteId: v.id("sites") },
  handler: async (ctx, a) => {
    const site = await visibleSite(ctx, a.ownerKey, a.siteId);
    if (!site) return null;
    const owner = await readOwner(ctx, a.ownerKey);
    const run = site.activeRunId ? await ctx.db.get(site.activeRunId) : null;
    return {
      ...(await siteView(ctx, site, owner?.ownerKey ?? null)),
      ignorePatterns: site.ignorePatterns,
      discoveryNote: site.discoveryNote,
      alertAll: site.alertAll,
      scanIntervalHours: site.scanIntervalHours,
      activeRun:
        run && run.status === "running"
          ? {
              _id: run._id,
              status: run.status,
              startedAt: run.startedAt,
              pagesTotal: run.pagesTotal,
              appliedCount: run.appliedCount,
              counts: run.counts,
            }
          : undefined,
    };
  },
});

export const listPages = query({
  args: { ownerKey: v.string(), siteId: v.id("sites") },
  handler: async (ctx, a) => {
    if (!(await visibleSite(ctx, a.ownerKey, a.siteId))) return [];
    const pages = await ctx.db
      .query("pages")
      .withIndex("by_site", (q) => q.eq("siteId", a.siteId))
      .collect();
    return pages
      .map((p) => ({
        _id: p._id,
        url: p.url,
        title: p.title,
        source: p.source,
        rankScore: p.rankScore,
        selected: p.selected,
        muted: p.muted,
        pageStatus: p.pageStatus,
        visibility: p.visibility,
        lastCheckedAt: p.lastCheckedAt,
        lastChangedAt: p.lastChangedAt,
        suppressedChanges: p.suppressedChanges,
        lastError: p.lastError,
      }))
      .sort((x, y) => y.rankScore - x.rankScore || (x.url < y.url ? -1 : x.url > y.url ? 1 : 0));
  },
});

export const recentRuns = query({
  args: { ownerKey: v.string(), siteId: v.id("sites"), limit: v.optional(v.number()) },
  handler: async (ctx, a) => {
    if (!(await visibleSite(ctx, a.ownerKey, a.siteId))) return [];
    const limit = Math.min(Math.max(Math.trunc(a.limit ?? 10), 1), 25);
    const runs = await ctx.db
      .query("scanRuns")
      .withIndex("by_site_started", (q) => q.eq("siteId", a.siteId))
      .order("desc")
      .take(limit);
    return runs.map((r) => ({
      _id: r._id,
      trigger: r.trigger,
      status: r.status,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      counts: r.counts,
      creditsEstimated: r.creditsEstimated,
      creditsReported: r.creditsReported,
      error: r.error,
    }));
  },
});

// ---- internal ------------------------------------------------------------

export const getInternal = internalQuery({
  args: { siteId: v.id("sites") },
  handler: async (ctx, { siteId }) => ctx.db.get(siteId),
});

export const markDiscovered = internalMutation({
  args: {
    siteId: v.id("sites"),
    pages: v.array(
      v.object({ url: v.string(), title: v.optional(v.string()), rankScore: v.number() }),
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, a): Promise<{ inserted: number }> => {
    const site = await ctx.db.get(a.siteId);
    if (!site || site.status !== "discovering") return { inserted: 0 };
    let inserted = 0;
    for (const p of a.pages.slice(0, MAX_PAGES_PER_SITE)) {
      const existing = await ctx.db
        .query("pages")
        .withIndex("by_site_url", (q) => q.eq("siteId", a.siteId).eq("url", p.url))
        .unique();
      if (existing) continue;
      await ctx.db.insert("pages", {
        siteId: a.siteId,
        url: p.url,
        ...(p.title ? { title: p.title } : {}),
        source: "map",
        rankScore: p.rankScore,
        selected: false,
        muted: false,
        pageStatus: "pending",
        suppressedChanges: 0,
        consecutiveErrors: 0,
      });
      inserted++;
    }
    await ctx.db.patch(a.siteId, {
      status: "needs_selection",
      discoveryNote: a.note,
      lastError: undefined,
    });
    return { inserted };
  },
});

export const markDiscoveryFailed = internalMutation({
  args: { siteId: v.id("sites"), error: v.string() },
  handler: async (ctx, { siteId, error }): Promise<null> => {
    await ctx.db.patch(siteId, { status: "error", lastError: error.slice(0, MAX_ERROR_CHARS) });
    return null;
  },
});

export const markWatching = internalMutation({
  args: { siteId: v.id("sites") },
  handler: async (ctx, { siteId }): Promise<null> => {
    await markWatchingHelper(ctx, siteId);
    return null;
  },
});

export const markPausedBudget = internalMutation({
  args: { siteId: v.id("sites") },
  handler: async (ctx, { siteId }): Promise<null> => {
    await ctx.db.patch(siteId, { status: "paused_budget" });
    return null;
  },
});

export const markBaselineFailed = internalMutation({
  args: { siteId: v.id("sites"), error: v.string() },
  handler: async (ctx, { siteId, error }): Promise<null> => {
    const pages = await ctx.db
      .query("pages")
      .withIndex("by_site", (q) => q.eq("siteId", siteId))
      .collect();
    const baselined = pages.some((p) => p.selected && p.lastContentHash !== undefined);
    await ctx.db.patch(siteId, {
      status: baselined ? "watching" : "error",
      lastError: error.slice(0, MAX_ERROR_CHARS),
    });
    return null;
  },
});

export const scanTargets = internalQuery({
  args: { siteId: v.id("sites") },
  handler: async (ctx, { siteId }) => {
    const site = await ctx.db.get(siteId);
    if (!site) return null;
    const pages = await ctx.db
      .query("pages")
      .withIndex("by_site_selected", (q) => q.eq("siteId", siteId).eq("selected", true))
      .take(MAX_PAGES_PER_SITE);
    return {
      site,
      pages: pages
        .filter((p) => !p.muted && p.pageStatus !== "removed")
        .map((p) => ({ _id: p._id, url: p.url, lastContentLength: p.lastContentLength })),
    };
  },
});

export const baselineTargets = internalQuery({
  args: { siteId: v.id("sites") },
  handler: async (ctx, { siteId }) => {
    const site = await ctx.db.get(siteId);
    if (!site) return null;
    const pages = await ctx.db
      .query("pages")
      .withIndex("by_site_selected", (q) => q.eq("siteId", siteId).eq("selected", true))
      .take(MAX_PAGES_PER_SITE);
    return {
      site,
      pages: pages
        .filter((p) => !p.muted && (p.pageStatus === "pending" || p.pageStatus === "error"))
        .map((p) => ({ _id: p._id, url: p.url })),
    };
  },
});

export const acquireScanLock = internalMutation({
  args: {
    siteId: v.id("sites"),
    trigger: v.union(
      v.literal("cron"),
      v.literal("manual"),
      v.literal("seed"),
      v.literal("baseline"),
    ),
  },
  handler: async (ctx, a) => acquireScanLockHelper(ctx, a.siteId, a.trigger),
});

export const extendScanLock = internalMutation({
  args: { siteId: v.id("sites"), runId: v.id("scanRuns") },
  handler: async (ctx, { siteId, runId }): Promise<boolean> => {
    const site = await ctx.db.get(siteId);
    if (!site || site.activeRunId !== runId) return false;
    await ctx.db.patch(siteId, { scanLockUntil: Date.now() + SCAN_LOCK_TTL_MS });
    return true;
  },
});

export const releaseScanLock = internalMutation({
  args: { siteId: v.id("sites"), runId: v.id("scanRuns") },
  handler: async (ctx, { siteId, runId }): Promise<null> => {
    const site = await ctx.db.get(siteId);
    if (site && site.activeRunId === runId) {
      await ctx.db.patch(siteId, { scanLockUntil: undefined, activeRunId: undefined });
    }
    return null;
  },
});
