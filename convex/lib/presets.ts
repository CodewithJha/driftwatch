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
};
