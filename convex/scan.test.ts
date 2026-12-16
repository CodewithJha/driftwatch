import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "./_generated/api";
import type { FunctionArgs } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  insertChange,
  insertOwner,
  insertPage,
  insertRun,
  insertSite,
  newT,
  scheduledNames,
  type T,
} from "./test/fixtures.helper";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
});
afterEach(() => vi.useRealTimers());

const DIFF = [
  "@@ -1,2 +1,2 @@",
  "-The scheduled function argument size is 8 MiB.",
  "+The scheduled function argument size is 4 MiB.",
].join("\n");

type Result = FunctionArgs<typeof internal.scan.applyPageResult>["result"];
function applyArgs(result: Record<string, unknown>): Result {
  return result as Result;
}
const ok = (o: Record<string, unknown> = {}) =>
  applyArgs({
    ok: true,
    changeStatus: "changed",
    contentHash: "h1",
    contentLength: 900,
    excerpt: "excerpt text",
    dedupeKey: "dk1",
    diffText: DIFF,
    ...o,
  });

async function world(pagePatch = {}, sitePatch = {}, runPatch = {}) {
  const t = newT();
  await insertOwner(t);
  const siteId = await insertSite(t, sitePatch);
  const pageId = await insertPage(t, siteId, pagePatch);
  const runId = await insertRun(t, siteId, runPatch);
  return { t, siteId, pageId, runId };
}
const apply = (
  t: T,
  runId: Id<"scanRuns">,
  pageId: Id<"pages">,
  result: Result,
  mode: "scan" | "baseline" = "scan",
) => t.mutation(internal.scan.applyPageResult, { runId, pageId, mode, result });
const page = (t: T, id: Id<"pages">) => t.run((ctx) => ctx.db.get(id));
const run = (t: T, id: Id<"scanRuns">) => t.run((ctx) => ctx.db.get(id));
const all = <K extends "changes" | "snapshots" | "changeDiffs">(
  t: T,
  table: K,
): Promise<Doc<K>[]> => t.run((ctx) => ctx.db.query(table).collect());

