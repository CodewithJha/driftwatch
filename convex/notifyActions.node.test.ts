import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@composio/core", async () => (await import("./test/fakeComposio.helper")).packageMock());
vi.mock("@sentry/node", async () => (await import("./test/sentryMock.helper")).sentryMock());

import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { mapConnection } from "./notifyActions";
import { resetSentryForTests } from "./lib/sentryNode";
import { fakeComposio, named } from "./test/fakeComposio.helper";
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
import { sentry } from "./test/sentryMock.helper";

const NOW = new Date("2026-12-15T10:00:00Z");
const MIN = 60_000;
const ISSUE = "https://github.com/acme/repo/issues/7";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  fakeComposio.reset();
  sentry.reset();
  resetSentryForTests();
  vi.stubEnv("COMPOSIO_API_KEY", "test-key");
  vi.stubEnv("COMPOSIO_GITHUB_TOOL_VERSION", "20261208_00");
  vi.stubEnv("COMPOSIO_SLACK_TOOL_VERSION", "20261211_01");
  vi.stubEnv("COMPOSIO_GITHUB_AUTH_CONFIG_ID", "ac_github");
  vi.stubEnv("COMPOSIO_SLACK_AUTH_CONFIG_ID", "ac_slack");
  vi.stubEnv("APP_URL", "https://app.example.com");
  vi.stubEnv("SENTRY_DSN", "");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function pendingAlert(channel: Parameters<typeof insertChannel>[1] = {}) {
  const t = newT();
  await insertOwner(t);
  await insertOwner(t, OTHER);
  const siteId = await insertSite(t, { ownerKey: OWNER });
  const pageId = await insertPage(t, siteId);
  const changeId = await insertChange(t, siteId, pageId, {
    severity: "high",
    title: "Removed v1 endpoint",
    summary: "v1 is gone",
    items: [
      { kind: "breaking", severity: "high", title: "Removed v1 endpoint", evidenceQuote: "gone" },
    ],
    diffPreview: "-a\n+b",
  });
  const channelId = await insertChannel(t, channel);
  const { alertId } = await t.mutation(internal.notify.createAlertIfNeeded, {
    changeId,
    channelId,
  });
  return { t, alertId, channelId, changeId };
}

const alertRow = (t: T, id: Id<"alerts">) => t.run((ctx) => ctx.db.get(id));
const send = (t: T, alertId: Id<"alerts">) =>
  t.action(internal.notifyActions.sendAlert, { alertId });
const ok = (data: unknown = {}) => ({ data, error: null, successful: true });
const failed = (error: string) => ({ data: {}, error, successful: false });

