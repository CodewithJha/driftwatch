// The only module that imports the Firecrawl SDK. Everything else uses the typed wrappers below.
import { Firecrawl } from "@mendable/firecrawl-js";
import { MAX_PAGES_PER_SITE } from "./lib/constants";
import { FIRECRAWL_DELAYS_MS, FIRECRAWL_JITTER, withBackoff } from "./lib/retry";
import { withSpan } from "./lib/spans";
import { RateLimiter, type RateBucket } from "./lib/rateLimiter";

export type FcErrorKind =
  | "rate_limited"
  | "payment_required"
  | "timeout"
  | "server"
  | "bad_request"
  | "not_found"
  | "network";

export class FirecrawlError extends Error {
  kind: FcErrorKind;
  status?: number;
  retryAfterMs?: number;
  code?: string;
  jobId?: string;

  constructor(
    kind: FcErrorKind,
    message: string,
    extra: { status?: number; retryAfterMs?: number; code?: string; jobId?: string } = {},
  ) {
    super(message);
    this.name = "FirecrawlError";
    this.kind = kind;
    this.status = extra.status;
    this.retryAfterMs = extra.retryAfterMs;
    this.code = extra.code;
    this.jobId = extra.jobId;
  }
}

export type ChangeStatus = "new" | "same" | "changed" | "removed";
const CHANGE_STATUSES: readonly string[] = ["new", "same", "changed", "removed"];

export type PageResult =
  | {
      ok: true;
      url: string;
      finalUrl?: string;
      statusCode?: number;
      title?: string;
      markdown: string;
      changeTracking: {
        previousScrapeAt: string | null;
        changeStatus: ChangeStatus;
        visibility: "visible" | "hidden";
        diff?: { text: string; json: unknown };
      };
    }
  | { ok: false; url: string; statusCode?: number; error: string };

export type JobStatus = "scraping" | "completed" | "failed" | "cancelled";
export type JobResult = {
  status: JobStatus;
  completed: number;
  total: number;
  creditsUsed?: number;
  pages: PageResult[];
  next?: string;
};

export const SCRAPE_TIMEOUT_MS = 60_000;
export const MAX_PROMPT_CHARS = 8_000;
export const MAX_SEARCH_QUERY_CHARS = 500;
export const MAX_SEARCH_LIMIT = 10;
export const BATCH_MAX_CONCURRENCY = 2;
const RETRYABLE: ReadonlySet<FcErrorKind> = new Set([
  "rate_limited",
  "timeout",
  "server",
  "network",
]);

const CHANGE_TRACKING_FORMAT = (tag: string) =>
  ({ type: "changeTracking", modes: ["git-diff"], tag }) as const;
const trackedFormats = (tag: string) => ["markdown", CHANGE_TRACKING_FORMAT(tag)] as const;

// ---- error mapping -------------------------------------------------------

function retryAfterFrom(details: unknown): number | undefined {
  if (typeof details !== "object" || details === null) return undefined;
  const d = details as Record<string, unknown>;
  const seconds = d.retryAfterSeconds ?? d.retryAfter ?? d["retry-after"];
  const n = typeof seconds === "string" ? Number(seconds) : seconds;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n * 1000 : undefined;
}

export function mapError(e: unknown): FirecrawlError {
  if (e instanceof FirecrawlError) return e;
  const err = (typeof e === "object" && e !== null ? e : {}) as {
    message?: unknown;
    status?: unknown;
    code?: unknown;
    details?: unknown;
    jobId?: unknown;
    name?: unknown;
  };
  const message = typeof err.message === "string" ? err.message : String(e);
  const status = typeof err.status === "number" ? err.status : undefined;
  const extra = {
    status,
    code: typeof err.code === "string" ? err.code : undefined,
    jobId: typeof err.jobId === "string" ? err.jobId : undefined,
  };
  if (status === undefined) {
    const timedOut =
      err.name === "AbortError" ||
      err.name === "TimeoutError" ||
      /timed? ?out|abort/i.test(message);
    return new FirecrawlError(timedOut ? "timeout" : "network", message, extra);
  }
  if (status === 429) {
    return new FirecrawlError("rate_limited", message, {
      ...extra,
      retryAfterMs: retryAfterFrom(err.details),
    });
  }
  if (status === 402) return new FirecrawlError("payment_required", message, extra);
  if (status === 408) return new FirecrawlError("timeout", message, extra);
  if (status >= 500) return new FirecrawlError("server", message, extra);
  if (status === 404) return new FirecrawlError("not_found", message, extra);
  return new FirecrawlError("bad_request", message, extra);
}

