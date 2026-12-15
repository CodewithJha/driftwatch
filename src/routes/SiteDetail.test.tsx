import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderRoute, routeQueries, spyWrites } from "../test/mockConvex";
import { SiteDetail } from "./SiteDetail";

const OWNER = "11111111-1111-4111-8111-111111111111";

const SITE = {
  _id: "site1",
  name: "Convex",
  rootUrl: "https://docs.convex.dev/",
  host: "convex.dev",
  status: "needs_selection",
  isDemo: false,
  pageCount: 2,
  selectedCount: 1,
  nextScanAt: 1_734_300_000_000,
  creditsSpent: 1,
  unreadChanges: 0,
  ignorePatterns: [],
  alertAll: false,
  scanIntervalHours: 12,
  discoveryNote: "mapped 2 pages",
};

const PAGES = [
  {
    _id: "page1",
    url: "https://docs.convex.dev/production/state/limits",
    title: "Limits",
    source: "map",
    rankScore: 0.9,
    selected: true,
    muted: false,
    pageStatus: "pending",
    suppressedChanges: 0,
  },
  {
    _id: "page2",
    url: "https://docs.convex.dev/scheduling",
    title: "Scheduling",
    source: "map",
    rankScore: 0.5,
    selected: false,
    muted: false,
    pageStatus: "pending",
    suppressedChanges: 0,
  },
];

const RUNS = [
  {
    _id: "run1",
    trigger: "baseline",
    status: "done",
    startedAt: 1_734_299_000_000,
    counts: { new: 2, same: 0, changed: 0, removed: 0, error: 0 },
    creditsEstimated: 2,
  },
];

const CHANGE = {
  _id: "change0000001",
  siteId: "site1",
  siteName: "Convex",
  pageUrl: "https://docs.convex.dev/production/state/limits",
  title: "Limits tightened",
  summary: "Function timeout lowered.",
  severity: "high",
  kind: "breaking",
  detectedAt: 1_734_299_000_000,
  relevant: true,
  acknowledged: false,
  extractionStatus: "done",
  origin: "scan",
};

type Over = {
  site?: unknown;
  pages?: unknown[];
  runs?: unknown[] | undefined;
  changes?: unknown[];
  budget?: unknown;
};

function route(o: Over = {}) {
  routeQueries({
    "sites:get": () => o.site ?? SITE,
    "sites:listPages": () => o.pages ?? PAGES,
    "sites:recentRuns": () => ("runs" in o ? o.runs : RUNS),
    "budget:status": () => o.budget ?? { state: "ok" },
    "changes:list": () => ({
      results: o.changes ?? [],
      status: "Exhausted",
      loadMore: () => undefined,
    }),
  });
}

function open(tab = "pages", o: Over = {}) {
  route(o);
  const spies = spyWrites({ "sites:selectPages": { selectedCount: 2, newBaselines: 1 } });
  renderRoute(<SiteDetail ownerKey={OWNER} />, "/sites/:siteId", `/sites/site1?tab=${tab}`);
  return spies;
}

