import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { renderRoute, routeQueries, spyWrites } from "../test/mockConvex";
import { Sites } from "./Sites";

const OWNER = "11111111-1111-4111-8111-111111111111";

const SITE = {
  _id: "site1",
  name: "Convex",
  rootUrl: "https://docs.convex.dev/",
  host: "convex.dev",
  status: "watching",
  isDemo: false,
  pageCount: 3,
  selectedCount: 2,
  nextScanAt: 1_734_300_000_000,
  creditsSpent: 12,
  unreadChanges: 4,
  lastScanAt: 1_734_299_000_000,
  lastScanStatus: "done",
};
const OK_BUDGET = { state: "ok", used: 1, cap: 1000 };

function route(sites: unknown[], budget: unknown = OK_BUDGET) {
  routeQueries({ "sites:list": () => sites, "budget:status": () => budget });
}

describe("Sites", () => {
  it("lists sites and links to the detail", () => {
    route([SITE]);
    spyWrites();
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    expect(screen.getByRole("link", { name: "Convex" })).toHaveAttribute("href", "/sites/site1");
    expect(screen.getByText("Watching")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "4 unread changes" })).toHaveAttribute(
      "href",
      "/?site=site1",
    );
    expect(screen.getByRole("link", { name: "Add a site" })).toHaveAttribute("href", "/sites/new");
  });

  it("splits yours from shared and sorts by unread", () => {
    route([
      { ...SITE, _id: "a", name: "Quiet", unreadChanges: 0 },
      { ...SITE, _id: "b", name: "Loud", unreadChanges: 9 },
      { ...SITE, _id: "c", name: "Preset", presetId: "convex" },
    ]);
    spyWrites();
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    const yours = screen.getByRole("region", { name: "Yours" });
    const names = [...yours.querySelectorAll(".site-name")].map((n) => n.textContent);
    expect(names).toEqual(["Loud", "Quiet"]);
    expect(screen.getByRole("region", { name: "Shared" })).toHaveTextContent("Preset");
  });

  it("shows the loading state", () => {
    routeQueries({ "sites:list": () => undefined, "budget:status": () => OK_BUDGET });
    spyWrites();
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    expect(screen.getByLabelText("Loading sites")).toHaveAttribute("aria-busy", "true");
  });

  it("shows the empty state", () => {
    route([]);
    spyWrites();
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    expect(screen.getByText(/No sites yet/)).toBeInTheDocument();
  });

  it("offers page picking for a site that needs selection", () => {
    route([{ ...SITE, status: "needs_selection" }]);
    spyWrites();
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    expect(screen.getByRole("link", { name: "Pick pages" })).toHaveAttribute(
      "href",
      "/sites/site1/select",
    );
  });

  it("requests a rescan from the row", async () => {
    route([SITE]);
    const spies = spyWrites({ "sites:requestRescan": { runId: "run1" } });
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    await userEvent.click(screen.getByRole("button", { name: "Rescan now" }));
    await waitFor(() =>
      expect(spies.mutations.get("sites:requestRescan")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        siteId: "site1",
      }),
    );
    expect(await screen.findByText("scan scheduled")).toBeInTheDocument();
  });

  it("disables rescan with a reason when credits are used up", () => {
    route([SITE], { state: "exhausted", used: 850, cap: 1000 });
    spyWrites();
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    expect(screen.getByRole("button", { name: "Rescan now" })).toBeDisabled();
    expect(screen.getByText("Credits are used up for now.")).toBeInTheDocument();
  });

  it("shows a cooldown after a refused rescan", async () => {
    route([SITE]);
    const spies = spyWrites();
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    spies.mutations
      .get("sites:requestRescan")
      ?.mockRejectedValueOnce(
        new ConvexError({ code: "COOLDOWN", message: "Wait", retryAfterMs: 42_000 }),
      );
    await userEvent.click(screen.getByRole("button", { name: "Rescan now" }));
    expect(await screen.findByText("Rescan available in 42 s")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rescan now" })).toBeDisabled();
  });
});