describe("scan.applyPageResult", () => {
  it("is a no-op when the run is not running", async () => {
    const { t, pageId, runId } = await world();
    await t.run((ctx) => ctx.db.patch(runId, { status: "done" }));
    expect(await apply(t, runId, pageId, ok())).toEqual({
      outcome: "error",
      needsExtraction: false,
    });
    expect(await all(t, "changes")).toHaveLength(0);
    expect((await page(t, pageId))!.lastContentHash).toBe("h0");
  });

  it("ignores a page that belongs to another site", async () => {
    const { t, runId } = await world();
    const other = await insertSite(t, { rootUrl: "https://docs.other.com/" });
    const foreign = await insertPage(t, other);
    expect((await apply(t, runId, foreign, ok())).outcome).toBe("error");
    expect((await run(t, runId))!.appliedCount).toBe(0);
  });

  describe("failures", () => {
    it("counts an error and keeps the page status until the third", async () => {
      const { t, pageId, runId } = await world();
      const r = await apply(
        t,
        runId,
        pageId,
        applyArgs({ ok: false, statusCode: 500, error: "HTTP 500" }),
      );
      expect(r).toEqual({ outcome: "error", needsExtraction: false });
      expect(await page(t, pageId)).toMatchObject({
        consecutiveErrors: 1,
        pageStatus: "ok",
        lastError: "HTTP 500",
      });
      expect(await run(t, runId)).toMatchObject({ appliedCount: 1, counts: { error: 1 } });
    });

    it("marks the page error on the third consecutive failure", async () => {
      const { t, pageId, runId } = await world({ consecutiveErrors: 2 });
      await apply(t, runId, pageId, applyArgs({ ok: false, statusCode: 500, error: "HTTP 500" }));
      expect(await page(t, pageId)).toMatchObject({ consecutiveErrors: 3, pageStatus: "error" });
      expect(await all(t, "changes")).toHaveLength(0);
    });

    it.each([404, 410])(
      "marks the page removed and records a removed change on the third %i",
      async (code) => {
        const { t, pageId, runId } = await world({ consecutiveErrors: 2 });
        await apply(
          t,
          runId,
          pageId,
          applyArgs({ ok: false, statusCode: code, error: `HTTP ${code}` }),
        );
        expect((await page(t, pageId))!.pageStatus).toBe("removed");
        const [c] = await all(t, "changes");
        expect(c).toMatchObject({
          kind: "removed",
          severity: "high",
          extractionStatus: "skipped",
          title: "Page removed: /changelog",
        });
      },
    );

    it("does not remove a page on two 404s", async () => {
      const { t, pageId, runId } = await world({ consecutiveErrors: 1 });
      await apply(t, runId, pageId, applyArgs({ ok: false, statusCode: 404, error: "HTTP 404" }));
      expect((await page(t, pageId))!.pageStatus).toBe("ok");
      expect(await all(t, "changes")).toHaveLength(0);
    });

    it("truncates long error text", async () => {
      const { t, pageId, runId } = await world();
      await apply(t, runId, pageId, applyArgs({ ok: false, error: "x".repeat(800) }));
      expect((await page(t, pageId))!.lastError).toHaveLength(500);
    });
  });

  describe("baseline", () => {
    it("stores hash and length, writes a baseline snapshot and never a change", async () => {
      const { t, pageId, runId } = await world({
        pageStatus: "pending",
        lastContentHash: undefined,
        lastContentLength: undefined,
      });
      const r = await apply(
        t,
        runId,
        pageId,
        ok({ changeStatus: "new", title: "Changelog" }),
        "baseline",
      );
      expect(r).toEqual({ outcome: "baseline", needsExtraction: false });
      expect(await page(t, pageId)).toMatchObject({
        pageStatus: "ok",
        lastContentHash: "h1",
        lastContentLength: 900,
        title: "Changelog",
        visibility: "visible",
      });
      expect(await all(t, "changes")).toHaveLength(0);
      expect(await all(t, "snapshots")).toMatchObject([
        { kind: "baseline", contentHash: "h1", excerpt: "excerpt text" },
      ]);
      expect(await run(t, runId)).toMatchObject({ appliedCount: 1, counts: { new: 1 } });
    });

    it("treats a changed result in baseline mode as a baseline, not a change", async () => {
      const { t, pageId, runId } = await world({
        pageStatus: "pending",
        lastContentHash: undefined,
      });
      expect((await apply(t, runId, pageId, ok(), "baseline")).outcome).toBe("baseline");
      expect(await all(t, "changes")).toHaveLength(0);
    });

    it("does not write a second baseline snapshot on a later run", async () => {
      const { t, siteId, pageId, runId } = await world({
        pageStatus: "pending",
        lastContentHash: undefined,
      });
      await apply(t, runId, pageId, ok({ changeStatus: "new" }), "baseline");
      await t.mutation(internal.scan.finishRun, { runId, status: "done" });
      vi.setSystemTime(Date.now() + 3_600_000);
      const run2 = await insertRun(t, siteId);
      await apply(t, run2, pageId, ok({ changeStatus: "new" }), "baseline");
      expect(await all(t, "snapshots")).toHaveLength(1);
    });

    it("treats new in scan mode as a baseline", async () => {
      const { t, pageId, runId } = await world();
      expect((await apply(t, runId, pageId, ok({ changeStatus: "new" }))).outcome).toBe("baseline");
      expect(await all(t, "changes")).toHaveLength(0);
      expect(await run(t, runId)).toMatchObject({ counts: { new: 1 } });
    });

    it("stores the canonical url for a same-site redirect", async () => {
      const { t, pageId, runId } = await world({ pageStatus: "pending" });
      await apply(
        t,
        runId,
        pageId,
        ok({ changeStatus: "new", finalUrl: "https://docs.example.com/new-changelog" }),
        "baseline",
      );
      expect((await page(t, pageId))!.canonicalUrl).toBe("https://docs.example.com/new-changelog");
    });
  });

  describe("redirects", () => {
    it.each([
      "https://evil.com/x",
      "http://169.254.169.254/latest",
      "https://docs.other.example.org/p",
    ])("rejects a redirect to %s as a page error", async (finalUrl) => {
      const { t, pageId, runId } = await world();
      const r = await apply(t, runId, pageId, ok({ changeStatus: "changed", finalUrl }));
      expect(r.outcome).toBe("error");
      expect(await page(t, pageId)).toMatchObject({
        lastError: "redirect target rejected",
        consecutiveErrors: 1,
      });
      expect(await all(t, "changes")).toHaveLength(0);
    });

    it("allows a redirect inside the same registrable domain", async () => {
      const { t, pageId, runId } = await world();
      const r = await apply(
        t,
        runId,
        pageId,
        ok({ finalUrl: "https://www.example.com/changelog" }),
      );
      expect(r.outcome).toBe("changed");
    });

    it("keeps preset sites on their allowed hosts", async () => {
      const { t, pageId, runId } = await world(
        {},
        { presetId: "convex", host: "convex.dev", ownerKey: "system" },
      );
      expect(
        (await apply(t, runId, pageId, ok({ finalUrl: "https://stack.convex.dev/x" }))).outcome,
      ).toBe("error");
    });
  });

  describe("same", () => {
    it("updates lastCheckedAt and clears errors", async () => {
      const { t, pageId, runId } = await world({ consecutiveErrors: 2, lastError: "old" });
      const r = await apply(t, runId, pageId, ok({ changeStatus: "same" }));
      expect(r.outcome).toBe("same");
      const p = (await page(t, pageId))!;
      expect(p).toMatchObject({ consecutiveErrors: 0, pageStatus: "ok", lastContentHash: "h0" });
      expect(p.lastCheckedAt).toBeDefined();
      expect(p).not.toHaveProperty("lastError");
      expect(await run(t, runId)).toMatchObject({ counts: { same: 1 }, appliedCount: 1 });
      expect(await all(t, "changes")).toHaveLength(0);
    });
  });

  describe("removed", () => {
    it("marks the page removed and inserts a high removed change with an empty diff and a snapshot", async () => {
      const { t, pageId, runId } = await world();
      const r = await apply(
        t,
        runId,
        pageId,
        ok({ changeStatus: "removed", diffText: undefined, contentHash: "e" }),
      );
      expect(r).toMatchObject({ outcome: "removed", needsExtraction: false });
      expect(r.changeId).toBeDefined();
      expect((await page(t, pageId))!.pageStatus).toBe("removed");
      expect(await all(t, "changes")).toMatchObject([
        { kind: "removed", severity: "high", extractionStatus: "skipped" },
      ]);
      expect(await all(t, "changeDiffs")).toMatchObject([{ diffText: "" }]);
      expect(await all(t, "snapshots")).toMatchObject([{ kind: "scan", changeStatus: "removed" }]);
      expect(await run(t, runId)).toMatchObject({ counts: { removed: 1 } });
    });
  });

  describe("changed", () => {
    it("inserts a provisional change, its diff and a scan snapshot, and asks for extraction", async () => {
      const { t, siteId, pageId, runId } = await world();
      const r = await apply(
        t,
        runId,
        pageId,
        ok({
          diffJson: {
            files: [
              {
                chunks: [
                  {
                    changes: [
                      { type: "add", content: "+The scheduled function argument size is 4 MiB." },
                    ],
                  },
                ],
              },
            ],
          },
        }),
      );
      expect(r).toMatchObject({ outcome: "changed", needsExtraction: true });
      const [c] = await all(t, "changes");
      expect(c).toMatchObject({
        _id: r.changeId,
        siteId,
        pageId,
        runId,
        ownerKey: "11111111-1111-4111-8111-111111111111",
        origin: "scan",
        kind: "other",
        severity: "low",
        title: "Content changed on /changelog",
        summary: "",
        extractionStatus: "pending",
        extractionAttempts: 0,
        dedupeKey: "dk1",
        diffTruncated: false,
        migrationLinks: [],
        items: [],
      });
      expect(c!.diffPreview).toContain("4 MiB");
      expect(c!.searchText).toContain("4 MiB");
      const [d] = await all(t, "changeDiffs");
      expect(d).toMatchObject({ changeId: c!._id });
      expect(d!.diffJson).toBeDefined();
      expect(await all(t, "snapshots")).toMatchObject([
        { kind: "scan", changeStatus: "changed", contentHash: "h1" },
      ]);
      const p = (await page(t, pageId))!;
      expect(p).toMatchObject({
        lastContentHash: "h1",
        lastContentLength: 900,
        consecutiveErrors: 0,
        pageStatus: "ok",
      });
      expect(p.lastChangedAt).toBeDefined();
      expect(await run(t, runId)).toMatchObject({ counts: { changed: 1 } });
    });

    it("copies the site owner and names to the change, and uses demo origin on demo sites", async () => {
      const { t, pageId, runId } = await world({}, { isDemo: true, name: "Demo" });
      await apply(t, runId, pageId, ok());
      expect((await all(t, "changes"))[0]).toMatchObject({
        origin: "demo",
        siteName: "Demo",
        pageUrl: "https://docs.example.com/changelog",
      });
    });

    it.each([
      ["The v1 endpoint was removed", "high"],
      ["The v1 endpoint is deprecated in favour of v2", "medium"],
      ["Added an example for scheduling jobs", "low"],
    ])("sets the provisional severity from the rules (%s)", async (line, severity) => {
      const { t, pageId, runId } = await world();
      await apply(
        t,
        runId,
        pageId,
        ok({ diffText: `@@ -1 +1 @@\n-old text that was here\n+${line}` }),
      );
      expect((await all(t, "changes"))[0]!.severity).toBe(severity);
    });

    it("suppresses a date-only change: hash updated, no change, counted as same", async () => {
      const { t, pageId, runId } = await world();
      const r = await apply(
        t,
        runId,
        pageId,
        ok({ diffText: "@@ -1 +1 @@\n-Last updated: 2026-12-01\n+Last updated: 2026-12-15" }),
      );
      expect(r).toEqual({ outcome: "suppressed", needsExtraction: false });
      expect(await page(t, pageId)).toMatchObject({
        suppressedChanges: 1,
        lastContentHash: "h1",
        lastContentLength: 900,
      });
      expect(await all(t, "changes")).toHaveLength(0);
      expect(await run(t, runId)).toMatchObject({ counts: { same: 1, changed: 0 } });
    });

    it("suppresses a change under 20 characters and a change with no diff text", async () => {
      const a = await world();
      expect(
        (await apply(a.t, a.runId, a.pageId, ok({ diffText: "@@ -1 +1 @@\n-abc\n+abd" }))).outcome,
      ).toBe("suppressed");
      const b = await world();
      expect((await apply(b.t, b.runId, b.pageId, ok({ diffText: undefined }))).outcome).toBe(
        "suppressed",
      );
    });

    it("truncates a huge diff at a hunk boundary and flags it", async () => {
      const { t, pageId, runId } = await world();
      const hunk = (n: number) => `@@ -${n} +${n} @@\n+${"w".repeat(9_000)}`;
      await apply(t, runId, pageId, ok({ diffText: [hunk(1), hunk(2), hunk(3)].join("\n") }));
      const [c] = await all(t, "changes");
      const [d] = await all(t, "changeDiffs");
      expect(c!.diffTruncated).toBe(true);
      expect(d!.diffText.length).toBeLessThanOrEqual(20_000);
      expect(c!.diffPreview.length).toBeLessThanOrEqual(600);
    });

    it("returns the existing change for the same dedupeKey within 24 hours", async () => {
      const { t, siteId, pageId, runId } = await world();
      const first = await apply(t, runId, pageId, ok());
      await t.mutation(internal.scan.finishRun, { runId, status: "done" });
      vi.setSystemTime(Date.now() + 3_600_000);
      const run2 = await insertRun(t, siteId);
      await t.run((ctx) => ctx.db.patch(pageId, { lastContentHash: "h0" }));
      const second = await apply(t, run2, pageId, ok());
      expect(second).toEqual({
        outcome: "duplicate",
        changeId: first.changeId,
        needsExtraction: true,
      });
      expect(await all(t, "changes")).toHaveLength(1);
      expect(await run(t, run2)).toMatchObject({ counts: { changed: 1 } });
    });

    it("reports needsExtraction false for a duplicate whose extraction finished", async () => {
      const { t, siteId, pageId, runId } = await world();
      const first = await apply(t, runId, pageId, ok());
      await t.run((ctx) => ctx.db.patch(first.changeId!, { extractionStatus: "ok" }));
      await t.mutation(internal.scan.finishRun, { runId, status: "done" });
      vi.setSystemTime(Date.now() + 3_600_000);
      await t.run((ctx) => ctx.db.patch(pageId, { lastContentHash: "h0" }));
      const second = await apply(t, await insertRun(t, siteId), pageId, ok());
      expect(second).toMatchObject({ outcome: "duplicate", needsExtraction: false });
    });

    it("creates a new change for the same dedupeKey after 24 hours", async () => {
      const { t, siteId, pageId, runId } = await world();
      await apply(t, runId, pageId, ok());
      await t.mutation(internal.scan.finishRun, { runId, status: "done" });
      vi.setSystemTime(Date.now() + 25 * 3_600_000);
      const second = await apply(t, await insertRun(t, siteId), pageId, ok({ contentHash: "h2" }));
      expect(second.outcome).toBe("changed");
      expect(await all(t, "changes")).toHaveLength(2);
    });

    it("flags a much shorter page as suspect without updating the hash", async () => {
      const { t, pageId, runId } = await world({ lastContentLength: 1000 });
      const r = await apply(t, runId, pageId, ok({ contentLength: 299, statusCode: 200 }));
      expect(r).toEqual({ outcome: "suspect", needsExtraction: false });
      expect(await page(t, pageId)).toMatchObject({
        lastContentHash: "h0",
        lastContentLength: 1000,
        lastError: "suspect: short content",
      });
      expect(await all(t, "changes")).toHaveLength(0);
      expect(await run(t, runId)).toMatchObject({ counts: { error: 1 } });
    });

    it("does not flag a page at exactly 30% of the previous length, nor a non-200 status", async () => {
      const a = await world({ lastContentLength: 1000 });
      expect(
        (await apply(a.t, a.runId, a.pageId, ok({ contentLength: 300, statusCode: 200 }))).outcome,
      ).toBe("changed");
      const b = await world({ lastContentLength: 1000 });
      expect(
        (await apply(b.t, b.runId, b.pageId, ok({ contentLength: 100, statusCode: 203 }))).outcome,
      ).toBe("changed");
    });

    it("treats a restored page as same when its hash equals the stored hash", async () => {
      const { t, pageId, runId } = await world({ lastError: "suspect: short content" });
      const r = await apply(t, runId, pageId, ok({ contentHash: "h0" }));
      expect(r.outcome).toBe("same");
      expect(await all(t, "changes")).toHaveLength(0);
      expect(await page(t, pageId)).not.toHaveProperty("lastError");
    });
  });

  describe("visibility", () => {
    it("records a low change when a visible page becomes hidden", async () => {
      const { t, pageId, runId } = await world({ visibility: "visible" });
      const r = await apply(t, runId, pageId, ok({ changeStatus: "same", visibility: "hidden" }));
      expect(r).toMatchObject({ outcome: "hidden", needsExtraction: false });
      expect((await page(t, pageId))!.visibility).toBe("hidden");
      expect(await all(t, "changes")).toMatchObject([
        {
          severity: "low",
          kind: "other",
          extractionStatus: "skipped",
          summary: "Page is no longer linked from the site",
        },
      ]);
    });

    it("also treats an unset visibility as visible", async () => {
      const { t, pageId, runId } = await world();
      expect(
        (await apply(t, runId, pageId, ok({ changeStatus: "same", visibility: "hidden" }))).outcome,
      ).toBe("hidden");
    });

    it("creates two rows for a page that is both changed and hidden, only one needing extraction", async () => {
      const { t, pageId, runId } = await world({ visibility: "visible" });
      const r = await apply(t, runId, pageId, ok({ visibility: "hidden" }));
      expect(r).toMatchObject({ outcome: "changed", needsExtraction: true });
      const rows = await all(t, "changes");
      expect(rows).toHaveLength(2);
      expect(rows.filter((c) => c.extractionStatus === "pending")).toHaveLength(1);
      expect(r.changeId).toBe(rows.find((c) => c.extractionStatus === "pending")!._id);
    });

    it("does not repeat the hidden change while the page stays hidden, and shows it silently again", async () => {
      const { t, siteId, pageId, runId } = await world({ visibility: "hidden" });
      expect(
        (await apply(t, runId, pageId, ok({ changeStatus: "same", visibility: "hidden" }))).outcome,
      ).toBe("same");
      expect(await all(t, "changes")).toHaveLength(0);
      await t.mutation(internal.scan.finishRun, { runId, status: "done" });
      vi.setSystemTime(Date.now() + 3_600_000);
      await apply(
        t,
        await insertRun(t, siteId),
        pageId,
        ok({ changeStatus: "same", visibility: "visible" }),
      );
      expect((await page(t, pageId))!.visibility).toBe("visible");
      expect(await all(t, "changes")).toHaveLength(0);
    });
  });

  describe("replays", () => {
    it("does not double count a same result", async () => {
      const { t, pageId, runId } = await world();
      await apply(t, runId, pageId, ok({ changeStatus: "same" }));
      const again = await apply(t, runId, pageId, ok({ changeStatus: "same" }));
      expect(again.outcome).toBe("same");
      expect(await run(t, runId)).toMatchObject({ appliedCount: 1, counts: { same: 1 } });
    });

    it("returns the duplicate for a replayed change without a second row", async () => {
      const { t, pageId, runId } = await world();
      const first = await apply(t, runId, pageId, ok());
      const again = await apply(t, runId, pageId, ok());
      expect(again).toEqual({
        outcome: "duplicate",
        changeId: first.changeId,
        needsExtraction: true,
      });
      expect(await all(t, "changes")).toHaveLength(1);
      expect(await all(t, "snapshots")).toHaveLength(1);
      expect(await run(t, runId)).toMatchObject({ appliedCount: 1, counts: { changed: 1 } });
    });

    it.each([
      ["baseline", { changeStatus: "new" }, "baseline"],
      ["removed", { changeStatus: "removed" }, "removed"],
    ])("a replayed %s result writes nothing more", async (_n, patch, outcome) => {
      const { t, pageId, runId } = await world();
      await apply(t, runId, pageId, ok(patch));
      const rows = (await all(t, "changes")).length;
      expect((await apply(t, runId, pageId, ok(patch))).outcome).toBe(outcome);
      expect(await all(t, "changes")).toHaveLength(rows);
      expect((await run(t, runId))!.appliedCount).toBe(1);
    });

    it("a replayed failure does not double count", async () => {
      const { t, pageId, runId } = await world();
      const bad = applyArgs({ ok: false, error: "boom" });
      await apply(t, runId, pageId, bad);
      await apply(t, runId, pageId, bad);
      expect(await page(t, pageId)).toMatchObject({ consecutiveErrors: 1 });
      expect(await run(t, runId)).toMatchObject({ appliedCount: 1, counts: { error: 1 } });
    });
  });
});

