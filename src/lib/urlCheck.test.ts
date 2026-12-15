import { describe, expect, it } from "vitest";
import { checkUrl } from "./urlCheck";

describe("checkUrl", () => {
  it("assumes https for a bare host and normalizes", () => {
    expect(checkUrl("Docs.Example.com/Guide/?utm_source=x")).toEqual({
      ok: true,
      normalized: "https://docs.example.com/Guide",
    });
  });

  it.each([
    "",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "http://localhost/docs",
    "http://127.0.0.1/",
    "https://user:pw@docs.example.com/",
    "https://printer.local/",
  ])("rejects %j", (input) => {
    expect(checkUrl(input).ok).toBe(false);
  });
});
