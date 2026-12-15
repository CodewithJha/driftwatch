import { describe, expect, it } from "vitest";
import {
  pairLines,
  parseDiffJson,
  parseUnifiedDiff,
  sanitizeLine,
  segmentHunk,
  type DiffLine,
} from "./diffModel";

describe("parseUnifiedDiff", () => {
  it("numbers lines from the hunk header and strips markers", () => {
    const [h] = parseUnifiedDiff("@@ -10,2 +10,2 @@\n keep\n-old\n+new\n");
    expect(h?.lines).toEqual([
      { kind: "ctx", oldNo: 10, newNo: 10, text: "keep" },
      { kind: "del", oldNo: 11, text: "old" },
      { kind: "add", newNo: 11, text: "new" },
    ]);
  });

  it("never throws on text without hunks", () => {
    const hunks = parseUnifiedDiff("just words\nmore words");
    expect(hunks).toHaveLength(1);
    expect(hunks[0]?.lines.every((l) => l.kind === "ctx")).toBe(true);
    expect(parseUnifiedDiff("")).toEqual([]);
  });
});

describe("parseDiffJson", () => {
  it("reads the Firecrawl shape and treats unknown types as context", () => {
    const hunks = parseDiffJson({
      files: [
        {
          chunks: [
            {
              content: "@@ -1 +1 @@",
              changes: [
                { type: "del", ln: 1, content: "-a" },
                { type: "add", ln: 1, content: "+b" },
                { type: "weird", content: " c" },
              ],
            },
          ],
        },
      ],
    });
    expect(hunks?.[0]?.header).toBe("@@ -1 +1 @@");
    expect(hunks?.[0]?.lines.map((l) => l.kind)).toEqual(["del", "add", "ctx"]);
    expect(hunks?.[0]?.lines[1]?.text).toBe("b");
  });

  it("returns null for other shapes", () => {
    expect(parseDiffJson([{ op: "replace" }])).toBeNull();
    expect(parseDiffJson({ files: [{ chunks: [{ changes: [{}] }] }] })).toBeNull();
  });
});

describe("segmentHunk and pairLines", () => {
  const ctx = (n: number): DiffLine => ({ kind: "ctx", oldNo: n, newNo: n, text: `c${n}` });

  it("folds context runs longer than 6, keeping 3 lines beside changes", () => {
    const lines: DiffLine[] = [
      { kind: "del", text: "x" },
      ...Array.from({ length: 10 }, (_, i) => ctx(i)),
      { kind: "add", text: "y" },
    ];
    const segs = segmentHunk({ id: "hunk-0", header: "", lines });
    const fold = segs.find((s) => s.type === "fold");
    expect(fold?.lines).toHaveLength(4);
    expect(segs.filter((s) => s.type === "lines")).toHaveLength(2);
  });

  it("keeps short context runs inline", () => {
    const segs = segmentHunk({
      id: "h",
      header: "",
      lines: Array.from({ length: 6 }, (_, i) => ctx(i)),
    });
    expect(segs).toHaveLength(1);
    expect(segs[0]?.type).toBe("lines");
  });

  it("pairs deletions with following additions and leaves blanks", () => {
    const rows = pairLines([
      { kind: "del", text: "a" },
      { kind: "del", text: "b" },
      { kind: "add", text: "c" },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.left?.text).toBe("a");
    expect(rows[0]?.right?.text).toBe("c");
    expect(rows[1]?.right).toBeUndefined();
  });
});

describe("sanitizeLine", () => {
  it("makes control and bidi override characters visible", () => {
    expect(sanitizeLine("a\u0001b")).toBe("a\u2426b");
    expect(sanitizeLine("x\u202Ey")).toBe("x<U+202E>y");
  });
});
