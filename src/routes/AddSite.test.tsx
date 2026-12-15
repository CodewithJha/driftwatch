import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routeQueries, spyWrites } from "../test/mockConvex";
import { AddSite } from "./AddSite";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OK_BUDGET = { state: "ok", used: 1, cap: 1000 };

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function setup(sites: unknown[] = [], budget: unknown = OK_BUDGET) {
  routeQueries({ "sites:list": () => sites, "budget:status": () => budget });
  const spies = spyWrites({ "sites:add": { siteId: "site9", existing: false } });
  render(
    <MemoryRouter initialEntries={["/sites/new"]}>
      <Routes>
        <Route path="/sites/new" element={<AddSite ownerKey={OWNER} />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
  return spies;
}

describe("AddSite", () => {
  it("shows the four steps and the cost line", () => {
    setup();
    const steps = screen.getByRole("list", { name: "Add a site, steps" });
    expect(steps).toHaveTextContent("Source");
    expect(steps).toHaveTextContent("Baseline");
    expect(
      screen.getByText(/1 credit to discover pages and 1 credit per watched page/),
    ).toBeVisible();
  });

  it("adds a URL, sends the normalized form and goes to the picker", async () => {
    const spies = setup();
    await userEvent.type(
      screen.getByLabelText(/Docs or changelog address/),
      "Docs.Example.com/?utm_source=x",
    );
    await userEvent.tab();
    expect(await screen.findByText("Will watch https://docs.example.com/")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Find pages" }));
    await waitFor(() =>
      expect(spies.mutations.get("sites:add")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        url: "https://docs.example.com/",
      }),
    );
    expect(await screen.findByTestId("where")).toHaveTextContent("/sites/site9/select");
  });

  it("refuses a private address without calling the server", async () => {
    const spies = setup();
    await userEvent.type(screen.getByLabelText(/Docs or changelog address/), "http://localhost/x");
    await userEvent.click(screen.getByRole("button", { name: "Find pages" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/localhost/);
    expect(spies.mutations.get("sites:add")).not.toHaveBeenCalled();
  });

  it("opens an existing site instead of the picker", async () => {
    const spies = setup();
    await userEvent.type(screen.getByLabelText(/Docs or changelog address/), "docs.example.com");
    const spy = spies.mutations.get("sites:add");
    spy?.mockResolvedValueOnce({ siteId: "old", existing: true });
    await userEvent.click(screen.getByRole("button", { name: "Find pages" }));
    expect(await screen.findByTestId("where")).toHaveTextContent("/sites/old");
    expect(screen.getByTestId("where").textContent).not.toContain("select");
  });

  it("starts a preset and marks an already watched one as Open", async () => {
    const spies = setup([{ _id: "s1", presetId: "sentry" }]);
    expect(screen.getByRole("button", { name: "Open Sentry" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Watch Convex" }));
    await waitFor(() =>
      expect(spies.mutations.get("sites:add")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        presetId: "convex",
      }),
    );
    expect(await screen.findByTestId("where")).toHaveTextContent("/sites/site9");
  });

  it("locks the form on a quota error", async () => {
    const spies = setup();
    await userEvent.type(screen.getByLabelText(/Docs or changelog address/), "docs.example.com");
    spies.mutations
      .get("sites:add")
      ?.mockRejectedValueOnce(
        new ConvexError({ code: "QUOTA_EXCEEDED", message: "Too many sites today." }),
      );
    await userEvent.click(screen.getByRole("button", { name: "Find pages" }));
    expect(await screen.findByText(/Too many sites today/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Find pages" })).toBeDisabled();
  });

  it("disables adding with a reason when credits are used up", () => {
    setup([], { state: "exhausted", used: 850, cap: 1000 });
    expect(screen.getByRole("button", { name: "Find pages" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Watch Convex" })).toBeDisabled();
    expect(screen.getAllByText(/Credits are used up for now/).length).toBeGreaterThan(0);
  });
});
