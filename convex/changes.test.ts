import { describe, expect, it } from "vitest";
import { internal, api } from "./_generated/api";
import {
  OTHER,
  OWNER,
  errorCode,
  insertChange,
  insertChannel,
  insertOwner,
  insertPage,
  insertSite,
  newT,
  scheduledNames,
} from "./test/fixtures.helper";

async function setup() {
  const t = newT();
  await insertOwner(t);
  await insertOwner(t, OTHER);
  const siteId = await insertSite(t);
  const pageId = await insertPage(t, siteId);
  return { t, siteId, pageId };
}
const page = { numItems: 50, cursor: null };

describe("changes.list", () => {
  it("shows system changes and own changes only", async () => {
    const { t, siteId, pageId } = await setup();
    await insertChange(t, siteId, pageId, { title: "sys" });
    await insertChange(t, siteId, pageId, { title: "mine", ownerKey: OWNER });
    await insertChange(t, siteId, pageId, { title: "theirs", ownerKey: OTHER });
    const r = await t.query(api.changes.list, { ownerKey: OWNER, paginationOpts: page });
    expect(r.page.map((c) => c.title).sort()).toEqual(["mine", "sys"]);
    expect(r.page[0]).not.toHaveProperty("dedupeKey");
  });
  it("filters by severity", async () => {
    const { t, siteId, pageId } = await setup();
    await insertChange(t, siteId, pageId, { severity: "high", title: "h" });
    await insertChange(t, siteId, pageId, { severity: "low", title: "l" });
    const r = await t.query(api.changes.list, {
      ownerKey: OWNER,
      severity: "high",
      paginationOpts: page,
    });
    expect(r.page.map((c) => c.title)).toEqual(["h"]);
    const both = await t.query(api.changes.list, {
      ownerKey: OWNER,
      siteId,
      severity: "low",
      paginationOpts: page,
    });
    expect(both.page.map((c) => c.title)).toEqual(["l"]);
  });
  it("stackOnly with no stack returns nothing", async () => {
    const { t, siteId, pageId } = await setup();
    await insertChange(t, siteId, pageId);
    const r = await t.query(api.changes.list, {
      ownerKey: OWNER,
      stackOnly: true,
      paginationOpts: page,
    });
    expect(r.page).toEqual([]);
  });
});

describe("changes.unreadCount", () => {
  it("counts every unacknowledged change and reports the stack subset separately", async () => {
    const { t, siteId, pageId } = await setup();
    const high = await insertChange(t, siteId, pageId, { severity: "high", title: "h" });
    await insertChange(t, siteId, pageId, { severity: "low", title: "l" });
    await insertChange(t, siteId, pageId, { severity: "medium", title: "m" });
    await insertChange(t, siteId, pageId, { severity: "high", title: "theirs", ownerKey: OTHER });
    expect(await t.query(api.changes.unreadCount, { ownerKey: OWNER })).toEqual({
      total: 3,
      inStack: 0,
    });
    await t.mutation(api.changes.acknowledge, { ownerKey: OWNER, changeId: high });
    expect(await t.query(api.changes.unreadCount, { ownerKey: OWNER })).toEqual({
      total: 2,
      inStack: 0,
    });
  });
});

describe("changes.search", () => {
  it("returns nothing for empty or one-character queries", async () => {
    const { t } = await setup();
    expect(await t.query(api.changes.search, { ownerKey: OWNER, text: "" })).toEqual([]);
    expect(await t.query(api.changes.search, { ownerKey: OWNER, text: "a" })).toEqual([]);
  });
  it("finds visible matches and hides other owners", async () => {
    const { t, siteId, pageId } = await setup();
    await insertChange(t, siteId, pageId, {
      title: "Webhook removed",
      searchText: "Webhook removed",
    });
    await insertChange(t, siteId, pageId, {
      title: "Webhook private",
      searchText: "Webhook private",
      ownerKey: OTHER,
    });
    const r = await t.query(api.changes.search, { ownerKey: OWNER, text: "webhook" });
    expect(r.map((c) => c.title)).toEqual(["Webhook removed"]);
    const none = await t.query(api.changes.search, {
      ownerKey: OWNER,
      text: "webhook",
      severity: "high",
    });
    expect(none).toEqual([]);
  });
});