describe("sendAlert: GitHub", () => {
  it("creates an issue through Composio with pinned versions and a 15 s signal, then marks sent", async () => {
    const { t, alertId, changeId } = await pendingAlert();
    fakeComposio.execute.mockResolvedValue(ok({ html_url: ISSUE }));
    await send(t, alertId);

    expect(fakeComposio.ctor).toHaveBeenCalledWith({
      apiKey: "test-key",
      allowTracking: false,
      toolkitVersions: { github: "20261208_00", slack: "20261211_01" },
    });
    expect(fakeComposio.execute).toHaveBeenCalledTimes(1);
    const [slug, body, options] = fakeComposio.execute.mock.calls[0] as [
      string,
      {
        userId: string;
        connectedAccountId: string;
        version: string;
        arguments: Record<string, unknown>;
      },
      { signal: AbortSignal },
    ];
    expect(slug).toBe("GITHUB_CREATE_AN_ISSUE");
    expect(body).toMatchObject({
      userId: "dw_" + OWNER,
      connectedAccountId: "ca_test",
      version: "20261208_00",
    });
    expect(body.arguments).toMatchObject({
      owner: "acme",
      repo: "repo",
      title: "[Driftwatch] Example Docs: Removed v1 endpoint",
      labels: ["driftwatch", "breaking-change"],
    });
    expect(body.arguments["body"]).toContain(`<!-- driftwatch:${changeId} -->`);
    expect(options.signal).toBeInstanceOf(AbortSignal);

    expect(await alertRow(t, alertId)).toMatchObject({
      status: "sent",
      attempts: 1,
      externalUrl: ISSUE,
      sentAt: NOW.getTime(),
    });
  });

  it("on a retry reuses an issue an earlier attempt already created instead of filing a second", async () => {
    const { t, alertId, changeId } = await pendingAlert();
    fakeComposio.execute.mockResolvedValueOnce(failed("HTTP 503 service unavailable"));
    await send(t, alertId);
    fakeComposio.execute.mockReset();
    fakeComposio.execute.mockResolvedValueOnce(
      ok({ details: [{ body: `x\n<!-- driftwatch:${changeId} -->`, html_url: ISSUE }] }),
    );
    await t.run(async (ctx) => {
      await ctx.db.patch(alertId, { claimedAt: undefined });
    });
    await send(t, alertId);
    const slugs = fakeComposio.execute.mock.calls.map((c) => c[0] as string);
    expect(slugs).toEqual(["GITHUB_LIST_REPOSITORY_ISSUES"]);
    expect(await alertRow(t, alertId)).toMatchObject({ status: "sent", externalUrl: ISSUE });
  });

  it("on a retry files the issue when none carries the marker", async () => {
    const { t, alertId } = await pendingAlert();
    fakeComposio.execute.mockResolvedValueOnce(failed("HTTP 503 service unavailable"));
    await send(t, alertId);
    fakeComposio.execute.mockReset();
    fakeComposio.execute
      .mockResolvedValueOnce(
        ok({ details: [{ body: "other", html_url: "https://github.com/a/b/issues/1" }] }),
      )
      .mockResolvedValueOnce(ok({ html_url: ISSUE }));
    await send(t, alertId);
    const slugs = fakeComposio.execute.mock.calls.map((c) => c[0] as string);
    expect(slugs).toEqual(["GITHUB_LIST_REPOSITORY_ISSUES", "GITHUB_CREATE_AN_ISSUE"]);
    expect(await alertRow(t, alertId)).toMatchObject({ status: "sent", externalUrl: ISSUE });
  });

  it("still marks sent when the issue url is not in the response", async () => {
    const { t, alertId } = await pendingAlert();
    fakeComposio.execute.mockResolvedValue(ok({ number: 3 }));
    await send(t, alertId);
    const row = (await alertRow(t, alertId))!;
    expect(row.status).toBe("sent");
    expect(row.externalUrl).toBeUndefined();
  });

  it("retries once without labels inside the same attempt when labels are rejected", async () => {
    const { t, alertId } = await pendingAlert();
    fakeComposio.execute
      .mockResolvedValueOnce(failed("Validation Failed: label does not exist"))
      .mockResolvedValueOnce(ok({ html_url: ISSUE }));
    await send(t, alertId);
    expect(fakeComposio.execute).toHaveBeenCalledTimes(2);
    const second = fakeComposio.execute.mock.calls[1] as [
      string,
      { arguments: Record<string, unknown> },
    ];
    expect(second[1].arguments).not.toHaveProperty("labels");
    expect(await alertRow(t, alertId)).toMatchObject({ status: "sent", attempts: 1 });
  });
});

