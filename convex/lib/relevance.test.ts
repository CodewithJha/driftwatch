import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { relevant } from "./relevance";

const site = "s1" as Id<"sites">;
const other = "s2" as Id<"sites">;
const change = {
  siteId: site,
  title: "Scheduler limit lowered",
  items: [{ affectedApi: "ctx.scheduler.runAfter" }],
  searchText: "argument size",
  diffPreview: "-8 MiB +4 MiB",
};

describe("relevant", () => {
  it("is false without a stack or for a site outside it", () => {
    expect(relevant(change, null)).toBe(false);
    expect(relevant(change, { items: [{ siteId: other, keywords: [] }] })).toBe(false);
  });
  it("is true for a stack entry without keywords", () => {
    expect(relevant(change, { items: [{ siteId: site, keywords: [] }] })).toBe(true);
  });
  it("matches keywords in title, affected api, search text or preview, case-insensitively", () => {
    const stack = (k: string) => ({ items: [{ siteId: site, keywords: [k] }] });
    expect(relevant(change, stack("SCHEDULER LIMIT"))).toBe(true);
    expect(relevant(change, stack("runafter"))).toBe(true);
    expect(relevant(change, stack("argument"))).toBe(true);
    expect(relevant(change, stack("4 mib"))).toBe(true);
    expect(relevant(change, stack("auth"))).toBe(false);
  });
});
