export type CreditOp = "map" | "crawl" | "scrape" | "batchScrape" | "jsonExtract" | "search";

export const COST = {
  map: 1,
  scrape: 1,
  batchScrape: 1,
  crawl: 1,
  jsonExtract: 5,
  search: 2,
} as const;

/** Upper-bound credit estimate. `n` is the page count; it is ignored for map and search. */
export function estimate(op: CreditOp, n = 1): number {
  if (!Number.isInteger(n) || n < 1) throw new Error("estimate: n must be a positive integer");
  switch (op) {
    case "map":
    case "search":
      return COST[op];
    case "jsonExtract":
      return COST.jsonExtract * n;
    default:
      return COST[op] * n;
  }
}
