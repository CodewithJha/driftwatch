"use node";

import type { PageResult } from "../firecrawlClient";
import { EXCERPT_CHARS } from "./constants";
import { sha256 } from "./hash";
import { normalizeUrl } from "./normalizeUrl";

export type ApplyResult =
  | {
      ok: true;
      changeStatus: "new" | "same" | "changed" | "removed";
      visibility: "visible" | "hidden";
      previousScrapeAt?: string;
      statusCode?: number;
      finalUrl?: string;
      title?: string;
      contentHash: string;
      contentLength: number;
      excerpt: string;
      dedupeKey: string;
      diffText?: string;
      diffJson?: unknown;
    }
  | { ok: false; statusCode?: number; error: string };

/** Maps a Firecrawl page to the arguments of scan.applyPageResult. Node only (hashing). */
export function toApplyResult(pageId: string, r: PageResult): ApplyResult {
  if (!r.ok) return { ok: false, statusCode: r.statusCode, error: r.error };
  const ct = r.changeTracking;
  if (ct.changeStatus !== "removed" && r.markdown.trim() === "") {
    return { ok: false, statusCode: r.statusCode, error: "empty content" };
  }
  const contentHash = sha256(r.markdown);
  return {
    ok: true,
    changeStatus: ct.changeStatus,
    visibility: ct.visibility,
    ...(ct.previousScrapeAt ? { previousScrapeAt: ct.previousScrapeAt } : {}),
    ...(r.statusCode === undefined ? {} : { statusCode: r.statusCode }),
    ...(r.finalUrl ? { finalUrl: r.finalUrl } : {}),
    ...(r.title ? { title: r.title } : {}),
    contentHash,
    contentLength: r.markdown.length,
    excerpt: r.markdown.slice(0, EXCERPT_CHARS),
    dedupeKey: sha256(`${pageId}:${contentHash}`),
    ...(ct.diff ? { diffText: ct.diff.text, diffJson: ct.diff.json } : {}),
  };
}

const safe = (url: string): string | undefined => {
  try {
    return normalizeUrl(url);
  } catch {
    return undefined;
  }
};

/** Pairs results with target pages by submitted URL, then by redirect target. */
export function matchResults<T extends { _id: string; url: string }>(
  targets: T[],
  results: PageResult[],
): { matched: Map<string, PageResult>; unmatched: PageResult[] } {
  const byUrl = new Map(targets.map((t) => [t.url, t]));
  const matched = new Map<string, PageResult>();
  const unmatched: PageResult[] = [];
  for (const r of results) {
    const keys = [safe(r.url), r.ok && r.finalUrl ? safe(r.finalUrl) : undefined];
    const target = keys.map((k) => (k ? byUrl.get(k) : undefined)).find((t) => t !== undefined);
    if (target && !matched.has(target._id)) matched.set(target._id, r);
    else unmatched.push(r);
  }
  return { matched, unmatched };
}