describe("sendAlert: Slack", () => {
  it("sends markdown_text to the channel without the # prefix and marks sent without a url", async () => {
    const { t, alertId } = await pendingAlert({ type: "slack", target: "#team-alerts" });
    fakeComposio.execute.mockResolvedValue(ok({ ts: "1.2", channel: "C1" }));
    await send(t, alertId);
    const [slug, body] = fakeComposio.execute.mock.calls[0] as [
      string,
      { version: string; arguments: Record<string, unknown> },
    ];
    expect(slug).toBe("SLACK_SEND_MESSAGE");
    expect(body.version).toBe("20261211_01");
    expect(body.arguments).toMatchObject({ channel: "team-alerts", unfurl_links: false });
    expect(body.arguments).not.toHaveProperty("text");
    const text = body.arguments["markdown_text"] as string;
    expect(text).toContain("Removed v1 endpoint");
    expect(text.length).toBeLessThanOrEqual(2000);
    const row = (await alertRow(t, alertId))!;
    expect(row.status).toBe("sent");
    expect(row.externalUrl).toBeUndefined();
  });

  it("resolves the channel name to its id and stores a permalink", async () => {
    vi.stubEnv("SLACK_CHANNEL_IDS", "driftwatch-alerts=C0CSU2XHY4F");
    vi.stubEnv("SLACK_WORKSPACE_URL", "https://team.slack.com/");
    const { t, alertId } = await pendingAlert({ type: "slack", target: "#driftwatch-alerts" });
    fakeComposio.execute.mockResolvedValue(ok({ ts: "1797446620.333379", channel: "C0CSU2XHY4F" }));
    await send(t, alertId);
    const [, body] = fakeComposio.execute.mock.calls[0] as [
      string,
      { arguments: Record<string, unknown> },
    ];
    expect(body.arguments["channel"]).toBe("C0CSU2XHY4F");
    expect(await alertRow(t, alertId)).toMatchObject({
      status: "sent",
      externalUrl: "https://team.slack.com/archives/C0CSU2XHY4F/p1797446620333379",
    });
  });

  it("fails terminally with an invite hint when the user is not in the channel", async () => {
    const { t, alertId, channelId } = await pendingAlert({ type: "slack", target: "C0ABC12345" });
    fakeComposio.execute.mockResolvedValue(failed("not_in_channel"));
    await send(t, alertId);
    expect(await alertRow(t, alertId)).toMatchObject({
      status: "failed",
      error: "Invite the connected user to the channel",
    });
    expect(fakeComposio.execute).toHaveBeenCalledTimes(1);
    expect(await t.run((ctx) => ctx.db.get(channelId))).toMatchObject({
      connection: "active",
      lastError: "Invite the connected user to the channel",
    });
  });
});

