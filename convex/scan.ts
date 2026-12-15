import { v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { settleLedger } from "./budget";
import { budgetNumbers } from "./lib/budgetCheck";
import { budgetState } from "./lib/budgetState";
import {
  EXCERPT_CHARS,
  EXTRACT_STAGGER_MS,
  RUN_DEADLINE_MS,
  RUN_STALE_MS,
  SCAN_LOCK_TTL_MS,
  SITE_STAGGER_MS,
} from "./lib/constants";
import { filterDiff } from "./lib/diffFilter";
import { hostOf, normalizeUrl, sameSite } from "./lib/normalizeUrl";
import { PRESETS } from "./lib/presets";
import { classify } from "./lib/rules";
import { buildSearchText } from "./lib/searchText";
import { acquireScanLockHelper, effectiveIntervalMs, markWatchingHelper } from "./sites";

const DAY_MS = 86_400_000;
const DUE_SLOP_MS = 5 * 60_000;
const SUSPECT_RATIO = 0.3;
const PREVIEW_CHARS = 600;
const MAX_ERROR_CHARS = 500;
const CONSECUTIVE_ERRORS_LIMIT = 3;
const STALLED_EXTRACTION_MS = 30 * 60_000;

export const OUTCOMES = [
  "baseline",
  "same",
  "changed",
  "removed",
  "hidden",
  "suppressed",
  "duplicate",
  "suspect",
  "error",
] as const;
export type Outcome = (typeof OUTCOMES)[number];
export type ApplyReturn = {
  outcome: Outcome;
  changeId?: Id<"changes">;
  needsExtraction: boolean;
};

const pathOf = (url: string) => {
  const u = new URL(url);
  return u.pathname + u.search;
};

/** A redirect may not leave the site (or the preset allowlist), SECURITY 6.2. */
function redirectAllowed(site: Doc<"sites">, finalUrl: string): boolean {
  try {
    const host = hostOf(normalizeUrl(finalUrl));
    const preset = site.presetId ? PRESETS[site.presetId] : undefined;
    return preset ? preset.allowedHosts.includes(host) : sameSite(host, site.host);
  } catch {
    return false;
  }
}

const resultValidator = v.union(
  v.object({
    ok: v.literal(true),
    changeStatus: v.union(
      v.literal("new"),
      v.literal("same"),
      v.literal("changed"),
      v.literal("removed"),
    ),
    visibility: v.optional(v.union(v.literal("visible"), v.literal("hidden"))),
    previousScrapeAt: v.optional(v.string()),
    statusCode: v.optional(v.number()),
    finalUrl: v.optional(v.string()),
    title: v.optional(v.string()),
    contentHash: v.string(),
    contentLength: v.number(),
    excerpt: v.string(),
    dedupeKey: v.string(),
    diffText: v.optional(v.string()),
    diffJson: v.optional(v.any()),
  }),
  v.object({ ok: v.literal(false), statusCode: v.optional(v.number()), error: v.string() }),
);

export const getRun = internalQuery({
  args: { runId: v.id("scanRuns") },
  handler: async (ctx, { runId }) => ctx.db.get(runId),
});

export const patchRun = internalMutation({
  args: {
    runId: v.id("scanRuns"),
    patch: v.object({
      batchId: v.optional(v.string()),
      jobKind: v.optional(v.union(v.literal("batch"), v.literal("crawl"), v.literal("single"))),
      pagesTotal: v.optional(v.number()),
      creditsEstimated: v.optional(v.number()),
      ledgerId: v.optional(v.id("creditLedger")),
      pollDeadline: v.optional(v.number()),
      nextPollAt: v.optional(v.number()),
    }),
  },
  handler: async (ctx, { runId, patch }): Promise<null> => {
    const run = await ctx.db.get(runId);
    if (run && run.status === "running") await ctx.db.patch(runId, patch);
    return null;
  },
});

export const applyPageResult = internalMutation({
  args: {
    runId: v.id("scanRuns"),
    pageId: v.id("pages"),
    mode: v.union(v.literal("scan"), v.literal("baseline")),
    result: resultValidator,
  },
  handler: async (ctx, a): Promise<ApplyReturn> => {
    const none: ApplyReturn = { outcome: "error", needsExtraction: false };
    const run = await ctx.db.get(a.runId);
    if (!run || run.status !== "running") return none;
    const page = await ctx.db.get(a.pageId);
    if (!page || page.siteId !== run.siteId) return none;
    const site = (await ctx.db.get(run.siteId))!;
    const now = Date.now();
    const counts = { ...run.counts };
    const finish = async (out: ApplyReturn): Promise<ApplyReturn> => {
      await ctx.db.patch(run._id, { counts, appliedCount: run.appliedCount + 1 });
      return out;
    };

    let result = a.result;
    if (result.ok && result.finalUrl !== undefined) {
      const finalUrl = result.finalUrl;
      if (safeNormalize(finalUrl) !== page.url && !redirectAllowed(site, finalUrl)) {
        result = { ok: false, statusCode: result.statusCode, error: "redirect target rejected" };
      }
    }

    const replay = page.lastCheckedAt !== undefined && page.lastCheckedAt >= run.startedAt;
    if (replay) return replayOutcome(ctx, a.mode, result);

    if (!result.ok) {
      const consecutiveErrors = page.consecutiveErrors + 1;
      const gone = result.statusCode === 404 || result.statusCode === 410;
      const exhausted = consecutiveErrors >= CONSECUTIVE_ERRORS_LIMIT;
      const removed = exhausted && gone;
      await ctx.db.patch(page._id, {
        consecutiveErrors,
        lastError: result.error.slice(0, MAX_ERROR_CHARS),
        lastCheckedAt: now,
        ...(removed
          ? { pageStatus: "removed" as const }
          : exhausted
            ? { pageStatus: "error" as const }
            : {}),
      });
      if (removed) {
        await insertRemovedChange(ctx, {
          site,
          page,
          run,
          dedupeKey: `removed:${page._id}:${run._id}`,
          now,
        });
      }
      counts.error++;
      return finish(none);
    }

    const baseline = {
      pageStatus: "ok" as const,
      lastContentHash: result.contentHash,
      lastContentLength: result.contentLength,
      lastCheckedAt: now,
      consecutiveErrors: 0,
      lastError: undefined,
      ...(page.title === undefined && result.title ? { title: result.title } : {}),
      ...(result.finalUrl &&
      result.finalUrl !== page.url &&
      safeNormalize(result.finalUrl) !== page.url
        ? { canonicalUrl: safeNormalize(result.finalUrl) }
        : {}),
    };
    const visibility = result.visibility ?? "visible";
    const becameHidden = visibility === "hidden" && page.visibility !== "hidden";
    let primary: ApplyReturn;

    const snapshot = (kind: "baseline" | "scan") =>
      ctx.db.insert("snapshots", {
        pageId: page._id,
        siteId: site._id,
        kind,
        contentHash: result.ok ? result.contentHash : "",
        excerpt: result.ok ? result.excerpt.slice(0, EXCERPT_CHARS) : "",
        previousScrapeAt: result.ok ? result.previousScrapeAt : undefined,
        changeStatus: result.ok ? result.changeStatus : "same",
        statusCode: result.ok ? result.statusCode : undefined,
        scannedAt: now,
        runId: run._id,
      });

    if (a.mode === "baseline" || result.changeStatus === "new") {
      await ctx.db.patch(page._id, { ...baseline, visibility });
      const [first] = await ctx.db
        .query("snapshots")
        .withIndex("by_page", (q) => q.eq("pageId", page._id))
        .take(1);
      if (first?.kind !== "baseline") await snapshot("baseline");
      counts.new++;
      primary = { outcome: "baseline", needsExtraction: false };
    } else if (result.changeStatus === "same") {
      await ctx.db.patch(page._id, {
        lastCheckedAt: now,
        consecutiveErrors: 0,
        pageStatus: "ok",
        visibility,
        lastError: undefined,
      });
      counts.same++;
      primary = { outcome: "same", needsExtraction: false };
    } else if (result.changeStatus === "removed") {
      await ctx.db.patch(page._id, { pageStatus: "removed", lastCheckedAt: now });
      const changeId = await insertRemovedChange(ctx, {
        site,
        page,
        run,
        dedupeKey: `removed:${result.dedupeKey}`,
        now,
      });
      counts.removed++;
      primary = { outcome: "removed", changeId, needsExtraction: false };
    } else if (result.contentHash === page.lastContentHash) {
      // Provider history advanced on a truncated scrape; the page is back to what we last stored.
      await ctx.db.patch(page._id, {
        lastCheckedAt: now,
        consecutiveErrors: 0,
        pageStatus: "ok",
        visibility,
        lastError: undefined,
      });
      counts.same++;
      primary = { outcome: "same", needsExtraction: false };
    } else if (
      (result.statusCode ?? 200) === 200 &&
      page.lastContentLength !== undefined &&
      result.contentLength < SUSPECT_RATIO * page.lastContentLength
    ) {
      await ctx.db.patch(page._id, {
        lastError: "suspect: short content",
        lastCheckedAt: now,
        visibility,
      });
      counts.error++;
      primary = { outcome: "suspect", needsExtraction: false };
    } else {
      const diff = filterDiff(result.diffText ?? "", result.diffJson, site.ignorePatterns);
      if (diff.suppressed) {
        await ctx.db.patch(page._id, {
          ...baseline,
          visibility,
          suppressedChanges: page.suppressedChanges + 1,
        });
        counts.same++;
        primary = { outcome: "suppressed", needsExtraction: false };
      } else {
        const [dup] = await ctx.db
          .query("changes")
          .withIndex("by_dedupe", (q) => q.eq("dedupeKey", result.dedupeKey))
          .order("desc")
          .take(1);
        if (dup && now - dup.detectedAt < DAY_MS) {
          await ctx.db.patch(page._id, { lastCheckedAt: now, visibility });
          counts.changed++;
          primary = {
            outcome: "duplicate",
            changeId: dup._id,
            needsExtraction: dup.extractionStatus === "pending",
          };
        } else {
          const title = `Content changed on ${pathOf(page.url)}`;
          const changeId = await ctx.db.insert("changes", {
            siteId: site._id,
            pageId: page._id,
            runId: run._id,
            ownerKey: site.ownerKey,
            siteName: site.name,
            pageUrl: page.url,
            dedupeKey: result.dedupeKey,
            origin: site.isDemo ? "demo" : "scan",
            kind: "other",
            severity: classify(diff.diffText),
            title,
            summary: "",
            items: [],
            droppedItems: 0,
            extractionStatus: "pending",
            extractionAttempts: 0,
            diffPreview: diff.diffText.slice(0, PREVIEW_CHARS),
            diffTruncated: diff.truncated,
            migrationLinks: [],
            searchText: buildSearchText({ title, summary: "", items: [], diffText: diff.diffText }),
            detectedAt: now,
          });
          await ctx.db.insert("changeDiffs", {
            changeId,
            diffText: diff.diffText,
            ...(diff.diffJson === undefined ? {} : { diffJson: diff.diffJson }),
          });
          await ctx.db.patch(page._id, { ...baseline, visibility, lastChangedAt: now });
          await snapshot("scan");
          counts.changed++;
          primary = { outcome: "changed", changeId, needsExtraction: true };
        }
      }
    }

    if (a.mode === "scan" && becameHidden && result.changeStatus !== "removed") {
      await ctx.db.patch(page._id, { visibility: "hidden" });
      const hiddenId = await ctx.db.insert("changes", {
        siteId: site._id,
        pageId: page._id,
        runId: run._id,
        ownerKey: site.ownerKey,
        siteName: site.name,
        pageUrl: page.url,
        dedupeKey: `hidden:${result.dedupeKey}:${run._id}`,
        origin: site.isDemo ? "demo" : "scan",
        kind: "other",
        severity: "low",
        title: "Page is no longer linked from the site",
        summary: "Page is no longer linked from the site",
        items: [],
        droppedItems: 0,
        extractionStatus: "skipped",
        extractionAttempts: 0,
        diffPreview: "",
        diffTruncated: false,
        migrationLinks: [],
        searchText: "Page is no longer linked from the site",
        detectedAt: now,
      });
      await ctx.db.insert("changeDiffs", { changeId: hiddenId, diffText: "" });
      if (primary.outcome === "same" || primary.outcome === "suppressed") {
        primary = { outcome: "hidden", changeId: hiddenId, needsExtraction: false };
      }
    }
    return finish(primary);
  },
});

function safeNormalize(url: string): string | undefined {
  try {
    return normalizeUrl(url);
  } catch {
    return undefined;
  }
}

async function replayOutcome(
  ctx: MutationCtx,
  mode: "scan" | "baseline",
  result: typeof resultValidator.type,
): Promise<ApplyReturn> {
  if (!result.ok) return { outcome: "error", needsExtraction: false };
  if (mode === "baseline" || result.changeStatus === "new") {
    return { outcome: "baseline", needsExtraction: false };
  }
  if (result.changeStatus === "removed") return { outcome: "removed", needsExtraction: false };
  if (result.changeStatus === "changed") {
    const [dup] = await ctx.db
      .query("changes")
      .withIndex("by_dedupe", (q) => q.eq("dedupeKey", result.dedupeKey))
      .order("desc")
      .take(1);
    if (dup) {
      return {
        outcome: "duplicate",
        changeId: dup._id,
        needsExtraction: dup.extractionStatus === "pending",
      };
    }
  }
  return { outcome: "same", needsExtraction: false };
}

async function insertRemovedChange(
  ctx: MutationCtx,
  a: {
    site: Doc<"sites">;
    page: Doc<"pages">;
    run: Doc<"scanRuns">;
    dedupeKey: string;
    now: number;
  },
): Promise<Id<"changes">> {
  const title = `Page removed: ${pathOf(a.page.url)}`;
  const changeId = await ctx.db.insert("changes", {
    siteId: a.site._id,
    pageId: a.page._id,
    runId: a.run._id,
    ownerKey: a.site.ownerKey,
    siteName: a.site.name,
    pageUrl: a.page.url,
    dedupeKey: a.dedupeKey,
    origin: a.site.isDemo ? "demo" : "scan",
    kind: "removed",
    severity: "high",
    title,
    summary: "The page no longer exists.",
    items: [],
    droppedItems: 0,
    extractionStatus: "skipped",
    extractionAttempts: 0,
    diffPreview: "",
    diffTruncated: false,
    migrationLinks: [],
    searchText: buildSearchText({
      title,
      summary: "The page no longer exists.",
      items: [],
      diffText: "",
    }),
    detectedAt: a.now,
  });
  await ctx.db.insert("changeDiffs", { changeId, diffText: "" });
  await ctx.db.insert("snapshots", {
    pageId: a.page._id,
    siteId: a.site._id,
    kind: "scan",
    contentHash: a.page.lastContentHash ?? "",
    excerpt: "",
    changeStatus: "removed",
    scannedAt: a.now,
    runId: a.run._id,
  });
  return changeId;
}

export const finishRun = internalMutation({
  args: {
    runId: v.id("scanRuns"),
    status: v.union(v.literal("done"), v.literal("partial"), v.literal("failed")),
    creditsReported: v.optional(v.number()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, a): Promise<null> => {
    const run = await ctx.db.get(a.runId);
    if (!run || run.status !== "running") return null;
    const now = Date.now();
    await ctx.db.patch(run._id, {
      status: a.status,
      finishedAt: now,
      ...(a.creditsReported === undefined ? {} : { creditsReported: a.creditsReported }),
      ...(a.error === undefined ? {} : { error: a.error.slice(0, MAX_ERROR_CHARS) }),
    });
    const site = await ctx.db.get(run.siteId);
    if (!site) return null;
    await ctx.db.patch(site._id, {
      lastScanAt: now,
      lastScanStatus: a.status,
      ...(a.status === "failed"
        ? { lastError: (a.error ?? "scan failed").slice(0, MAX_ERROR_CHARS) }
        : {}),
      ...(site.activeRunId === run._id ? { scanLockUntil: undefined, activeRunId: undefined } : {}),
    });
    if (run.trigger === "baseline" && a.status !== "failed")
      await markWatchingHelper(ctx, site._id);
    return null;
  },
});

/** Resumes runs whose action died (BACKEND 5.3). Applying results is idempotent, so resuming is safe. */
export async function recoverStaleRuns(ctx: MutationCtx, now: number): Promise<number> {
  const stale = await ctx.db
    .query("scanRuns")
    .withIndex("by_status_started", (q) =>
      q.eq("status", "running").lt("startedAt", now - RUN_STALE_MS),
    )
    .take(20);
  let recovered = 0;
  for (const run of stale) {
    if (run.batchId && now < run.startedAt + RUN_DEADLINE_MS) {
      if (run.nextPollAt === undefined || run.nextPollAt < now - RUN_STALE_MS / 4) {
        await ctx.db.patch(run._id, { nextPollAt: now });
        const site = await ctx.db.get(run.siteId);
        if (site && site.activeRunId === run._id) {
          await ctx.db.patch(site._id, { scanLockUntil: now + SCAN_LOCK_TTL_MS });
        }
        await ctx.scheduler.runAfter(0, internal.scanActions.pollBatch, {
          runId: run._id,
          attempt: 0,
        });
        recovered++;
      }
      continue;
    }
    if (!run.batchId && run.ledgerId) await settleLedger(ctx, run.ledgerId, 0);
    await ctx.db.patch(run._id, { status: "failed", finishedAt: now, error: "stale run" });
    const site = await ctx.db.get(run.siteId);
    if (site) {
      await ctx.db.patch(site._id, {
        lastScanAt: now,
        lastScanStatus: "failed",
        lastError: "stale run",
        ...(site.activeRunId === run._id
          ? { scanLockUntil: undefined, activeRunId: undefined }
          : {}),
      });
    }
    recovered++;
  }
  return recovered;
}

export const enqueueDueSites = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ enqueued: number; skipped: number }> => {
    const now = Date.now();
    const budget = await budgetNumbers(ctx, now);
    if (budget.paused) return { enqueued: 0, skipped: 0 };
    const state = budgetState(budget);
    const due = await ctx.db
      .query("sites")
      .withIndex("by_due", (q) => q.eq("status", "watching").lte("nextScanAt", now + DUE_SLOP_MS))
      .take(50);
    const sites = due.filter((s) => !s.isDemo);
    if (state === "exhausted") {
      for (const s of sites) await ctx.db.patch(s._id, { status: "paused_budget" });
      return { enqueued: 0, skipped: sites.length };
    }
    if (state === "manual_only") return { enqueued: 0, skipped: sites.length };
    let enqueued = 0;
    let skipped = 0;
    for (const site of sites) {
      const lock = await acquireScanLockHelper(ctx, site._id, "cron");
      if ("busy" in lock) {
        skipped++;
        continue;
      }
      await ctx.db.patch(site._id, { nextScanAt: now + effectiveIntervalMs(site, state) });
      await ctx.scheduler.runAfter(enqueued * SITE_STAGGER_MS, internal.scanActions.runSite, {
        siteId: site._id,
        runId: lock.runId,
      });
      enqueued++;
    }
    await recoverStaleRuns(ctx, now);
    return { enqueued, skipped };
  },
});

/** Resumes stale runs and re-queues extractions that never finished. */
export async function sweepStalledWork(
  ctx: MutationCtx,
  now: number,
): Promise<{ runs: number; extractions: number }> {
  const runs = await recoverStaleRuns(ctx, now);
  const budget = await budgetNumbers(ctx, now);
  let extractions = 0;
  if (budgetState(budget) === "ok") {
    const stalled = await ctx.db
      .query("changes")
      .withIndex("by_extraction", (q) =>
        q.eq("extractionStatus", "pending").lt("detectedAt", now - STALLED_EXTRACTION_MS),
      )
      .take(10);
    for (const c of stalled) {
      if (c.extractionAttempts >= 3) continue;
      await ctx.scheduler.runAfter(
        extractions * EXTRACT_STAGGER_MS,
        internal.extractActions.extractChange,
        {
          changeId: c._id,
        },
      );
      extractions++;
    }
  }
  return { runs, extractions };
}

/** Runs and extractions only; `notify.sweepStalled` is the cron target and adds alerts. */
export const sweepStalled = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ runs: number; extractions: number }> =>
    sweepStalledWork(ctx, Date.now()),
});
