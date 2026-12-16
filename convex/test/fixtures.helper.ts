import { convexTest } from "convex-test";
import type { Doc, Id } from "../_generated/dataModel";
import schema from "../schema";
import { DEFAULT_IGNORE_PATTERNS } from "../lib/presets";
import { modules } from "./modules.helper";

export const OWNER = "11111111-1111-4111-8111-111111111111";
export const OTHER = "22222222-2222-4222-8222-222222222222";
export const TAG = "driftwatch-test";

export const newT = () => convexTest(schema, modules);
export type T = ReturnType<typeof newT>;

export async function insertOwner(t: T, ownerKey = OWNER, patch: Partial<Doc<"owners">> = {}) {
  const now = Date.now();
  return t.run((ctx) =>
    ctx.db.insert("owners", {
      ownerKey,
      createdAt: now,
      lastSeenAt: now,
      addsToday: 0,
      rescansToday: 0,
      quotaDay: new Date(now).toISOString().slice(0, 10),
      ...patch,
    }),
  );
}

export async function insertSite(t: T, patch: Partial<Doc<"sites">> = {}): Promise<Id<"sites">> {
  return t.run((ctx) =>
    ctx.db.insert("sites", {
      ownerKey: OWNER,
      name: "Example Docs",
      rootUrl: "https://docs.example.com/",
      host: "example.com",
      status: "watching",
      ignorePatterns: DEFAULT_IGNORE_PATTERNS,
      alertAll: false,
      scanIntervalHours: 12,
      nextScanAt: Date.now() + 12 * 3_600_000,
      changeTag: TAG,
      isDemo: false,
      ...patch,
    }),
  );
}

export async function insertPage(
  t: T,
  siteId: Id<"sites">,
  patch: Partial<Doc<"pages">> = {},
): Promise<Id<"pages">> {
  return t.run((ctx) =>
    ctx.db.insert("pages", {
      siteId,
      url: "https://docs.example.com/changelog",
      source: "map",
      rankScore: 5,
      selected: true,
      muted: false,
      pageStatus: "ok",
      lastContentHash: "h0",
      lastContentLength: 1000,
      suppressedChanges: 0,
      consecutiveErrors: 0,
      ...patch,
    }),
  );
}

export async function insertRun(
  t: T,
  siteId: Id<"sites">,
  patch: Partial<Doc<"scanRuns">> = {},
): Promise<Id<"scanRuns">> {
  return t.run(async (ctx) => {
    const runId = await ctx.db.insert("scanRuns", {
      siteId,
      trigger: "manual",
      status: "running",
      startedAt: Date.now(),
      pagesTotal: 0,
      appliedCount: 0,
      counts: { new: 0, same: 0, changed: 0, removed: 0, error: 0 },
      creditsEstimated: 0,
      ...patch,
    });
    if (patch.status === undefined || patch.status === "running") {
      await ctx.db.patch(siteId, { activeRunId: runId, scanLockUntil: Date.now() + 900_000 });
    }
    return runId;
  });
}

export async function insertChange(
  t: T,
  siteId: Id<"sites">,
  pageId: Id<"pages">,
  patch: Partial<Doc<"changes">> = {},
): Promise<Id<"changes">> {
  return t.run((ctx) =>
    ctx.db.insert("changes", {
      siteId,
      pageId,
      ownerKey: "system",
      siteName: "Example Docs",
      pageUrl: "https://docs.example.com/changelog",
      dedupeKey: "k" + Math.random(),
      origin: "scan",
      kind: "other",
      severity: "low",
      title: "Content changed on /changelog",
      summary: "",
      items: [],
      droppedItems: 0,
      extractionStatus: "pending",
      extractionAttempts: 0,
      diffPreview: "",
      diffTruncated: false,
      migrationLinks: [],
      searchText: "Content changed on /changelog",
      detectedAt: Date.now(),
      ...patch,
    }),
  );
}

export async function insertChannel(
  t: T,
  patch: Partial<Doc<"alertChannels">> = {},
): Promise<Id<"alertChannels">> {
  const ownerKey = patch.ownerKey ?? OWNER;
  return t.run((ctx) =>
    ctx.db.insert("alertChannels", {
      ownerKey,
      type: "github",
      target: "acme/repo",
      composioUserId: "dw_" + ownerKey,
      connectedAccountId: "ca_test",
      connection: "active",
      enabled: true,
      alertsToday: 0,
      quotaDay: new Date().toISOString().slice(0, 10),
      ...patch,
    }),
  );
}

export const scheduledNames = async (t: T): Promise<string[]> =>
  (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).map((j) => j.name);

export const errorCode = async (p: Promise<unknown>): Promise<string | undefined> => {
  try {
    await p;
  } catch (e) {
    return (e as { data?: { code?: string } }).data?.code ?? `unexpected: ${String(e)}`;
  }
  return undefined;
};