describe("scan.finishRun and patchRun", () => {
  it("finishes the run, releases the lock and records the site outcome", async () => {
    const { t, siteId, runId } = await world();
    await t.mutation(internal.scan.finishRun, { runId, status: "partial", creditsReported: 4 });
    expect(await run(t, runId)).toMatchObject({ status: "partial", creditsReported: 4 });
    const s = (await t.run((ctx) => ctx.db.get(siteId)))!;
    expect(s).toMatchObject({ lastScanStatus: "partial" });
    expect(s.lastScanAt).toBeDefined();
    expect(s).not.toHaveProperty("activeRunId");
    expect(s).not.toHaveProperty("scanLockUntil");
  });

  it("is idempotent and keeps the first result", async () => {
    const { t, runId } = await world();
    await t.mutation(internal.scan.finishRun, { runId, status: "done" });
    await t.mutation(internal.scan.finishRun, { runId, status: "failed", error: "late" });
    expect(await run(t, runId)).toMatchObject({ status: "done" });
  });

  it("records the error of a failed run on the site and does not release a newer lock", async () => {
    const { t, siteId, runId } = await world();
    const newer = await insertRun(t, siteId, { startedAt: Date.now() + 1 });
    await t.mutation(internal.scan.finishRun, {
      runId,
      status: "failed",
      error: "BUDGET_EXCEEDED",
    });
    const s = (await t.run((ctx) => ctx.db.get(siteId)))!;
    expect(s).toMatchObject({
      lastScanStatus: "failed",
      lastError: "BUDGET_EXCEEDED",
      activeRunId: newer,
    });
  });

  it("starts watching after a successful baseline run, but not after a failed one", async () => {
    const a = await world({}, { status: "baselining" }, { trigger: "baseline" });
    await a.t.mutation(internal.scan.finishRun, { runId: a.runId, status: "done" });
    const s = (await a.t.run((ctx) => ctx.db.get(a.siteId)))!;
    expect(s.status).toBe("watching");
    expect(s.nextScanAt).toBeGreaterThan(Date.now() + 11 * 3_600_000);
    const b = await world({}, { status: "baselining" }, { trigger: "baseline" });
    await b.t.mutation(internal.scan.finishRun, { runId: b.runId, status: "failed", error: "x" });
    expect((await b.t.run((ctx) => ctx.db.get(b.siteId)))!.status).toBe("baselining");
  });

  it("patchRun applies only whitelisted fields to a running run", async () => {
    const { t, runId } = await world();
    await t.mutation(internal.scan.patchRun, {
      runId,
      patch: { batchId: "b1", jobKind: "batch", pagesTotal: 3 },
    });
    expect(await run(t, runId)).toMatchObject({ batchId: "b1", jobKind: "batch", pagesTotal: 3 });
    await t.mutation(internal.scan.finishRun, { runId, status: "done" });
    await t.mutation(internal.scan.patchRun, { runId, patch: { batchId: "b2" } });
    expect((await run(t, runId))!.batchId).toBe("b1");
    await expect(
      t.mutation(internal.scan.patchRun, { runId, patch: { status: "failed" } as never }),
    ).rejects.toThrow();
  });
});

