import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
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
  type T,
} from "./test/fixtures.helper";

const MIN = 60_000;

beforeEach(() => {
  vi.stubEnv("APP_URL", "https://app.example.com");
});

async function setup(site: { ownerKey?: string; alertAll?: boolean } = {}) {
  const t = newT();
  await insertOwner(t);
  await insertOwner(t, OTHER);
  const siteId = await insertSite(t, site);
  const pageId = await insertPage(t, siteId);
  const changeId = await insertChange(t, siteId, pageId, {
    severity: "high",
    title: "Removed v1 endpoint",
    summary: "v1 is gone",
    items: [
      {
        kind: "breaking",
        severity: "high",
        title: "Removed v1 endpoint",
        affectedApi: "scheduler.cron",
        evidenceQuote: "removed",
      },
    ],
    diffPreview: "-a\n+b",
  });
  return { t, siteId, pageId, changeId };
}

const alertsOf = (t: T, changeId: Id<"changes">) =>
  t.run((ctx) =>
    ctx.db
      .query("alerts")
      .withIndex("by_change", (q) => q.eq("changeId", changeId))
      .collect(),
  );

const sendCount = async (t: T) =>
  (await scheduledNames(t)).filter((n) => n === "notifyActions:sendAlert").length;

describe("notify.saveChannel and channels", () => {
  it("creates a disabled, unconnected channel with a derived composio user id", async () => {
    const { t } = await setup();
    const { channelId } = await t.mutation(api.notify.saveChannel, {
      ownerKey: OWNER,
      type: "github",
      target: " acme/repo ",
    });
    const row = await t.run((ctx) => ctx.db.get(channelId));
    expect(row).toMatchObject({
      target: "acme/repo",
      connection: "none",
      enabled: false,
      composioUserId: "dw_" + OWNER,
      alertsToday: 0,
    });
    const list = await t.query(api.notify.channels, { ownerKey: OWNER });
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty("composioUserId");
    expect(list[0]).not.toHaveProperty("connectedAccountId");
  });
  it("upserts by type and target", async () => {
    const { t } = await setup();
    const a = await t.mutation(api.notify.saveChannel, {
      ownerKey: OWNER,
      type: "slack",
      target: "#alerts",
    });
    const b = await t.mutation(api.notify.saveChannel, {
      ownerKey: OWNER,
      type: "slack",
      target: "#alerts",
    });
    expect(b.channelId).toBe(a.channelId);
    expect(await t.query(api.notify.channels, { ownerKey: OWNER })).toHaveLength(1);
  });
  it.each([
    ["github", "no-slash"],
    ["github", "a/b/c"],
    ["github", "bad owner/repo"],
    ["slack", "Has Spaces"],
    ["slack", "C12"],
    ["slack", ""],
  ] as const)("rejects %s target %j", async (type, target) => {
    const { t } = await setup();
    expect(
      await errorCode(t.mutation(api.notify.saveChannel, { ownerKey: OWNER, type, target })),
    ).toBe("INVALID_ARGUMENT");
  });
  it("accepts Slack ids and names", async () => {
    const { t } = await setup();
    await t.mutation(api.notify.saveChannel, {
      ownerKey: OWNER,
      type: "slack",
      target: "C0ABC12345",
    });
    await t.mutation(api.notify.saveChannel, {
      ownerKey: OWNER,
      type: "slack",
      target: "#team-alerts",
    });
    expect(await t.query(api.notify.channels, { ownerKey: OWNER })).toHaveLength(2);
  });
  it("allows at most 4 channels per owner", async () => {
    const { t } = await setup();
    for (let i = 0; i < 4; i++) {
      await t.mutation(api.notify.saveChannel, {
        ownerKey: OWNER,
        type: "github",
        target: `a/r${i}`,
      });
    }
    expect(
      await errorCode(
        t.mutation(api.notify.saveChannel, { ownerKey: OWNER, type: "github", target: "a/r9" }),
      ),
    ).toBe("INVALID_ARGUMENT");
  });
  it("rejects unknown owners and scopes the list to the owner", async () => {
    const { t } = await setup();
    expect(
      await errorCode(
        t.mutation(api.notify.saveChannel, {
          ownerKey: "33333333-3333-4333-8333-333333333333",
          type: "github",
          target: "a/b",
        }),
      ),
    ).toBe("UNAUTHORIZED");
    await insertChannel(t, { ownerKey: OTHER });
    expect(await t.query(api.notify.channels, { ownerKey: OWNER })).toEqual([]);
    expect(await t.query(api.notify.channels, { ownerKey: "garbage" })).toEqual([]);
  });
  it("reports alertsToday as 0 after the UTC day rolls over", async () => {
    const { t } = await setup();
    await insertChannel(t, { alertsToday: 7, quotaDay: "2020-01-01" });
    expect((await t.query(api.notify.channels, { ownerKey: OWNER }))[0]!.alertsToday).toBe(0);
  });
});