describe("SiteDetail", () => {
  it("shows the ledger header and tabs", () => {
    open("changes");
    expect(screen.getByRole("heading", { name: "Convex" })).toBeInTheDocument();
    expect(screen.getByText("Pick pages")).toBeInTheDocument();
    expect(screen.getByText("Choose what to watch.")).toBeInTheDocument();
    const tabs = screen.getByRole("navigation", { name: "Site sections" });
    expect(within(tabs).getByRole("link", { name: "Changes" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(tabs).getByRole("link", { name: "Pages" })).toHaveAttribute(
      "href",
      "/sites/site1?tab=pages",
    );
    expect(screen.getByRole("link", { name: "Choose pages" })).toHaveAttribute(
      "href",
      "/sites/site1/select",
    );
  });

  it("lists changes for the site, or explains the empty log", () => {
    open("changes", { changes: [CHANGE] });
    expect(screen.getByRole("link", { name: "Limits tightened" })).toHaveAttribute(
      "href",
      "/c/change0000001",
    );
  });

  it("explains why a watched site has no changes yet", () => {
    open("changes", { site: { ...SITE, status: "watching" }, changes: [] });
    expect(screen.getByText(/first snapshot does not create entries/)).toBeInTheDocument();
  });

  it("renders pages with the current selection", () => {
    open();
    expect(screen.getByRole("checkbox", { name: `watch ${PAGES[0]!.url}` })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: `watch ${PAGES[1]!.url}` })).not.toBeChecked();
    expect(screen.getByText("Watching 1 of 2")).toBeInTheDocument();
    expect(screen.getByText("not watched")).toBeInTheDocument();
  });

  it("saves a changed selection", async () => {
    const spies = open();
    await userEvent.click(screen.getByRole("checkbox", { name: `watch ${PAGES[1]!.url}` }));
    await userEvent.click(screen.getByRole("button", { name: "Save selection" }));
    await waitFor(() =>
      expect(spies.mutations.get("sites:selectPages")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        siteId: "site1",
        pageIds: ["page1", "page2"],
      }),
    );
    expect(await screen.findByText(/first snapshot of 1 new page/)).toBeInTheDocument();
  });

  it("mutes a page", async () => {
    const spies = open();
    await userEvent.click(screen.getByRole("button", { name: `Mute ${PAGES[0]!.url}` }));
    await waitFor(() =>
      expect(spies.mutations.get("sites:setPageMuted")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        pageId: "page1",
        muted: true,
      }),
    );
  });

  it("makes shared sites read-only", () => {
    open("pages", { site: { ...SITE, presetId: "convex", status: "watching" } });
    expect(screen.getByRole("checkbox", { name: `watch ${PAGES[0]!.url}` })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save selection" })).not.toBeInTheDocument();
    expect(screen.getByText("Shared sites are read-only.")).toBeInTheDocument();
  });

  it("lists recent runs with friendly trigger names and credits", () => {
    open("scans");
    expect(screen.getByText("first snapshot")).toBeInTheDocument();
    expect(screen.getByText(/new 2/)).toBeInTheDocument();
    expect(screen.getByText(/2 est\. credits/)).toBeInTheDocument();
  });

  it("shows read-only settings", () => {
    open("settings", { site: { ...SITE, ignorePatterns: ["cookie"], alertAll: true } });
    expect(screen.getByText("These are set when the site is added.")).toBeInTheDocument();
    expect(screen.getByText("cookie")).toBeInTheDocument();
    expect(screen.getByText("every 12 hours")).toBeInTheDocument();
  });

  it("shows live progress while the first snapshot runs", () => {
    open("pages", {
      site: {
        ...SITE,
        status: "baselining",
        activeRun: {
          _id: "run2",
          status: "running",
          startedAt: Date.now(),
          pagesTotal: 5,
          appliedCount: 3,
          counts: { new: 3, same: 0, changed: 0, removed: 0, error: 0 },
        },
      },
    });
    expect(screen.getByText("Taking the first snapshot: 3 of 5 pages")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Rescan|Scan in progress/ }),
    ).not.toBeInTheDocument();
  });

  it("states that automatic scans stopped when credits run low", () => {
    open("pages", { site: { ...SITE, status: "watching" }, budget: { state: "manual_only" } });
    expect(screen.getByText("Automatic scans stopped")).toBeInTheDocument();
  });

  it("shows a retry when the first step failed", () => {
    open("pages", { site: { ...SITE, status: "error", lastError: "Map failed" }, pages: [] });
    expect(screen.getByText("Map failed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("shows the loading and not-found states", () => {
    routeQueries({
      "sites:get": () => undefined,
      "sites:listPages": () => undefined,
      "sites:recentRuns": () => undefined,
      "budget:status": () => undefined,
    });
    spyWrites();
    const view = renderRoute(<SiteDetail ownerKey={OWNER} />, "/sites/:siteId", "/sites/site1");
    expect(screen.getByLabelText("Loading site")).toBeInTheDocument();
    view.unmount();
    routeQueries({
      "sites:get": () => null,
      "sites:listPages": () => [],
      "sites:recentRuns": () => [],
      "budget:status": () => undefined,
    });
    renderRoute(<SiteDetail ownerKey={OWNER} />, "/sites/:siteId", "/sites/site1");
    expect(screen.getByText("Site not found.")).toBeInTheDocument();
  });
});
