import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "./App";
import { render } from "@testing-library/react";
import { routeQueries, spyWrites } from "./test/mockConvex";

describe("App", () => {
  it("renders the header and the timeline, and registers the owner", () => {
    routeQueries({
      "changes:unreadCount": () => ({ total: 3, inStack: 1 }),
      "budget:status": () => ({ used: 412, cap: 1000, state: "ok" }),
      "sites:list": () => [],
      "changes:list": () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
    });
    const spies = spyWrites();
    render(<App />);
    expect(screen.getByRole("link", { name: "~ driftwatch" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "unread 3 changes" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /1 unread changes in your stack/ })).toBeInTheDocument();
    expect(screen.getByText("Nothing on the log yet")).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeInTheDocument();
    const keyMatcher: unknown = expect.stringMatching(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(spies.mutations.get("owners:ensure")).toHaveBeenCalledWith({ ownerKey: keyMatcher });
  });
});
