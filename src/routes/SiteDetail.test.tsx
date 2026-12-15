import { screen, waitFor } from "@testing-library/react";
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

function route() {
  routeQueries({
    "sites:get": () => SITE,
    "sites:listPages": () => PAGES,
    "sites:recentRuns": () => RUNS,
  });
}

describe("SiteDetail", () => {
  it("renders pages with the current selection and recent runs", () => {
    route();
    spyWrites();
    renderRoute(<SiteDetail ownerKey={OWNER} />, "/sites/:siteId", "/sites/site1");
    expect(screen.getByRole("heading", { name: "Convex" })).toBeInTheDocument();
    const watch1 = screen.getByRole("checkbox", { name: `watch ${PAGES[0]!.url}` });
    const watch2 = screen.getByRole("checkbox", { name: `watch ${PAGES[1]!.url}` });
    expect(watch1).toBeChecked();
    expect(watch2).not.toBeChecked();
    expect(screen.getByText("baseline")).toBeInTheDocument();
    expect(screen.getByText(/new 2/)).toBeInTheDocument();
  });

  it("saves a changed selection", async () => {
    route();
    const spies = spyWrites({ "sites:selectPages": { selectedCount: 2, newBaselines: 1 } });
    renderRoute(<SiteDetail ownerKey={OWNER} />, "/sites/:siteId", "/sites/site1");
    await userEvent.click(screen.getByRole("checkbox", { name: `watch ${PAGES[1]!.url}` }));
    await userEvent.click(screen.getByRole("button", { name: "Save selection" }));
    await waitFor(() =>
      expect(spies.mutations.get("sites:selectPages")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        siteId: "site1",
        pageIds: ["page1", "page2"],
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Baselining 1 new page");
  });

  it("mutes a page", async () => {
    route();
    const spies = spyWrites();
    renderRoute(<SiteDetail ownerKey={OWNER} />, "/sites/:siteId", "/sites/site1");
    const muteButtons = screen.getAllByRole("button", { name: "Mute" });
    await userEvent.click(muteButtons[0]!);
    await waitFor(() =>
      expect(spies.mutations.get("sites:setPageMuted")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        pageId: "page1",
        muted: true,
      }),
    );
  });
});
