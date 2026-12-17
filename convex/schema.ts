import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { changeItem, changeKind, changeStatus, severity, siteStatus } from "./lib/validators";

export default defineSchema({
  owners: defineTable({
    ownerKey: v.string(),
    createdAt: v.number(),
    lastSeenAt: v.number(),
    addsToday: v.number(),
    rescansToday: v.number(),
    quotaDay: v.string(),
  }).index("by_key", ["ownerKey"]),

  sites: defineTable({
    ownerKey: v.string(),
    name: v.string(),
    rootUrl: v.string(),
    host: v.string(),
    presetId: v.optional(v.string()),
    status: siteStatus,
    discoveryNote: v.optional(v.string()),
    ignorePatterns: v.array(v.string()),
    alertAll: v.boolean(),
    scanIntervalHours: v.number(),
    nextScanAt: v.number(),
    lastScanAt: v.optional(v.number()),
    scanLockUntil: v.optional(v.number()),
    activeRunId: v.optional(v.id("scanRuns")),
    lastScanStatus: v.optional(
      v.union(v.literal("done"), v.literal("partial"), v.literal("failed")),
    ),
    changeTag: v.string(),
    isDemo: v.boolean(),
    lastError: v.optional(v.string()),
  })
    .index("by_owner", ["ownerKey"])
    .index("by_due", ["status", "nextScanAt"])
    .index("by_root", ["rootUrl"]),

  pages: defineTable({
    siteId: v.id("sites"),
    url: v.string(),
    canonicalUrl: v.optional(v.string()),
    title: v.optional(v.string()),
    source: v.union(v.literal("map"), v.literal("preset"), v.literal("manual")),
    rankScore: v.number(),
    selected: v.boolean(),
    muted: v.boolean(),
    pageStatus: v.union(
      v.literal("pending"),
      v.literal("ok"),
      v.literal("removed"),
      v.literal("error"),
    ),
    visibility: v.optional(v.union(v.literal("visible"), v.literal("hidden"))),
    lastContentHash: v.optional(v.string()),
    lastContentLength: v.optional(v.number()),
    lastCheckedAt: v.optional(v.number()),
    lastChangedAt: v.optional(v.number()),
    suppressedChanges: v.number(),
    consecutiveErrors: v.number(),
    lastError: v.optional(v.string()),
  })
    .index("by_site", ["siteId"])
    .index("by_site_url", ["siteId", "url"])
    .index("by_site_selected", ["siteId", "selected"]),

  snapshots: defineTable({
    pageId: v.id("pages"),
    siteId: v.id("sites"),
    kind: v.union(v.literal("baseline"), v.literal("scan")),
    contentHash: v.string(),
    excerpt: v.string(),
    previousScrapeAt: v.optional(v.string()),
    changeStatus,
    statusCode: v.optional(v.number()),
    scannedAt: v.number(),
    runId: v.optional(v.id("scanRuns")),
  }).index("by_page", ["pageId", "scannedAt"]),

  changes: defineTable({
    siteId: v.id("sites"),
    pageId: v.id("pages"),
    runId: v.optional(v.id("scanRuns")),
    ownerKey: v.string(),
    siteName: v.string(),
    pageUrl: v.string(),
    dedupeKey: v.string(),
    origin: v.union(v.literal("scan"), v.literal("seed"), v.literal("demo")),
    kind: changeKind,
    severity,
    title: v.string(),
    summary: v.string(),
    items: v.array(changeItem),
    droppedItems: v.number(),
    extractionStatus: v.union(
      v.literal("pending"),
      v.literal("ok"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
    extractionAttempts: v.number(),
    extractionClaimedAt: v.optional(v.number()),
    diffPreview: v.string(),
    diffTruncated: v.boolean(),
    migrationLinks: v.array(
      v.object({
        url: v.string(),
        title: v.optional(v.string()),
        description: v.optional(v.string()),
      }),
    ),
    searchText: v.string(),
    detectedAt: v.number(),
  })
    .index("by_detected", ["detectedAt"])
    .index("by_site_detected", ["siteId", "detectedAt"])
    .index("by_dedupe", ["dedupeKey"])
    .index("by_severity_detected", ["severity", "detectedAt"])
    .index("by_owner_detected", ["ownerKey", "detectedAt"])
    .index("by_extraction", ["extractionStatus", "detectedAt"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["siteId", "severity", "kind"],
    }),

  changeDiffs: defineTable({
    changeId: v.id("changes"),
    diffText: v.string(),
    diffJson: v.optional(v.any()),
  }).index("by_change", ["changeId"]),

  acks: defineTable({
    ownerKey: v.string(),
    changeId: v.id("changes"),
    at: v.number(),
  }).index("by_owner_change", ["ownerKey", "changeId"]),

  stacks: defineTable({
    ownerKey: v.string(),
    items: v.array(
      v.object({
        siteId: v.id("sites"),
        versionRange: v.optional(v.string()),
        keywords: v.array(v.string()),
      }),
    ),
    updatedAt: v.number(),
  }).index("by_owner", ["ownerKey"]),

  alertChannels: defineTable({
    ownerKey: v.string(),
    type: v.union(v.literal("github"), v.literal("slack")),
    target: v.string(),
    composioUserId: v.string(),
    connectedAccountId: v.optional(v.string()),
    connection: v.union(
      v.literal("none"),
      v.literal("pending"),
      v.literal("active"),
      v.literal("error"),
    ),
    enabled: v.boolean(),
    alertsToday: v.number(),
    quotaDay: v.string(),
    lastError: v.optional(v.string()),
    patchedAt: v.optional(v.number()),
    // The operator's own channel: delivery proof for system-owned changes is shown to every visitor.
    showcase: v.optional(v.boolean()),
  }).index("by_owner", ["ownerKey"]),

  alerts: defineTable({
    changeId: v.id("changes"),
    channelId: v.id("alertChannels"),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("failed"),
      v.literal("skipped"),
    ),
    attempts: v.number(),
    nextAttemptAt: v.optional(v.number()),
    lastAttemptAt: v.optional(v.number()),
    claimedAt: v.optional(v.number()),
    externalUrl: v.optional(v.string()),
    skipReason: v.optional(
      v.union(
        v.literal("rate_limited"),
        v.literal("channel_disabled"),
        v.literal("not_connected"),
        v.literal("not_relevant"),
      ),
    ),
    error: v.optional(v.string()),
    sentAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_change_channel", ["changeId", "channelId"])
    .index("by_change", ["changeId"])
    .index("by_status_next", ["status", "nextAttemptAt"]),

  scanRuns: defineTable({
    siteId: v.id("sites"),
    trigger: v.union(
      v.literal("cron"),
      v.literal("manual"),
      v.literal("seed"),
      v.literal("baseline"),
    ),
    status: v.union(
      v.literal("running"),
      v.literal("done"),
      v.literal("partial"),
      v.literal("failed"),
    ),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
    batchId: v.optional(v.string()),
    jobKind: v.optional(v.union(v.literal("batch"), v.literal("crawl"), v.literal("single"))),
    pagesTotal: v.number(),
    appliedCount: v.number(),
    pollDeadline: v.optional(v.number()),
    nextPollAt: v.optional(v.number()),
    counts: v.object({
      new: v.number(),
      same: v.number(),
      changed: v.number(),
      removed: v.number(),
      error: v.number(),
    }),
    creditsEstimated: v.number(),
    creditsReported: v.optional(v.number()),
    ledgerId: v.optional(v.id("creditLedger")),
    settled: v.optional(v.boolean()),
    error: v.optional(v.string()),
  })
    .index("by_site_started", ["siteId", "startedAt"])
    .index("by_status_started", ["status", "startedAt"]),

  creditLedger: defineTable({
    op: v.union(
      v.literal("map"),
      v.literal("crawl"),
      v.literal("scrape"),
      v.literal("batchScrape"),
      v.literal("jsonExtract"),
      v.literal("search"),
    ),
    credits: v.number(),
    reportedCredits: v.optional(v.number()),
    state: v.union(v.literal("reserved"), v.literal("settled")),
    siteId: v.optional(v.id("sites")),
    runId: v.optional(v.id("scanRuns")),
    ref: v.optional(v.string()),
    at: v.number(),
    note: v.optional(v.string()),
  })
    .index("by_at", ["at"])
    .index("by_run", ["runId"]),

  settings: defineTable({
    key: v.string(),
    creditCap: v.number(),
    creditReserve: v.number(),
    creditsUsed: v.number(),
    searchesToday: v.number(),
    searchDay: v.string(),
    dayKey: v.string(),
    creditsToday: v.number(),
    extractsToday: v.number(),
    dailyCapOverride: v.optional(v.number()),
    addsDay: v.optional(v.string()),
    addsToday: v.optional(v.number()),
    paused: v.boolean(),
    scrapeWindowStart: v.number(),
    scrapeWindowCount: v.number(),
    lastRollupAt: v.optional(v.number()),
  }).index("by_key", ["key"]),

  demoPages: defineTable({
    slug: v.string(),
    html: v.string(),
    version: v.number(),
    updatedAt: v.number(),
  }).index("by_slug", ["slug"]),
});
