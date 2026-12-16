// DEMO DATA ONLY. Invented sites and changes used when VITE_DEMO_DATA=1 so the
// UI can be viewed without a backend. None of this is imported by production
// builds: the demo module is only reachable through the alias in vite.config.ts.
import type { Id } from "../../convex/_generated/dataModel";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const now = Date.now();

const id = <T extends string>(prefix: string, n: number) =>
  `${prefix}${String(n).padStart(8, "0")}` as Id<T & "sites">;

export type Sev = "high" | "medium" | "low";
type ItemKind = "breaking" | "deprecation" | "new_api" | "behavior_change" | "docs_only";

type Item = {
  kind: ItemKind;
  severity: Sev;
  title: string;
  affectedApi?: string;
  versionFrom?: string;
  versionTo?: string;
  removalDate?: string;
  evidenceQuote: string;
  suggestedFix?: string;
};

type SiteSeed = {
  n: number;
  name: string;
  rootUrl: string;
  pages: number;
  selected: number;
  credits: number;
  scanAgoMin: number;
};

const SITE_SEEDS: SiteSeed[] = [
  {
    n: 1,
    name: "Ledgerly API",
    rootUrl: "https://docs.ledgerly.dev",
    pages: 42,
    selected: 12,
    credits: 96,
    scanAgoMin: 14,
  },
  {
    n: 2,
    name: "Postwave Email",
    rootUrl: "https://postwave.example/docs",
    pages: 31,
    selected: 9,
    credits: 64,
    scanAgoMin: 41,
  },
  {
    n: 3,
    name: "Nimbus Cloud CLI",
    rootUrl: "https://nimbus.example/changelog",
    pages: 8,
    selected: 8,
    credits: 38,
    scanAgoMin: 95,
  },
  {
    n: 4,
    name: "Tidepool Auth",
    rootUrl: "https://tidepool.example/docs/auth",
    pages: 24,
    selected: 10,
    credits: 52,
    scanAgoMin: 180,
  },
  {
    n: 5,
    name: "Kestrel Search",
    rootUrl: "https://kestrel.example/docs",
    pages: 19,
    selected: 7,
    credits: 21,
    scanAgoMin: 300,
  },
];

const SITE_ID = (n: number) => id<"sites">("demosite", n);

export const demoSites = SITE_SEEDS.map((s) => ({
  _id: SITE_ID(s.n),
  name: s.name,
  rootUrl: s.rootUrl,
  host: new URL(s.rootUrl).host,
  status: "watching" as const,
  isDemo: true,
  presetId: undefined as string | undefined,
  pageCount: s.pages,
  selectedCount: s.selected,
  lastScanAt: now - s.scanAgoMin * MIN,
  nextScanAt: now + (360 - s.scanAgoMin) * MIN,
  scanLockUntil: undefined as number | undefined,
  lastScanStatus: "done" as const,
  lastError: undefined as string | undefined,
  creditsSpent: s.credits,
  unreadChanges: 0,
}));

type ChangeSeed = {
  n: number;
  site: number;
  path: string;
  agoMin: number;
  kind: "breaking" | "deprecation" | "removed" | "behavior_change" | "new_api" | "docs_only";
  severity: Sev;
  title: string;
  summary: string;
  items: Item[];
  relevant: boolean;
  acknowledged?: boolean;
  alert: "none" | "sent" | "failed" | "pending" | "skipped";
  diff: string;
  links?: { url: string; title: string; description?: string }[];
};

