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

describe("Sites", () => {
  it("lists sites and links to the detail", () => {
    routeQueries({ "sites:list": () => [SITE] });
    spyWrites();
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    expect(screen.getByRole("link", { name: "Convex" })).toHaveAttribute("href", "/sites/site1");
    expect(screen.getByText("watching")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
  });

  it("shows the empty state", () => {
    routeQueries({ "sites:list": () => [] });
    spyWrites();
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    expect(screen.getByText(/No sites yet/)).toBeInTheDocument();
  });

  it("adds a site by URL", async () => {
    routeQueries({ "sites:list": () => [SITE] });
    const spies = spyWrites({ "sites:add": { siteId: "site2", existing: false } });
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    await userEvent.type(screen.getByLabelText(/Site URL/), "https://docs.example.com/");
    await userEvent.click(screen.getByRole("button", { name: "Add site" }));
    await waitFor(() =>
      expect(spies.mutations.get("sites:add")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        url: "https://docs.example.com/",
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Site added");
  });

  it("adds a preset site", async () => {
    routeQueries({ "sites:list": () => [SITE] });
    const spies = spyWrites({ "sites:add": { siteId: "site3", existing: false } });
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    await userEvent.click(screen.getByRole("radio", { name: /Preset/ }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Preset" }), "firecrawl");
    await userEvent.click(screen.getByRole("button", { name: "Add site" }));
    await waitFor(() =>
      expect(spies.mutations.get("sites:add")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        presetId: "firecrawl",
      }),
    );
  });

  it("surfaces a mutation error", async () => {
    routeQueries({ "sites:list": () => [SITE] });
    const spies = spyWrites();
    renderRoute(<Sites ownerKey={OWNER} />, "/sites", "/sites");
    await userEvent.type(screen.getByLabelText(/Site URL/), "https://invalid.example/");
    const spy = spies.mutations.get("sites:add");
    spy?.mockRejectedValueOnce(new ConvexError({ code: "INVALID_URL", message: "Bad URL" }));
    await userEvent.click(screen.getByRole("button", { name: "Add site" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Bad URL");
  });

  it("requests a rescan from the row", async () => {
    routeQueries({ "sites:list": () => [SITE] });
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
});
