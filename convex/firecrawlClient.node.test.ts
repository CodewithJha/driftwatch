import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const sdkStub = {
  map: vi.fn(),
  scrape: vi.fn(),
  startCrawl: vi.fn(),
  getCrawlStatus: vi.fn(),
  cancelCrawl: vi.fn(),
  startBatchScrape: vi.fn(),
  getBatchScrapeStatus: vi.fn(),
  cancelBatchScrape: vi.fn(),
  search: vi.fn(),
};
const ctor = vi.fn();

vi.mock("@mendable/firecrawl-js", () => ({
  Firecrawl: class {
    constructor(opts: unknown) {
      ctor(opts);
      return sdkStub;
    }
  },
  SdkError: class extends Error {},
}));

import {
  FirecrawlError,
  createFirecrawlClient,
  mapError,
  scrapeWithTracking,
  type FcErrorKind,
} from "./firecrawlClient";
import { RateLimiter } from "./lib/rateLimiter";

class FakeSdkError extends Error {
  constructor(
    message: string,
    public status?: number,
    public code?: string,
    public details?: unknown,
    public jobId?: string,
  ) {
    super(message);
  }
}

const TAG = "driftwatch-test";
const URL1 = "https://docs.example.com/changelog";

function make() {
  const sleeps: number[] = [];
  const client = createFirecrawlClient({
    sdk: sdkStub,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    random: () => 0.5,
    limiter: new RateLimiter({ now: Date.now, sleep: () => Promise.resolve() }),
  });
  return { client, sleeps };
}

const trackedDoc = (over: Record<string, unknown> = {}) => ({
  markdown: "# Changelog",
  metadata: { sourceURL: URL1, url: URL1, title: "Changelog", statusCode: 200 },
  changeTracking: {
    previousScrapeAt: "2026-12-14T10:00:00.000+00:00",
    changeStatus: "changed",
    visibility: "visible",
    diff: { text: "+ new line", json: { files: [] } },
  },
  ...over,
});

beforeEach(() => {
  Object.values(sdkStub).forEach((f) => f.mockReset());
  ctor.mockReset();
});

describe("mapError", () => {
  it.each<[string, number | undefined, FcErrorKind]>([
    ["429", 429, "rate_limited"],
    ["402", 402, "payment_required"],
    ["408", 408, "timeout"],
    ["500", 500, "server"],
    ["502", 502, "server"],
    ["503", 503, "server"],
    ["504", 504, "server"],
    ["400", 400, "bad_request"],
    ["401", 401, "bad_request"],
    ["403", 403, "bad_request"],
    ["409", 409, "bad_request"],
    ["413", 413, "bad_request"],
    ["422", 422, "bad_request"],
    ["404", 404, "not_found"],
    ["no status", undefined, "network"],
  ])("%s -> %s", (_n, status, kind) => {
    const e = mapError(new FakeSdkError("x", status));
    expect(e).toBeInstanceOf(FirecrawlError);
    expect(e.kind).toBe(kind);
    expect(e.status).toBe(status);
  });

  it("reads Retry-After seconds from details", () => {
    const e = mapError(
      new FakeSdkError("Rate limit exceeded", 429, undefined, { retryAfterSeconds: 7 }),
    );
    expect(e).toMatchObject({ kind: "rate_limited", retryAfterMs: 7000 });
  });

  it("maps abort and timeout without status to timeout", () => {
    const abort = Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    expect(mapError(abort).kind).toBe("timeout");
    expect(mapError(new Error("request timed out after 60000ms")).kind).toBe("timeout");
  });

  it("maps fetch failures to network and keeps jobId and code", () => {
    expect(mapError(new TypeError("fetch failed")).kind).toBe("network");
    expect(mapError(new FakeSdkError("bad", 400, "BAD", undefined, "job1"))).toMatchObject({
      code: "BAD",
      jobId: "job1",
    });
  });

  it("passes FirecrawlError through", () => {
    const e = new FirecrawlError("server", "x");
    expect(mapError(e)).toBe(e);
  });
});

