import { v } from "convex/values";
import { paginationOptsValidator, type PaginationResult } from "convex/server";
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
import { MAX_ITEMS_PER_CHANGE, MAX_MIGRATION_LINKS } from "./lib/constants";
import { fail } from "./lib/errors";
import { relevant } from "./lib/relevance";
import { classify, mergeSeverity, rankItems } from "./lib/rules";
import { buildSearchText, prepareSearchQuery } from "./lib/searchText";
import { changeItem, changeKind, severity } from "./lib/validators";

const EXTRACTION_CLAIM_TTL_MS = 5 * 60_000;
const MAX_ATTEMPTS = 3;
const SEARCH_RESULTS = 25;
const SEARCH_OVERFETCH = 100;
const UNREAD_WINDOW = 100;
const FALLBACK_SUMMARY = "Auto-summary unavailable.";

type AlertState = "none" | "pending" | "sent" | "failed" | "skipped";
const ALERT_RANK: AlertState[] = ["failed", "pending", "sent", "skipped", "none"];

export type ChangeListItem = {
  _id: Id<"changes">;
  siteId: Id<"sites">;
  siteName: string;
  pageUrl: string;
  origin: Doc<"changes">["origin"];
  kind: Doc<"changes">["kind"];
  severity: Doc<"changes">["severity"];
  title: string;
  summary: string;
  extractionStatus: Doc<"changes">["extractionStatus"];
  detectedAt: number;
  relevant: boolean;
  acknowledged: boolean;
  alertState: AlertState;
};

async function ownerContext(ctx: QueryCtx, ownerKey: string) {
  const owner = await readOwner(ctx, ownerKey);
  const key = owner?.ownerKey ?? null;
  const stack = key
    ? await ctx.db
        .query("stacks")
        .withIndex("by_owner", (q) => q.eq("ownerKey", key))
        .unique()
    : null;
  const channelIds = key
    ? new Set(
        (
          await ctx.db
            .query("alertChannels")
            .withIndex("by_owner", (q) => q.eq("ownerKey", key))
            .collect()
        ).map((c) => c._id as string),
      )
    : new Set<string>();
  return { key, stack, channelIds };
}

async function isAcknowledged(ctx: QueryCtx, key: string | null, changeId: Id<"changes">) {
  if (!key) return false;
  const ack = await ctx.db
    .query("acks")
    .withIndex("by_owner_change", (q) => q.eq("ownerKey", key).eq("changeId", changeId))
    .unique();
  return ack !== null;
}

async function alertRows(ctx: QueryCtx, change: Doc<"changes">, channelIds: Set<string>) {
  const rows = await ctx.db
    .query("alerts")
    .withIndex("by_change", (q) => q.eq("changeId", change._id))
    .collect();
  const out = [];
  for (const r of rows) {
    if (channelIds.has(r.channelId)) {
      out.push(r);
    } else if (change.ownerKey === SYSTEM_OWNER) {
      const channel = await ctx.db.get(r.channelId);
      if (channel?.showcase === true) out.push(r);
    }
  }
  return out;
}

async function toListItem(
  ctx: QueryCtx,
  c: Doc<"changes">,
  o: Awaited<ReturnType<typeof ownerContext>>,
): Promise<ChangeListItem> {
  const rows = await alertRows(ctx, c, o.channelIds);
  const states = new Set<AlertState>(rows.map((r) => r.status));
  return {
    _id: c._id,
    siteId: c.siteId,
    siteName: c.siteName,
    pageUrl: c.pageUrl,
    origin: c.origin,
    kind: c.kind,
    severity: c.severity,
    title: c.title,
    summary: c.summary,
    extractionStatus: c.extractionStatus,
    detectedAt: c.detectedAt,
    relevant: relevant(c, o.stack),
    acknowledged: await isAcknowledged(ctx, o.key, c._id),
    alertState: ALERT_RANK.find((s) => states.has(s)) ?? "none",
  };
}

// ---- public queries ------------------------------------------------------