describe("changes.get / relevantFor / ack", () => {
  it("returns detail for visible changes and null otherwise", async () => {
    const { t, siteId, pageId } = await setup();
    const id = await insertChange(t, siteId, pageId);
    const other = await insertChange(t, siteId, pageId, { ownerKey: OTHER });
    const d = await t.query(api.changes.get, { ownerKey: OWNER, changeId: id });
    expect(d).not.toBeNull();
    expect(d?.change).not.toHaveProperty("dedupeKey");
    expect(d?.change).not.toHaveProperty("runId");
    expect(await t.query(api.changes.get, { ownerKey: OWNER, changeId: other })).toBeNull();
  });
  it("shows delivery proof on system changes only for showcase channels", async () => {
    const { t, siteId, pageId } = await setup();
    const system = await insertChange(t, siteId, pageId);
    const owned = await insertChange(t, siteId, pageId, { ownerKey: OTHER });
    const shown = await insertChannel(t, { ownerKey: OTHER, showcase: true });
    const hidden = await insertChannel(t, { ownerKey: OTHER, target: "private/repo" });
    await t.run(async (ctx) => {
      for (const [changeId, channelId] of [
        [system, shown],
        [system, hidden],
        [owned, shown],
      ] as const) {
        await ctx.db.insert("alerts", {
          changeId,
          channelId,
          status: "sent",
          attempts: 1,
          externalUrl: "https://github.com/acme/repo/issues/1",
          createdAt: 1,
        });
      }
    });
    const d = await t.query(api.changes.get, { ownerKey: OWNER, changeId: system });
    expect(d?.alerts.map((x) => x.target)).toEqual(["acme/repo"]);
    const list = await t.query(api.changes.list, {
      ownerKey: OWNER,
      paginationOpts: page,
    });
    expect(list.page.find((c) => c._id === system)?.alertState).toBe("sent");
    expect(list.page.some((c) => c._id === owned)).toBe(false);
    expect(await t.query(api.changes.get, { ownerKey: OWNER, changeId: owned })).toBeNull();
  });

  it("rejects more than 50 ids", async () => {
    const { t, siteId, pageId } = await setup();
    const id = await insertChange(t, siteId, pageId);
    const code = await errorCode(
      t.query(api.changes.relevantFor, {
        ownerKey: OWNER,
        changeIds: Array.from({ length: 51 }, () => id),
      }),
    );
    expect(code).toBe("INVALID_ARGUMENT");
  });
  it("acknowledge is idempotent and hides foreign changes", async () => {
    const { t, siteId, pageId } = await setup();
    const id = await insertChange(t, siteId, pageId);
    const other = await insertChange(t, siteId, pageId, { ownerKey: OTHER });
    await t.mutation(api.changes.acknowledge, { ownerKey: OWNER, changeId: id });
    await t.mutation(api.changes.acknowledge, { ownerKey: OWNER, changeId: id });
    expect(await t.run((c) => c.db.query("acks").collect())).toHaveLength(1);
    expect(
      await errorCode(t.mutation(api.changes.acknowledge, { ownerKey: OWNER, changeId: other })),
    ).toBe("NOT_FOUND");
  });
});

describe("extraction mutations", () => {
  const item = {
    kind: "breaking" as const,
    severity: "high" as const,
    title: "Removed v1",
    evidenceQuote: "removed",
    affectedApi: "v1",
  };
  it("claims once, then refuses while claimed", async () => {
    const { t, siteId, pageId } = await setup();
    const id = await insertChange(t, siteId, pageId);
    expect((await t.mutation(internal.changes.beginExtraction, { changeId: id })).proceed).toBe(
      true,
    );
    expect((await t.mutation(internal.changes.beginExtraction, { changeId: id })).proceed).toBe(
      false,
    );
  });
  it("saves items, ranks and schedules migration search", async () => {
    const { t, siteId, pageId } = await setup();
    const id = await insertChange(t, siteId, pageId);
    await t.mutation(internal.changes.saveExtraction, {
      changeId: id,
      summary: "sum",
      items: [item],
      droppedItems: 0,
    });
    const c = await t.run((ctx) => ctx.db.get(id));
    expect(c).toMatchObject({
      extractionStatus: "ok",
      severity: "high",
      kind: "breaking",
      title: "Removed v1",
    });
    expect(await scheduledNames(t)).toContain("extractActions:findMigrationGuides");
  });
  it("marks failed with empty items and final failure", async () => {
    const { t, siteId, pageId } = await setup();
    const a = await insertChange(t, siteId, pageId);
    await t.mutation(internal.changes.saveExtraction, {
      changeId: a,
      summary: "",
      items: [],
      droppedItems: 2,
    });
    expect((await t.run((ctx) => ctx.db.get(a)))?.extractionStatus).toBe("failed");
    const b = await insertChange(t, siteId, pageId);
    await t.mutation(internal.changes.markExtractionFailed, {
      changeId: b,
      reason: "upstream",
      final: true,
    });
    expect((await t.run((ctx) => ctx.db.get(b)))?.extractionStatus).toBe("failed");
  });
  it("saves migration links", async () => {
    const { t, siteId, pageId } = await setup();
    const id = await insertChange(t, siteId, pageId);
    await t.mutation(internal.changes.saveMigrationLinks, {
      changeId: id,
      links: [{ url: "https://x.dev/m" }],
    });
    expect((await t.run((ctx) => ctx.db.get(id)))?.migrationLinks).toHaveLength(1);
  });
});