describe("retries", () => {
  it("retries 429 honouring Retry-After and then succeeds", async () => {
    const { client, sleeps } = make();
    sdkStub.scrape
      .mockRejectedValueOnce(
        new FakeSdkError("Rate limit exceeded", 429, undefined, { retryAfterSeconds: 20 }),
      )
      .mockResolvedValueOnce(trackedDoc());
    const r = await client.scrapeWithTracking(URL1, { tag: TAG });
    expect(r.ok).toBe(true);
    expect(sdkStub.scrape).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([20_000]);
  });

  it("gives up after 3 retries (5, 15, 45 s) with rate_limited", async () => {
    const { client, sleeps } = make();
    sdkStub.scrape.mockRejectedValue(new FakeSdkError("Concurrency limit reached", 429));
    await expect(client.scrapeWithTracking(URL1, { tag: TAG })).rejects.toMatchObject({
      kind: "rate_limited",
    });
    expect(sdkStub.scrape).toHaveBeenCalledTimes(4);
    expect(sleeps).toEqual([5000, 15000, 45000]);
  });

  it.each([
    [402, "payment_required"],
    [400, "bad_request"],
    [404, "not_found"],
  ])("does not retry status %i", async (status, kind) => {
    const { client, sleeps } = make();
    sdkStub.scrape.mockRejectedValue(new FakeSdkError("x", status));
    await expect(client.scrapeWithTracking(URL1, { tag: TAG })).rejects.toMatchObject({ kind });
    expect(sdkStub.scrape).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });

  it.each([408, 500, 503])("retries status %i", async (status) => {
    const { client } = make();
    sdkStub.scrape
      .mockRejectedValueOnce(new FakeSdkError("x", status))
      .mockResolvedValueOnce(trackedDoc());
    await client.scrapeWithTracking(URL1, { tag: TAG });
    expect(sdkStub.scrape).toHaveBeenCalledTimes(2);
  });

  it("retries network failures", async () => {
    const { client } = make();
    sdkStub.scrape
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(trackedDoc());
    await client.scrapeWithTracking(URL1, { tag: TAG });
    expect(sdkStub.scrape).toHaveBeenCalledTimes(2);
  });

  it("does not retry status polling", async () => {
    const { client } = make();
    sdkStub.getBatchScrapeStatus.mockRejectedValue(new FakeSdkError("down", 503));
    await expect(client.getBatch("b1")).rejects.toMatchObject({ kind: "server" });
    expect(sdkStub.getBatchScrapeStatus).toHaveBeenCalledTimes(1);
  });
});

describe("scrapeWithTracking", () => {
  it("sends change tracking in git-diff mode with maxAge 0 by default", async () => {
    const { client } = make();
    sdkStub.scrape.mockResolvedValue(trackedDoc());
    const r = await client.scrapeWithTracking(URL1, { tag: TAG });
    const [url, opts] = sdkStub.scrape.mock.calls[0] as [
      string,
      { formats: unknown[]; maxAge: number; timeout: number },
    ];
    expect(url).toBe(URL1);
    expect(opts.formats).toEqual([
      "markdown",
      { type: "changeTracking", modes: ["git-diff"], tag: TAG },
    ]);
    expect(opts.maxAge).toBe(0);
    expect(opts.timeout).toBe(60_000);
    expect(JSON.stringify(opts)).not.toContain('"json"');
    expect(r).toMatchObject({
      ok: true,
      url: URL1,
      title: "Changelog",
      changeTracking: {
        changeStatus: "changed",
        visibility: "visible",
        diff: { text: "+ new line" },
      },
    });
  });

  it("allows an explicit maxAge", async () => {
    const { client } = make();
    sdkStub.scrape.mockResolvedValue(trackedDoc());
    await client.scrapeWithTracking(URL1, { tag: TAG, maxAge: 1234 });
    expect((sdkStub.scrape.mock.calls[0] as [string, { maxAge: number }])[1].maxAge).toBe(1234);
  });

  it("accepts a new page and a removed page without markdown", async () => {
    const { client } = make();
    sdkStub.scrape.mockResolvedValueOnce(
      trackedDoc({
        changeTracking: { previousScrapeAt: null, changeStatus: "new", visibility: "visible" },
      }),
    );
    expect(await client.scrapeWithTracking(URL1, { tag: TAG })).toMatchObject({
      ok: true,
      changeTracking: { previousScrapeAt: null, changeStatus: "new" },
    });
    sdkStub.scrape.mockResolvedValueOnce({
      metadata: { sourceURL: URL1 },
      changeTracking: {
        previousScrapeAt: "2026-12-14T10:00:00.000+00:00",
        changeStatus: "removed",
        visibility: "hidden",
      },
    });
    expect(await client.scrapeWithTracking(URL1, { tag: TAG })).toMatchObject({
      ok: true,
      markdown: "",
      changeTracking: { changeStatus: "removed", visibility: "hidden" },
    });
  });

  it.each([
    [
      "unknown changeStatus",
      trackedDoc({
        changeTracking: { previousScrapeAt: null, changeStatus: "weird", visibility: "visible" },
      }),
      "unexpected response shape",
    ],
    ["missing markdown", trackedDoc({ markdown: undefined }), "unexpected response shape"],
    [
      "non-string previousScrapeAt",
      trackedDoc({ changeTracking: { previousScrapeAt: 5, changeStatus: "same" } }),
      "unexpected response shape",
    ],
    [
      "missing changeTracking",
      trackedDoc({ changeTracking: undefined }),
      "change tracking unavailable",
    ],
    ["not an object", "nope", "change tracking unavailable"],
  ])("returns a failed page for %s", async (_n, doc, error) => {
    const { client } = make();
    sdkStub.scrape.mockResolvedValue(doc);
    expect(await client.scrapeWithTracking(URL1, { tag: TAG })).toMatchObject({ ok: false, error });
  });

  it("turns an HTTP error document into a failed page, not a throw", async () => {
    const { client } = make();
    sdkStub.scrape.mockResolvedValue(
      trackedDoc({ metadata: { sourceURL: URL1, statusCode: 404 } }),
    );
    expect(await client.scrapeWithTracking(URL1, { tag: TAG })).toEqual({
      ok: false,
      url: URL1,
      statusCode: 404,
      error: "HTTP 404",
    });
  });

  it.each(["not a url", "ftp://x.test/a", "https://x.test/spec.PDF"])(
    "rejects %s before calling",
    async (u) => {
      const { client } = make();
      await expect(client.scrapeWithTracking(u, { tag: TAG })).rejects.toMatchObject({
        kind: "bad_request",
      });
      expect(sdkStub.scrape).not.toHaveBeenCalled();
    },
  );
});