describe("notify.setEnabled", () => {
  it("requires an active connection to enable, and always allows disabling", async () => {
    const { t } = await setup();
    const id = await insertChannel(t, { connection: "pending", enabled: false });
    expect(
      await errorCode(
        t.mutation(api.notify.setEnabled, { ownerKey: OWNER, channelId: id, enabled: true }),
      ),
    ).toBe("STATE_CONFLICT");
    await t.mutation(internal.notify.setConnection, { channelId: id, connection: "active" });
    await t.mutation(api.notify.setEnabled, { ownerKey: OWNER, channelId: id, enabled: true });
    expect((await t.run((ctx) => ctx.db.get(id)))!.enabled).toBe(true);
    await t.mutation(api.notify.setEnabled, { ownerKey: OWNER, channelId: id, enabled: false });
    expect((await t.run((ctx) => ctx.db.get(id)))!.enabled).toBe(false);
  });
  it("is owner scoped", async () => {
    const { t } = await setup();
    const id = await insertChannel(t, { ownerKey: OTHER });
    expect(
      await errorCode(
        t.mutation(api.notify.setEnabled, { ownerKey: OWNER, channelId: id, enabled: false }),
      ),
    ).toBe("FORBIDDEN");
  });
});

describe("notify.setConnection and channelForConnect", () => {
  it("redacts tokens and truncates lastError, and clears it on a later success", async () => {
    const { t } = await setup();
    const id = await insertChannel(t);
    await t.mutation(internal.notify.setConnection, {
      channelId: id,
      connection: "error",
      lastError: "bad ghp_abcdefghijklmnop " + "x".repeat(500),
    });
    const row = (await t.run((ctx) => ctx.db.get(id)))!;
    expect(row.lastError).not.toContain("ghp_");
    expect(row.lastError!.length).toBeLessThanOrEqual(300);
    await t.mutation(internal.notify.setConnection, {
      channelId: id,
      connection: "active",
      connectedAccountId: "ca_9",
    });
    const after = (await t.run((ctx) => ctx.db.get(id)))!;
    expect(after).toMatchObject({ connection: "active", connectedAccountId: "ca_9" });
    expect(after.lastError).toBeUndefined();
  });
  it("returns the connect info for the owner only", async () => {
    const { t } = await setup();
    const id = await insertChannel(t);
    const r = await t.query(internal.notify.channelForConnect, { ownerKey: OWNER, channelId: id });
    expect(r).toMatchObject({
      type: "github",
      composioUserId: "dw_" + OWNER,
      connection: "active",
    });
    expect(typeof r.patchedAt).toBe("number");
    expect(
      await errorCode(
        t.query(internal.notify.channelForConnect, { ownerKey: OTHER, channelId: id }),
      ),
    ).toBe("FORBIDDEN");
  });
});

