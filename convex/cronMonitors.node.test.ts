import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/node", async () => (await import("./test/sentryMock.helper")).sentryMock());

import { internal } from "./_generated/api";
import { resetSentryForTests } from "./lib/sentryNode";
import { sentry } from "./test/sentryMock.helper";
import { insertOwner, newT } from "./test/fixtures.helper";

beforeEach(() => {
  sentry.reset();
  resetSentryForTests();
  vi.stubEnv("SENTRY_DSN", "https://public@example.invalid/1");
});

describe("cron actions", () => {
  it("wraps the rescan in the driftwatch-rescan monitor", async () => {
    const t = newT();
    await insertOwner(t);
    expect(await t.action(internal.scanActions.rescanCron, {})).toEqual({
      enqueued: 0,
      skipped: 0,
    });
    expect(sentry.withMonitor).toHaveBeenCalledWith(
      "driftwatch-rescan",
      expect.any(Function),
      expect.objectContaining({ schedule: { type: "interval", value: 12, unit: "hour" } }),
    );
  });

  it("wraps the sweep in the driftwatch-sweep monitor", async () => {
    const t = newT();
    expect(await t.action(internal.scanActions.sweepCron, {})).toEqual({
      extractions: 0,
      alerts: 0,
      runs: 0,
    });
    expect(sentry.withMonitor).toHaveBeenCalledWith(
      "driftwatch-sweep",
      expect.any(Function),
      expect.objectContaining({ schedule: { type: "interval", value: 15, unit: "minute" } }),
    );
  });
});
