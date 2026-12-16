"use node";
import { v } from "convex/values";
import { internalAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { withSentry } from "./lib/withSentry";
import { FirecrawlError, crawlBaseline, mapSite, scrapeWithTracking } from "./firecrawlClient";
import { claimSlots, errorMessage } from "./lib/actionHelpers";
import { MAX_PAGES_PER_SITE, RUN_DEADLINE_MS } from "./lib/constants";
import { hostOf, normalizeUrl, rankCandidates, sameSite } from "./lib/normalizeUrl";
import { toApplyResult } from "./lib/pageResult";
import { PRESETS } from "./lib/presets";

const DISCOVERY_SEARCH = "changelog release notes migration deprecation breaking changes";
const NO_CHANGELOG_NOTE = "No changelog pages found automatically. Add URLs manually.";
const SINGLE_SCRAPE_MAX = 3;
const REFUNDABLE: ReadonlySet<string> = new Set(["network", "timeout", "server"]);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const discoverSite = internalAction({
  args: { siteId: v.id("sites") },
  handler: withSentry(
    "discoveryActions.discoverSite",
    async (ctx: ActionCtx, { siteId }: { siteId: Id<"sites"> }): Promise<null> => {
      const site = await ctx.runQuery(internal.sites.getInternal, { siteId });
      if (!site || site.status !== "discovering") return null;

      const reserved = await ctx.runMutation(internal.budget.reserve, {
        op: "map",
        estimate: 1,
        priority: site.lastError === undefined ? "essential" : "optional",
        siteId,
      });
      if (!reserved.ok) {
        await ctx.runMutation(internal.sites.markDiscoveryFailed, {
          siteId,
          error: "BUDGET_EXCEEDED",
        });
        return null;
      }

      let links: Array<{ url: string; title?: string; description?: string }>;
      try {
        ({ links } = await mapSite(site.rootUrl, {
          search: DISCOVERY_SEARCH,
          limit: 200,
          sitemap: "include",
        }));
        await ctx.runMutation(internal.budget.record, {
          ledgerId: reserved.ledgerId,
          reportedCredits: 1,
        });
      } catch (e) {
        // Network, timeout and 5xx failures produced no result, so the reserved credit is returned.
        if (e instanceof FirecrawlError && REFUNDABLE.has(e.kind)) {
          await ctx.runMutation(internal.budget.record, {
            ledgerId: reserved.ledgerId,
            reportedCredits: 0,
          });
        }
        await ctx.runMutation(internal.sites.markDiscoveryFailed, {
          siteId,
          error: errorMessage(e),
        });
        return null;
      }

      const preset = site.presetId ? PRESETS[site.presetId] : undefined;
      const allowed = (host: string) =>
        preset ? preset.allowedHosts.includes(host) : sameSite(host, site.host);
      const sameSiteLinks = links.flatMap((l) => {
        try {
          const url = normalizeUrl(l.url);
          return allowed(hostOf(url)) ? [{ ...l, url }] : [];
        } catch {
          return [];
        }
      });
      const ranked = rankCandidates(sameSiteLinks, MAX_PAGES_PER_SITE);
      const fallback = ranked.length === 0;
      await ctx.runMutation(internal.sites.markDiscovered, {
        siteId,
        pages: fallback ? [{ url: site.rootUrl, rankScore: 0 }] : ranked,
        note: fallback ? NO_CHANGELOG_NOTE : undefined,
      });
      return null;
    },
  ),
});

export const captureBaseline = internalAction({
  args: { siteId: v.id("sites"), attempt: v.optional(v.number()) },
  handler: withSentry(
    "discoveryActions.captureBaseline",
    async (
      ctx: ActionCtx,
      { siteId, attempt }: { siteId: Id<"sites">; attempt?: number },
    ): Promise<null> => {
      const targets = await ctx.runQuery(internal.sites.baselineTargets, { siteId });
      if (!targets || targets.site.status !== "baselining") return null;
      const { site, pages } = targets;
      if (pages.length === 0) {
        await ctx.runMutation(internal.sites.markWatching, { siteId });
        return null;
      }

      const lock = await ctx.runMutation(internal.sites.acquireScanLock, {
        siteId,
        trigger: "baseline",
      });
      if ("busy" in lock) {
        if ((attempt ?? 0) < 1) {
          await ctx.scheduler.runAfter(60_000, internal.discoveryActions.captureBaseline, {
            siteId,
            attempt: 1,
          });
        }
        return null;
      }
      const { runId } = lock;
      const n = pages.length;
      const single = n <= SINGLE_SCRAPE_MAX;
      const abort = async (error: string) => {
        await ctx.runMutation(internal.scan.finishRun, { runId, status: "failed", error });
        await ctx.runMutation(internal.sites.markBaselineFailed, { siteId, error });
        return null;
      };

      const reserved = await ctx.runMutation(internal.budget.reserve, {
        op: single ? "scrape" : "crawl",
        estimate: n,
        priority: "essential",
        siteId,
        runId,
      });
      if (!reserved.ok) return abort("BUDGET_EXCEEDED");
      const ledgerId = reserved.ledgerId;
      await ctx.runMutation(internal.scan.patchRun, {
        runId,
        patch: {
          ledgerId,
          creditsEstimated: n,
          jobKind: single ? "single" : "crawl",
          pagesTotal: n,
        },
      });

      if (!single) {
        try {
          await claimSlots(ctx, 1);
          const { id } = await crawlBaseline(site.rootUrl, {
            includePaths: pages.map((p) => `^${escapeRegex(new URL(p.url).pathname)}$`),
            limit: n,
            tag: site.changeTag,
          });
          await ctx.runMutation(internal.scan.patchRun, {
            runId,
            patch: { batchId: id, pollDeadline: Date.now() + RUN_DEADLINE_MS },
          });
          await ctx.scheduler.runAfter(0, internal.scanActions.pollBatch, { runId, attempt: 0 });
          return null;
        } catch (e) {
          await ctx.runMutation(internal.budget.record, { ledgerId, reportedCredits: 0 });
          return abort(errorMessage(e));
        }
      }

      let baselined = 0;
      let failed = 0;
      let lastError = "";
      for (const page of pages) {
        if (!(await ctx.runMutation(internal.sites.extendScanLock, { siteId, runId }))) return null;
        let applied: { outcome: string };
        try {
          await claimSlots(ctx, 1);
          const result = await scrapeWithTracking(page.url, { tag: site.changeTag });
          applied = await ctx.runMutation(internal.scan.applyPageResult, {
            runId,
            pageId: page._id,
            mode: "baseline",
            result: toApplyResult(page._id, result),
          });
        } catch (e) {
          lastError = errorMessage(e);
          applied = await ctx.runMutation(internal.scan.applyPageResult, {
            runId,
            pageId: page._id,
            mode: "baseline",
            result: { ok: false, error: lastError },
          });
          if (e instanceof FirecrawlError && e.kind === "payment_required") {
            failed = pages.length - baselined;
            break;
          }
        }
        if (applied.outcome === "baseline") baselined++;
        else failed++;
      }
      await ctx.runMutation(internal.budget.record, { ledgerId });
      if (baselined === 0) {
        await ctx.runMutation(internal.scan.finishRun, {
          runId,
          status: "failed",
          creditsReported: n,
          error: lastError || "no page could be baselined",
        });
        await ctx.runMutation(internal.sites.markBaselineFailed, {
          siteId,
          error: lastError || "no page could be baselined",
        });
        return null;
      }
      await ctx.runMutation(internal.scan.finishRun, {
        runId,
        status: failed > 0 ? "partial" : "done",
        creditsReported: n,
      });
      return null;
    },
  ),
});