describe("notify.dispatchAlerts eligibility", () => {
  it("alerts the creator of a private site once, and schedules a send", async () => {
    const { t, changeId } = await setup({ ownerKey: OWNER });
    const channelId = await insertChannel(t);
    expect(await t.mutation(internal.notify.dispatchAlerts, { changeId })).toEqual({
      created: 1,
      skipped: 0,
    });
    const rows = await alertsOf(t, changeId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ channelId, status: "pending", attempts: 0 });
    expect(await sendCount(t)).toBe(1);
    expect((await t.run((ctx) => ctx.db.get(channelId)))!.alertsToday).toBe(1);
  });
  it("is idempotent: a repeat creates and schedules nothing", async () => {
    const { t, changeId } = await setup({ ownerKey: OWNER });
    await insertChannel(t);
    await t.mutation(internal.notify.dispatchAlerts, { changeId });
    expect(await t.mutation(internal.notify.dispatchAlerts, { changeId })).toEqual({
      created: 0,
      skipped: 0,
    });
    expect(await alertsOf(t, changeId)).toHaveLength(1);
    expect(await sendCount(t)).toBe(1);
  });
  it("does not alert below high severity, or for seeded changes", async () => {
    const { t, changeId } = await setup({ ownerKey: OWNER });
    await insertChannel(t);
    await t.run((ctx) => ctx.db.patch(changeId, { severity: "medium" }));
    expect(await t.mutation(internal.notify.dispatchAlerts, { changeId })).toEqual({
      created: 0,
      skipped: 0,
    });
    await t.run((ctx) => ctx.db.patch(changeId, { severity: "high", origin: "seed" }));
    expect(await t.mutation(internal.notify.dispatchAlerts, { changeId })).toEqual({
      created: 0,
      skipped: 0,
    });
    await t.run((ctx) => ctx.db.patch(changeId, { origin: "demo" }));
    expect((await t.mutation(internal.notify.dispatchAlerts, { changeId })).created).toBe(1);
  });
  it("never reaches another owner's channel for a private site", async () => {
    const { t, changeId } = await setup({ ownerKey: OWNER, alertAll: true });
    await insertChannel(t, { ownerKey: OTHER });
    await t.run((ctx) => ctx.db.insert("stacks", { ownerKey: OTHER, items: [], updatedAt: 1 }));
    expect(await t.mutation(internal.notify.dispatchAlerts, { changeId })).toEqual({
      created: 0,
      skipped: 0,
    });
  });
  it("on a system site alerts only relevant stacks or alertAll", async () => {
    const { t, siteId, changeId } = await setup({ ownerKey: "system" });
    await insertChannel(t, { ownerKey: OTHER });
    expect(await t.mutation(internal.notify.dispatchAlerts, { changeId })).toEqual({
      created: 0,
      skipped: 0,
    });

    await t.run((ctx) =>
      ctx.db.insert("stacks", {
        ownerKey: OTHER,
        items: [{ siteId, keywords: ["unrelated"] }],
        updatedAt: 1,
      }),
    );
    expect((await t.mutation(internal.notify.dispatchAlerts, { changeId })).created).toBe(0);

    const stack = (await t.run((ctx) => ctx.db.query("stacks").first()))!;
    await t.run((ctx) => ctx.db.patch(stack._id, { items: [{ siteId, keywords: ["scheduler"] }] }));
    expect((await t.mutation(internal.notify.dispatchAlerts, { changeId })).created).toBe(1);
  });
  it("alerts any enabled owner when a system site has alertAll", async () => {
    const { t, changeId } = await setup({ ownerKey: "system", alertAll: true });
    await insertChannel(t, { ownerKey: OTHER });
    expect((await t.mutation(internal.notify.dispatchAlerts, { changeId })).created).toBe(1);
  });
  it("ignores disabled channels", async () => {
    const { t, changeId } = await setup({ ownerKey: OWNER });
    await insertChannel(t, { enabled: false });
    expect(await t.mutation(internal.notify.dispatchAlerts, { changeId })).toEqual({
      created: 0,
      skipped: 0,
    });
    expect(await alertsOf(t, changeId)).toEqual([]);
  });
  it("records skipped / not_connected for an enabled channel that lost its connection", async () => {
    const { t, changeId } = await setup({ ownerKey: OWNER });
    await insertChannel(t, { connection: "error" });
    expect(await t.mutation(internal.notify.dispatchAlerts, { changeId })).toEqual({
      created: 0,
      skipped: 1,
    });
    expect((await alertsOf(t, changeId))[0]).toMatchObject({
      status: "skipped",
      skipReason: "not_connected",
    });
    expect(await sendCount(t)).toBe(0);
  });
  it("caps alerts at 10 per channel per UTC day and resets on a new day", async () => {
    const { t, changeId } = await setup({ ownerKey: OWNER });
    const channelId = await insertChannel(t, { alertsToday: 10 });
    expect(await t.mutation(internal.notify.dispatchAlerts, { changeId })).toEqual({
      created: 0,
      skipped: 1,
    });
    expect((await alertsOf(t, changeId))[0]).toMatchObject({
      status: "skipped",
      skipReason: "rate_limited",
    });
    expect((await t.run((ctx) => ctx.db.get(channelId)))!.alertsToday).toBe(10);

    const { t: t2, changeId: c2 } = await setup({ ownerKey: OWNER });
    const ch2 = await insertChannel(t2, { alertsToday: 10, quotaDay: "2020-01-01" });
    expect((await t2.mutation(internal.notify.dispatchAlerts, { changeId: c2 })).created).toBe(1);
    expect(await t2.run((ctx) => ctx.db.get(ch2))).toMatchObject({
      alertsToday: 1,
      quotaDay: new Date().toISOString().slice(0, 10),
    });
  });
  it("handles a missing change", async () => {
    const { t, changeId } = await setup();
    await t.run((ctx) => ctx.db.delete(changeId));
    expect(await t.mutation(internal.notify.dispatchAlerts, { changeId })).toEqual({
      created: 0,
      skipped: 0,
    });
  });
});