const CHANGES: ChangeSeed[] = [
  {
    n: 1,
    site: 1,
    path: "/api/charges/create",
    agoMin: 22,
    kind: "breaking",
    severity: "high",
    title: "charges.create now requires an idempotency key",
    summary:
      "Requests to POST /v3/charges without an Idempotency-Key header are rejected with 422 starting v3.8. The amount field is renamed to amount_minor.",
    relevant: true,
    alert: "sent",
    items: [
      {
        kind: "breaking",
        severity: "high",
        title: "Idempotency-Key header is mandatory",
        affectedApi: "POST /v3/charges",
        versionFrom: "v3.7",
        versionTo: "v3.8",
        evidenceQuote: "Requests without an Idempotency-Key header are rejected with 422.",
        suggestedFix:
          "Generate a UUID per charge attempt and send it as the Idempotency-Key header.",
      },
      {
        kind: "breaking",
        severity: "high",
        title: "amount renamed to amount_minor",
        affectedApi: "charges.create(amount)",
        versionFrom: "v3.7",
        versionTo: "v3.8",
        evidenceQuote: "The amount parameter is now amount_minor and must be an integer.",
        suggestedFix: "Rename the field and pass integer minor units, for example 1999 for 19.99.",
      },
      {
        kind: "new_api",
        severity: "low",
        title: "charges.preview added",
        affectedApi: "POST /v3/charges/preview",
        evidenceQuote: "Use charges.preview to validate a request without moving money.",
      },
    ],
    links: [
      {
        url: "https://docs.ledgerly.dev/migrate/v3-8",
        title: "Migrating to v3.8",
        description: "Step by step upgrade notes for the charges endpoints.",
      },
      { url: "https://docs.ledgerly.dev/guides/idempotency", title: "Idempotency keys explained" },
    ],
    diff: `--- a/api/charges/create
+++ b/api/charges/create
@@ -14,12 +14,15 @@
 ## Create a charge

 Creates a new charge against a stored payment method.
-
-| Parameter | Type    | Required |
-| amount    | integer | yes      |
+
+Requests without an Idempotency-Key header are rejected with 422.
+
+| Parameter    | Type    | Required |
+| amount_minor | integer | yes      |
 | currency  | string  | yes      |
 | source    | string  | yes      |
-Retries are safe for 24 hours when you resend the same body.
+The amount parameter is now amount_minor and must be an integer.
+Use charges.preview to validate a request without moving money.
 
 ### Errors
 | 422 | validation_failed |`,
  },
  {
    n: 2,
    site: 2,
    path: "/api/v2/send",
    agoMin: 85,
    kind: "deprecation",
    severity: "medium",
    title: "v2 send endpoint deprecated, sunset on March 1",
    summary:
      "POST /v2/send is deprecated in favour of /v3/messages. The v2 endpoint stops accepting traffic on 2027-03-01.",
    relevant: true,
    alert: "sent",
    items: [
      {
        kind: "deprecation",
        severity: "medium",
        title: "POST /v2/send sunset",
        affectedApi: "POST /v2/send",
        versionFrom: "v2",
        versionTo: "v3",
        removalDate: "2027-03-01",
        evidenceQuote: "The v2 send endpoint will stop accepting requests on March 1, 2027.",
        suggestedFix: "Switch to POST /v3/messages and map to to recipients[].",
      },
    ],
    links: [{ url: "https://postwave.example/docs/migrate-v3", title: "Move from v2 to v3" }],
    diff: `--- a/api/v2/send
+++ b/api/v2/send
@@ -1,9 +1,12 @@
 # Send a message
+> **Deprecated.** Use POST /v3/messages instead.
+
+The v2 send endpoint will stop accepting requests on March 1, 2027.

 POST https://api.postwave.example/v2/send

 | Field   | Type   |
-| to      | string |
+| to      | string (single recipient) |
 | subject | string |`,
  },
  {
    n: 3,
    site: 3,
    path: "/changelog/2.40",
    agoMin: 190,
    kind: "behavior_change",
    severity: "medium",
    title: "nimbus deploy no longer prompts when --yes is set in CI",
    summary:
      "Deploys skip the interactive confirmation whenever CI=true. Scripts that relied on the prompt aborting now proceed.",
    relevant: false,
    alert: "skipped",
    items: [
      {
        kind: "behavior_change",
        severity: "medium",
        title: "Confirmation prompt skipped in CI",
        affectedApi: "nimbus deploy",
        versionFrom: "2.39",
        versionTo: "2.40",
        evidenceQuote: "When CI=true, nimbus deploy proceeds without asking for confirmation.",
      },
      {
        kind: "new_api",
        severity: "low",
        title: "--dry-run flag",
        affectedApi: "nimbus deploy --dry-run",
        evidenceQuote: "Added --dry-run to print the plan without applying it.",
      },
    ],
    diff: `--- a/changelog/2.40
+++ b/changelog/2.40
@@ -3,6 +3,10 @@
 ## 2.40.0

-- Faster cold starts for edge functions.
+- Faster cold starts for edge functions (about 30% on average).
+- When CI=true, nimbus deploy proceeds without asking for confirmation.
+- Added --dry-run to print the plan without applying it.
 - Fixed a crash when the config file is empty.`,
  },
  {
    n: 4,
    site: 4,
    path: "/docs/auth/tokens",
    agoMin: 340,
    kind: "removed",
    severity: "high",
    title: "Legacy session tokens page removed",
    summary:
      "The page documenting opaque session tokens was deleted. Opaque tokens stopped working at the end of November.",
    relevant: true,
    acknowledged: true,
    alert: "failed",
    items: [
      {
        kind: "breaking",
        severity: "high",
        title: "Opaque session tokens no longer accepted",
        affectedApi: "Authorization: Session <token>",
        removalDate: "2026-11-30",
        evidenceQuote: "Opaque session tokens are no longer accepted. Use signed JWTs.",
        suggestedFix: "Exchange stored sessions for JWTs via /oauth/token before upgrading.",
      },
    ],
    diff: `--- a/docs/auth/tokens
+++ b/docs/auth/tokens
@@ -1,8 +1,4 @@
-# Session tokens
-
-Tidepool issues opaque session tokens at sign in.
-Send them as: Authorization: Session <token>
-
-Tokens last 30 days.
+# Tokens
+
+Opaque session tokens are no longer accepted. Use signed JWTs.`,
  },
  {
    n: 5,
    site: 5,
    path: "/docs/query-dsl",
    agoMin: 520,
    kind: "breaking",
    severity: "medium",
    title: "fuzziness default changed from AUTO to 0",
    summary: "Queries are now exact by default. Add fuzziness explicitly to keep typo tolerance.",
    relevant: false,
    alert: "none",
    items: [
      {
        kind: "behavior_change",
        severity: "medium",
        title: "Default fuzziness is 0",
        affectedApi: "search(query.fuzziness)",
        versionFrom: "1.9",
        versionTo: "2.0",
        evidenceQuote: "The default value of fuzziness is now 0 (exact match).",
        suggestedFix: 'Pass fuzziness: "AUTO" on queries that depend on typo tolerance.',
      },
    ],
    diff: `--- a/docs/query-dsl
+++ b/docs/query-dsl
@@ -40,7 +40,7 @@
 ### fuzziness

 Controls typo tolerance for match queries.
-The default value of fuzziness is AUTO.
+The default value of fuzziness is now 0 (exact match).
 Accepted values: 0, 1, 2, AUTO.`,
  },
  {
    n: 6,
    site: 1,
    path: "/api/webhooks",
    agoMin: 1700,
    kind: "behavior_change",
    severity: "medium",
    title: "Webhook retries shortened to 48 hours",
    summary: "Failed webhook deliveries are retried for 48 hours instead of 72.",
    relevant: true,
    alert: "sent",
    items: [
      {
        kind: "behavior_change",
        severity: "medium",
        title: "Retry window cut to 48 hours",
        affectedApi: "webhook delivery",
        evidenceQuote: "Failed deliveries are retried for up to 48 hours.",
      },
    ],
    diff: `--- a/api/webhooks
+++ b/api/webhooks
@@ -22,5 +22,5 @@
 ## Retries

-Failed deliveries are retried for up to 72 hours.
+Failed deliveries are retried for up to 48 hours.
 Backoff is exponential, capped at 1 hour.`,
  },
  {
    n: 7,
    site: 2,
    path: "/docs/limits",
    agoMin: 2200,
    kind: "new_api",
    severity: "low",
    title: "Batch send endpoint added",
    summary: "POST /v3/batch accepts up to 500 messages per request.",
    relevant: false,
    alert: "none",
    items: [
      {
        kind: "new_api",
        severity: "low",
        title: "POST /v3/batch",
        affectedApi: "POST /v3/batch",
        evidenceQuote: "POST /v3/batch accepts up to 500 messages per request.",
      },
    ],
    diff: `--- a/docs/limits
+++ b/docs/limits
@@ -8,3 +8,4 @@
 Rate limit: 50 requests per second per key.
+POST /v3/batch accepts up to 500 messages per request.`,
  },
  {
    n: 8,
    site: 3,
    path: "/docs/install",
    agoMin: 3300,
    kind: "docs_only",
    severity: "low",
    title: "Install page reworded",
    summary: "Wording and layout changes only. No commands or flags changed.",
    relevant: false,
    alert: "none",
    items: [],
    diff: `--- a/docs/install
+++ b/docs/install
@@ -1,4 +1,4 @@
-# Getting nimbus on your machine
+# Install nimbus
 Run the installer for your platform.`,
  },
];

