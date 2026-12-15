import { describe, expect, it } from "vitest";
import { validateExtraction } from "./extractSchema";

const sources = {
  diffText: "+ The /v1/users endpoint is removed on 2026-01-01",
  excerpt: "Other text",
};
const good = {
  kind: "breaking",
  severity: "high",
  title: "Users endpoint removed",
  evidenceQuote: "The /v1/users endpoint is removed",
  affectedApi: "/v1/users",
};

describe("validateExtraction", () => {
  it("keeps items whose quote appears in the diff", () => {
    const r = validateExtraction({ summary: "s", items: [good] }, sources);
    expect(r.items).toHaveLength(1);
    expect(r.dropped).toBe(0);
  });
  it("drops invented quotes", () => {
    const r = validateExtraction(
      { summary: "s", items: [good, { ...good, evidenceQuote: "made up" }] },
      sources,
    );
    expect(r.items).toHaveLength(1);
    expect(r.dropped).toBe(1);
  });
  it("forces docs_only to low and strips unknown keys", () => {
    const r = validateExtraction({ items: [{ ...good, kind: "docs_only", extra: 1 }] }, sources);
    expect(r.items[0]?.severity).toBe("low");
    expect(r.items[0]).not.toHaveProperty("extra");
  });
  it("rejects bad enums and non-object input", () => {
    expect(validateExtraction({ items: [{ ...good, kind: "nope" }] }, sources).items).toEqual([]);
    expect(validateExtraction({ items: [{ ...good, severity: "urgent" }] }, sources).items).toEqual(
      [],
    );
    expect(validateExtraction(null, sources)).toEqual({ summary: "", items: [], dropped: 0 });
    expect(validateExtraction({ items: "x" }, sources).items).toEqual([]);
  });
  it("caps items at 20", () => {
    const items = Array.from({ length: 30 }, () => good);
    const r = validateExtraction({ summary: "s", items }, sources);
    expect(r.items).toHaveLength(20);
    expect(r.dropped).toBe(10);
  });
});