describe("notify.createAlertIfNeeded", () => {
  it("creates one row per change and channel", async () => {
    const { t, changeId } = await setup();
    const channelId = await insertChannel(t);
    const a = await t.mutation(internal.notify.createAlertIfNeeded, { changeId, channelId });
    const b = await t.mutation(internal.notify.createAlertIfNeeded, { changeId, channelId });
    expect(a.created).toBe(true);
    expect(b).toEqual({ alertId: a.alertId, created: false });
    expect(await sendCount(t)).toBe(1);
  });
});

async function pendingAlert(over: { channel?: object } = {}) {
  const s = await setup({ ownerKey: OWNER });
  const channelId = await insertChannel(s.t, over.channel ?? {});
  const { alertId } = await s.t.mutation(internal.notify.createAlertIfNeeded, {
    changeId: s.changeId,
    channelId,
  });
  return { ...s, channelId, alertId };
}

describe("notify.beginAlertAttempt", () => {
  it("claims the alert, counts the attempt and returns the context", async () => {
    const { t, alertId, channelId, changeId } = await pendingAlert();
    const r = await t.mutation(internal.notify.beginAlertAttempt, { alertId });
    expect(r.proceed).toBe(true);
    if (!r.proceed) return;
    expect(r.attempt).toBe(1);
    expect(r.channelId).toBe(channelId);
    expect(r.change._id).toBe(changeId);
    expect(r.channel).toEqual({
      type: "github",
      target: "acme/repo",
      composioUserId: "dw_" + OWNER,
      connectedAccountId: "ca_test",
    });
    expect(r.changeUrl).toBe(`https://app.example.com/c/${changeId}`);
    expect(r.diffPreview).toBe("-a\n+b");
    const row = (await t.run((ctx) => ctx.db.get(alertId)))!;
    expect(row).toMatchObject({ attempts: 1 });
    expect(row.claimedAt).toBeTypeOf("number");
  });
  it("returns in_flight for a second concurrent attempt, and proceeds once the claim is stale", async () => {
    const { t, alertId } = await pendingAlert();
    await t.mutation(internal.notify.beginAlertAttempt, { alertId });
    expect(await t.mutation(internal.notify.beginAlertAttempt, { alertId })).toEqual({
      proceed: false,
      reason: "in_flight",
    });
    await t.run((ctx) => ctx.db.patch(alertId, { claimedAt: Date.now() - 3 * MIN }));
    const r = await t.mutation(internal.notify.beginAlertAttempt, { alertId });
    expect(r.proceed && r.attempt).toBe(2);
  });
  it("does nothing for an alert that is already sent", async () => {
    const { t, alertId } = await pendingAlert();
    await t.mutation(internal.notify.markAlert, { alertId, status: "sent" });
    expect(await t.mutation(internal.notify.beginAlertAttempt, { alertId })).toEqual({
      proceed: false,
      reason: "not_pending",
    });
  });
  it("skips with channel_disabled when the channel was disabled after the alert was queued", async () => {
    const { t, alertId, channelId } = await pendingAlert();
    await t.run((ctx) => ctx.db.patch(channelId, { enabled: false }));
    expect(await t.mutation(internal.notify.beginAlertAttempt, { alertId })).toEqual({
      proceed: false,
      reason: "channel_disabled",
    });
    expect(await t.run((ctx) => ctx.db.get(alertId))).toMatchObject({
      status: "skipped",
      skipReason: "channel_disabled",
    });
  });
  it("fails the alert when its change was deleted", async () => {
    const { t, alertId, changeId } = await pendingAlert();
    await t.run((ctx) => ctx.db.delete(changeId));
    expect((await t.mutation(internal.notify.beginAlertAttempt, { alertId })).proceed).toBe(false);
    expect((await t.run((ctx) => ctx.db.get(alertId)))!.status).toBe("failed");
  });
  it("limits the diff to 40 lines and prefers the stored full diff", async () => {
    const { t, alertId, changeId } = await pendingAlert();
    const diffText = Array.from({ length: 100 }, (_, i) => `+l${i}`).join("\n");
    await t.run((ctx) => ctx.db.insert("changeDiffs", { changeId, diffText }));
    const ctxOut = await t.query(internal.notify.getAlertContext, { alertId });
    expect(ctxOut!.diffPreview.split("\n")).toHaveLength(40);
    expect(ctxOut!.attempt).toBe(0);
  });
});

