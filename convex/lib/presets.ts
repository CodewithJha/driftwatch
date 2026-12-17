export const DEFAULT_IGNORE_PATTERNS: string[] = [
  "last (updated|modified|reviewed)",
  "\\b(19|20)\\d{2}-\\d{2}-\\d{2}\\b",
  "\\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.? \\d{1,2},? (19|20)\\d{2}\\b",
  "copyright|©|\\(c\\) (19|20)\\d{2}",
  "cookie",
  "edit this page",
  "shields\\.io|\\bbadge\\b",
];

export type Preset = {
  name: string;
  rootUrl: string;
  seedUrls: string[];
  allowedHosts: string[];
};

// Seed paths are starting points. Pages that no longer exist show up as removed or error on the first scan.
export const PRESETS: Record<string, Preset> = {
  convex: {
    name: "Convex",
    rootUrl: "https://docs.convex.dev/",
    seedUrls: [
      "https://docs.convex.dev/production/state/limits",
      "https://docs.convex.dev/scheduling/scheduled-functions",
      "https://docs.convex.dev/production/best-practices",
    ],
    allowedHosts: ["docs.convex.dev", "convex.dev"],
  },
  firecrawl: {
    name: "Firecrawl",
    rootUrl: "https://docs.firecrawl.dev/",
    seedUrls: [
      "https://docs.firecrawl.dev/changelog",
      "https://docs.firecrawl.dev/rate-limits",
      "https://docs.firecrawl.dev/billing",
    ],
    allowedHosts: ["docs.firecrawl.dev", "firecrawl.dev"],
  },
  sentry: {
    name: "Sentry",
    rootUrl: "https://docs.sentry.io/",
    seedUrls: [
      "https://docs.sentry.io/platforms/javascript/migration/",
      "https://docs.sentry.io/product/releases/",
    ],
    allowedHosts: ["docs.sentry.io", "sentry.io"],
  },
  "driftwatch-sample": {
    name: "Driftwatch sample changelog (our own page)",
    rootUrl: "https://codewithjha.github.io/driftwatch/demo-page/changelog.html",
    seedUrls: ["https://codewithjha.github.io/driftwatch/demo-page/changelog.html"],
    allowedHosts: ["codewithjha.github.io"],
  },
  "github-changelog": {
    name: "GitHub Changelog",
    rootUrl: "https://blog.github.com/changelog/",
    seedUrls: ["https://blog.github.com/changelog/"],
    allowedHosts: ["blog.github.com", "github.blog"],
  },
  "vercel-changelog": {
    name: "Vercel Changelog",
    rootUrl: "https://vercel.com/changelog",
    seedUrls: ["https://vercel.com/changelog"],
    allowedHosts: ["vercel.com"],
  },
  "cloudflare-changelog": {
    name: "Cloudflare Changelog",
    rootUrl: "https://developers.cloudflare.com/changelog/",
    seedUrls: ["https://developers.cloudflare.com/changelog/"],
    allowedHosts: ["developers.cloudflare.com"],
  },
  "stripe-changelog": {
    name: "Stripe Changelog",
    rootUrl: "https://docs.stripe.com/changelog",
    seedUrls: ["https://docs.stripe.com/changelog"],
    allowedHosts: ["docs.stripe.com"],
  },
  "firecrawl-changelog": {
    name: "Firecrawl Changelog",
    rootUrl: "https://www.firecrawl.dev/changelog",
    seedUrls: ["https://www.firecrawl.dev/changelog"],
    allowedHosts: ["firecrawl.dev"],
  },
  "linear-changelog": {
    name: "Linear Changelog",
    rootUrl: "https://linear.app/changelog",
    seedUrls: ["https://linear.app/changelog"],
    allowedHosts: ["linear.app"],
  },
  "openai-changelog": {
    name: "OpenAI API Changelog",
    rootUrl: "https://developers.openai.com/changelog",
    seedUrls: ["https://developers.openai.com/changelog"],
    allowedHosts: ["developers.openai.com"],
  },
  "nodejs-blog": {
    name: "Node.js Blog",
    rootUrl: "https://nodejs.org/en/blog",
    seedUrls: ["https://nodejs.org/en/blog"],
    allowedHosts: ["nodejs.org"],
  },
};