export const list = query({
  args: {
    ownerKey: v.string(),
    siteId: v.optional(v.id("sites")),
    severity: v.optional(severity),
    stackOnly: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, a): Promise<PaginationResult<ChangeListItem>> => {
    const o = await ownerContext(ctx, a.ownerKey);
    const stackSites = a.stackOnly ? (o.stack?.items.map((i) => i.siteId) ?? []) : null;
    if (stackSites && stackSites.length === 0) {
      return { page: [], isDone: true, continueCursor: a.paginationOpts.cursor ?? "" };
    }
    const base = ctx.db.query("changes");
    const indexed = a.siteId
      ? base.withIndex("by_site_detected", (q) => q.eq("siteId", a.siteId!))
      : a.severity
        ? base.withIndex("by_severity_detected", (q) => q.eq("severity", a.severity!))
        : base.withIndex("by_detected");
    const result = await indexed
      .order("desc")
      .filter((q) =>
        q.and(
          q.or(q.eq(q.field("ownerKey"), "system"), q.eq(q.field("ownerKey"), a.ownerKey)),
          a.siteId && a.severity ? q.eq(q.field("severity"), a.severity) : q.eq(true, true),
          stackSites
            ? q.or(...stackSites.map((id) => q.eq(q.field("siteId"), id)))
            : q.eq(true, true),
        ),
      )
      .paginate(a.paginationOpts);
    const rows = a.stackOnly ? result.page.filter((c) => relevant(c, o.stack)) : result.page;
    return { ...result, page: await Promise.all(rows.map((c) => toListItem(ctx, c, o))) };
  },
});

export const search = query({
  args: {
    ownerKey: v.string(),
    text: v.string(),
    siteId: v.optional(v.id("sites")),
    severity: v.optional(severity),
    kind: v.optional(changeKind),
  },
  handler: async (ctx, a): Promise<ChangeListItem[]> => {
    const text = prepareSearchQuery(a.text);
    if (text === null) return [];
    const o = await ownerContext(ctx, a.ownerKey);
    const hits = await ctx.db
      .query("changes")
      .withSearchIndex("search_text", (q) => {
        let s = q.search("searchText", text);
        if (a.siteId) s = s.eq("siteId", a.siteId);
        if (a.severity) s = s.eq("severity", a.severity);
        if (a.kind) s = s.eq("kind", a.kind);
        return s;
      })
      .take(SEARCH_OVERFETCH);
    const visible = hits.filter((c) => canSee(c.ownerKey, o.key)).slice(0, SEARCH_RESULTS);
    return Promise.all(visible.map((c) => toListItem(ctx, c, o)));
  },
});