describe("notify.markAlert", () => {
  it("marks sent with url and sentAt, clearing the claim and next attempt", async () => {
    const { t, alertId } = await pendingAlert();
    await t.mutation(internal.notify.beginAlertAttempt, { alertId });
    await t.mutation(internal.notify.markAlert, {
      alertId,
      status: "sent",
      externalUrl: "https://github.com/acme/repo/issues/1",
    });
    const row = (await t.run((ctx) => ctx.db.get(alertId)))!;
    expect(row).toMatchObject({
      status: "sent",
      externalUrl: "https://github.com/acme/repo/issues/1",
      attempts: 1,
    });
    expect(row.sentAt).toBeTypeOf("number");
    expect(row.claimedAt).toBeUndefined();
    expect(row.nextAttemptAt).toBeUndefined();
  });
  it("never regresses sent or skipped, and failed never goes back to pending", async () => {
    const { t, alertId } = await pendingAlert();
    await t.mutation(internal.notify.markAlert, { alertId, status: "sent" });
    await t.mutation(internal.notify.markAlert, { alertId, status: "pending", nextAttemptAt: 1 });
    await t.mutation(internal.notify.markAlert, { alertId, status: "failed", error: "late" });
    expect((await t.run((ctx) => ctx.db.get(alertId)))!.status).toBe("sent");

    const p2 = await pendingAlert();
    await p2.t.mutation(internal.notify.markAlert, {
      alertId: p2.alertId,
      status: "failed",
      error: "x",
    });
    await p2.t.mutation(internal.notify.markAlert, {
      alertId: p2.alertId,
      status: "pending",
      nextAttemptAt: 1,
    });
    expect((await p2.t.run((ctx) => ctx.db.get(p2.alertId)))!.status).toBe("failed");
  });
  it("stores a pending retry with nextAttemptAt, and redacts and truncates errors", async () => {
    const { t, alertId } = await pendingAlert();
    const next = Date.now() + MIN;
    await t.mutation(internal.notify.markAlert, {
      alertId,
      status: "pending",
      attempts: 1,
      nextAttemptAt: next,
      error: "failed: Bearer abc.def.ghi " + "xox" + "b-123-456-789-000 " + "e".repeat(500),
    });
    const row = (await t.run((ctx) => ctx.db.get(alertId)))!;
    expect(row).toMatchObject({ status: "pending", nextAttemptAt: next });
    expect(row.error).not.toMatch(/Bearer|xoxb/);
    expect(row.error!.length).toBeLessThanOrEqual(300);
  });
});

describe("notify.alertsForChange", () => {
  it("returns only the caller's alerts", async () => {
    const { t, changeId, alertId } = await pendingAlert();
    const otherCh = await insertChannel(t, { ownerKey: OTHER, target: "x/y" });
    await t.mutation(internal.notify.createAlertIfNeeded, { changeId, channelId: otherCh });
    const mine = await t.query(api.notify.alertsForChange, { ownerKey: OWNER, changeId });
    expect(mine.map((a) => a._id)).toEqual([alertId]);
    expect(mine[0]).toMatchObject({
      channelType: "github",
      target: "acme/repo",
      status: "pending",
    });
    expect(await t.query(api.notify.alertsForChange, { ownerKey: "bad", changeId })).toEqual([]);
  });
});