describe("mapSite", () => {
  it("passes defaults and narrows links", async () => {
    const { client } = make();
    sdkStub.map.mockResolvedValue({
      links: [
        { url: "https://a.test/x", title: "X" },
        { url: 5 },
        null,
        { url: "https://a.test/y", description: "d" },
      ],
    });
    const res = await client.mapSite("https://a.test", { search: "changelog" });
    expect(res.links).toEqual([
      { url: "https://a.test/x", title: "X", description: undefined },
      { url: "https://a.test/y", title: undefined, description: "d" },
    ]);
    expect(sdkStub.map).toHaveBeenCalledWith("https://a.test", {
      search: "changelog",
      limit: 200,
      sitemap: "include",
      timeout: 60_000,
    });
  });

  it("returns no links for a malformed response", async () => {
    const { client } = make();
    sdkStub.map.mockResolvedValue({});
    expect((await client.mapSite("https://a.test")).links).toEqual([]);
  });
});

describe("crawl", () => {
  it("starts a crawl with limit, includePaths and tracked scrapeOptions", async () => {
    const { client } = make();
    sdkStub.startCrawl.mockResolvedValue({ id: "c1", url: "u" });
    expect(
      await client.crawlBaseline("https://a.test/docs", {
        includePaths: ["^/docs/x$"],
        limit: 5,
        tag: TAG,
      }),
    ).toEqual({ id: "c1" });
    expect(sdkStub.startCrawl).toHaveBeenCalledWith("https://a.test/docs", {
      limit: 5,
      includePaths: ["^/docs/x$"],
      scrapeOptions: {
        formats: ["markdown", { type: "changeTracking", modes: ["git-diff"], tag: TAG }],
        maxAge: 0,
      },
    });
  });

  it.each([0, 13, 1.5])("rejects limit %s", async (limit) => {
    const { client } = make();
    await expect(
      client.crawlBaseline("https://a.test", { includePaths: [], limit, tag: TAG }),
    ).rejects.toMatchObject({ kind: "bad_request" });
    expect(sdkStub.startCrawl).not.toHaveBeenCalled();
  });

  it("rejects a start response without an id", async () => {
    const { client } = make();
    sdkStub.startCrawl.mockResolvedValue({});
    await expect(
      client.crawlBaseline("https://a.test", { includePaths: [], limit: 2, tag: TAG }),
    ).rejects.toMatchObject({ kind: "server" });
  });

  it("narrows crawl status and keeps good and bad pages apart", async () => {
    const { client } = make();
    sdkStub.getCrawlStatus.mockResolvedValue({
      status: "completed",
      total: 2,
      completed: 2,
      creditsUsed: 2,
      next: "n",
      data: [trackedDoc(), { markdown: "x", metadata: { sourceURL: "https://a.test/b" } }],
    });
    const r = await client.getCrawl("c1");
    expect(r).toMatchObject({
      status: "completed",
      total: 2,
      completed: 2,
      creditsUsed: 2,
      next: "n",
    });
    expect(r.pages.map((p) => p.ok)).toEqual([true, false]);
  });

  it("rejects an unknown job status", async () => {
    const { client } = make();
    sdkStub.getCrawlStatus.mockResolvedValue({ status: "bogus" });
    await expect(client.getCrawl("c1")).rejects.toMatchObject({ kind: "server" });
  });

  it("cancels a crawl", async () => {
    const { client } = make();
    sdkStub.cancelCrawl.mockResolvedValue(true);
    expect(await client.cancelCrawl("c1")).toBe(true);
  });
});

