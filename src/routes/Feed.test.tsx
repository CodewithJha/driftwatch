import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderRoute, routeQueries } from "../test/mockConvex";
import { Feed } from "./Feed";

const OWNER = "11111111-1111-4111-8111-111111111111";
const NOW = Date.now();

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
  detectedAt: NOW - 60_000,
  relevant: true,
  acknowledged: false,
  alertState: "sent",
};

const SITE = {
  _id: "site1",
  name: "Convex",
  status: "watching",
  nextScanAt: NOW + 3_600_000,
};

function paginated(overrides: Record<string, unknown> = {}) {
  return { results: [ITEM], status: "Exhausted", loadMore: vi.fn(), ...overrides };
}

function route(handlers: Parameters<typeof routeQueries>[0] = {}) {
  routeQueries({ "sites:list": () => [SITE], ...handlers });
}

function open(url = "/") {
  return renderRoute(<Feed ownerKey={OWNER} />, "/", url);
}

describe("Feed", () => {
  it("renders the landing masthead above the log", () => {
    route({ "changes:list": () => paginated() });
    open();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Read the diff.");
    expect(screen.getByRole("heading", { level: 2, name: "Timeline" })).toBeInTheDocument();
  });

  it("renders a change with severity, kind, short id and a single link to the detail", () => {
    route({ "changes:list": () => paginated() });
    open();
    const link = screen.getByRole("link", { name: ITEM.title });
    expect(link).toHaveAttribute("href", `/c/${ITEM._id}`);
    expect(screen.getByLabelText("High severity", { selector: ".log-tags *" })).toBeInTheDocument();
    expect(
      within(document.querySelector(".log-tags") as HTMLElement).getByText("breaking"),
    ).toBeInTheDocument();
    expect(screen.getByText("7c91ae2")).toBeInTheDocument();
    expect(screen.getByText("affects your stack")).toBeInTheDocument();
    expect(screen.getByText("alert sent")).toBeInTheDocument();
    expect(screen.getByText("unread")).toBeInTheDocument();
    expect(screen.getByText("The limit dropped from 8 MiB to 4 MiB.")).toBeInTheDocument();
  });

  it("groups rows under day separators", () => {
    const older = {
      ...ITEM,
      _id: "zzzzzzzzold0001",
      title: "Older",
      detectedAt: NOW - 3 * 86_400_000,
    };
    route({ "changes:list": () => paginated({ results: [ITEM, older] }) });
    open();
    expect(screen.getAllByRole("region").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/1 change today/)).toBeInTheDocument();
  });

  it("shows provisional and failed extraction states", () => {
    const pending = { ...ITEM, _id: "zzzzzzzpend0001", extractionStatus: "pending", summary: "" };
    const failed = { ...ITEM, _id: "zzzzzzzfail0001", extractionStatus: "failed", summary: "" };
    route({ "changes:list": () => paginated({ results: [pending, failed] }) });
    open();
    expect(screen.getByText("Reading the diff…")).toBeInTheDocument();
    expect(screen.getByText("Could not classify. Showing the raw diff.")).toBeInTheDocument();
    expect(screen.getAllByLabelText("High severity, provisional").length).toBeGreaterThan(0);
  });

  it("shows skeletons while the first page loads", () => {
    route({ "changes:list": () => paginated({ results: [], status: "LoadingFirstPage" }) });
    open();
    expect(screen.getByLabelText("Loading changes")).toHaveAttribute("aria-busy", "true");
  });

  it("shows the first-run empty state when there are no sites", () => {
    route({ "sites:list": () => [], "changes:list": () => paginated({ results: [] }) });
    open();
    expect(screen.getByText("Nothing on the log yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a site" })).toHaveAttribute("href", "/sites/new");
  });

  it("shows baselining and quiet empty states without claiming safety", () => {
    route({
      "sites:list": () => [{ ...SITE, status: "baselining" }],
      "changes:list": () => paginated({ results: [] }),
    });
    const { unmount } = open();
    expect(screen.getByText("First snapshots are being captured.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Convex" })).toHaveAttribute("href", "/sites/site1");
    unmount();
    route({ "changes:list": () => paginated({ results: [] }) });
    open();
    expect(screen.getByText("No changes detected yet.")).toBeInTheDocument();
    expect(screen.getByText(/Next scan around/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/all clear|you're safe/i);
  });

  it("offers to clear filters when a filter matches nothing", async () => {
    route({ "changes:list": () => paginated({ results: [] }) });
    open("/?sev=high&stack=1");
    expect(screen.getByText("No changes match these filters.")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Clear filters" })[0]!);
    expect(screen.queryByText("No changes match these filters.")).not.toBeInTheDocument();
  });

  it("loads more while more pages are available", async () => {
    const loadMore = vi.fn();
    const many = Array.from({ length: 12 }, (_, i) => ({
      ...ITEM,
      _id: `zzzzzzzrow${String(i).padStart(4, "0")}`,
      title: `Row ${i}`,
    }));
    route({ "changes:list": () => paginated({ results: many, status: "CanLoadMore", loadMore }) });
    open();
    expect(loadMore).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(loadMore).toHaveBeenCalledWith(20);
  });

  it("keeps loading short pages up to three times, then offers the button", () => {
    const loadMore = vi.fn();
    route({ "changes:list": () => paginated({ status: "CanLoadMore", loadMore }) });
    open();
    expect(loadMore).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("button", { name: "Load more" })).toBeInTheDocument();
  });

  it("switches to search results at two characters and caps the footer at 25", async () => {
    const seen: unknown[] = [];
    const hits = Array.from({ length: 25 }, (_, i) => ({
      ...ITEM,
      _id: `zzzzzzzhit${String(i).padStart(4, "0")}`,
      title: `Search hit ${i}`,
    }));
    route({
      "changes:list": () => paginated({ results: [] }),
      "changes:search": (args) => {
        seen.push(args);
        return hits;
      },
    });
    open();
    await userEvent.type(screen.getByRole("searchbox"), "limit");
    expect(await screen.findByRole("link", { name: "Search hit 0" })).toBeInTheDocument();
    expect(seen.at(-1)).toMatchObject({ ownerKey: OWNER, text: "limit" });
    expect(screen.getByText(/Showing the 25 best matches/)).toBeInTheDocument();
  });

  it("explains an empty search", () => {
    route({
      "changes:list": () => paginated({ results: [] }),
      "changes:search": () => [],
    });
    open("/?q=zzzz");
    expect(screen.getByText('No matches for "zzzz".')).toBeInTheDocument();
    expect(screen.getByText(/no typo tolerance/i)).toBeInTheDocument();
  });

  it("enables the kind filter only in search mode and passes it through", async () => {
    const seen: unknown[] = [];
    route({
      "changes:list": () => paginated({ results: [] }),
      "changes:search": (args) => {
        seen.push(args);
        return [];
      },
    });
    open();
    expect(screen.getByLabelText("Kind")).toBeDisabled();
    await userEvent.type(screen.getByRole("searchbox"), "api");
    await userEvent.selectOptions(screen.getByLabelText("Kind"), "deprecation");
    expect(seen.at(-1)).toMatchObject({ text: "api", kind: "deprecation" });
  });

  it("passes the site, severity and stack filters to the list query", async () => {
    const seen: unknown[] = [];
    route({
      "changes:list": (args) => {
        seen.push(args);
        return paginated({ results: [] });
      },
    });
    open("/?unread=1");
    expect(seen.at(-1)).toMatchObject({ ownerKey: OWNER, stackOnly: true });
    await userEvent.selectOptions(screen.getByLabelText("Severity"), "medium");
    expect(seen.at(-1)).toMatchObject({ severity: "medium", stackOnly: true });
    await userEvent.selectOptions(screen.getByLabelText("Site"), "site1");
    expect(seen.at(-1)).toMatchObject({ siteId: "site1" });
  });

  it("clicking a site name applies the site filter", async () => {
    const seen: unknown[] = [];
    route({
      "changes:list": (args) => {
        seen.push(args);
        return paginated();
      },
    });
    open();
    await userEvent.click(screen.getByRole("button", { name: "Only show Convex" }));
    expect(seen.at(-1)).toMatchObject({ siteId: "site1" });
  });

  it("limits search to 16 words of 32 characters", async () => {
    route({ "changes:list": () => paginated({ results: [] }), "changes:search": () => [] });
    open();
    const box = screen.getByRole("searchbox");
    await userEvent.type(box, "a".repeat(40));
    expect(box).toHaveValue("a".repeat(32));
    await userEvent.clear(box);
    await userEvent.type(box, Array.from({ length: 18 }, (_, i) => `w${i}`).join(" "));
    expect((box as HTMLInputElement).value.split(" ")).toHaveLength(16);
  });

  it("shows the demo banner when every row is demo data", () => {
    route({ "changes:list": () => paginated({ results: [{ ...ITEM, origin: "seed" }] }) });
    open();
    expect(screen.getByText("You are looking at demo data.")).toBeInTheDocument();
    expect(
      within(screen.getAllByRole("list").find((l) => l.classList.contains("log"))!).getByText(
        "demo data",
      ),
    ).toBeInTheDocument();
  });

  it("scopes a failing query to the list and recovers on Try again", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    route({
      "changes:list": () => {
        if (fail) throw new Error("boom");
        return paginated();
      },
    });
    open();
    expect(screen.getByText("Couldn't load the log.")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("link", { name: ITEM.title })).toBeInTheDocument();
    spy.mockRestore();
  });

  it("moves focus between rows with j and k, and focuses search with /", async () => {
    const b = { ...ITEM, _id: "zzzzzzzrow0002", title: "Second" };
    route({ "changes:list": () => paginated({ results: [ITEM, b] }) });
    open();
    await userEvent.keyboard("j");
    expect(screen.getByRole("link", { name: ITEM.title })).toHaveFocus();
    await userEvent.keyboard("j");
    expect(screen.getByRole("link", { name: "Second" })).toHaveFocus();
    await userEvent.keyboard("k");
    expect(screen.getByRole("link", { name: ITEM.title })).toHaveFocus();
    await userEvent.keyboard("/");
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });
});
