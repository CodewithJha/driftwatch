import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routeQueries } from "../test/mockConvex";
import { BudgetPanel } from "./BudgetPanel";

const OWNER = "11111111-1111-4111-8111-111111111111";

const BUDGET = {
  cap: 1000,
  reserve: 150,
  used: 412,
  spendable: 438,
  state: "ok",
  softTarget: 600,
  overSoftTarget: false,
  searchesToday: 2,
  searchCap: 6,
  dailyCap: 85,
  creditsToday: 20,
  dayKey: "2026-12-15",
  dailyRemaining: 65,
  extractsToday: 1,
  limits: {
    ownerAddsPerDay: 2,
    globalAddsPerDay: 10,
    globalAddsToday: 3,
    maxPagesPerSite: 5,
    maxWatchedPages: 40,
    watchedPages: 12,
  },
};

const SITES = [
  { _id: "a", name: "Small", creditsSpent: 3 },
  { _id: "b", name: "Big", creditsSpent: 40 },
  { _id: "c", name: "Unused", creditsSpent: 0 },
];

function show(budget: unknown, sites: unknown = SITES) {
  routeQueries({ "budget:status": () => budget, "sites:list": () => sites });
  render(<BudgetPanel ownerKey={OWNER} />);
}

describe("BudgetPanel", () => {
  it("lists the public limits and how much of them is used", () => {
    show(BUDGET);
    expect(screen.getByText("3 of 10 today")).toBeVisible();
    expect(screen.getByText("12 of 40")).toBeVisible();
    expect(screen.getByText("up to 5")).toBeVisible();
    expect(screen.getByText("2 a day")).toBeVisible();
  });

  it("describes the pool in text and in the meter", () => {
    show(BUDGET);
    expect(
      screen.getByRole("img", {
        name: "412 of 1,000 credits used. 150 held in reserve. 438 spendable.",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("412 of 1,000")).toBeInTheDocument();
    expect(screen.getByText("2 of 6")).toBeInTheDocument();
    expect(screen.getByText("not yet")).toBeInTheDocument();
    expect(screen.getByText(/Everything is on/)).toBeInTheDocument();
  });

  it("does not say everything is on when the daily cap is reached", () => {
    show({ ...BUDGET, creditsToday: 85, dailyRemaining: 0 });
    expect(screen.queryByText(/Everything is on/)).not.toBeInTheDocument();
    expect(screen.getByText(/daily credit limit is reached/i)).toBeInTheDocument();
  });

  it("shows the exhausted state when the total cap is reached", () => {
    show({ ...BUDGET, used: 850, spendable: 0, state: "exhausted", dailyRemaining: 0 });
    expect(screen.queryByText(/Everything is on/)).not.toBeInTheDocument();
    expect(screen.getByText(/Credits are used up/)).toBeInTheDocument();
  });

  it("shows the daily guard and what is left today", () => {
    show(BUDGET);
    expect(screen.getByText(/Credits today \(2026-12-15 UTC\)/)).toBeInTheDocument();
    expect(screen.getByText(/65 of 85 credits left today/)).toBeInTheDocument();
    expect(screen.getByText(/1 analysis so far/)).toBeInTheDocument();
  });

  it("says when the daily limit is reached", () => {
    show({ ...BUDGET, creditsToday: 85, dailyRemaining: 0 });
    expect(screen.getByText(/daily limit of 85 credits is reached/)).toBeInTheDocument();
  });

  it("ranks credits by site and hides sites with none", () => {
    show(BUDGET);
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Big40", "Small3"]);
  });

  it.each([
    ["slow", /every 24 hours instead of 12/],
    ["manual_only", /Automatic scans have stopped/],
    ["exhausted", /Credits are used up/],
    ["paused", /paused by the operator/],
  ])("explains the %s state", (state, text) => {
    show({ ...BUDGET, state, spendable: 100 });
    expect(screen.getByText(text, { selector: ".state-line" })).toBeInTheDocument();
  });

  it("notes the soft target once passed", () => {
    show({ ...BUDGET, used: 650, spendable: 200, overSoftTarget: true });
    expect(screen.getByText(/Past the 600 credit target/)).toBeInTheDocument();
  });

  it("never shows negative spendable credits", () => {
    show({ ...BUDGET, used: 900, spendable: -50, state: "exhausted" });
    expect(screen.getByRole("img")).toHaveAccessibleName(/0 spendable/);
  });

  it("shows a loading state", () => {
    routeQueries({ "budget:status": () => undefined, "sites:list": () => undefined });
    render(<BudgetPanel ownerKey={OWNER} />);
    expect(screen.getByLabelText("Loading credit usage")).toHaveAttribute("aria-busy", "true");
  });

  it("shows the empty credits-by-site line", () => {
    show(BUDGET, []);
    expect(screen.getByText("No site has used credits yet.")).toBeInTheDocument();
  });
});