// ---- response narrowing --------------------------------------------------

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === "object" && v !== null;
const listField = (o: unknown, key: string): unknown[] => {
  const v = isObj(o) ? o[key] : undefined;
  return Array.isArray(v) ? (v as unknown[]) : [];
};
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export function toPageResult(doc: unknown, requestedUrl?: string): PageResult {
  const d: Raw = isObj(doc) ? doc : {};
  const meta: Raw = isObj(d.metadata) ? d.metadata : {};
  const url = str(meta.sourceURL) ?? requestedUrl ?? str(meta.url) ?? "";
  const statusCode = typeof meta.statusCode === "number" ? meta.statusCode : undefined;
  if (statusCode !== undefined && statusCode >= 400) {
    return { ok: false, url, statusCode, error: str(meta.error) ?? `HTTP ${statusCode}` };
  }
  const ct = d.changeTracking;
  if (ct === undefined || ct === null) {
    return { ok: false, url, statusCode, error: "change tracking unavailable" };
  }
  if (
    !isObj(ct) ||
    typeof ct.changeStatus !== "string" ||
    !CHANGE_STATUSES.includes(ct.changeStatus)
  ) {
    return { ok: false, url, statusCode, error: "unexpected response shape" };
  }
  const changeStatus = ct.changeStatus as ChangeStatus;
  // A removed page may come back without markdown.
  if (typeof d.markdown !== "string" && changeStatus !== "removed") {
    return { ok: false, url, statusCode, error: "unexpected response shape" };
  }
  const previous = ct.previousScrapeAt;
  if (previous !== null && typeof previous !== "string") {
    return { ok: false, url, statusCode, error: "unexpected response shape" };
  }
  const diff =
    isObj(ct.diff) && typeof ct.diff.text === "string"
      ? { text: ct.diff.text, json: ct.diff.json }
      : undefined;
  return {
    ok: true,
    url,
    finalUrl: str(meta.url),
    statusCode,
    title: str(meta.title),
    markdown: str(d.markdown) ?? "",
    changeTracking: {
      previousScrapeAt: previous,
      changeStatus,
      visibility: ct.visibility === "hidden" ? "hidden" : "visible",
      ...(diff ? { diff } : {}),
    },
  };
}

function toJobResult(job: unknown): JobResult {
  const j: Raw = isObj(job) ? job : {};
  const status = j.status as JobStatus;
  if (!["scraping", "completed", "failed", "cancelled"].includes(status)) {
    throw new FirecrawlError("server", "unexpected response shape");
  }
  const data = Array.isArray(j.data) ? j.data : [];
  return {
    status,
    completed: typeof j.completed === "number" ? j.completed : 0,
    total: typeof j.total === "number" ? j.total : 0,
    ...(typeof j.creditsUsed === "number" ? { creditsUsed: j.creditsUsed } : {}),
    pages: data.map((doc) => toPageResult(doc)),
    ...(typeof j.next === "string" ? { next: j.next } : {}),
  };
}

// ---- input guards --------------------------------------------------------

/** PDF pages cost extra credits per page, so they are never watched. */
function assertWatchable(url: string): void {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new FirecrawlError("bad_request", `invalid url: ${url}`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    throw new FirecrawlError("bad_request", `invalid url scheme: ${url}`);
  }
  if (u.pathname.toLowerCase().endsWith(".pdf")) {
    throw new FirecrawlError("bad_request", `pdf urls are not watched: ${url}`);
  }
}

function assertLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGES_PER_SITE) {
    throw new FirecrawlError(
      "bad_request",
      `limit must be an integer from 1 to ${MAX_PAGES_PER_SITE}`,
    );
  }
}

// ---- client --------------------------------------------------------------

export type FirecrawlSdk = Pick<
  Firecrawl,
  | "map"
  | "scrape"
  | "startCrawl"
  | "getCrawlStatus"
  | "cancelCrawl"
  | "startBatchScrape"
  | "getBatchScrapeStatus"
  | "cancelBatchScrape"
  | "search"
>;