describe("notify.sweepStalled", () => {
  it("re-queues due pending alerts without a live claim, staggered", async () => {
    const { t, alertId } = await pendingAlert();
    await t.run((ctx) => ctx.db.patch(alertId, { nextAttemptAt: Date.now() - 5 * MIN }));
    expect(await t.mutation(internal.notify.sweepStalled, {})).toEqual({
      extractions: 0,
      alerts: 1,
      runs: 0,
    });
    expect(await sendCount(t)).toBe(2);
  });
  it("leaves fresh claims and not-yet-due alerts alone", async () => {
    const { t, alertId } = await pendingAlert();
    expect((await t.mutation(internal.notify.sweepStalled, {})).alerts).toBe(0);
    await t.run((ctx) =>
      ctx.db.patch(alertId, {
        nextAttemptAt: Date.now() - 5 * MIN,
        claimedAt: Date.now() - 30_000,
      }),
    );
    expect((await t.mutation(internal.notify.sweepStalled, {})).alerts).toBe(0);
  });
  it("re-queues a stale claim and clears very old claims", async () => {
    const { t, alertId } = await pendingAlert();
    await t.run((ctx) =>
      ctx.db.patch(alertId, {
        nextAttemptAt: Date.now() - 5 * MIN,
        claimedAt: Date.now() - 11 * MIN,
        attempts: 1,
      }),
    );
    expect((await t.mutation(internal.notify.sweepStalled, {})).alerts).toBe(1);
    expect((await t.run((ctx) => ctx.db.get(alertId)))!.claimedAt).toBeUndefined();
  });
  it("fails a pending alert stuck at the attempt limit", async () => {
    const { t, alertId } = await pendingAlert();
    await t.run((ctx) =>
      ctx.db.patch(alertId, { nextAttemptAt: Date.now() - 5 * MIN, attempts: 3 }),
    );
    expect((await t.mutation(internal.notify.sweepStalled, {})).alerts).toBe(0);
    expect((await t.run((ctx) => ctx.db.get(alertId)))!.status).toBe("failed");
  });
  it("also reports stale runs and extractions", async () => {
    const t = newT();
    const siteId = await insertSite(t);
    const pageId = await insertPage(t, siteId);
    await insertChange(t, siteId, pageId, { detectedAt: Date.now() - 40 * MIN });
    expect(await t.mutation(internal.notify.sweepStalled, {})).toEqual({
      extractions: 1,
      alerts: 0,
      runs: 0,
    });
  });
});

describe("alert dispatch wiring in changes", () => {
  it("schedules dispatchAlerts after migration links are saved", async () => {
    const { t, changeId } = await setup();
    await t.mutation(internal.changes.saveMigrationLinks, { changeId, links: [] });
    expect(await scheduledNames(t)).toContain("notify:dispatchAlerts");
  });
  it("schedules dispatchAlerts on final extraction failure but not on a retryable one", async () => {
    const { t, changeId } = await setup();
    await t.mutation(internal.changes.markExtractionFailed, {
      changeId,
      reason: "upstream",
      final: false,
    });
    expect(await scheduledNames(t)).not.toContain("notify:dispatchAlerts");
    await t.mutation(internal.changes.markExtractionFailed, {
      changeId,
      reason: "upstream",
      final: true,
    });
    expect(await scheduledNames(t)).toContain("notify:dispatchAlerts");
  });
  it("dispatches directly when no migration search follows an extraction", async () => {
    const { t, changeId } = await setup();
    await t.mutation(internal.changes.saveExtraction, {
      changeId,
      summary: "s",
      droppedItems: 0,
      items: [{ kind: "new_api", severity: "high", title: "New thing", evidenceQuote: "q" }],
    });
    const names = await scheduledNames(t);
    expect(names).toContain("notify:dispatchAlerts");
    expect(names).not.toContain("extractActions:findMigrationGuides");
  });
  it("leaves dispatch to the migration search when one is scheduled", async () => {
    const { t, changeId } = await setup();
    await t.mutation(internal.changes.saveExtraction, {
      changeId,
      summary: "s",
      droppedItems: 0,
      items: [
        {
          kind: "breaking",
          severity: "high",
          title: "Gone",
          affectedApi: "api.v1",
          evidenceQuote: "q",
        },
      ],
    });
    const names = await scheduledNames(t);
    expect(names).toContain("extractActions:findMigrationGuides");
    expect(names).not.toContain("notify:dispatchAlerts");
  });
});