describe("scan.enqueueDueSites", () => {
  const jobs = (t: T) => t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  async function due(t: T, n: number, patch = {}) {
    const ids = [];
    for (let i = 0; i < n; i++) {
      ids.push(
        await insertSite(t, {
          rootUrl: `https://docs.s${i}.com/`,
          nextScanAt: Date.now() - 1_000,
          ...patch,
        }),
      );
    }
    return ids;
  }
  const setBudget = (t: T, patch: Record<string, unknown>) =>
    t.mutation(internal.budget.init, {}).then(() =>
      t.run(async (ctx) => {
        const s = await ctx.db.query("settings").first();
        await ctx.db.patch(s!._id, patch);
      }),
    );

  it("locks each due site, staggers runSite by 35 s and advances nextScanAt", async () => {
    const t = newT();
    const ids = await due(t, 3);
    const before = Date.now();
    expect(await t.mutation(internal.scan.enqueueDueSites, {})).toEqual({
      enqueued: 3,
      skipped: 0,
    });
    const scheduled = (await jobs(t)).filter((j) => j.name === "scanActions:runSite");
    expect(scheduled.map((j) => Math.round((j.scheduledTime - before) / 1000))).toEqual([
      0, 35, 70,
    ]);
    for (const id of ids) {
      const s = (await t.run((ctx) => ctx.db.get(id)))!;
      expect(s.activeRunId).toBeDefined();
      expect(s.nextScanAt).toBeGreaterThan(Date.now() + 11 * 3_600_000);
    }
    const runs = await t.run((ctx) => ctx.db.query("scanRuns").collect());
    expect(runs.every((r) => r.trigger === "cron" && r.status === "running")).toBe(true);
  });

  it("is idempotent: a second tick enqueues nothing", async () => {
    const t = newT();
    await due(t, 2);
    await t.mutation(internal.scan.enqueueDueSites, {});
    expect(await t.mutation(internal.scan.enqueueDueSites, {})).toEqual({
      enqueued: 0,
      skipped: 0,
    });
    expect((await jobs(t)).filter((j) => j.name === "scanActions:runSite")).toHaveLength(2);
  });

  it("picks up sites due within the 5 minute slop but not later ones, and skips demo sites and other states", async () => {
    const t = newT();
    const soon = await insertSite(t, {
      rootUrl: "https://docs.a.com/",
      nextScanAt: Date.now() + 4 * 60_000,
    });
    await insertSite(t, { rootUrl: "https://docs.b.com/", nextScanAt: Date.now() + 6 * 60_000 });
    await insertSite(t, {
      rootUrl: "https://docs.c.com/",
      nextScanAt: Date.now() - 1,
      isDemo: true,
    });
    await insertSite(t, {
      rootUrl: "https://docs.d.com/",
      nextScanAt: Date.now() - 1,
      status: "needs_selection",
    });
    expect(await t.mutation(internal.scan.enqueueDueSites, {})).toEqual({
      enqueued: 1,
      skipped: 0,
    });
    expect((await t.run((ctx) => ctx.db.get(soon)))!.activeRunId).toBeDefined();
  });

  it("skips a site that is already locked", async () => {
    const t = newT();
    const [id] = await due(t, 1);
    await insertRun(t, id!);
    expect(await t.mutation(internal.scan.enqueueDueSites, {})).toEqual({
      enqueued: 0,
      skipped: 1,
    });
  });

  it("does nothing while paused", async () => {
    const t = newT();
    await due(t, 1);
    await setBudget(t, { paused: true });
    expect(await t.mutation(internal.scan.enqueueDueSites, {})).toEqual({
      enqueued: 0,
      skipped: 0,
    });
    expect(await scheduledNames(t)).toEqual([]);
  });

  it("flips due sites to paused_budget when exhausted", async () => {
    const t = newT();
    const [id] = await due(t, 1);
    await setBudget(t, { creditsUsed: 850 });
    expect(await t.mutation(internal.scan.enqueueDueSites, {})).toEqual({
      enqueued: 0,
      skipped: 1,
    });
    expect((await t.run((ctx) => ctx.db.get(id!)))!.status).toBe("paused_budget");
    expect(await scheduledNames(t)).toEqual([]);
  });

  it("enqueues nothing in the manual-only band and leaves statuses alone", async () => {
    const t = newT();
    const [id] = await due(t, 1);
    await setBudget(t, { creditsUsed: 701 });
    expect(await t.mutation(internal.scan.enqueueDueSites, {})).toEqual({
      enqueued: 0,
      skipped: 1,
    });
    expect((await t.run((ctx) => ctx.db.get(id!)))!.status).toBe("watching");
  });

  it("doubles the cadence in the slow band", async () => {
    const t = newT();
    const [id] = await due(t, 1);
    await setBudget(t, { creditsUsed: 560 });
    await t.mutation(internal.scan.enqueueDueSites, {});
    expect((await t.run((ctx) => ctx.db.get(id!)))!.nextScanAt).toBeGreaterThan(
      Date.now() + 23 * 3_600_000,
    );
  });

  it("limits one tick to 50 sites", async () => {
    const t = newT();
    await due(t, 52);
    expect((await t.mutation(internal.scan.enqueueDueSites, {})).enqueued).toBe(50);
  });
});

