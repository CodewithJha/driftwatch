"use node";
import { v } from "convex/values";
import { internalAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { withSentry } from "./lib/withSentry";
import { FirecrawlError, scrapeJson, searchGuides } from "./firecrawlClient";
import { claimSlots } from "./lib/actionHelpers";
import { MAX_MIGRATION_LINKS } from "./lib/constants";
import { estimate } from "./lib/creditCosts";
import { BREAKING_CHANGE_SCHEMA, buildPrompt, validateExtraction } from "./lib/extractSchema";

const MAX_LINK_TEXT = 200;
const SEARCH_LIMIT = 5;

export const extractChange = internalAction({
  args: { changeId: v.id("changes") },
  handler: withSentry(
    "extractActions.extractChange",
    async (ctx: ActionCtx, { changeId }: { changeId: Id<"changes"> }): Promise<null> => {
      const { proceed } = await ctx.runMutation(internal.changes.beginExtraction, { changeId });
      if (!proceed) return null;
      const data = await ctx.runQuery(internal.changes.getForExtraction, { changeId });
      if (!data) return null;
      const { change, diffText, excerpt, site, page } = data;
      const markFailed = (reason: "budget" | "upstream" | "invalid", final = false) =>
        ctx.runMutation(internal.changes.markExtractionFailed, { changeId, reason, final });

      const reserved = await ctx.runMutation(internal.budget.reserve, {
        op: "jsonExtract",
        estimate: estimate("jsonExtract"),
        priority: change.severity === "high" ? "essential" : "standard",
        siteId: site._id,
        ref: changeId,
      });
      if (!reserved.ok) {
        await markFailed("budget");
        return null;
      }
      const ledgerId = reserved.ledgerId;

      let json: unknown;
      try {
        await claimSlots(ctx, 1);
        ({ json } = await scrapeJson(page.url, {
          schema: BREAKING_CHANGE_SCHEMA,
          prompt: buildPrompt(diffText),
          ...(site.isDemo ? { maxAge: 0 } : {}),
        }));
      } catch (e) {
        // A network failure never reached Firecrawl, so nothing was spent.
        if (e instanceof FirecrawlError && e.kind === "network") {
          await ctx.runMutation(internal.budget.record, { ledgerId, reportedCredits: 0 });
        } else {
          await ctx.runMutation(internal.budget.record, { ledgerId });
        }
        await markFailed("upstream");
        return null;
      }
      await ctx.runMutation(internal.budget.record, { ledgerId });

      const { summary, items, dropped } = validateExtraction(json, { diffText, excerpt });
      await ctx.runMutation(internal.changes.saveExtraction, {
        changeId,
        summary,
        items,
        droppedItems: dropped,
      });
      return null;
    },
  ),
});

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
const clean = (s: string | undefined) =>
  s === undefined ? undefined : s.replace(CONTROL_CHARS, " ").trim().slice(0, MAX_LINK_TEXT);

export const findMigrationGuides = internalAction({
  args: { changeId: v.id("changes") },
  handler: withSentry(
    "extractActions.findMigrationGuides",
    async (ctx: ActionCtx, { changeId }: { changeId: Id<"changes"> }): Promise<null> => {
      const data = await ctx.runQuery(internal.changes.getForMigration, { changeId });
      if (!data) return null;
      const { change, site, page } = data;
      if (change.migrationLinks.length > 0) return null;
      const api = change.items.find(
        (i) => i.affectedApi && (i.kind === "deprecation" || i.kind === "breaking"),
      )?.affectedApi;
      const removed = change.kind === "removed";
      if (!api && !removed) return null;

      const reserved = await ctx.runMutation(internal.budget.reserve, {
        op: "search",
        estimate: estimate("search"),
        priority: "optional",
        siteId: site._id,
        ref: changeId,
      });
      if (!reserved.ok) return null;

      const query = removed
        ? `${site.name} ${new URL(page.url).pathname} migration`
        : `${site.name} ${api} migration guide`;
      let links: Array<{ url: string; title?: string; description?: string }> = [];
      try {
        await claimSlots(ctx, 1);
        const found = await searchGuides(query, {
          limit: SEARCH_LIMIT,
          includeDomains: [site.host],
        });
        links = found
          .filter((r) => /^https?:\/\//i.test(r.url))
          .slice(0, MAX_MIGRATION_LINKS)
          .map((r) => {
            const title = clean(r.title);
            const description = clean(r.description);
            return {
              url: r.url,
              ...(title ? { title } : {}),
              ...(description ? { description } : {}),
            };
          });
        await ctx.runMutation(internal.budget.record, { ledgerId: reserved.ledgerId });
      } catch {
        // A failed search never blocks the change from being shown.
        await ctx.runMutation(internal.budget.record, { ledgerId: reserved.ledgerId });
      }
      await ctx.runMutation(internal.changes.saveMigrationLinks, { changeId, links });
      return null;
    },
  ),
});
