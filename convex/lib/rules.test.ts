import { describe, expect, it } from "vitest";
import { classify, mergeSeverity, rankItems, sortBySeverity } from "./rules";

const diff = (added: string[], removed: string[] = []) =>
  ["@@ -1,2 +1,2 @@", ...removed.map((l) => "-" + l), ...added.map((l) => "+" + l)].join("\n");

describe("classify", () => {
  it.each([
    ["The endpoint was removed in v3", "high"],
    ["This is a breaking change", "high"],
    ["Breaking changes ahead", "high"],
    ["Python 2 is no longer supported", "high"],
    ["The API is no longer available", "high"],
    ["Clients must now send a token", "high"],
    ["fooBar is deprecated", "medium"],
    ["fooBar was renamed to bazQux", "medium"],
    ["The v1 API will be removed in 2027", "medium"],
    ["Tokens no longer expire early", "medium"],
    ["Added a new example", "low"],
    ["", "low"],
  ])("%s -> %s", (line, level) => {
    expect(classify(diff([line]))).toBe(level);
  });
  it("reads removed lines too", () => {
    expect(classify(diff([], ["Deprecated: use b"]))).toBe("medium");
  });
  it("ignores context lines and file headers", () => {
    const text = "--- a/page.md\n+++ b/page.md\n@@ -1 +1 @@\n context removed\n+new text";
    expect(classify(text)).toBe("low");
  });
  it("picks the highest level across lines", () => {
    expect(classify(diff(["deprecated thing", "other thing was removed"]))).toBe("high");
  });
  it("handles a will-be-removed notice next to a real removal", () => {
    expect(classify(diff(["x will be removed", "y removed"]))).toBe("high");
  });
  it("classifies plain text without diff markers", () => {
    expect(classify("Field renamed")).toBe("medium");
  });
});

describe("mergeSeverity", () => {
  it("returns the higher level", () => {
    expect(mergeSeverity("low", "high")).toBe("high");
    expect(mergeSeverity("high", "low")).toBe("high");
    expect(mergeSeverity("medium", "low")).toBe("medium");
    expect(mergeSeverity("low", "low")).toBe("low");
    expect(mergeSeverity("medium", "medium")).toBe("medium");
  });
});

describe("rankItems", () => {
  it("is low with no top item for an empty list", () => {
    expect(rankItems([])).toEqual({ severity: "low", top: undefined });
  });
  it("takes max severity and the top item by severity then kind", () => {
    const a = { kind: "new_api", severity: "low", id: "a" } as const;
    const b = { kind: "deprecation", severity: "high", id: "b" } as const;
    const c = { kind: "breaking", severity: "high", id: "c" } as const;
    const r = rankItems([a, b, c]);
    expect(r.severity).toBe("high");
    expect(r.top?.id).toBe("c");
    expect(rankItems([c, b]).top?.id).toBe("c");
    expect(rankItems([b, c]).top?.id).toBe("c");
  });
  it("sorts items highest severity first", () => {
    const sorted = sortBySeverity([
      { severity: "low", n: 1 },
      { severity: "high", n: 2 },
      { severity: "medium", n: 3 },
      { severity: "high", n: 4 },
    ] as const);
    expect(sorted.map((i) => i.n)).toEqual([2, 4, 3, 1]);
  });
});