const hostPath = (url: string) => url;

export const demoChanges = CHANGES.map((c) => {
  const site = SITE_SEEDS.find((s) => s.n === c.site)!;
  const pageUrl = hostPath(site.rootUrl.replace(/\/(docs|changelog)$/, "") + c.path);
  return {
    seed: c,
    list: {
      _id: id<"changes">("demochg", c.n),
      siteId: SITE_ID(c.site),
      siteName: site.name,
      pageUrl,
      origin: "seed" as const,
      kind: c.kind,
      severity: c.severity,
      title: c.title,
      summary: c.summary,
      extractionStatus: "ok" as const,
      detectedAt: now - c.agoMin * MIN,
      relevant: c.relevant,
      acknowledged: c.acknowledged ?? false,
      alertState: c.alert,
    },
  };
});

export function demoChangeDetail(changeId: string) {
  const entry = demoChanges.find((c) => c.list._id === changeId);
  if (!entry) return null;
  const { seed: c, list } = entry;
  const site = demoSites.find((s) => s._id === list.siteId)!;
  const failed = c.alert === "failed";
  return {
    change: {
      ...list,
      _creationTime: list.detectedAt,
      pageId: id<"pages">("demopage", c.n),
      ownerKey: "system",
      items: c.items,
      droppedItems: 0,
      extractionAttempts: 1,
      diffPreview: "",
      diffTruncated: false,
      migrationLinks: c.links ?? [],
      searchText: "",
    },
    diffText: c.diff,
    diffJson: undefined as unknown,
    diffExpired: false,
    page: {
      _id: id<"pages">("demopage", c.n),
      url: list.pageUrl,
      title: c.title,
      muted: false,
      pageStatus: "ok",
    },
    site: { _id: site._id, name: site.name, rootUrl: site.rootUrl, isOwner: true },
    relevant: list.relevant,
    acknowledged: list.acknowledged,
    alerts:
      c.alert === "none"
        ? []
        : [
            {
              _id: id<"alerts">("demoalrt", c.n),
              channelType: "slack" as const,
              target: "#platform-alerts",
              status: c.alert,
              attempts: failed ? 3 : 1,
              externalUrl: c.alert === "sent" ? "https://example.com/demo-message" : undefined,
              skipReason: c.alert === "skipped" ? "below severity threshold" : undefined,
              error: failed ? "channel_not_found" : undefined,
              sentAt: c.alert === "sent" ? list.detectedAt + MIN : undefined,
            },
          ],
  };
}

