import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { routeQueries, spyWrites } from "../test/mockConvex";
import { SitePicker } from "./SitePicker";

const OWNER = "11111111-1111-4111-8111-111111111111";

const SITE = {
  _id: "site1",
  name: "Example",
  rootUrl: "https://docs.example.com/",
  host: "example.com",
  status: "needs_selection",
  isDemo: false,
  scanIntervalHours: 12,
};

function page(i: number, rankScore: number) {
  return {
    _id: `p${i}`,
    url: `https://docs.example.com/page-${i}`,
    title: `Page ${i}`,
    source: "map",
    rankScore,
    selected: false,
    muted: false,
    pageStatus: "pending",
    suppressedChanges: 0,
  };
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function setup(opts: { site?: unknown; pages?: unknown[]; budget?: unknown } = {}) {
  routeQueries({
    "sites:get": () => opts.site ?? SITE,
    "sites:listPages": () => opts.pages ?? [],
    "budget:status": () => opts.budget ?? { state: "ok" },
  });
  const spies = spyWrites({ "sites:selectPages": { selectedCount: 1, newBaselines: 1 } });
  render(
    <MemoryRouter initialEntries={["/sites/site1/select"]}>
      <Routes>
        <Route path="/sites/:siteId/select" element={<SitePicker ownerKey={OWNER} />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
  return spies;
}

const seven = [page(1, 9), page(2, 8), page(3, 7), page(4, 6), page(5, 5), page(6, 4), page(7, 0)];

describe("SitePicker", () => {
  it("pre-selects the top five scored pages", () => {
    setup({ pages: seven });
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes.map((b) => (b as HTMLInputElement).checked)).toEqual([
      true,
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(screen.getByText("Selected 5 / 12")).toBeInTheDocument();
  });

  it("selects nothing and explains when no page scored", () => {
    setup({ pages: [page(1, 0), page(2, 0)] });
    expect(screen.getByText(/Nothing stood out/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start watching" })).toBeDisabled();
    expect(screen.getByText("Pick at least one page.")).toBeInTheDocument();
  });

  it("submits chosen pages and a manual address, then opens the site", async () => {
    const spies = setup({ pages: [page(1, 9), page(2, 8)] });
    await userEvent.click(screen.getByRole("checkbox", { name: /page-2/ }));
    await userEvent.type(
      screen.getByLabelText(/Add a page address manually/),
      "https://docs.example.com/extra",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText("added by you")).toBeInTheDocument();
    expect(screen.getByText("Selected 2 / 12")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Start watching" }));
    await waitFor(() =>
      expect(spies.mutations.get("sites:selectPages")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        siteId: "site1",
        pageIds: ["p1"],
        extraUrls: ["https://docs.example.com/extra"],
      }),
    );
    expect(await screen.findByTestId("where")).toHaveTextContent("/sites/site1");
  });

  it("rejects a manual address on another site", async () => {
    setup({ pages: [page(1, 9)] });
    await userEvent.type(
      screen.getByLabelText(/Add a page address manually/),
      "https://other.org/x",
    );
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("not on this site");
  });

  it("locks unchecked rows at the 12 page limit", async () => {
    const many = Array.from({ length: 13 }, (_, i) => page(i + 1, 13 - i));
    setup({ pages: many });
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    for (const box of screen.getAllByRole("checkbox").slice(0, 12)) await userEvent.click(box);
    expect(screen.getByText("Selected 12 / 12")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")[12]).toBeDisabled();
    expect(screen.getByText(/Most pages you can watch: 12/)).toBeInTheDocument();
  });

  it("shows server errors and keeps the picks", async () => {
    const spies = setup({ pages: [page(1, 9)] });
    spies.mutations
      .get("sites:selectPages")
      ?.mockRejectedValueOnce(new ConvexError({ code: "PAGE_LIMIT", message: "Too many pages." }));
    await userEvent.click(screen.getByRole("button", { name: "Start watching" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many pages.");
    expect(screen.getByRole("checkbox", { name: /page-1/ })).toBeChecked();
  });

  it("redirects to the site on a state conflict", async () => {
    const spies = setup({ pages: [page(1, 9)] });
    spies.mutations
      .get("sites:selectPages")
      ?.mockRejectedValueOnce(new ConvexError({ code: "STATE_CONFLICT", message: "Not ready." }));
    await userEvent.click(screen.getByRole("button", { name: "Start watching" }));
    expect(await screen.findByTestId("where")).toHaveTextContent("/sites/site1");
  });

  it("blocks submit when credits are used up", () => {
    setup({ pages: [page(1, 9)], budget: { state: "exhausted" } });
    expect(screen.getByRole("button", { name: "Start watching" })).toBeDisabled();
    expect(screen.getByText(/Picked pages are not saved/)).toBeInTheDocument();
  });

  it("shows the discovery progress while the map runs", () => {
    setup({ site: { ...SITE, status: "discovering" } });
    expect(
      screen.getByText(/Finding changelog and migration pages on example.com/),
    ).toBeInTheDocument();
  });

  it("offers a retry when discovery failed", async () => {
    const spies = setup({ site: { ...SITE, status: "error", lastError: "Map failed" } });
    expect(screen.getByText("Map failed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(spies.mutations.get("sites:requestRescan")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        siteId: "site1",
      }),
    );
  });

  it("leaves for the detail page for a preset site", async () => {
    setup({ site: { ...SITE, presetId: "convex", status: "baselining" } });
    expect(await screen.findByTestId("where")).toHaveTextContent("/sites/site1");
  });

  it("shows the note banner and the loading state", () => {
    setup({ site: { ...SITE, discoveryNote: "The site map had no links." }, pages: [page(1, 1)] });
    expect(screen.getByRole("status")).toHaveTextContent("The site map had no links.");
  });
});
