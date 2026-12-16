import { describe, expect, it } from "vitest";
import crons from "./crons";

describe("crons", () => {
  it("runs the rescan through the monitored action on the monitor's schedule", async () => {
    const { RESCAN_SCHEDULE } = await import("./scanActions");
    const job = crons.crons["scan watched sites"]!;
    expect(RESCAN_SCHEDULE.unit).toBe("hour");
    expect(job.schedule).toEqual({ type: "interval", hours: RESCAN_SCHEDULE.value });
  });

  it("runs the sweep through the monitored action on the monitor's schedule", async () => {
    const { SWEEP_SCHEDULE } = await import("./scanActions");
    const job = crons.crons["sweep stalled work"]!;
    expect(SWEEP_SCHEDULE.unit).toBe("minute");
    expect(job.schedule).toEqual({ type: "interval", minutes: SWEEP_SCHEDULE.value });
  });

  it("registers the scan and sweep jobs", () => {
    const names = Object.keys(crons.crons);
    expect(names).toEqual(["scan watched sites", "sweep stalled work"]);
  });
});