export const demoBudget = {
  cap: 1000,
  reserve: 100,
  used: 271,
  spendable: 629,
  state: "ok",
  softTarget: 700,
  overSoftTarget: false,
  searchesToday: 3,
  searchCap: 20,
  dailyCap: 120,
  creditsToday: 37,
  dayKey: new Date(now).toISOString().slice(0, 10),
  dailyRemaining: 83,
  extractsToday: 5,
  lastRollupAt: now - 3 * HOUR,
  limits: {
    ownerAddsPerDay: 2,
    globalAddsPerDay: 10,
    globalAddsToday: 3,
    maxPagesPerSite: 5,
    maxWatchedPages: 40,
    watchedPages: 12,
  },
};

export const demoChannels = [
  {
    _id: id<"alertChannels">("demochan", 1),
    type: "slack" as const,
    target: "#platform-alerts",
    connection: "active" as const,
    enabled: true,
    alertsToday: 4,
  },
  {
    _id: id<"alertChannels">("demochan", 2),
    type: "github" as const,
    target: "acme/payments-service",
    connection: "pending" as const,
    enabled: true,
    alertsToday: 0,
  },
];

export function demoPages(siteId: string) {
  const site = demoSites.find((s) => s._id === siteId);
  if (!site) return [];
  const paths = [
    "/api/overview",
    "/api/changelog",
    "/api/errors",
    "/api/webhooks",
    "/guides/upgrading",
    "/api/rate-limits",
  ];
  return paths.map((p, i) => ({
    _id: id<"pages">("demopg", i + 1),
    url: site.rootUrl + p,
    title: p.slice(1).replace("/", " / "),
    source: "preset" as const,
    rankScore: 90 - i * 11,
    selected: i < 5,
    muted: i === 4,
    pageStatus: "ok" as const,
    visibility: "visible",
    lastCheckedAt: site.lastScanAt,
    lastChangedAt: now - (i + 1) * DAY,
    suppressedChanges: 0,
    lastError: undefined as string | undefined,
  }));
}

export function demoRuns(siteId: string) {
  const site = demoSites.find((s) => s._id === siteId);
  if (!site) return [];
  return [0, 1, 2, 3].map((i) => ({
    _id: id<"scanRuns">("demorun", i + 1),
    trigger: i === 2 ? ("manual" as const) : ("cron" as const),
    status: "done" as const,
    startedAt: (site.lastScanAt ?? now) - i * 6 * HOUR,
    finishedAt: (site.lastScanAt ?? now) - i * 6 * HOUR + 40_000,
    pagesTotal: site.selectedCount,
    appliedCount: site.selectedCount,
    counts: {
      new: 0,
      changed: i === 0 ? 1 : 0,
      same: site.selectedCount - (i === 0 ? 1 : 0),
      removed: 0,
      error: 0,
    },
    creditsEstimated: site.selectedCount,
    creditsReported: site.selectedCount,
    error: undefined as string | undefined,
  }));
}