describe("sendAlert: retries and failures", () => {
  it("retries a transient failure after 1 minute, then 5 minutes, then fails on attempt 3", async () => {
    const { t, alertId } = await pendingAlert();
    fakeComposio.execute.mockResolvedValue(failed("HTTP 503 service unavailable"));

    await send(t, alertId);
    let row = (await alertRow(t, alertId))!;
    expect(row).toMatchObject({
      status: "pending",
      attempts: 1,
      nextAttemptAt: NOW.getTime() + MIN,
    });
    expect(row.claimedAt).toBeUndefined();
    expect(await scheduledNames(t)).toContain("notifyActions:sendAlert");

    await send(t, alertId);
    row = (await alertRow(t, alertId))!;
    expect(row).toMatchObject({
      status: "pending",
      attempts: 2,
      nextAttemptAt: NOW.getTime() + 5 * MIN,
    });

    await send(t, alertId);
    row = (await alertRow(t, alertId))!;
    expect(row).toMatchObject({ status: "failed", attempts: 3 });
    expect(fakeComposio.execute).toHaveBeenCalledTimes(5); // 3 creates plus a duplicate lookup before attempts 2 and 3

    await send(t, alertId);
    expect(fakeComposio.execute).toHaveBeenCalledTimes(5); // 3 creates plus a duplicate lookup before attempts 2 and 3
  });

  it("treats a timeout as transient", async () => {
    const { t, alertId } = await pendingAlert();
    fakeComposio.execute.mockRejectedValue(named("ComposioRequestCancelledError"));
    await send(t, alertId);
    expect(await alertRow(t, alertId)).toMatchObject({
      status: "pending",
      attempts: 1,
      error: "timeout",
    });
  });

  it("fails an auth error at once and flips the channel to error", async () => {
    const { t, alertId, channelId } = await pendingAlert();
    fakeComposio.execute.mockResolvedValue(failed("Bad credentials for ghp_abcdefghij123456"));
    await send(t, alertId);
    const row = (await alertRow(t, alertId))!;
    expect(row.status).toBe("failed");
    expect(row.error).not.toContain("ghp_");
    const channel = (await t.run((ctx) => ctx.db.get(channelId)))!;
    expect(channel.connection).toBe("error");
    expect(channel.lastError).not.toContain("ghp_");
    expect(fakeComposio.execute).toHaveBeenCalledTimes(1);
  });

  it("fails a missing repository without touching the connection", async () => {
    const { t, alertId, channelId } = await pendingAlert();
    fakeComposio.execute.mockResolvedValue(failed("Not Found"));
    await send(t, alertId);
    expect((await alertRow(t, alertId))!.status).toBe("failed");
    expect((await t.run((ctx) => ctx.db.get(channelId)))!.connection).toBe("active");
  });

  it("treats a missing tool version as a config bug: failed, no retry, one Sentry event", async () => {
    vi.stubEnv("SENTRY_DSN", "https://public@example.invalid/1");
    const { t, alertId } = await pendingAlert();
    const err = named("ComposioToolVersionRequiredError");
    fakeComposio.execute.mockRejectedValue(err);
    await send(t, alertId);
    expect((await alertRow(t, alertId))!.status).toBe("failed");
    expect(fakeComposio.execute).toHaveBeenCalledTimes(1);
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
    expect(sentry.captureException).toHaveBeenCalledWith(err);
  });

  it("does not report expected delivery failures to Sentry", async () => {
    vi.stubEnv("SENTRY_DSN", "https://public@example.invalid/1");
    const { t, alertId } = await pendingAlert();
    fakeComposio.execute.mockResolvedValue(failed("rate limit exceeded"));
    await send(t, alertId);
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("keeps the alert pending for retry when the Composio API key is missing", async () => {
    const { t, alertId } = await pendingAlert();
    vi.stubEnv("COMPOSIO_API_KEY", "");
    await send(t, alertId);
    expect(fakeComposio.execute).not.toHaveBeenCalled();
    expect(await alertRow(t, alertId)).toMatchObject({ status: "pending", attempts: 1 });
  });
});

describe("sendAlert: idempotency and guards", () => {
  it("sends nothing for an alert that is already sent", async () => {
    const { t, alertId } = await pendingAlert();
    fakeComposio.execute.mockResolvedValue(ok({ html_url: ISSUE }));
    await send(t, alertId);
    await send(t, alertId);
    expect(fakeComposio.execute).toHaveBeenCalledTimes(1);
  });

  it("does not run a second attempt while the first holds a fresh claim", async () => {
    const { t, alertId } = await pendingAlert();
    await t.mutation(internal.notify.beginAlertAttempt, { alertId });
    await send(t, alertId);
    expect(fakeComposio.execute).not.toHaveBeenCalled();
  });

  it("takes over a stale claim left by a crashed attempt", async () => {
    const { t, alertId } = await pendingAlert();
    await t.mutation(internal.notify.beginAlertAttempt, { alertId });
    vi.setSystemTime(new Date(NOW.getTime() + 3 * MIN));
    fakeComposio.execute.mockResolvedValue(ok({ html_url: ISSUE }));
    await send(t, alertId);
    expect(await alertRow(t, alertId)).toMatchObject({ status: "sent", attempts: 2 });
  });

  it("skips with channel_disabled when the channel was disabled after queueing", async () => {
    const { t, alertId, channelId } = await pendingAlert();
    await t.run((ctx) => ctx.db.patch(channelId, { enabled: false }));
    await send(t, alertId);
    expect(fakeComposio.execute).not.toHaveBeenCalled();
    expect(await alertRow(t, alertId)).toMatchObject({
      status: "skipped",
      skipReason: "channel_disabled",
    });
  });
});

describe("startConnect", () => {
  it("requests a link with the stable user id, auth config and callback, and marks the channel pending", async () => {
    const { t, channelId } = await pendingAlert({ connection: "none", enabled: false });
    fakeComposio.link.mockResolvedValue({
      id: "ca_new",
      redirectUrl: "https://connect.example/abc",
    });
    const r = await t.action(api.notifyActions.startConnect, { ownerKey: OWNER, channelId });
    expect(r).toEqual({ redirectUrl: "https://connect.example/abc" });
    const [userId, authConfig, opts, reqOpts] = fakeComposio.link.mock.calls[0] as [
      string,
      string,
      { callbackUrl: string },
      { signal: AbortSignal },
    ];
    expect(userId).toBe("dw_" + OWNER);
    expect(authConfig).toBe("ac_github");
    expect(opts.callbackUrl).toBe(`https://app.example.com/settings?channel=${channelId}`);
    expect(reqOpts.signal).toBeInstanceOf(AbortSignal);
    expect((await t.run((ctx) => ctx.db.get(channelId)))!.connection).toBe("pending");
  });

  it("adopts an already active account instead of requesting a second link", async () => {
    const { t, channelId } = await pendingAlert({ connection: "none", enabled: false });
    fakeComposio.list.mockResolvedValue({
      items: [{ id: "ca_existing", status: "ACTIVE" }],
    });
    const r = await t.action(api.notifyActions.startConnect, { ownerKey: OWNER, channelId });
    expect(r).toEqual({ redirectUrl: null });
    expect(fakeComposio.link).not.toHaveBeenCalled();
    expect(await t.run((ctx) => ctx.db.get(channelId))).toMatchObject({
      connection: "active",
      connectedAccountId: "ca_existing",
    });
  });

  it("uses the Slack auth config for Slack channels", async () => {
    const { t, channelId } = await pendingAlert({
      type: "slack",
      target: "C0ABC12345",
      connection: "none",
    });
    fakeComposio.link.mockResolvedValue({ id: "ca_new", redirectUrl: "https://connect.example/s" });
    await t.action(api.notifyActions.startConnect, { ownerKey: OWNER, channelId });
    expect(fakeComposio.link.mock.calls[0]![1]).toBe("ac_slack");
  });

  it("rejects a second request within 30 seconds of a pending one, but allows it later", async () => {
    const { t, channelId } = await pendingAlert({ connection: "none" });
    fakeComposio.link.mockResolvedValue({
      id: "ca_new",
      redirectUrl: "https://connect.example/abc",
    });
    await t.action(api.notifyActions.startConnect, { ownerKey: OWNER, channelId });
    expect(
      await errorCode(t.action(api.notifyActions.startConnect, { ownerKey: OWNER, channelId })),
    ).toBe("STATE_CONFLICT");
    vi.setSystemTime(new Date(NOW.getTime() + 31_000));
    await t.action(api.notifyActions.startConnect, { ownerKey: OWNER, channelId });
    expect(fakeComposio.link).toHaveBeenCalledTimes(2);
  });

  it("maps any Composio failure to UPSTREAM_FAILED without leaking details, and reports the cause", async () => {
    vi.stubEnv("SENTRY_DSN", "https://public@example.invalid/1");
    const { t, channelId } = await pendingAlert({ connection: "none" });
    const cause = new Error("secret detail from composio");
    fakeComposio.link.mockRejectedValue(cause);
    let thrown: unknown;
    try {
      await t.action(api.notifyActions.startConnect, { ownerKey: OWNER, channelId });
    } catch (e) {
      thrown = e;
    }
    expect((thrown as { data: { code: string; message: string } }).data.code).toBe(
      "UPSTREAM_FAILED",
    );
    expect(JSON.stringify((thrown as { data: unknown }).data)).not.toContain("secret detail");
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
    expect((await t.run((ctx) => ctx.db.get(channelId)))!.connection).toBe("none");
  });

  it("fails with UPSTREAM_FAILED when the auth config id is not configured", async () => {
    vi.stubEnv("COMPOSIO_GITHUB_AUTH_CONFIG_ID", "");
    const { t, channelId } = await pendingAlert({ connection: "none" });
    expect(
      await errorCode(t.action(api.notifyActions.startConnect, { ownerKey: OWNER, channelId })),
    ).toBe("UPSTREAM_FAILED");
    expect(fakeComposio.link).not.toHaveBeenCalled();
  });

  it("is owner scoped", async () => {
    const { t, channelId } = await pendingAlert({ connection: "none" });
    expect(
      await errorCode(t.action(api.notifyActions.startConnect, { ownerKey: OTHER, channelId })),
    ).toBe("FORBIDDEN");
    expect(fakeComposio.link).not.toHaveBeenCalled();
  });
});

describe("refreshConnection", () => {
  const refresh = (t: T, channelId: Id<"alertChannels">) =>
    t.action(api.notifyActions.refreshConnection, { ownerKey: OWNER, channelId });

  it("adopts an ACTIVE account and stores its id", async () => {
    const { t, channelId } = await pendingAlert({
      connection: "pending",
      connectedAccountId: undefined,
    });
    fakeComposio.list.mockResolvedValue({ items: [{ id: "ca_live", status: "ACTIVE" }] });
    expect(await refresh(t, channelId)).toEqual({ connection: "active" });
    expect(await t.run((ctx) => ctx.db.get(channelId))).toMatchObject({
      connection: "active",
      connectedAccountId: "ca_live",
    });
    expect(fakeComposio.list.mock.calls[0]![0]).toMatchObject({
      userIds: ["dw_" + OWNER],
      authConfigIds: ["ac_github"],
    });
  });

  it("keeps pending while the account is only INITIATED", async () => {
    const { t, channelId } = await pendingAlert({ connection: "pending" });
    fakeComposio.list.mockResolvedValue({ items: [{ id: "ca_1", status: "INITIATED" }] });
    expect(await refresh(t, channelId)).toEqual({ connection: "pending" });
  });

  it("keeps pending while a new link is still INITIALIZING", async () => {
    const { t, channelId } = await pendingAlert({ connection: "pending" });
    fakeComposio.list.mockResolvedValue({ items: [{ id: "ca_1", status: "INITIALIZING" }] });
    expect(await refresh(t, channelId)).toEqual({ connection: "pending" });
  });

  it("maps EXPIRED to error with the status reason", async () => {
    const { t, channelId } = await pendingAlert({ connection: "active" });
    fakeComposio.list.mockResolvedValue({
      items: [{ id: "ca_1", status: "EXPIRED", statusReason: "token expired" }],
    });
    expect(await refresh(t, channelId)).toEqual({ connection: "error" });
    expect((await t.run((ctx) => ctx.db.get(channelId)))!.lastError).toBe("token expired");
  });

  it("leaves the state alone when Composio knows no account", async () => {
    const { t, channelId } = await pendingAlert({ connection: "none" });
    fakeComposio.list.mockResolvedValue({ items: [] });
    expect(await refresh(t, channelId)).toEqual({ connection: "none" });
  });

  it("maps a Composio failure to UPSTREAM_FAILED", async () => {
    const { t, channelId } = await pendingAlert({ connection: "pending" });
    fakeComposio.list.mockRejectedValue(new Error("boom"));
    expect(await errorCode(refresh(t, channelId))).toBe("UPSTREAM_FAILED");
  });
});

describe("mapConnection", () => {
  it.each([
    ["FAILED", "Connection failed"],
    ["INACTIVE", "connection disabled"],
    ["REVOKED", "Connection revoked"],
  ] as const)("maps %s to error", (status, lastError) => {
    expect(mapConnection([{ id: "x", status }], "active")).toEqual({
      connection: "error",
      lastError,
    });
  });
  it("prefers an ACTIVE account over newer failed ones", () => {
    expect(
      mapConnection(
        [
          { id: "n", status: "FAILED" },
          { id: "a", status: "ACTIVE" },
        ],
        "none",
      ),
    ).toEqual({ connection: "active", connectedAccountId: "a" });
  });
});
