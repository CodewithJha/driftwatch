import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/node", async () => (await import("../test/sentryMock.helper")).sentryMock());

import { sentry } from "../test/sentryMock.helper";
import { fail } from "./errors";
import { captureWarning, resetSentryForTests } from "./sentryNode";
import { isExpectedError, withSentry } from "./withSentry";

beforeEach(() => {
  sentry.reset();
  resetSentryForTests();
  vi.stubEnv("SENTRY_DSN", "https://public@example.invalid/1");
  vi.stubEnv("SENTRY_ENVIRONMENT", "test");
});

const run = <A>(handler: (ctx: object, args: A) => Promise<unknown>, args: A) =>
  withSentry("test.op", handler)({}, args);

describe("withSentry", () => {
  it("returns the handler result and reports nothing on success", async () => {
    await expect(run(() => Promise.resolve(42), {})).resolves.toBe(42);
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("initializes once per isolate, with sampled tracing and no user data", async () => {
    await run(() => Promise.resolve(null), {});
    await run(() => Promise.resolve(null), {});
    expect(sentry.init).toHaveBeenCalledTimes(1);
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: "https://public@example.invalid/1",
        environment: "test",
        tracesSampleRate: 0.1,
        dataCollection: expect.objectContaining({ userInfo: false, cookies: false }) as unknown,
      }),
    );
  });

  it("does nothing at all without SENTRY_DSN", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    const boom = new Error("boom");
    await expect(run(() => Promise.reject(boom), {})).rejects.toBe(boom);
    expect(sentry.init).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
    expect(sentry.flush).not.toHaveBeenCalled();
  });

  it("captures an unexpected error once with tags, flushes for 2 seconds and rethrows", async () => {
    const boom = new Error("boom");
    await expect(
      run(() => Promise.reject(boom), { siteId: "s1", runId: "r1", other: 1 }),
    ).rejects.toBe(boom);
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
    expect(sentry.captureException).toHaveBeenCalledWith(boom);
    expect(sentry.scope.setTags).toHaveBeenCalledWith({ op: "test.op", siteId: "s1", runId: "r1" });
    expect(sentry.flush).toHaveBeenCalledWith(2000);
  });

  it.each([
    "BUDGET_EXCEEDED",
    "RATE_LIMITED",
    "INVALID_URL",
    "STATE_CONFLICT",
    "NOT_FOUND",
  ] as const)("records %s as a breadcrumb, not an event", async (code) => {
    const err = fail(code, "expected");
    await expect(run(() => Promise.reject(err), {})).rejects.toBe(err);
    expect(sentry.captureException).not.toHaveBeenCalled();
    expect(sentry.addBreadcrumb).toHaveBeenCalledTimes(1);
    expect(isExpectedError(err)).toBe(true);
  });

  it("reports UPSTREAM_FAILED, using the underlying cause when present", async () => {
    const cause = new Error("composio 500");
    const err = Object.assign(fail("UPSTREAM_FAILED", "generic"), { cause });
    await expect(run(() => Promise.reject(err), {})).rejects.toBe(err);
    expect(sentry.captureException).toHaveBeenCalledWith(cause);
    expect(sentry.scope.setExtras).toHaveBeenCalledWith({ code: "UPSTREAM_FAILED" });
    const bare = fail("UPSTREAM_FAILED", "generic");
    await expect(run(() => Promise.reject(bare), {})).rejects.toBe(bare);
    expect(sentry.captureException).toHaveBeenLastCalledWith(bare);
  });

  it("treats a ConvexError without a code as unexpected", () => {
    expect(isExpectedError(new ConvexError("plain"))).toBe(false);
    expect(isExpectedError(new Error("x"))).toBe(false);
  });

  it("never lets Sentry failures replace the original error", async () => {
    sentry.captureException.mockImplementation(() => {
      throw new Error("sentry down");
    });
    sentry.flush.mockRejectedValue(new Error("flush failed"));
    const boom = new Error("boom");
    await expect(run(() => Promise.reject(boom), {})).rejects.toBe(boom);
  });

  it("survives a failing init and still runs the handler", async () => {
    sentry.init.mockImplementation(() => {
      throw new Error("bad dsn");
    });
    await expect(run(() => Promise.resolve("ok"), {})).resolves.toBe("ok");
    const boom = new Error("boom");
    await expect(run(() => Promise.reject(boom), {})).rejects.toBe(boom);
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("sends warnings only after init", async () => {
    captureWarning("budget exhausted", { siteId: "s1" });
    expect(sentry.captureMessage).not.toHaveBeenCalled();
    await run(() => Promise.resolve(null), {});
    captureWarning("budget exhausted", { siteId: "s1" });
    expect(sentry.captureMessage).toHaveBeenCalledWith("budget exhausted", {
      level: "warning",
      tags: { siteId: "s1" },
    });
  });
});
