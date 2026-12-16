import { describe, expect, it, vi } from "vitest";

const { startSpan } = vi.hoisted(() => ({
  startSpan: vi.fn((_opts: unknown, cb: () => unknown) => cb()),
}));
vi.mock("@sentry/core", () => ({ startSpan }));

import { withSpan } from "./spans";

describe("withSpan", () => {
  it("wraps the call in a named span and passes results and errors through", async () => {
    await expect(withSpan("firecrawl.map", "http.client", () => Promise.resolve(1))).resolves.toBe(
      1,
    );
    expect(startSpan).toHaveBeenCalledWith(
      { name: "firecrawl.map", op: "http.client" },
      expect.any(Function),
    );
    const boom = new Error("boom");
    await expect(withSpan("composio.x", "http.client", () => Promise.reject(boom))).rejects.toBe(
      boom,
    );
  });
});
