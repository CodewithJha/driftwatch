import { describe, expect, it } from "vitest";
import { FIRECRAWL_LIMITS, RateLimiter } from "./rateLimiter";

function fake() {
  let t = 1_000_000;
  const sleeps: number[] = [];
  const limiter = new RateLimiter({
    now: () => t,
    sleep: (ms) => {
      sleeps.push(ms);
      t += ms;
      return Promise.resolve();
    },
  });
  return { limiter, sleeps, advance: (ms: number) => (t += ms) };
}

describe("RateLimiter", () => {
  it("encodes the Free plan limits", () => {
    expect(FIRECRAWL_LIMITS).toEqual({ scrape: 10, map: 10, crawl: 2, search: 10, status: 500 });
  });

  it("lets 10 scrapes through and delays the 11th until the window frees", async () => {
    const { limiter, sleeps } = fake();
    for (let i = 0; i < 10; i++) await limiter.acquire("scrape");
    expect(sleeps).toEqual([]);
    await limiter.acquire("scrape");
    expect(sleeps).toEqual([60_000]);
  });

  it("limits crawl starts to 2 per minute", async () => {
    const { limiter, sleeps } = fake();
    await limiter.acquire("crawl");
    await limiter.acquire("crawl");
    await limiter.acquire("crawl");
    expect(sleeps).toEqual([60_000]);
  });

  it("keeps buckets independent", async () => {
    const { limiter, sleeps } = fake();
    await limiter.acquire("crawl");
    await limiter.acquire("crawl");
    await limiter.acquire("scrape");
    await limiter.acquire("status");
    expect(sleeps).toEqual([]);
  });

  it("frees slots after the window passes", async () => {
    const { limiter, sleeps, advance } = fake();
    await limiter.acquire("crawl");
    await limiter.acquire("crawl");
    advance(60_000);
    await limiter.acquire("crawl");
    expect(sleeps).toEqual([]);
  });

  it("serves concurrent callers in order without exceeding the limit", async () => {
    const { limiter, sleeps } = fake();
    await Promise.all(Array.from({ length: 4 }, () => limiter.acquire("crawl")));
    expect(sleeps).toEqual([60_000]);
  });
});
