import { fail } from "./errors";

const MAX_URL_CHARS = 2_048;
const PRIVATE_SUFFIXES = [".local", ".internal", ".lan", ".home.arpa", ".corp", ".intranet"];
const BLOCKED_HOSTS = new Set(["bit.ly", "t.co", "tinyurl.com", "metadata.google.internal"]);
// Suffixes where one registrable name belongs to many unrelated owners.
const MULTI_TENANT_SUFFIXES = [
  "github.io",
  "vercel.app",
  "netlify.app",
  "pages.dev",
  "readthedocs.io",
  "co.uk",
  "org.uk",
  "com.au",
  "co.jp",
  "co.nz",
  "com.br",
];

const bad = (why: string) => fail("INVALID_URL", why);

function isPrivateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

/** Canonical key for pages.url and sites.rootUrl. Throws INVALID_URL; must stay stable across releases. */
export function normalizeUrl(input: string): string {
  if (typeof input !== "string") throw bad("URL must be a string");
  const raw = input.trim();
  if (raw === "") throw bad("URL is empty");
  if (raw.length > MAX_URL_CHARS) throw bad("URL is too long");
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw bad("URL is not valid");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw bad("Only http and https URLs");
  if (u.username !== "" || u.password !== "") throw bad("URLs with credentials are not allowed");
  if (u.port !== "") throw bad("Custom ports are not allowed");

  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") || host.includes(":")) throw bad("IP addresses are not allowed");
  if (isPrivateIpv4(host)) throw bad("Private addresses are not allowed");
  if (host === "localhost" || host.endsWith(".localhost")) throw bad("localhost is not allowed");
  if (PRIVATE_SUFFIXES.some((s) => host.endsWith(s))) throw bad("Internal hosts are not allowed");
  const labels = host.split(".");
  const tld = labels[labels.length - 1] ?? "";
  if (labels.length < 2 || !(/^[a-z]+$/.test(tld) || /^xn--[a-z0-9-]+$/.test(tld))) {
    throw bad("Host must be a public domain name");
  }
  if (labels.some((l) => l === "" || l.length > 63) || host.length > 253) {
    throw bad("Host is not valid");
  }
  if (BLOCKED_HOSTS.has(host)) throw bad("This host cannot be watched");

  const params = [...u.searchParams.entries()]
    .filter(([k]) => !/^utm_/i.test(k) && k.toLowerCase() !== "ref")
    .sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : av > bv ? 1 : 0) : a < b ? -1 : 1));
  const query = new URLSearchParams(params).toString();
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") || "/" : u.pathname;
  return `${u.protocol}//${host}${path}${query ? `?${query}` : ""}`;
}

/** Registrable domain used for same-site checks (sites.host). */
export function registrableDomain(host: string): string {
  const h = host.toLowerCase().replace(/\.$/, "");
  const labels = h.split(".");
  const suffix = MULTI_TENANT_SUFFIXES.find((s) => h === s || h.endsWith("." + s));
  const take = suffix ? suffix.split(".").length + 1 : 2;
  return labels.slice(-take).join(".");
}

export const hostOf = (normalizedUrl: string): string => new URL(normalizedUrl).hostname;

export const sameSite = (hostA: string, hostB: string): boolean =>
  registrableDomain(hostA) === registrableDomain(hostB);

// ---- candidate ranking (FR-RANK-1) --------------------------------------

const TOP_WORDS = ["changelog", "release-notes", "releases", "whats-new"];
const MIGRATION_WORDS = ["migrat", "upgrade", "breaking", "deprecat"];
const MENTION_WORDS = [...TOP_WORDS, ...MIGRATION_WORDS, "release notes", "what's new"];

export type RankInput = { url: string; title?: string; description?: string; siblings?: number };

export function rank({ url, title, description, siblings = 0 }: RankInput): number {
  const u = new URL(url);
  const path = u.pathname.toLowerCase();
  const depth = path.split("/").filter(Boolean).length;
  let score = 0;
  if (TOP_WORDS.some((w) => path.includes(w))) score += 5;
  if (MIGRATION_WORDS.some((w) => path.includes(w))) score += 4;
  if (path.includes("blog") && /(?:^|[^0-9])(?:19|20)\d{2}(?:[^0-9]|$)/.test(path)) score += 2;
  const text = `${title ?? ""} ${description ?? ""}`.toLowerCase();
  if (MENTION_WORDS.some((w) => text.includes(w))) score += 1;
  if (depth > 4) score -= 3;
  if (path.includes("/api/") && siblings > 40) score -= 5;
  return score;
}

export type Candidate = { url: string; title?: string; rankScore: number };

/** Scores, de-duplicates and keeps the best `limit` links. Only links scoring above 0 qualify. */
export function rankCandidates(
  links: Array<{ url: string; title?: string; description?: string }>,
  limit: number,
): Candidate[] {
  const byUrl = new Map<string, { url: string; title?: string; description?: string }>();
  for (const l of links) if (!byUrl.has(l.url)) byUrl.set(l.url, l);
  const parent = (url: string) => new URL(url).pathname.replace(/\/[^/]*$/, "");
  const siblingCount = new Map<string, number>();
  for (const url of byUrl.keys())
    siblingCount.set(parent(url), (siblingCount.get(parent(url)) ?? 0) + 1);
  return [...byUrl.values()]
    .map((l) => ({
      url: l.url,
      ...(l.title ? { title: l.title } : {}),
      rankScore: rank({ ...l, siblings: (siblingCount.get(parent(l.url)) ?? 1) - 1 }),
      pathLen: new URL(l.url).pathname.length,
    }))
    .filter((c) => c.rankScore > 0)
    .sort((a, b) => b.rankScore - a.rankScore || a.pathLen - b.pathLen || (a.url < b.url ? -1 : 1))
    .slice(0, limit)
    .map((c) => ({ url: c.url, ...(c.title ? { title: c.title } : {}), rankScore: c.rankScore }));
}