export type FirecrawlClientOptions = {
  sdk?: FirecrawlSdk;
  limiter?: RateLimiter;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

export function createFirecrawlClient(opts: FirecrawlClientOptions = {}) {
  let sdk = opts.sdk;
  const limiter = opts.limiter ?? new RateLimiter();
  const getSdk = (): FirecrawlSdk => {
    if (sdk) return sdk;
    const apiKey = process.env.FIRECRAWL_API_KEY;
    if (!apiKey) throw new FirecrawlError("bad_request", "FIRECRAWL_API_KEY not set");
    sdk = new Firecrawl({ apiKey });
    return sdk;
  };

  /** Rate limit, call, map errors, retry transient failures with backoff. */
  function call<T>(
    label: string,
    bucket: RateBucket,
    fn: (s: FirecrawlSdk) => Promise<T>,
    retry = true,
  ): Promise<T> {
    return withBackoff(
      async () => {
        await limiter.acquire(bucket);
        try {
          return await withSpan(`firecrawl.${label}`, "http.client", () => fn(getSdk()));
        } catch (e) {
          throw mapError(e);
        }
      },
      {
        label,
        delaysMs: retry ? FIRECRAWL_DELAYS_MS : [],
        jitter: FIRECRAWL_JITTER,
        retryOn: (e) => e instanceof FirecrawlError && RETRYABLE.has(e.kind),
        retryAfterMs: (e) => (e instanceof FirecrawlError ? e.retryAfterMs : undefined),
        sleep: opts.sleep,
        random: opts.random,
      },
    );
  }

  return {
    async mapSite(
      rootUrl: string,
      o: { search?: string; limit?: number; sitemap?: "include" | "skip" | "only" } = {},
    ): Promise<{ links: Array<{ url: string; title?: string; description?: string }> }> {
      assertWatchable(rootUrl);
      const res = await call("map", "map", (s) =>
        s.map(rootUrl, {
          search: o.search,
          limit: o.limit ?? 200,
          sitemap: o.sitemap ?? "include",
          timeout: SCRAPE_TIMEOUT_MS,
        }),
      );
      const raw = listField(res, "links");
      const links = raw.flatMap((l) => {
        if (!isObj(l) || typeof l.url !== "string") return [];
        return [{ url: l.url, title: str(l.title), description: str(l.description) }];
      });
      return { links };
    },

    /** `maxAge` defaults to 0: a cached copy would hide a change (CREDIT_BUDGET 4.1). */
    async scrapeWithTracking(
      url: string,
      o: { tag: string; maxAge?: number },
    ): Promise<PageResult> {
      assertWatchable(url);
      const doc = await call("scrape", "scrape", (s) =>
        s.scrape(url, {
          formats: [...trackedFormats(o.tag)],
          maxAge: o.maxAge ?? 0,
          timeout: SCRAPE_TIMEOUT_MS,
        }),
      );
      return toPageResult(doc, url);
    },

    async crawlBaseline(
      rootUrl: string,
      o: { includePaths: string[]; limit: number; tag: string },
    ): Promise<{ id: string }> {
      assertWatchable(rootUrl);
      assertLimit(o.limit);
      const res = await call("crawl", "crawl", (s) =>
        s.startCrawl(rootUrl, {
          limit: o.limit,
          includePaths: o.includePaths,
          scrapeOptions: { formats: [...trackedFormats(o.tag)], maxAge: 0 },
        }),
      );
      return { id: requireId(res) };
    },

    getCrawl(id: string): Promise<JobResult> {
      return call("getCrawl", "status", (s) => s.getCrawlStatus(id), false).then(toJobResult);
    },

    async cancelCrawl(id: string): Promise<boolean> {
      return call("cancelCrawl", "status", (s) => s.cancelCrawl(id), false);
    },

    async startBatchTracking(
      urls: string[],
      o: { tag: string },
    ): Promise<{ id: string; invalidUrls?: string[] }> {
      const unique = [...new Set(urls)];
      if (unique.length === 0) throw new FirecrawlError("bad_request", "no urls to scrape");
      if (unique.length > MAX_PAGES_PER_SITE) {
        throw new FirecrawlError("bad_request", `at most ${MAX_PAGES_PER_SITE} urls per batch`);
      }
      unique.forEach(assertWatchable);
      const res = await call("batch", "scrape", (s) =>
        s.startBatchScrape(unique, {
          options: { formats: [...trackedFormats(o.tag)], maxAge: 0 },
          maxConcurrency: BATCH_MAX_CONCURRENCY,
          ignoreInvalidURLs: true,
        }),
      );
      const invalid = isObj(res) ? res.invalidURLs : undefined;
      return {
        id: requireId(res),
        ...(Array.isArray(invalid) && invalid.length > 0
          ? { invalidUrls: invalid.filter((u): u is string => typeof u === "string") }
          : {}),
      };
    },

    getBatch(id: string): Promise<JobResult> {
      return call("getBatch", "status", (s) => s.getBatchScrapeStatus(id), false).then(toJobResult);
    },

    async cancelBatch(id: string): Promise<boolean> {
      return call("cancelBatch", "status", (s) => s.cancelBatchScrape(id), false);
    },

    /** JSON-format extraction on /v2/scrape. Never combined with changeTracking. */
    async scrapeJson(
      url: string,
      o: { schema: Record<string, unknown>; prompt: string; maxAge?: number },
    ): Promise<{ json: unknown; statusCode?: number }> {
      assertWatchable(url);
      if (o.prompt.length > MAX_PROMPT_CHARS) {
        throw new FirecrawlError("bad_request", `prompt exceeds ${MAX_PROMPT_CHARS} characters`);
      }
      const doc = await call("scrapeJson", "scrape", (s) =>
        s.scrape(url, {
          formats: [{ type: "json", schema: o.schema, prompt: o.prompt }],
          maxAge: o.maxAge ?? 0,
          timeout: SCRAPE_TIMEOUT_MS,
        }),
      );
      const d: Raw = isObj(doc) ? doc : {};
      const meta: Raw = isObj(d.metadata) ? d.metadata : {};
      return {
        json: d.json,
        ...(typeof meta.statusCode === "number" ? { statusCode: meta.statusCode } : {}),
      };
    },

    /** No scrapeOptions: they would add scrape credits per result. */
    async searchGuides(
      query: string,
      o: { limit?: number; includeDomains?: string[] } = {},
    ): Promise<Array<{ url: string; title?: string; description?: string }>> {
      const limit = Math.min(Math.max(Math.trunc(o.limit ?? 5), 1), MAX_SEARCH_LIMIT);
      const res = await call("search", "search", (s) =>
        s.search(query.slice(0, MAX_SEARCH_QUERY_CHARS), {
          limit,
          timeout: SCRAPE_TIMEOUT_MS,
          ...(o.includeDomains && o.includeDomains.length > 0
            ? { includeDomains: o.includeDomains }
            : {}),
        }),
      );
      const web = listField(res, "web");
      return web.flatMap((r) => {
        if (!isObj(r)) return [];
        const meta: Raw = isObj(r.metadata) ? r.metadata : {};
        const url = str(r.url) ?? str(meta.sourceURL);
        if (!url) return [];
        return [
          {
            url,
            title: str(r.title) ?? str(meta.title),
            description: str(r.description) ?? str(meta.description),
          },
        ];
      });
    },
  };
}

function requireId(res: unknown): string {
  const id = isObj(res) ? res.id : undefined;
  if (typeof id !== "string" || id === "")
    throw new FirecrawlError("server", "unexpected response shape");
  return id;
}

export type FirecrawlClient = ReturnType<typeof createFirecrawlClient>;

let shared: FirecrawlClient | undefined;
const client = (): FirecrawlClient => (shared ??= createFirecrawlClient());

export const mapSite: FirecrawlClient["mapSite"] = (...a) => client().mapSite(...a);
export const scrapeWithTracking: FirecrawlClient["scrapeWithTracking"] = (...a) =>
  client().scrapeWithTracking(...a);
export const crawlBaseline: FirecrawlClient["crawlBaseline"] = (...a) =>
  client().crawlBaseline(...a);
export const getCrawl: FirecrawlClient["getCrawl"] = (...a) => client().getCrawl(...a);
export const cancelCrawl: FirecrawlClient["cancelCrawl"] = (...a) => client().cancelCrawl(...a);
export const startBatchTracking: FirecrawlClient["startBatchTracking"] = (...a) =>
  client().startBatchTracking(...a);
export const getBatch: FirecrawlClient["getBatch"] = (...a) => client().getBatch(...a);
export const cancelBatch: FirecrawlClient["cancelBatch"] = (...a) => client().cancelBatch(...a);
export const scrapeJson: FirecrawlClient["scrapeJson"] = (...a) => client().scrapeJson(...a);
export const searchGuides: FirecrawlClient["searchGuides"] = (...a) => client().searchGuides(...a);
