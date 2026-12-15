import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DrumTrace, { prefersStillTrace } from "./DrumTrace";

function mockMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduce && q.includes("reduce"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe("DrumTrace", () => {
  it("animates the draw on capable devices", () => {
    mockMotion(false);
    vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
    render(<DrumTrace />);
    expect(screen.getByTestId("drum-trace")).toHaveClass("drum--draw");
  });

  it("renders fully drawn under reduced motion", () => {
    mockMotion(true);
    render(<DrumTrace />);
    expect(screen.getByTestId("drum-trace")).not.toHaveClass("drum--draw");
  });

  it("falls back to still on data saver and low core counts", () => {
    mockMotion(false);
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, connection: { saveData: true } });
    expect(prefersStillTrace()).toBe(true);
    vi.stubGlobal("navigator", { hardwareConcurrency: 2 });
    expect(prefersStillTrace()).toBe(true);
  });
});
