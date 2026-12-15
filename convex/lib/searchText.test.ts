import { describe, expect, it } from "vitest";
import { buildSearchText, prepareSearchQuery } from "./searchText";

describe("buildSearchText", () => {
  it("joins title, summary, apis and added lines with collapsed whitespace", () => {
    const t = buildSearchText({
      title: "Limit  lowered",
      summary: "Argument size drops",
      items: [{ affectedApi: "ctx.scheduler.runAfter" }, {}],
      diffText: "@@\n-old line\n+new   line here",
    });
    expect(t).toBe("Limit lowered Argument size drops ctx.scheduler.runAfter new line here");
  });
  it("caps the added-line excerpt at 1000 chars and the total at 3000", () => {
    const t = buildSearchText({
      title: "t",
      summary: "s",
      items: [],
      diffText: "+" + "a".repeat(5_000),
    });
    expect(t).toHaveLength("t s ".length + 1_000);
    const long = buildSearchText({
      title: "w ".repeat(2_000),
      summary: "",
      items: [],
      diffText: "",
    });
    expect(long.length).toBe(3_000);
  });
});

describe("prepareSearchQuery", () => {
  it("returns null under two characters", () => {
    expect(prepareSearchQuery("")).toBeNull();
    expect(prepareSearchQuery("  a ")).toBeNull();
    expect(prepareSearchQuery("ab")).toBe("ab");
  });
  it("collapses whitespace, truncates terms to 32 chars and drops terms past 16", () => {
    expect(prepareSearchQuery("a   b\n c")).toBe("a b c");
    expect(prepareSearchQuery("x".repeat(40))).toBe("x".repeat(32));
    const q = prepareSearchQuery(Array.from({ length: 20 }, (_, i) => "t" + i).join(" "))!;
    expect(q.split(" ")).toHaveLength(16);
  });
});