describe("batch", () => {
  it("dedupes urls and sends tracked options with maxConcurrency 2", async () => {
    const { client } = make();
    sdkStub.startBatchScrape.mockResolvedValue({ id: "b1", url: "u", invalidURLs: ["bad"] });
    const r = await client.startBatchTracking([URL1, URL1, "https://docs.example.com/migrate"], {
      tag: TAG,
    });
    expect(r).toEqual({ id: "b1", invalidUrls: ["bad"] });
    expect(sdkStub.startBatchScrape).toHaveBeenCalledWith(
      [URL1, "https://docs.example.com/migrate"],
      {
        options: {
          formats: ["markdown", { type: "changeTracking", modes: ["git-diff"], tag: TAG }],
          maxAge: 0,
        },
        maxConcurrency: 2,
        ignoreInvalidURLs: true,
      },
    );
  });

  it("rejects empty, oversized and pdf batches before any call", async () => {
    const { client } = make();
    const many = Array.from({ length: 13 }, (_, i) => `https://a.test/${i}`);
    await expect(client.startBatchTracking([], { tag: TAG })).rejects.toMatchObject({
      kind: "bad_request",
    });
    await expect(client.startBatchTracking(many, { tag: TAG })).rejects.toMatchObject({
      kind: "bad_request",
    });
    await expect(
      client.startBatchTracking(["https://a.test/a.pdf"], { tag: TAG }),
    ).rejects.toMatchObject({ kind: "bad_request" });
    expect(sdkStub.startBatchScrape).not.toHaveBeenCalled();
  });

  it("maps a lost batch (404) to not_found", async () => {
    const { client } = make();
    sdkStub.getBatchScrapeStatus.mockRejectedValue(new FakeSdkError("Not Found", 404));
    await expect(client.getBatch("gone")).rejects.toMatchObject({ kind: "not_found" });
  });

  it("returns creditsUsed from the batch status", async () => {
    const { client } = make();
    sdkStub.getBatchScrapeStatus.mockResolvedValue({
      status: "completed",
      total: 1,
      completed: 1,
      creditsUsed: 1,
      data: [trackedDoc()],
    });
    expect(await client.getBatch("b1")).toMatchObject({ creditsUsed: 1, pages: [{ ok: true }] });
  });
});

describe("scrapeJson", () => {
  it("sends only a json format, no change tracking", async () => {
    const { client } = make();
    sdkStub.scrape.mockResolvedValue({ json: { items: [] }, metadata: { statusCode: 200 } });
    const schema = { type: "object" };
    const r = await client.scrapeJson(URL1, { schema, prompt: "p" });
    expect(r).toEqual({ json: { items: [] }, statusCode: 200 });
    const opts = (sdkStub.scrape.mock.calls[0] as [string, Record<string, unknown>])[1];
    expect(opts.formats).toEqual([{ type: "json", schema, prompt: "p" }]);
    expect(opts.maxAge).toBe(0);
    expect(JSON.stringify(opts)).not.toContain("changeTracking");
  });

  it("rejects an oversized prompt", async () => {
    const { client } = make();
    await expect(
      client.scrapeJson(URL1, { schema: {}, prompt: "x".repeat(8001) }),
    ).rejects.toMatchObject({ kind: "bad_request" });
    expect(sdkStub.scrape).not.toHaveBeenCalled();
  });
});