export const get = query({
  args: { ownerKey: v.string(), changeId: v.id("changes") },
  handler: async (ctx, a) => {
    const o = await ownerContext(ctx, a.ownerKey);
    const c = await ctx.db.get(a.changeId);
    if (!c || !canSee(c.ownerKey, o.key)) return null;
    const diff = await ctx.db
      .query("changeDiffs")
      .withIndex("by_change", (q) => q.eq("changeId", c._id))
      .unique();
    const page = await ctx.db.get(c.pageId);
    const site = await ctx.db.get(c.siteId);
    if (!page || !site) return null;
    const rows = await alertRows(ctx, c, o.channelIds);
    const alerts = [];
    for (const r of rows) {
      const channel = await ctx.db.get(r.channelId);
      if (!channel) continue;
      alerts.push({
        _id: r._id,
        channelType: channel.type,
        target: channel.target,
        status: r.status,
        attempts: r.attempts,
        externalUrl: r.externalUrl,
        skipReason: r.skipReason,
        error: r.error,
        sentAt: r.sentAt,
      });
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { dedupeKey, runId, ...change } = c;
    return {
      change,
      diffText: diff?.diffText ?? "",
      diffJson: diff?.diffJson as unknown,
      diffExpired: diff === null,
      page: {
        _id: page._id,
        url: page.url,
        title: page.title,
        muted: page.muted,
        pageStatus: page.pageStatus,
      },
      site: {
        _id: site._id,
        name: site.name,
        rootUrl: site.rootUrl,
        isOwner: o.key !== null && site.ownerKey === o.key,
      },
      relevant: relevant(c, o.stack),
      acknowledged: await isAcknowledged(ctx, o.key, c._id),
      alerts,
    };
  },
});

export const relevantFor = query({
  args: { ownerKey: v.string(), changeIds: v.array(v.id("changes")) },
  handler: async (ctx, a): Promise<Record<string, boolean>> => {
    if (a.changeIds.length > 50) throw fail("INVALID_ARGUMENT", "At most 50 ids");
    const o = await ownerContext(ctx, a.ownerKey);
    const out: Record<string, boolean> = {};
    for (const id of a.changeIds) {
      const c = await ctx.db.get(id);
      out[id] = c !== null && canSee(c.ownerKey, o.key) && relevant(c, o.stack);
    }
    return out;
  },
});

export const unreadCount = query({
  args: { ownerKey: v.string() },
  handler: async (ctx, a): Promise<{ total: number; inStack: number }> => {
    const o = await ownerContext(ctx, a.ownerKey);
    const latest = await ctx.db
      .query("changes")
      .withIndex("by_detected")
      .order("desc")
      .filter((q) =>
        q.or(q.eq(q.field("ownerKey"), "system"), q.eq(q.field("ownerKey"), o.key ?? "system")),
      )
      .take(UNREAD_WINDOW);
    let total = 0;
    let inStack = 0;
    for (const c of latest) {
      if (await isAcknowledged(ctx, o.key, c._id)) continue;
      total++;
      if (c.severity !== "low" && relevant(c, o.stack)) inStack++;
    }
    return { total, inStack };
  },
});

export const acknowledge = mutation({
  args: { ownerKey: v.string(), changeId: v.id("changes") },
  handler: async (ctx, a): Promise<null> => {
    const owner = await requireOwner(ctx, a.ownerKey);
    const c = await ctx.db.get(a.changeId);
    if (!c || !canSee(c.ownerKey, owner.ownerKey)) throw fail("NOT_FOUND", "Change not found");
    const existing = await ctx.db
      .query("acks")
      .withIndex("by_owner_change", (q) =>
        q.eq("ownerKey", owner.ownerKey).eq("changeId", a.changeId),
      )
      .unique();
    if (!existing) {
      await ctx.db.insert("acks", {
        ownerKey: owner.ownerKey,
        changeId: a.changeId,
        at: Date.now(),
      });
    }
    return null;
  },
});

// ---- internal: extraction ------------------------------------------------

export const getForExtraction = internalQuery({
  args: { changeId: v.id("changes") },
  handler: async (ctx, { changeId }) => {
    const change = await ctx.db.get(changeId);
    if (!change) return null;
    const [diff, [snapshot], site, page] = await Promise.all([
      ctx.db
        .query("changeDiffs")
        .withIndex("by_change", (q) => q.eq("changeId", changeId))
        .unique(),
      ctx.db
        .query("snapshots")
        .withIndex("by_page", (q) => q.eq("pageId", change.pageId))
        .order("desc")
        .take(1),
      ctx.db.get(change.siteId),
      ctx.db.get(change.pageId),
    ]);
    if (!site || !page) return null;
    return {
      change,
      diffText: diff?.diffText ?? change.diffPreview,
      excerpt: snapshot?.excerpt ?? "",
      site,
      page,
    };
  },
});

export const getForMigration = internalQuery({
  args: { changeId: v.id("changes") },
  handler: async (ctx, { changeId }) => {
    const change = await ctx.db.get(changeId);
    if (!change) return null;
    const [site, page] = await Promise.all([ctx.db.get(change.siteId), ctx.db.get(change.pageId)]);
    return site && page ? { change, site, page } : null;
  },
});

/** Atomic claim: a crash cannot loop forever, and two actions cannot both proceed. */
export const beginExtraction = internalMutation({
  args: { changeId: v.id("changes") },
  handler: async (ctx, { changeId }): Promise<{ proceed: boolean }> => {
    const c = await ctx.db.get(changeId);
    const now = Date.now();
    if (!c || c.extractionStatus !== "pending" || c.extractionAttempts >= MAX_ATTEMPTS) {
      return { proceed: false };
    }
    if (
      c.extractionClaimedAt !== undefined &&
      now - c.extractionClaimedAt < EXTRACTION_CLAIM_TTL_MS
    ) {
      return { proceed: false };
    }
    await ctx.db.patch(changeId, {
      extractionAttempts: c.extractionAttempts + 1,
      extractionClaimedAt: now,
    });
    return { proceed: true };
  },
});

async function diffTextOf(ctx: MutationCtx, c: Doc<"changes">): Promise<string> {
  const diff = await ctx.db
    .query("changeDiffs")
    .withIndex("by_change", (q) => q.eq("changeId", c._id))
    .unique();
  return diff?.diffText ?? c.diffPreview;
}

/** The only writer of items, summary, kind, severity and extractionStatus (DATA_MODEL 4.5). */
export const saveExtraction = internalMutation({
  args: {
    changeId: v.id("changes"),
    summary: v.string(),
    items: v.array(changeItem),
    droppedItems: v.number(),
  },
  handler: async (ctx, a): Promise<null> => {
    const c = await ctx.db.get(a.changeId);
    if (!c || c.extractionStatus === "ok") return null;
    const diffText = await diffTextOf(ctx, c);
    const items = a.items.slice(0, MAX_ITEMS_PER_CHANGE);
    const { severity: top, top: first } = rankItems(items);
    if (!first) {
      const summary = a.summary.trim() === "" ? FALLBACK_SUMMARY : a.summary;
      await ctx.db.patch(c._id, {
        kind: "other",
        severity: mergeSeverity(classify(diffText), "low"),
        summary,
        items: [],
        droppedItems: a.droppedItems,
        extractionStatus: "failed",
        extractionClaimedAt: undefined,
        searchText: buildSearchText({ title: c.title, summary, items: [], diffText }),
      });
      await ctx.scheduler.runAfter(0, internal.notify.dispatchAlerts, { changeId: c._id });
      return null;
    }
    await ctx.db.patch(c._id, {
      kind: first.kind,
      severity: top,
      title: first.title,
      summary: a.summary,
      items,
      droppedItems: a.droppedItems,
      extractionStatus: "ok",
      extractionClaimedAt: undefined,
      searchText: buildSearchText({ title: first.title, summary: a.summary, items, diffText }),
    });
    if (items.some((i) => i.affectedApi && (i.kind === "deprecation" || i.kind === "breaking"))) {
      await ctx.scheduler.runAfter(0, internal.extractActions.findMigrationGuides, {
        changeId: c._id,
      });
    } else {
      await ctx.scheduler.runAfter(0, internal.notify.dispatchAlerts, { changeId: c._id });
    }
    return null;
  },
});

export const markExtractionFailed = internalMutation({
  args: {
    changeId: v.id("changes"),
    reason: v.union(v.literal("budget"), v.literal("upstream"), v.literal("invalid")),
    final: v.boolean(),
  },
  handler: async (ctx, a): Promise<null> => {
    const c = await ctx.db.get(a.changeId);
    if (!c || c.extractionStatus !== "pending") return null;
    if (a.final || c.extractionAttempts >= MAX_ATTEMPTS) {
      await ctx.db.patch(c._id, {
        extractionStatus: "failed",
        severity: mergeSeverity(classify(await diffTextOf(ctx, c)), "low"),
        summary: c.summary === "" ? FALLBACK_SUMMARY : c.summary,
        extractionClaimedAt: undefined,
      });
      await ctx.scheduler.runAfter(0, internal.notify.dispatchAlerts, { changeId: c._id });
    } else {
      await ctx.db.patch(c._id, { extractionClaimedAt: undefined });
    }
    return null;
  },
});

export const saveMigrationLinks = internalMutation({
  args: {
    changeId: v.id("changes"),
    links: v.array(
      v.object({
        url: v.string(),
        title: v.optional(v.string()),
        description: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, a): Promise<null> => {
    const c = await ctx.db.get(a.changeId);
    if (!c) return null;
    await ctx.db.patch(c._id, { migrationLinks: a.links.slice(0, MAX_MIGRATION_LINKS) });
    await ctx.scheduler.runAfter(0, internal.notify.dispatchAlerts, { changeId: c._id });
    return null;
  },
});
