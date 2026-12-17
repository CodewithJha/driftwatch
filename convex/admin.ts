import { v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { SYSTEM_OWNER } from "./lib/auth";

async function removeChange(ctx: MutationCtx, changeId: Id<"changes">) {
  const counts = { changes: 0, alerts: 0, changeDiffs: 0, acks: 0 };
  const change = await ctx.db.get(changeId);
  if (!change) return counts;
  for (const a of await ctx.db
    .query("alerts")
    .withIndex("by_change", (q) => q.eq("changeId", changeId))
    .collect()) {
    await ctx.db.delete(a._id);
    counts.alerts++;
  }
  for (const d of await ctx.db
    .query("changeDiffs")
    .withIndex("by_change", (q) => q.eq("changeId", changeId))
    .collect()) {
    await ctx.db.delete(d._id);
    counts.changeDiffs++;
  }
  for (const a of await ctx.db.query("acks").collect()) {
    if (a.changeId === changeId) {
      await ctx.db.delete(a._id);
      counts.acks++;
    }
  }
  await ctx.db.delete(changeId);
  counts.changes++;
  return counts;
}

/** Read-only listing used to find ids before an internal cleanup. */
export const inspect = internalQuery({
  args: {},
  handler: async (ctx) => {
    const sites = await ctx.db.query("sites").collect();
    const changes = await ctx.db.query("changes").collect();
    return {
      sites: sites.map((s) => ({
        id: s._id,
        name: s.name,
        owner: s.ownerKey,
        host: s.host,
        isDemo: s.isDemo,
      })),
      changes: changes.map((c) => ({
        id: c._id,
        site: c.siteName,
        origin: c.origin,
        title: c.title,
      })),
      totals: {
        sites: sites.length,
        changes: changes.length,
        pages: (await ctx.db.query("pages").collect()).length,
        runs: (await ctx.db.query("scanRuns").collect()).length,
        snapshots: (await ctx.db.query("snapshots").collect()).length,
        alerts: (await ctx.db.query("alerts").collect()).length,
        changeDiffs: (await ctx.db.query("changeDiffs").collect()).length,
      },
    };
  },
});

/**
 * Publishes the operator's own sample changelog site as a system preset, with every
 * change it has already detected. Nothing is rewritten except ownership, the preset id and
 * the display name. The listed channels stay private to their owner but their delivery
 * proof (type, target, link) becomes visible on the site's changes.
 */
export const publishSampleSite = internalMutation({
  args: {
    siteId: v.id("sites"),
    presetId: v.string(),
    name: v.string(),
    showcaseChannelIds: v.array(v.id("alertChannels")),
  },
  handler: async (ctx, a) => {
    const site = await ctx.db.get(a.siteId);
    if (!site) throw new Error("Unknown site");
    await ctx.db.patch(site._id, { ownerKey: SYSTEM_OWNER, presetId: a.presetId, name: a.name });
    let changes = 0;
    for (const c of await ctx.db
      .query("changes")
      .withIndex("by_site_detected", (q) => q.eq("siteId", site._id))
      .collect()) {
      await ctx.db.patch(c._id, { ownerKey: SYSTEM_OWNER, siteName: a.name });
      changes++;
    }
    for (const id of a.showcaseChannelIds) await ctx.db.patch(id, { showcase: true });
    return { changes, channels: a.showcaseChannelIds.length };
  },
});

export const deleteChange = internalMutation({
  args: { changeId: v.id("changes") },
  handler: (ctx, { changeId }) => removeChange(ctx, changeId),
});

export const deleteSite = internalMutation({
  args: { siteId: v.id("sites") },
  handler: async (ctx, { siteId }) => {
    const counts = {
      sites: 0,
      pages: 0,
      snapshots: 0,
      scanRuns: 0,
      changes: 0,
      alerts: 0,
      changeDiffs: 0,
      acks: 0,
      stackItems: 0,
    };
    const site = await ctx.db.get(siteId);
    if (!site) return counts;
    const changes = await ctx.db
      .query("changes")
      .withIndex("by_site_detected", (q) => q.eq("siteId", siteId))
      .collect();
    for (const c of changes) {
      const r = await removeChange(ctx, c._id);
      counts.changes += r.changes;
      counts.alerts += r.alerts;
      counts.changeDiffs += r.changeDiffs;
      counts.acks += r.acks;
    }
    const pages = await ctx.db
      .query("pages")
      .withIndex("by_site", (q) => q.eq("siteId", siteId))
      .collect();
    for (const p of pages) {
      for (const s of await ctx.db
        .query("snapshots")
        .withIndex("by_page", (q) => q.eq("pageId", p._id))
        .collect()) {
        await ctx.db.delete(s._id);
        counts.snapshots++;
      }
      await ctx.db.delete(p._id);
      counts.pages++;
    }
    for (const r of await ctx.db
      .query("scanRuns")
      .withIndex("by_site_started", (q) => q.eq("siteId", siteId))
      .collect()) {
      await ctx.db.delete(r._id);
      counts.scanRuns++;
    }
    for (const st of await ctx.db
      .query("stacks")
      .withIndex("by_owner", (q) => q.eq("ownerKey", site.ownerKey))
      .collect()) {
      const items = st.items.filter((i) => i.siteId !== siteId);
      if (items.length !== st.items.length) {
        await ctx.db.patch(st._id, { items });
        counts.stackItems += st.items.length - items.length;
      }
    }
    await ctx.db.delete(siteId);
    counts.sites++;
    return counts;
  },
});
