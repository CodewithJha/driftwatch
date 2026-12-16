import { vi } from "vitest";
import { FirecrawlError } from "../firecrawlClient";
import type { JobResult, PageResult } from "../firecrawlClient";

type Fn =
  | "mapSite"
  | "scrapeWithTracking"
  | "crawlBaseline"
  | "startBatchTracking"
  | "getBatch"
  | "getCrawl"
  | "scrapeJson"
  | "searchGuides";

/** In-memory stand-in for firecrawlClient. Snapshots are kept per tag and URL, like Firecrawl does. */
export class FakeFirecrawl {
  pages = new Map<string, string>();
  snapshots = new Map<string, string>();
  mapLinks: Array<{ url: string; title?: string; description?: string }> = [];
  jsonResult: unknown = { summary: "", items: [] };
  guides: Array<{ url: string; title?: string; description?: string }> = [];
  jobs = new Map<string, JobResult>();
  calls: Array<{ fn: Fn; args: unknown[] }> = [];
  private failures = new Map<Fn, FirecrawlError[]>();
  private nextId = 1;

  reset(): void {
    this.pages.clear();
    this.snapshots.clear();
    this.mapLinks = [];
    this.jsonResult = { summary: "", items: [] };
    this.guides = [];
    this.jobs.clear();
    this.calls = [];
    this.failures.clear();
    this.nextId = 1;
  }

  failNext(fn: Fn, error: FirecrawlError): void {
    this.failures.set(fn, [...(this.failures.get(fn) ?? []), error]);
  }

  count(fn: Fn): number {
    return this.calls.filter((c) => c.fn === fn).length;
  }

  private enter(fn: Fn, args: unknown[]): void {
    this.calls.push({ fn, args });
    const err = this.failures.get(fn)?.shift();
    if (err) throw err;
  }

  scrapeOne(url: string, tag: string): PageResult {
    const markdown = this.pages.get(url);
    if (markdown === undefined) return { ok: false, url, statusCode: 404, error: "Not found" };
    const key = tag + "|" + url;
    const prev = this.snapshots.get(key);
    this.snapshots.set(key, markdown);
    const changeStatus = prev === undefined ? "new" : prev === markdown ? "same" : "changed";
    return {
      ok: true,
      url,
      statusCode: 200,
      markdown,
      changeTracking: {
        previousScrapeAt: prev === undefined ? null : "2026-01-01T00:00:00.000Z",
        changeStatus,
        visibility: "visible",
        ...(changeStatus === "changed"
          ? { diff: { text: "@@ -1 +1 @@\n-" + prev + "\n+" + markdown, json: {} } }
          : {}),
      },
    };
  }

  private startJob(urls: string[], tag: string, status: JobResult["status"] = "completed"): string {
    const id = "job-" + String(this.nextId++);
    const pages = urls.map((u) => this.scrapeOne(u, tag));
    this.jobs.set(id, {
      status,
      completed: pages.length,
      total: pages.length,
      creditsUsed: pages.length,
      pages,
    });
    return id;
  }

  surface = {
    mapSite: vi.fn((...args: unknown[]) => {
      this.enter("mapSite", args);
      return Promise.resolve({ links: this.mapLinks });
    }),
    scrapeWithTracking: vi.fn((url: string, o: { tag: string }) => {
      this.enter("scrapeWithTracking", [url, o]);
      return Promise.resolve(this.scrapeOne(url, o.tag));
    }),
    crawlBaseline: vi.fn((url: string, o: { includePaths: string[]; tag: string }) => {
      this.enter("crawlBaseline", [url, o]);
      const origin = new URL(url).origin;
      const urls = [...this.pages.keys()].filter(
        (u) =>
          o.includePaths.some((p) => new RegExp(p).test(new URL(u).pathname)) &&
          u.startsWith(origin),
      );
      return Promise.resolve({ id: this.startJob(urls, o.tag) });
    }),
    startBatchTracking: vi.fn((urls: string[], o: { tag: string }) => {
      this.enter("startBatchTracking", [urls, o]);
      return Promise.resolve({ id: this.startJob(urls, o.tag) });
    }),
    getBatch: vi.fn((id: string) => {
      this.enter("getBatch", [id]);
      const job = this.jobs.get(id);
      if (!job) throw new FirecrawlError("not_found", "no such job");
      return Promise.resolve(job);
    }),
    getCrawl: vi.fn((id: string) => {
      this.enter("getCrawl", [id]);
      const job = this.jobs.get(id);
      if (!job) throw new FirecrawlError("not_found", "no such job");
      return Promise.resolve(job);
    }),
    scrapeJson: vi.fn((...args: unknown[]) => {
      this.enter("scrapeJson", args);
      return Promise.resolve({ json: this.jsonResult });
    }),
    searchGuides: vi.fn((...args: unknown[]) => {
      this.enter("searchGuides", args);
      return Promise.resolve(this.guides);
    }),
  };
}

export const fake = new FakeFirecrawl();
