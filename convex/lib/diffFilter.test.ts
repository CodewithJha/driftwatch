import { describe, expect, it } from "vitest";
import { addedLines, filterDiff } from "./diffFilter";
import { DEFAULT_IGNORE_PATTERNS } from "./presets";

const hunk = (n: number, lines: string[]) => [`@@ -${n},1 +${n},1 @@`, ...lines].join("\n");
const REAL = "+The scheduled function argument size dropped to 4 MiB";

describe("filterDiff", () => {
  it("keeps a real change", () => {
    const r = filterDiff(
      hunk(1, ["-old limit is eight", REAL]),
      undefined,
      DEFAULT_IGNORE_PATTERNS,
    );
    expect(r.suppressed).toBe(false);
    expect(r.diffText).toContain("4 MiB");
    expect(r.truncated).toBe(false);
  });

  it("suppresses a date-only change", () => {
    const r = filterDiff(
      hunk(1, ["-Last updated: 2026-12-01", "+Last updated: 2026-12-15"]),
      undefined,
      DEFAULT_IGNORE_PATTERNS,
    );
    expect(r.suppressed).toBe(true);
    expect(r.diffText).toBe("");
    expect(r.changedChars).toBe(0);
  });

  it("suppresses when fewer than 20 characters change", () => {
    const r = filterDiff(hunk(1, ["-abc", "+abd"]), undefined, []);
    expect(r.changedChars).toBe(6);
    expect(r.suppressed).toBe(true);
  });

  it("is not suppressed at exactly 20 characters", () => {
    const r = filterDiff(hunk(1, ["+" + "x".repeat(20)]), undefined, []);
    expect(r.changedChars).toBe(20);
    expect(r.suppressed).toBe(false);
  });

  it("drops only the noise hunks and keeps the others", () => {
    const text = [hunk(1, ["+Copyright 2026 Example"]), hunk(50, [REAL])].join("\n");
    const r = filterDiff(text, undefined, DEFAULT_IGNORE_PATTERNS);
    expect(r.diffText).not.toContain("Copyright");
    expect(r.diffText).toContain("4 MiB");
  });

  it("keeps a hunk that mixes noise with a real line", () => {
    const r = filterDiff(
      hunk(1, ["+Last updated: 2026-12-15", REAL]),
      undefined,
      DEFAULT_IGNORE_PATTERNS,
    );
    expect(r.diffText).toContain("Last updated");
    expect(r.diffText).toContain("4 MiB");
  });

  it("ignores invalid patterns and blank-only changes", () => {
    expect(filterDiff(hunk(1, ["+", "-   "]), undefined, ["("]).suppressed).toBe(true);
    expect(filterDiff(hunk(1, [REAL]), undefined, ["("]).suppressed).toBe(false);
  });

  it("ignores diff file headers when counting", () => {
    const r = filterDiff("--- a/x\n+++ b/x\n" + hunk(1, ["+ok"]), undefined, []);
    expect(r.changedChars).toBe(2);
  });

  it("treats a diff with no hunk markers as one hunk", () => {
    const r = filterDiff("-" + "a".repeat(15) + "\n+" + "b".repeat(15), undefined, []);
    expect(r.suppressed).toBe(false);
    expect(r.changedChars).toBe(30);
  });

  it("truncates at the last hunk boundary under 20,000 characters", () => {
    const big = (n: number) => hunk(n, ["+" + String.fromCharCode(97 + (n % 26)).repeat(6_000)]);
    const r = filterDiff([big(1), big(2), big(3), big(4)].join("\n"), undefined, []);
    expect(r.truncated).toBe(true);
    expect(r.diffText.length).toBeLessThanOrEqual(20_000);
    expect(r.diffText.match(/^@@/gm)).toHaveLength(3);
  });

  it("cuts inside a single oversized hunk", () => {
    const r = filterDiff(hunk(1, ["+" + "z".repeat(30_000)]), undefined, []);
    expect(r.truncated).toBe(true);
    expect(r.diffText).toHaveLength(20_000);
  });

  describe("diffJson", () => {
    const json = {
      files: [
        {
          to: "page",
          chunks: [
            { changes: [{ type: "add", content: "+Last updated: 2026-12-15" }] },
            {
              changes: [
                { type: "normal", content: " ctx" },
                { type: "add", content: "+" + REAL.slice(1) },
              ],
            },
          ],
        },
      ],
    };
    it("drops noise chunks and empty files", () => {
      const r = filterDiff(hunk(1, [REAL]), json, DEFAULT_IGNORE_PATTERNS);
      const out = r.diffJson as typeof json;
      expect(out.files[0]!.chunks).toHaveLength(1);
      const noiseOnly = filterDiff(
        hunk(1, ["+Last updated: x"]),
        { files: [{ chunks: [json.files[0]!.chunks[0]] }] },
        DEFAULT_IGNORE_PATTERNS,
      );
      expect((noiseOnly.diffJson as typeof json).files).toHaveLength(0);
    });
    it("omits json over the byte cap and malformed json", () => {
      const huge = {
        files: [{ chunks: [{ changes: [{ type: "add", content: "x".repeat(200_000) }] }] }],
      };
      expect(filterDiff(hunk(1, [REAL]), huge, []).diffJson).toBeUndefined();
      expect(filterDiff(hunk(1, [REAL]), "nope", []).diffJson).toBeUndefined();
      expect(filterDiff(hunk(1, [REAL]), undefined, [])).not.toHaveProperty("diffJson");
    });
  });
});

describe("addedLines", () => {
  it("returns added lines without markers", () => {
    expect(addedLines("+++ b/x\n@@ @@\n-old\n+new one\n+new two")).toBe("new one\nnew two");
  });
});
