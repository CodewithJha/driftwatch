export type BackoffOptions = {
  delaysMs: number[];
  /** Fraction, 0.2 means plus or minus 20%. */
  jitter: number;
  retryOn: (e: unknown) => boolean;
  label: string;
  /** Server-provided wait (Retry-After). A longer value wins over the scheduled delay. */
  retryAfterMs?: (e: unknown) => number | undefined;
  /** Upper bound for a single wait, so one call never holds an action open for long. */
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

export const FIRECRAWL_DELAYS_MS = [5_000, 15_000, 45_000];
export const FIRECRAWL_JITTER = 0.2;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function withBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  opts: BackoffOptions,
): Promise<T> {
  const sleep = opts.sleep ?? defaultSleep;
  const random = opts.random ?? Math.random;
  const maxDelay = opts.maxDelayMs ?? 60_000;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      const base = opts.delaysMs[attempt];
      if (base === undefined || !opts.retryOn(e)) throw e;
      const jittered = base * (1 + opts.jitter * (2 * random() - 1));
      const serverWait = opts.retryAfterMs?.(e) ?? 0;
      await sleep(Math.min(Math.max(jittered, serverWait), maxDelay));
    }
  }
}