describe("searchGuides", () => {
  it("caps limit at 10, truncates the query and never sends scrapeOptions", async () => {
    const { client } = make();
    sdkStub.search.mockResolvedValue({ web: [] });
    await client.searchGuides("q".repeat(600), { limit: 50, includeDomains: ["docs.example.com"] });
    const [query, opts] = sdkStub.search.mock.calls[0] as [string, Record<string, unknown>];
    expect(query).toHaveLength(500);
    expect(opts.limit).toBe(10);
    expect(opts.includeDomains).toEqual(["docs.example.com"]);
    expect("scrapeOptions" in opts).toBe(false);
  });

  it("defaults limit to 5, floors it at 1, and narrows results", async () => {
    const { client } = make();
    sdkStub.search.mockResolvedValue({
      web: [
        { url: "https://g.test/1", title: "T", description: "D" },
        { title: "no url" },
        { metadata: { sourceURL: "https://g.test/2" } },
      ],
      news: [{ url: "https://n.test" }],
    });
    const res = await client.searchGuides("q");
    expect((sdkStub.search.mock.calls[0] as [string, { limit: number }])[1].limit).toBe(5);
    expect(res.map((r) => r.url)).toEqual(["https://g.test/1", "https://g.test/2"]);
    await client.searchGuides("q", { limit: 0 });
    expect((sdkStub.search.mock.calls[1] as [string, { limit: number }])[1].limit).toBe(1);
  });
});

describe("rate limiting", () => {
  it("delays the 3rd crawl start within a minute", async () => {
    const waits: number[] = [];
    let t = 0;
    const client = createFirecrawlClient({
      sdk: sdkStub,
      limiter: new RateLimiter({
        now: () => t,
        sleep: (ms) => {
          waits.push(ms);
          t += ms;
          return Promise.resolve();
        },
      }),
    });
    sdkStub.startCrawl.mockResolvedValue({ id: "c" });
    for (let i = 0; i < 3; i++)
      await client.crawlBaseline("https://a.test", { includePaths: [], limit: 1, tag: TAG });
    expect(waits).toEqual([60_000]);
  });
});

describe("module-level client", () => {
  it("fails with bad_request when FIRECRAWL_API_KEY is missing", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "");
    await expect(scrapeWithTracking(URL1, { tag: TAG })).rejects.toMatchObject({
      kind: "bad_request",
    });
    expect(ctor).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("builds the SDK once from the env key", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "fc-test-placeholder");
    sdkStub.scrape.mockResolvedValue(trackedDoc());
    await scrapeWithTracking(URL1, { tag: TAG });
    await scrapeWithTracking(URL1, { tag: TAG });
    expect(ctor).toHaveBeenCalledTimes(1);
    expect(ctor).toHaveBeenCalledWith({ apiKey: "fc-test-placeholder" });
    vi.unstubAllEnvs();
  });
});

describe("real response fixtures", () => {
  const load = (name: string): unknown =>
    JSON.parse(readFileSync(new URL(`./test/fixtures/${name}`, import.meta.url), "utf8"));

  it("maps a real /v2/map response", async () => {
    sdkStub.map.mockResolvedValue(load("firecrawl-map.json"));
    const { client } = make();
    const { links } = await client.mapSite("https://vercel.com/changelog", { search: "changelog" });
    expect(links).toHaveLength(5);
    expect(links.every((l) => l.url.startsWith("https://vercel.com/"))).toBe(true);
    expect(links.every((l) => typeof l.title === "string")).toBe(true);
  });

  it("reads a real first-scrape changeTracking document", async () => {
    sdkStub.scrape.mockResolvedValue(load("firecrawl-scrape-tracked.json"));
    const { client } = make();
    const page = await client.scrapeWithTracking("https://vercel.com/changelog", { tag: TAG });
    expect(page).toMatchObject({
      ok: true,
      url: "https://vercel.com/changelog",
      statusCode: 200,
      changeTracking: { changeStatus: "new", previousScrapeAt: null, visibility: "visible" },
    });
    if (page.ok) expect(page.markdown.startsWith("# Changelog")).toBe(true);
  });
});

