import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { readError, retryAfterSeconds } from "./errors";

describe("readError", () => {
  it("decodes a ConvexError with the shared shape", () => {
    const err = new ConvexError({
      code: "COOLDOWN",
      message: "A scan ran a moment ago",
      retryAfterMs: 5000,
    });
    expect(readError(err)).toEqual({
      code: "COOLDOWN",
      message: "A scan ran a moment ago",
      retryAfterMs: 5000,
    });
  });

  it("falls back for plain errors", () => {
    expect(readError(new Error("boom"))).toEqual({ code: "UNKNOWN", message: "boom" });
  });

  it("falls back for non-error values", () => {
    expect(readError("nope").code).toBe("UNKNOWN");
    expect(readError(new ConvexError("plain string data")).code).toBe("UNKNOWN");
  });
});

describe("retryAfterSeconds", () => {
  it("rounds up milliseconds to seconds", () => {
    expect(retryAfterSeconds(1500)).toBe(2);
    expect(retryAfterSeconds(undefined)).toBeNull();
  });
});
