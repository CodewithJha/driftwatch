import { describe, expect, it } from "vitest";
import {
  hostOf,
  normalizeUrl,
  rank,
  rankCandidates,
  registrableDomain,
  sameSite,
} from "./normalizeUrl";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { data?: { code?: string } }).data?.code;
  }
  return undefined;
};

describe("normalizeUrl rejects", () => {
  it.each([
    "",
    "   ",
    "x".repeat(2_049),
    "not a url",
    "file:///etc/passwd",
    "ftp://docs.example.com",
    "javascript:alert(1)",
    "data:text/html,hi",
    "gopher://docs.example.com",
    "https://user:pass@docs.example.com",
    "https://docs.example.com:8443",
    "http://docs.example.com:443",
    "http://127.0.0.1",
    "http://[::1]/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://①②⑦.0.0.1/",
    "http://169.254.169.254/latest",
    "http://10.1.2.3",
    "http://172.16.0.1",
    "http://192.168.1.1",
    "http://100.64.0.1",
    "http://0.0.0.0",
    "http://224.0.0.1",
    "http://8.8.8.8",
    "http://localhost",
    "http://app.localhost",
    "http://wiki.internal",
    "http://metadata.google.internal",
    "http://printer.local",
    "http://x.lan",
    "http://x.home.arpa",
    "http://x.corp",
    "http://x.intranet",
    "http://wiki",
    "https://bit.ly/abc",
    "https://t.co/abc",
    `https://${"a".repeat(64)}.example.com`,
  ])("%s", (input) => {
    expect(code(() => normalizeUrl(input))).toBe("INVALID_URL");
  });
});

describe("normalizeUrl canonical form", () => {
  it.each([
    ["HTTPS://Docs.Example.COM/Docs/", "https://docs.example.com/Docs"],
    ["https://docs.example.com", "https://docs.example.com/"],
    ["https://docs.example.com/", "https://docs.example.com/"],
    ["https://docs.example.com./a", "https://docs.example.com/a"],
    ["https://docs.example.com:443/a", "https://docs.example.com/a"],
    ["http://docs.example.com:80/a", "http://docs.example.com/a"],
    ["  https://docs.example.com/a#install  ", "https://docs.example.com/a"],
    ["https://docs.example.com/a?utm_source=x&b=1&a=2&ref=y", "https://docs.example.com/a?a=2&b=1"],
    ["https://docs.example.com/a/b/../c", "https://docs.example.com/a/c"],
    ["https://docs.example.com/a/%2e%2e/c", "https://docs.example.com/c"],
    ["https://bücher.example/a", "https://xn--bcher-kva.example/a"],
  ])("%s", (input, out) => {
    expect(normalizeUrl(input)).toBe(out);
  });

  it("is stable: normalizing the output changes nothing", () => {
    const once = normalizeUrl("https://Docs.Example.com/a/?b=2&utm_x=1&a=1#h");
    expect(normalizeUrl(once)).toBe(once);
  });
});

describe("registrable domain", () => {
  it.each([
    ["docs.convex.dev", "convex.dev"],
    ["convex.dev", "convex.dev"],
    ["a.b.example.com", "example.com"],
    ["foo.github.io", "foo.github.io"],
    ["docs.foo.github.io", "foo.github.io"],
    ["app.vercel.app", "app.vercel.app"],
    ["www.example.co.uk", "example.co.uk"],
  ])("%s -> %s", (host, out) => {
    expect(registrableDomain(host)).toBe(out);
  });

  it("does not treat tenants of a shared suffix as one site", () => {
    expect(sameSite("a.github.io", "b.github.io")).toBe(false);
    expect(sameSite("docs.convex.dev", "convex.dev")).toBe(true);
    expect(hostOf("https://docs.convex.dev/x")).toBe("docs.convex.dev");
  });
});

describe("rank", () => {
  const u = (p: string) => `https://docs.example.com${p}`;
  it("scores path signals", () => {
    expect(rank({ url: u("/changelog") })).toBe(5);
    expect(rank({ url: u("/release-notes/2026") })).toBe(5);
    expect(rank({ url: u("/guides/migrating-to-v2") })).toBe(4);
    expect(rank({ url: u("/changelog/breaking") })).toBe(9);
    expect(rank({ url: u("/blog/2026/new") })).toBe(2);
    expect(rank({ url: u("/blog/hello") })).toBe(0);
    expect(rank({ url: u("/intro") })).toBe(0);
  });
  it("adds one for words in the title or description", () => {
    expect(rank({ url: u("/intro"), title: "What is new: Release Notes" })).toBe(1);
    expect(rank({ url: u("/intro"), description: "How to upgrade" })).toBe(1);
  });
  it("penalises depth over 4 and large api reference folders", () => {
    expect(rank({ url: u("/a/b/c/d/changelog") })).toBe(2);
    expect(rank({ url: u("/a/b/c/d") })).toBe(0);
    expect(rank({ url: u("/api/foo"), siblings: 41 })).toBe(-5);
    expect(rank({ url: u("/api/foo"), siblings: 40 })).toBe(0);
  });
});

describe("rankCandidates", () => {
  it("keeps positive scores, best first, shorter path breaks ties, dedupes", () => {
    const links = [
      { url: "https://d.example.com/docs/changelog" },
      { url: "https://d.example.com/changelog" },
      { url: "https://d.example.com/changelog" },
      { url: "https://d.example.com/migrate", title: "Migration" },
      { url: "https://d.example.com/intro" },
    ];
    expect(rankCandidates(links, 12).map((c) => [c.url, c.rankScore])).toEqual([
      ["https://d.example.com/migrate", 5],
      ["https://d.example.com/changelog", 5],
      ["https://d.example.com/docs/changelog", 5],
    ]);
  });
  it("caps at the limit and returns nothing when no link scores", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      url: `https://d.example.com/changelog/${i}`,
    }));
    expect(rankCandidates(many, 12)).toHaveLength(12);
    expect(rankCandidates([{ url: "https://d.example.com/intro" }], 12)).toEqual([]);
  });
  it("applies the sibling penalty to large api folders", () => {
    const api = Array.from({ length: 45 }, (_, i) => ({ url: `https://d.example.com/api/fn${i}` }));
    const out = rankCandidates(
      [
        ...api,
        { url: "https://d.example.com/api/changelog" },
        { url: "https://d.example.com/changelog" },
      ],
      12,
    );
    expect(out.map((c) => c.url)).toEqual(["https://d.example.com/changelog"]);
  });
});
