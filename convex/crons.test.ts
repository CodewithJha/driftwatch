import { describe, expect, it } from "vitest";
import crons from "./crons";

describe("crons", () => {
  it("registers the scan and sweep jobs", () => {
    const names = Object.keys(crons.crons);
    expect(names).toEqual(["scan watched sites", "sweep stalled work"]);
  });
});
