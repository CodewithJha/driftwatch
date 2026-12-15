import { describe, expect, it } from "vitest";
import { COST, estimate } from "./creditCosts";

describe("estimate", () => {
  it("matches the verified cost table", () => {
    expect(COST).toEqual({
      map: 1,
      scrape: 1,
      batchScrape: 1,
      crawl: 1,
      jsonExtract: 5,
      search: 2,
    });
  });

  it.each([
    ["map", 1, 1],
    ["map", 9, 1],
    ["search", 4, 2],
    ["scrape", 3, 3],
    ["batchScrape", 8, 8],
    ["crawl", 12, 12],
    ["jsonExtract", 1, 5],
    ["jsonExtract", 3, 15],
  ] as const)("%s x%i = %i", (op, n, expected) => {
    expect(estimate(op, n)).toBe(expected);
  });

  it("defaults n to 1", () => {
    expect(estimate("jsonExtract")).toBe(5);
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects n = %s", (n) => {
    expect(() => estimate("scrape", n)).toThrow("positive integer");
  });
});
