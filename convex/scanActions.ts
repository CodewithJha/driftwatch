"use node";
import { v } from "convex/values";
import { internalAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { withSentry } from "./lib/withSentry";
import { flush, initSentry, withCronMonitor } from "./lib/sentryNode";
import type { Id } from "./_generated/dataModel";
import {
  FirecrawlError,
  getBatch,
  getCrawl,
  startBatchTracking,
  type JobResult,
} from "./firecrawlClient";
import { claimSlots, errorMessage, sleep } from "./lib/actionHelpers";
import {
  EXTRACT_STAGGER_MS,
  POLL_INTERVAL_MS,
  POLL_RESCHEDULE_MS,
  POLL_WINDOW_MS,
  RUN_DEADLINE_MS,
  SCRAPES_PER_MINUTE,
} from "./lib/constants";
import { matchResults, toApplyResult } from "./lib/pageResult";

const MAX_POLL_FAILURES = 3;

export const RESCAN_MONITOR_SLUG = "driftwatch-rescan";
/** Must match the "scan watched sites" interval in crons.ts. */
export const RESCAN_SCHEDULE = { value: 12, unit: "hour" } as const;

/** Cron entry point: queues due sites and reports the run to the Sentry cron monitor. */
export const rescanCron = internalAction({
  args: {},
  handler: withSentry(
    "scanActions.rescanCron",
    async (ctx: ActionCtx): Promise<{ enqueued: number; skipped: number }> => {
      initSentry();
      try {
        return await withCronMonitor(RESCAN_MONITOR_SLUG, RESCAN_SCHEDULE, () =>
          ctx.runMutation(internal.scan.enqueueDueSites, {}),
        );
      } finally {
        await flush(2000);
      }
    },
  ),
});

export const SWEEP_MONITOR_SLUG = "driftwatch-sweep";
/** Must match the "sweep stalled work" interval in crons.ts. */
export const SWEEP_SCHEDULE = { value: 15, unit: "minute" } as const;

/** Cron entry point: re-queues stalled work and reports the run to the Sentry cron monitor. */
export const sweepCron = internalAction({
  args: {},
  handler: withSentry(
    "scanActions.sweepCron",
    async (ctx: ActionCtx): Promise<{ extractions: number; alerts: number; runs: number }> => {
      initSentry();
      try {
        return await withCronMonitor(SWEEP_MONITOR_SLUG, SWEEP_SCHEDULE, () =>
          ctx.runMutation(internal.notify.sweepStalled, {}),
        );
      } finally {
        await flush(2000);
      }
    },
  ),
});

export const runSite = internalAction({
  args: { siteId: v.id("sites"), runId: v.id("scanRuns") },
  handler: withSentry(
    "scanActions.runSite",
    async (
      ctx: ActionCtx,
      { siteId, runId }: { siteId: Id<"sites">; runId: Id<"scanRuns"> },
    ): Promise<null> => {
      if (!(await ctx.runMutation(internal.sites.extendScanLock, { siteId, runId }))) return null;
      const run = await ctx.runQuery(internal.scan.getRun, { runId });
      if (!run || run.status !== "running") return null;
      // A second runSite for a run that already started a batch must not start another (double charge).
      if (run.batchId !== undefined) {
        await ctx.scheduler.runAfter(0, internal.scanActions.pollBatch, { runId, attempt: 0 });
        return null;
      }

      const targets = await ctx.runQuery(internal.sites.scanTargets, { siteId });
      if (!targets) {
        await ctx.runMutation(internal.scan.finishRun, {
          runId,
          status: "failed",
          error: "site missing",
        });
        return null;
      }
      const { site, pages } = targets;
      const fail = (error: string) =>
        ctx
          .runMutation(internal.scan.finishRun, { runId, status: "failed", error })
          .then(() => null);
      if (pages.length === 0) {
        await ctx.runMutation(internal.scan.finishRun, { runId, status: "done" });
        return null;
      }

      const reserved = await ctx.runMutation(internal.budget.reserve, {
        op: "batchScrape",
        estimate: pages.length,
        priority: "standard",
        siteId,
        runId,
      });
      if (!reserved.ok) {
        if (reserved.reason === "exhausted") {
          await ctx.runMutation(internal.sites.markPausedBudget, { siteId });
        }
        return fail("BUDGET_EXCEEDED");
      }
      const ledgerId = reserved.ledgerId;
      await ctx.runMutation(internal.scan.patchRun, {
        runId,
        patch: { ledgerId, creditsEstimated: pages.length, pagesTotal: pages.length },
      });

      try {
        await claimSlots(ctx, Math.min(pages.length, SCRAPES_PER_MINUTE));
        const { id } = await startBatchTracking(
          pages.map((p) => p.url),
          { tag: site.changeTag },
        );
        await ctx.runMutation(internal.scan.patchRun, {
          runId,
          patch: { batchId: id, jobKind: "batch", pollDeadline: Date.now() + RUN_DEADLINE_MS },
        });
      } catch (e) {
        await ctx.runMutation(internal.budget.record, { ledgerId, reportedCredits: 0 });
        return fail(errorMessage(e));
      }
      await ctx.scheduler.runAfter(0, internal.scanActions.pollBatch, { runId, attempt: 0 });
      return null;
    },
  ),
});

async function failRun(
  ctx: ActionCtx,
  run: { _id: Id<"scanRuns">; siteId: Id<"sites">; trigger: string; ledgerId?: Id<"creditLedger"> },
  error: string,
  creditsUsed?: number,
): Promise<null> {
  if (run.ledgerId) {
    await ctx.runMutation(internal.budget.record, {
      ledgerId: run.ledgerId,
      ...(creditsUsed === undefined ? {} : { reportedCredits: creditsUsed }),
    });
  }
  await ctx.runMutation(internal.scan.finishRun, {
    runId: run._id,
    status: "failed",
    ...(creditsUsed === undefined ? {} : { creditsReported: creditsUsed }),
    error,
  });
  if (run.trigger === "baseline") {
    await ctx.runMutation(internal.sites.markBaselineFailed, { siteId: run.siteId, error });
  }
  return null;
}

export const pollBatch = internalAction({
  args: { runId: v.id("scanRuns"), attempt: v.number() },
  handler: withSentry(
    "scanActions.pollBatch",
    async (
      ctx: ActionCtx,
      { runId, attempt }: { runId: Id<"scanRuns">; attempt: number },
    ): Promise<null> => {
      const run = await ctx.runQuery(internal.scan.getRun, { runId });
      if (!run || run.status !== "running" || run.batchId === undefined) return null;
      if (!(await ctx.runMutation(internal.sites.extendScanLock, { siteId: run.siteId, runId }))) {
        return null;
      }
      const batchId = run.batchId;
      const fetchJob = () => (run.jobKind === "crawl" ? getCrawl(batchId) : getBatch(batchId));

      const started = Date.now();
      let failures = 0;
      let job: JobResult | undefined;
      for (;;) {
        try {
          job = await fetchJob();
          failures = 0;
          if (job.status !== "scraping") break;
        } catch (e) {
          if (e instanceof FirecrawlError && e.kind === "not_found") {
            return failRun(ctx, run, "batch lost");
          }
          job = undefined;
          if (++failures >= MAX_POLL_FAILURES) break;
        }
        if (Date.now() - started >= POLL_WINDOW_MS) break;
        await sleep(POLL_INTERVAL_MS);
      }

      const pastDeadline = run.pollDeadline !== undefined && Date.now() >= run.pollDeadline;
      if (job === undefined || (job.status === "scraping" && !pastDeadline)) {
        if (pastDeadline) return failRun(ctx, run, "poll deadline passed");
        await ctx.runMutation(internal.scan.patchRun, {
          runId,
          patch: { nextPollAt: Date.now() + POLL_RESCHEDULE_MS },
        });
        await ctx.scheduler.runAfter(POLL_RESCHEDULE_MS, internal.scanActions.pollBatch, {
          runId,
          attempt: attempt + 1,
        });
        return null;
      }
      if (job.status === "failed" || job.status === "cancelled") {
        return failRun(ctx, run, `job ${job.status}`, job.creditsUsed);
      }

      const baseline = run.trigger === "baseline";
      const targets = baseline
        ? await ctx.runQuery(internal.sites.baselineTargets, { siteId: run.siteId })
        : await ctx.runQuery(internal.sites.scanTargets, { siteId: run.siteId });
      if (!targets) return failRun(ctx, run, "site missing", job.creditsUsed);
      const { matched } = matchResults(targets.pages, job.pages);

      // A crawl may not reach every selected page. Batch-scrape the rest so each page gets a baseline.
      const missing = targets.pages.filter((p) => !matched.has(p._id));
      if (baseline && run.jobKind === "crawl" && missing.length > 0 && job.status === "completed") {
        const resumed = await startFallbackBatch(ctx, run, targets.site.changeTag, missing, job);
        if (resumed) {
          await applyAll(
            ctx,
            runId,
            "baseline",
            targets.pages.filter((p) => matched.has(p._id)),
            matched,
            false,
          );
          return null;
        }
      }

      const applied = await applyAll(
        ctx,
        runId,
        baseline ? "baseline" : "scan",
        targets.pages,
        matched,
        true,
      );
      if (run.ledgerId) {
        await ctx.runMutation(internal.budget.record, {
          ledgerId: run.ledgerId,
          ...(job.creditsUsed === undefined ? {} : { reportedCredits: job.creditsUsed }),
        });
      }

      const incomplete = job.status === "scraping";
      const okCount = applied.ok;
      if (baseline && okCount === 0) {
        return failRun(ctx, run, "no page could be baselined", job.creditsUsed);
      }
      await ctx.runMutation(internal.scan.finishRun, {
        runId,
        status: applied.failed > 0 || incomplete ? "partial" : "done",
        ...(job.creditsUsed === undefined ? {} : { creditsReported: job.creditsUsed }),
      });

      let k = 0;
      for (const changeId of applied.extract) {
        await ctx.scheduler.runAfter(
          k++ * EXTRACT_STAGGER_MS,
          internal.extractActions.extractChange,
          {
            changeId,
          },
        );
      }
      for (const changeId of applied.removed) {
        await ctx.scheduler.runAfter(
          k++ * EXTRACT_STAGGER_MS,
          internal.extractActions.findMigrationGuides,
          {
            changeId,
          },
        );
      }
      return null;
    },
  ),
});

type Target = { _id: Id<"pages">; url: string };

async function applyAll(
  ctx: ActionCtx,
  runId: Id<"scanRuns">,
  mode: "scan" | "baseline",
  pages: Target[],
  matched: Map<string, Parameters<typeof toApplyResult>[1]>,
  includeMissing: boolean,
) {
  const out = {
    ok: 0,
    failed: 0,
    extract: [] as Id<"changes">[],
    removed: [] as Id<"changes">[],
  };
  for (const page of pages) {
    const r = matched.get(page._id);
    if (!r && !includeMissing) continue;
    try {
      const result = r
        ? toApplyResult(page._id, r)
        : { ok: false as const, error: "missing from batch" };
      const applied = await ctx.runMutation(internal.scan.applyPageResult, {
        runId,
        pageId: page._id,
        mode,
        result,
      });
      if (applied.outcome === "error" || applied.outcome === "suspect") out.failed++;
      else out.ok++;
      if (applied.needsExtraction && applied.changeId && !out.extract.includes(applied.changeId)) {
        out.extract.push(applied.changeId);
      }
      if (applied.outcome === "removed" && applied.changeId) out.removed.push(applied.changeId);
    } catch {
      // One bad page must not abort the others.
      out.failed++;
    }
  }
  return out;
}

async function startFallbackBatch(
  ctx: ActionCtx,
  run: { _id: Id<"scanRuns">; ledgerId?: Id<"creditLedger">; siteId: Id<"sites"> },
  tag: string,
  missing: Target[],
  job: JobResult,
): Promise<boolean> {
  const reserved = await ctx.runMutation(internal.budget.reserve, {
    op: "batchScrape",
    estimate: missing.length,
    priority: "essential",
    siteId: run.siteId,
    runId: run._id,
  });
  if (!reserved.ok) return false;
  try {
    await claimSlots(ctx, Math.min(missing.length, SCRAPES_PER_MINUTE));
    const { id } = await startBatchTracking(
      missing.map((p) => p.url),
      { tag },
    );
    if (run.ledgerId) {
      await ctx.runMutation(internal.budget.record, {
        ledgerId: run.ledgerId,
        ...(job.creditsUsed === undefined ? {} : { reportedCredits: job.creditsUsed }),
      });
    }
    await ctx.runMutation(internal.scan.patchRun, {
      runId: run._id,
      patch: {
        batchId: id,
        jobKind: "batch",
        ledgerId: reserved.ledgerId,
        creditsEstimated: missing.length,
        pollDeadline: Date.now() + RUN_DEADLINE_MS,
      },
    });
    await ctx.scheduler.runAfter(0, internal.scanActions.pollBatch, { runId: run._id, attempt: 0 });
    return true;
  } catch {
    await ctx.runMutation(internal.budget.record, {
      ledgerId: reserved.ledgerId,
      reportedCredits: 0,
    });
    return false;
  }
}
