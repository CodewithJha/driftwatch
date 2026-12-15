/** Per-isolate sliding window limiter. Best effort: Firecrawl counts per team, not per isolate. */
export type RateBucket = "scrape" | "map" | "crawl" | "search" | "status";

/** Firecrawl Free plan, requests per minute. */
export const FIRECRAWL_LIMITS: Record<RateBucket, number> = {
  scrape: 10,
  map: 10,
  crawl: 2,
  search: 10,
  status: 500,
};

const WINDOW_MS = 60_000;

export type RateLimiterOptions = {
  limits?: Record<RateBucket, number>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export class RateLimiter {
  private readonly limits: Record<RateBucket, number>;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly stamps: Record<RateBucket, number[]> = {
    scrape: [],
    map: [],
    crawl: [],
    search: [],
    status: [],
  };
  private readonly queues: Record<RateBucket, Promise<void>> = {
    scrape: Promise.resolve(),
    map: Promise.resolve(),
    crawl: Promise.resolve(),
    search: Promise.resolve(),
    status: Promise.resolve(),
  };

  constructor(opts: RateLimiterOptions = {}) {
    this.limits = opts.limits ?? FIRECRAWL_LIMITS;
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Resolves once a request in `bucket` may be sent. Callers in one bucket are served in order. */
  acquire(bucket: RateBucket): Promise<void> {
    const next = this.queues[bucket].then(() => this.take(bucket));
    this.queues[bucket] = next.catch(() => undefined);
    return next;
  }

  private async take(bucket: RateBucket): Promise<void> {
    const stamps = this.stamps[bucket];
    for (;;) {
      const now = this.now();
      while (stamps.length > 0 && now - stamps[0]! >= WINDOW_MS) stamps.shift();
      if (stamps.length < this.limits[bucket]) {
        stamps.push(now);
        return;
      }
      await this.sleep(stamps[0]! + WINDOW_MS - now);
    }
  }
}
