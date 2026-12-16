import { render, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
  browserTracingIntegration: vi.fn(() => ({ name: "tracing" })),
  replayIntegration: vi.fn((opts: unknown) => ({ name: "replay", opts })),
}));

vi.mock("@sentry/react", () => mocks);

import AppError from "./AppError";
import {
  beforeSend,
  captureConvexError,
  initSentry,
  isExpectedError,
  scrubBreadcrumb,
  stripQuery,
} from "./sentry";

const DSN = "https://public@example.invalid/1";

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockClear());
});

describe("initSentry", () => {
  it("is disabled without a DSN", () => {
    vi.stubEnv("VITE_SENTRY_DSN", "");
    expect(initSentry(undefined)).toBe(false);
    expect(initSentry("")).toBe(false);
    expect(mocks.init).not.toHaveBeenCalled();
  });

  it("initializes with masked replay, error-only replays and no user data when a DSN is set", () => {
    expect(initSentry(DSN, "abc123")).toBe(true);
    expect(mocks.init).toHaveBeenCalledTimes(1);
    const opts = mocks.init.mock.calls[0]![0] as Record<string, unknown>;
    expect(opts).toMatchObject({
      dsn: DSN,
      release: "abc123",
      tracesSampleRate: 0.2,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 1,
      dataCollection: { userInfo: false, cookies: false, urlQueryParams: false },
      beforeSend,
      beforeBreadcrumb: scrubBreadcrumb,
    });
    expect(mocks.replayIntegration).toHaveBeenCalledWith({
      maskAllText: true,
      blockAllMedia: true,
    });
    expect(mocks.browserTracingIntegration).toHaveBeenCalled();
  });

  it("omits release when none is configured", () => {
    initSentry(DSN, "");
    expect(mocks.init.mock.calls[0]![0]).not.toHaveProperty("release");
  });
});

describe("expected errors", () => {
  const convexErr = (code: string) => new ConvexError({ code, message: "m" });
  const event = { type: undefined } as never;

  it("drops business errors but keeps UPSTREAM_FAILED and unknown errors", () => {
    expect(beforeSend(event, { originalException: convexErr("INVALID_ARGUMENT") })).toBeNull();
    expect(beforeSend(event, { originalException: convexErr("STATE_CONFLICT") })).toBeNull();
    expect(beforeSend(event, { originalException: convexErr("UPSTREAM_FAILED") })).toBe(event);
    expect(beforeSend(event, { originalException: new Error("x") })).toBe(event);
    expect(beforeSend(event, { originalException: new ConvexError("plain") })).toBe(event);
    expect(beforeSend(event, {})).toBe(event);
  });

  it("only reports unexpected Convex failures, tagged with the function name", () => {
    captureConvexError("notify:saveChannel", convexErr("INVALID_ARGUMENT"));
    expect(mocks.captureException).not.toHaveBeenCalled();
    const bad = new Error("Server Error");
    captureConvexError("notify:saveChannel", bad);
    expect(mocks.captureException).toHaveBeenCalledWith(bad, {
      tags: { convexFn: "notify:saveChannel" },
    });
    expect(isExpectedError(bad)).toBe(false);
  });
});

describe("breadcrumb scrubbing", () => {
  it("strips query strings and fragments from navigation and request urls", () => {
    expect(stripQuery("/settings?channel=abc&k=11111111-1111-4111-8111-111111111111")).toBe(
      "/settings",
    );
    expect(stripQuery("/a#frag")).toBe("/a");
    expect(stripQuery("/plain")).toBe("/plain");
    const crumb = scrubBreadcrumb({
      category: "navigation",
      data: {
        from: "/a?owner=secret",
        to: "/b?owner=secret",
        url: "https://x.dev/c?k=secret",
        status: 200,
      },
    });
    expect(crumb.data).toEqual({ from: "/a", to: "/b", url: "https://x.dev/c", status: 200 });
    expect(scrubBreadcrumb({ message: "hi" })).toEqual({ message: "hi" });
  });
});

describe("AppError", () => {
  it("shows a retry button and no error details", () => {
    render(<AppError />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
