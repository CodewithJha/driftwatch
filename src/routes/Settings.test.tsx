import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderRoute, routeQueries, spyWrites, type SpySet } from "../test/mockConvex";
import { Settings } from "./Settings";

const OWNER = "11111111-1111-4111-8111-111111111111";

const CHANNEL = {
  _id: "ch1",
  type: "github",
  target: "octo/repo",
  connection: "active",
  enabled: true,
  alertsToday: 2,
};

const BUDGET = {
  cap: 1000,
  reserve: 150,
  used: 412,
  spendable: 438,
  state: "ok",
  softTarget: 600,
  overSoftTarget: false,
  searchesToday: 1,
  searchCap: 6,
  dailyCap: 85,
  creditsToday: 20,
  dayKey: "2026-12-15",
  dailyRemaining: 65,
  extractsToday: 2,
};

function route(channels: unknown[] = [CHANNEL]) {
  routeQueries({
    "notify:channels": () => channels,
    "budget:status": () => BUDGET,
  });
  return spyWrites();
}

describe("Settings", () => {
  it("lists channels and the budget panel", () => {
    route();
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    expect(screen.getByText("octo/repo")).toBeInTheDocument();
    expect(screen.getByText("active")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "enable github octo/repo" })).toBeChecked();
    expect(screen.getByText(/412 \/ 1000/)).toBeInTheDocument();
    expect(screen.getByText(/20 credits/)).toBeInTheDocument();
  });

  it("adds a slack channel", async () => {
    const spies = route([CHANNEL]);
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    await userEvent.selectOptions(screen.getByLabelText(/Type/), "slack");
    await userEvent.type(screen.getByLabelText(/Target/), "#alerts");
    await userEvent.click(screen.getByRole("button", { name: "Add channel" }));
    await waitFor(() =>
      expect(spies.mutations.get("notify:saveChannel")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        type: "slack",
        target: "#alerts",
      }),
    );
  });

  it("starts the connect flow and shows the consent link", async () => {
    const spies: SpySet = route();
    spies.actions.set(
      "notifyActions:startConnect",
      vi.fn(() => Promise.resolve({ redirectUrl: "https://connect.example/abc" })),
    );
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    expect(await screen.findByRole("link", { name: "open consent" })).toHaveAttribute(
      "href",
      "https://connect.example/abc",
    );
  });

  it("refreshes the connection state", async () => {
    const spies = route();
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    const spy = spies.actions.get("notifyActions:refreshConnection");
    expect(spy).toBeDefined();
    spy!.mockResolvedValueOnce({ connection: "pending" });
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("pending")).toBeInTheDocument();
  });

  it("toggles a channel", async () => {
    const spies = route();
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    await userEvent.click(screen.getByRole("checkbox", { name: "enable github octo/repo" }));
    await waitFor(() =>
      expect(spies.mutations.get("notify:setEnabled")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        channelId: "ch1",
        enabled: false,
      }),
    );
  });
});
