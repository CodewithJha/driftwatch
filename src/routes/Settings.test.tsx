import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { afterEach, describe, expect, it, vi } from "vitest";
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
  limits: {
    ownerAddsPerDay: 2,
    globalAddsPerDay: 10,
    globalAddsToday: 3,
    maxPagesPerSite: 5,
    maxWatchedPages: 40,
    watchedPages: 12,
  },
};

function route(channels: unknown[] | "loading" = [CHANNEL]) {
  routeQueries({
    "notify:channels": () => (channels === "loading" ? undefined : channels),
    "budget:status": () => BUDGET,
    "sites:list": () => [],
  });
  return spyWrites();
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Settings channels", () => {
  it("shows a connected channel with its quota", () => {
    route();
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    expect(screen.getByText("octo/repo")).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Enabled: github octo/repo" })).toBeChecked();
    expect(screen.getByText("Alerts today: 2 of 10")).toBeInTheDocument();
  });

  it("shows loading and empty states", () => {
    route("loading");
    const view = renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    expect(screen.getByLabelText("Loading channels")).toHaveAttribute("aria-busy", "true");
    view.unmount();
    route([]);
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    expect(screen.getByText("No alert channels.")).toBeInTheDocument();
    expect(screen.getByText(/Without a channel, changes still appear in your log/)).toBeVisible();
  });

  it("scopes a failing channels query to its section", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    routeQueries({
      "notify:channels": () => {
        throw new Error("boom");
      },
      "budget:status": () => BUDGET,
      "sites:list": () => [],
    });
    spyWrites();
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    expect(screen.getByText("Couldn't load your channels.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Budget and usage" })).toBeInTheDocument();
  });

  it("adds a slack channel", async () => {
    const spies = route([CHANNEL]);
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    await userEvent.selectOptions(screen.getByLabelText(/^Type/), "slack");
    await userEvent.type(screen.getByLabelText(/^Target/), "#alerts");
    await userEvent.click(screen.getByRole("button", { name: "Add channel" }));
    await waitFor(() =>
      expect(spies.mutations.get("notify:saveChannel")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        type: "slack",
        target: "#alerts",
      }),
    );
    expect(await screen.findByText(/Channel saved/)).toBeInTheDocument();
  });

  it("offers Connect for an unconnected channel and blocks enabling", async () => {
    const spies: SpySet = route([{ ...CHANNEL, connection: "none", enabled: false }]);
    const open = vi.fn();
    vi.stubGlobal("open", open);
    spies.actions.set(
      "notifyActions:startConnect",
      vi.fn(() => Promise.resolve({ redirectUrl: "https://connect.example/abc" })),
    );
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    expect(screen.getByRole("checkbox", { name: /Enabled/ })).toBeDisabled();
    expect(screen.getByText("Connect first.")).toBeInTheDocument();
    expect(screen.getByText("Not connected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Connect GitHub" }));
    expect(open).toHaveBeenCalledWith("https://connect.example/abc", "_blank", "noopener");
    expect(await screen.findByRole("link", { name: /Open the approval page/ })).toHaveAttribute(
      "href",
      "https://connect.example/abc",
    );
    vi.unstubAllGlobals();
  });

  it("refuses a consent link that is not https", async () => {
    const spies: SpySet = route([{ ...CHANNEL, connection: "none", enabled: false }]);
    const open = vi.fn();
    vi.stubGlobal("open", open);
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    spies.actions
      .get("notifyActions:startConnect")
      ?.mockResolvedValueOnce({ redirectUrl: "javascript:alert(1)" });
    await userEvent.click(screen.getByRole("button", { name: "Connect GitHub" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not start the connection");
    expect(open).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("explains a connection that is already starting", async () => {
    const spies: SpySet = route([{ ...CHANNEL, connection: "none", enabled: false }]);
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    spies.actions
      .get("notifyActions:startConnect")
      ?.mockRejectedValueOnce(new ConvexError({ code: "STATE_CONFLICT", message: "x" }));
    await userEvent.click(screen.getByRole("button", { name: "Connect GitHub" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already starting");
  });

  it("shows the reason and a Reconnect button for an errored channel", () => {
    route([{ ...CHANNEL, connection: "error", enabled: false, lastError: "Token revoked" }]);
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    expect(screen.getByText("Needs reconnecting")).toBeInTheDocument();
    expect(screen.getByText("Token revoked")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reconnect" })).toBeInTheDocument();
  });

  it("checks a pending connection on demand", async () => {
    const spies = route([{ ...CHANNEL, connection: "pending", enabled: false }]);
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    expect(screen.getByText("Waiting for you to approve access…")).toBeInTheDocument();
    spies.actions.get("notifyActions:refreshConnection")?.mockResolvedValueOnce({
      connection: "active",
    });
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("Connected")).toBeInTheDocument();
  });

  it("polls a pending connection every 3 s and gives up after 2 minutes", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    const spies = route([{ ...CHANNEL, connection: "pending", enabled: false }]);
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    const refresh = () => spies.actions.get("notifyActions:refreshConnection");
    const tick = () =>
      act(async () => {
        vi.advanceTimersByTime(3_000);
        await Promise.resolve();
      });
    await tick();
    expect(refresh()).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 43; i++) await tick();
    expect(refresh()).toHaveBeenCalledTimes(40);
    expect(screen.getByText(/Still waiting/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start over" })).toBeInTheDocument();
  });

  it("checks once when the consent tab returns with ?channel=", async () => {
    const spies = route();
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings?channel=ch1");
    await waitFor(() =>
      expect(spies.actions.get("notifyActions:refreshConnection")).toHaveBeenCalledTimes(1),
    );
    expect(spies.actions.get("notifyActions:refreshConnection")).toHaveBeenCalledWith({
      ownerKey: OWNER,
      channelId: "ch1",
    });
  });

  it("says when alerts are paused for the day", () => {
    route([{ ...CHANNEL, alertsToday: 10 }]);
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    expect(screen.getByText("Alerts paused today. More resume at 00:00 UTC.")).toBeInTheDocument();
  });

  it("toggles a channel", async () => {
    const spies = route();
    renderRoute(<Settings ownerKey={OWNER} />, "/settings", "/settings");
    await userEvent.click(screen.getByRole("checkbox", { name: "Enabled: github octo/repo" }));
    await waitFor(() =>
      expect(spies.mutations.get("notify:setEnabled")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        channelId: "ch1",
        enabled: false,
      }),
    );
  });
});
