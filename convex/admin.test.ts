import { describe, expect, it } from "vitest";
import { internal } from "./_generated/api";
import {
  OTHER,
  OWNER,
  insertChange,
  insertChannel,
  insertPage,
  insertRun,
  insertSite,
  newT,
} from "./test/fixtures.helper";

async function seedSite(t: ReturnType<typeof newT>, ownerKey: string, rootUrl: string) {
  const siteId = await insertSite(t, { ownerKey, rootUrl, name: rootUrl });
  const pageId = await insertPage(t, siteId);
  await insertRun(t, siteId, { status: "done" });
  const changeId = await insertChange(t, siteId, pageId);
  const channelId = await insertChannel(t, { ownerKey });
  await t.run(async (ctx) => {
    await ctx.db.insert("alerts", {
      changeId,
      channelId,
      status: "sent",
      attempts: 1,
      createdAt: 1,
    });
    await ctx.db.insert("changeDiffs", { changeId, diffText: "x" });
    await ctx.db.insert("acks", { ownerKey, changeId, at: 1 });
    await ctx.db.insert("snapshots", {
      pageId,
      siteId,
      kind: "baseline",
      contentHash: "h",
      excerpt: "",
      changeStatus: "new",
      scannedAt: 1,
    });
  });
  return { siteId, pageId, changeId };
}

const tables = [
  "sites",
  "pages",
  "scanRuns",
  "changes",
  "alerts",
  "changeDiffs",
  "acks",
  "snapshots",
] as const;
const counts = (t: ReturnType<typeof newT>) =>
  t.run(async (ctx) => {
    const out: Record<string, number> = {};
    for (const n of tables) out[n] = (await ctx.db.query(n).collect()).length;
    return out;
  });

describe("admin.publishSampleSite", () => {
  it("hands the site and its changes to the system owner and marks channels", async () => {
    const t = newT();
    const a = await seedSite(t, OWNER, "https://a.example.com/");
    const b = await seedSite(t, OTHER, "https://b.example.com/");
    const channelId = await insertChannel(t, { ownerKey: OWNER });
    const r = await t.mutation(internal.admin.publishSampleSite, {
      siteId: a.siteId,
      presetId: "driftwatch-sample",
      name: "Sample",
      showcaseChannelIds: [channelId],
    });
    expect(r).toEqual({ changes: 1, channels: 1 });
    const state = await t.run(async (ctx) => ({
      site: await ctx.db.get(a.siteId),
      change: await ctx.db.get(a.changeId),
      other: await ctx.db.get(b.siteId),
      channel: await ctx.db.get(channelId),
    }));
    expect(state.site).toMatchObject({ ownerKey: "system", presetId: "driftwatch-sample" });
    expect(state.change).toMatchObject({ ownerKey: "system", siteName: "Sample" });
    expect(state.other?.ownerKey).toBe(OTHER);
    expect(state.channel?.showcase).toBe(true);
    expect(state.channel?.ownerKey).toBe(OWNER);
  });
});

describe("admin cleanup", () => {
  it("deleteChange removes the change and its dependents only", async () => {
    const t = newT();
    const a = await seedSite(t, OWNER, "https://a.example.com/");
    await seedSite(t, OTHER, "https://b.example.com/");
    const r = await t.mutation(internal.admin.deleteChange, { changeId: a.changeId });
    expect(r).toEqual({ changes: 1, alerts: 1, changeDiffs: 1, acks: 1 });
    expect(await counts(t)).toMatchObject({
      sites: 2,
      pages: 2,
      changes: 1,
      alerts: 1,
      changeDiffs: 1,
      acks: 1,
    });
    expect(await t.mutation(internal.admin.deleteChange, { changeId: a.changeId })).toEqual({
      changes: 0,
      alerts: 0,
      changeDiffs: 0,
      acks: 0,
    });
  });

  it("deleteSite removes the site tree, leaves other sites and prunes stacks", async () => {
    const t = newT();
    const a = await seedSite(t, OWNER, "https://a.example.com/");
    const b = await seedSite(t, OWNER, "https://b.example.com/");
    await t.run((ctx) =>
      ctx.db.insert("stacks", {
        ownerKey: OWNER,
        items: [
          { siteId: a.siteId, keywords: [] },
          { siteId: b.siteId, keywords: [] },
        ],
        updatedAt: 1,
      }),
    );
    const r = await t.mutation(internal.admin.deleteSite, { siteId: a.siteId });
    expect(r).toMatchObject({
      sites: 1,
      pages: 1,
      snapshots: 1,
      scanRuns: 1,
      changes: 1,
      alerts: 1,
      stackItems: 1,
    });
    expect(await counts(t)).toEqual({
      sites: 1,
      pages: 1,
      scanRuns: 1,
      changes: 1,
      alerts: 1,
      changeDiffs: 1,
      acks: 1,
      snapshots: 1,
    });
    const stack = await t.run((ctx) => ctx.db.query("stacks").first());
    expect(stack!.items.map((i) => i.siteId)).toEqual([b.siteId]);
  });
});