describe("stale run recovery (scan.sweepStalled)", () => {
  const MIN = 60_000;
  it("resumes a stale run that has a batch once, and extends its lock", async () => {
    const t = newT();
    const siteId = await insertSite(t);
    const runId = await insertRun(t, siteId, { batchId: "b1", startedAt: Date.now() - 25 * MIN });
    await t.run((ctx) => ctx.db.patch(siteId, { scanLockUntil: Date.now() - MIN }));
    expect(await t.mutation(internal.scan.sweepStalled, {})).toEqual({ runs: 1, extractions: 0 });
    expect(await scheduledNames(t)).toEqual(["scanActions:pollBatch"]);
    expect((await t.run((ctx) => ctx.db.get(siteId)))!.scanLockUntil).toBeGreaterThan(Date.now());
    expect((await run(t, runId))!.status).toBe("running");
    expect(await t.mutation(internal.scan.sweepStalled, {})).toEqual({ runs: 0, extractions: 0 });
    expect(await scheduledNames(t)).toHaveLength(1);
  });

  it("fails a stale batch run that is past its overall deadline", async () => {
    const t = newT();
    const siteId = await insertSite(t);
    const runId = await insertRun(t, siteId, { batchId: "b1", startedAt: Date.now() - 31 * MIN });
    await t.mutation(internal.scan.sweepStalled, {});
    expect(await run(t, runId)).toMatchObject({ status: "failed", error: "stale run" });
    expect(await scheduledNames(t)).toEqual([]);
    const s = (await t.run((ctx) => ctx.db.get(siteId)))!;
    expect(s).toMatchObject({ lastScanStatus: "failed" });
    expect(s).not.toHaveProperty("activeRunId");
  });

  it("fails a stale run without a batch and refunds its reservation", async () => {
    const t = newT();
    const siteId = await insertSite(t);
    const runId = await insertRun(t, siteId, { startedAt: Date.now() - 25 * MIN });
    const reserved = await t.mutation(internal.budget.reserve, {
      op: "batchScrape",
      estimate: 5,
      priority: "standard",
      runId,
    });
    expect(reserved.ok).toBe(true);
    if (reserved.ok) await t.run((ctx) => ctx.db.patch(runId, { ledgerId: reserved.ledgerId }));
    await t.mutation(internal.scan.sweepStalled, {});
    expect((await run(t, runId))!.status).toBe("failed");
    const settings = await t.run((ctx) => ctx.db.query("settings").first());
    expect(settings!.creditsUsed).toBe(0);
  });

  it("leaves recent runs alone", async () => {
    const t = newT();
    const siteId = await insertSite(t);
    const runId = await insertRun(t, siteId, { batchId: "b1", startedAt: Date.now() - 5 * MIN });
    expect(await t.mutation(internal.scan.sweepStalled, {})).toEqual({ runs: 0, extractions: 0 });
    expect((await run(t, runId))!.status).toBe("running");
  });

  it("re-queues extractions pending for over 30 minutes, staggered, only below 3 attempts and in the ok budget state", async () => {
    const t = newT();
    const siteId = await insertSite(t);
    const pageId = await insertPage(t, siteId);
    const old = Date.now() - 40 * MIN;
    await insertChange(t, siteId, pageId, { detectedAt: old });
    await insertChange(t, siteId, pageId, { detectedAt: old, extractionAttempts: 3 });
    await insertChange(t, siteId, pageId, { detectedAt: Date.now() - 5 * MIN });
    await insertChange(t, siteId, pageId, { detectedAt: old, extractionStatus: "ok" });
    expect(await t.mutation(internal.scan.sweepStalled, {})).toEqual({ runs: 0, extractions: 1 });
    expect(await scheduledNames(t)).toEqual(["extractActions:extractChange"]);
  });

  it("does not re-queue extractions when the budget is low", async () => {
    const t = newT();
    const siteId = await insertSite(t);
    const pageId = await insertPage(t, siteId);
    await insertChange(t, siteId, pageId, { detectedAt: Date.now() - 40 * MIN });
    await t.mutation(internal.budget.init, {});
    await t.run(async (ctx) => {
      const s = await ctx.db.query("settings").first();
      await ctx.db.patch(s!._id, { creditsUsed: 600 });
    });
    expect((await t.mutation(internal.scan.sweepStalled, {})).extractions).toBe(0);
  });
});
