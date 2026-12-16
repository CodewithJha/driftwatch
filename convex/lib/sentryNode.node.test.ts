import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/node", async () => (await import("../test/sentryMock.helper")).sentryMock());

import { sentry } from "../test/sentryMock.helper";
import { initSentry, resetSentryForTests, withCronMonitor } from "./sentryNode";

beforeEach(() => {
  sentry.reset();
  resetSentryForTests();
  vi.stubEnv("SENTRY_DSN", "https://public@example.invalid/1");
});

describe("withCronMonitor", () => {
  it("reports through a monitor with the given schedule and returns the result", async () => {
    initSentry();
    const out = await withCronMonitor("driftwatch-rescan", { value: 12, unit: "hour" }, () =>
      Promise.resolve("done"),
    );
    expect(out).toBe("done");
    expect(sentry.withMonitor).toHaveBeenCalledWith(
      "driftwatch-rescan",
      expect.any(Function),
      expect.objectContaining({ schedule: { type: "interval", value: 12, unit: "hour" } }),
    );
  });

  it("just runs the job without a DSN", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    initSentry();
    await withCronMonitor("s", { value: 1, unit: "hour" }, () => Promise.resolve(1));
    expect(sentry.withMonitor).not.toHaveBeenCalled();
  });
});
