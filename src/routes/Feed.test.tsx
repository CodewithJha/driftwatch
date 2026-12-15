import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderRoute, routeQueries } from "../test/mockConvex";
import { Feed } from "./Feed";

const OWNER = "11111111-1111-4111-8111-111111111111";

const ITEM = {
  _id: "zzzzzz7c91ae2",
  siteId: "site1",
  siteName: "Convex",
  pageUrl: "https://docs.convex.dev/production/state/limits",
  origin: "scan",
  kind: "breaking",
  severity: "high",
  title: "Scheduled function argument limit lowered",
  summary: "The limit dropped from 8 MiB to 4 MiB.",
  extractionStatus: "ok",
  detectedAt: 1_734_300_000_000,
  relevant: true,
  acknowledged: false,
  alertState: "sent",
};

function paginated(overrides: Record<string, unknown> = {}) {
  return { results: [ITEM], status: "Exhausted", loadMore: vi.fn(), ...overrides };
}

describe("Feed", () => {
  it("renders changes with severity, kind and a link to the detail", () => {
    routeQueries({ "changes:list": () => paginated() });
    renderRoute(<Feed ownerKey={OWNER} />, "/", "/");
    const link = screen.getByRole("link", { name: ITEM.title });
    expect(link).toHaveAttribute("href", `/c/${ITEM._id}`);
    expect(screen.getAllByText("HIGH").length).toBeGreaterThan(0);
    expect(screen.getByText("[breaking]")).toBeInTheDocument();
    expect(screen.getByText("7c91ae2")).toBeInTheDocument();
    expect(screen.getByText("matches your stack")).toBeInTheDocument();
  });

  it("shows the loading and empty states", () => {
    routeQueries({ "changes:list": () => paginated({ results: [], status: "LoadingFirstPage" }) });
    const { unmount } = renderRoute(<Feed ownerKey={OWNER} />, "/", "/");
    expect(screen.getByText("Loading changes…")).toBeInTheDocument();
    unmount();
    routeQueries({ "changes:list": () => paginated({ results: [] }) });
    renderRoute(<Feed ownerKey={OWNER} />, "/", "/");
    expect(screen.getByText(/No changes detected yet/)).toBeInTheDocument();
  });

  it("loads more while more pages are available", async () => {
    const loadMore = vi.fn();
    routeQueries({ "changes:list": () => paginated({ status: "CanLoadMore", loadMore }) });
    renderRoute(<Feed ownerKey={OWNER} />, "/", "/");
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(loadMore).toHaveBeenCalledWith(20);
  });

  it("switches to search results at two characters", async () => {
    const seen: unknown[] = [];
    routeQueries({
      "changes:list": () => paginated({ results: [] }),
      "changes:search": (args) => {
        seen.push(args);
        return [{ ...ITEM, title: "Search hit" }];
      },
    });
    renderRoute(<Feed ownerKey={OWNER} />, "/", "/");
    await userEvent.type(screen.getByRole("searchbox"), "limit");
    expect(await screen.findByRole("link", { name: "Search hit" })).toBeInTheDocument();
    expect(seen.at(-1)).toMatchObject({ ownerKey: OWNER, text: "limit" });
  });

  it("passes the severity and stack filters to the query", () => {
    const seen: unknown[] = [];
    routeQueries({
      "changes:list": (args) => {
        seen.push(args);
        return paginated({ results: [] });
      },
    });
    renderRoute(<Feed ownerKey={OWNER} />, "/", "/?unread=1");
    expect(seen.at(-1)).toMatchObject({ ownerKey: OWNER, stackOnly: true });
  });
});
