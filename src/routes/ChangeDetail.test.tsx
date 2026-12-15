import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderRoute, routeQueries, spyWrites } from "../test/mockConvex";
import { ChangeDetail } from "./ChangeDetail";

const OWNER = "11111111-1111-4111-8111-111111111111";
const CHANGE_ID = "zzzzzz7c91ae2";

const DETAIL = {
  change: {
    _id: CHANGE_ID,
    siteId: "site1",
    pageId: "page1",
    ownerKey: OWNER,
    siteName: "Convex",
    pageUrl: "https://docs.convex.dev/production/state/limits",
    origin: "scan",
    kind: "breaking",
    severity: "high",
    title: "Scheduled function argument limit lowered",
    summary: "The scheduled function argument size dropped from 8 MiB to 4 MiB.",
    items: [
      {
        kind: "breaking",
        severity: "high",
        title: "Argument size limit lowered",
        affectedApi: "ctx.scheduler.runAfter",
        versionFrom: "8 MiB",
        versionTo: "4 MiB",
        evidenceQuote: "Scheduled function argument size | 4 MiB",
        suggestedFix: "Store large payloads in the database and pass ids.",
      },
    ],
    droppedItems: 1,
    extractionStatus: "ok",
    extractionAttempts: 1,
    diffPreview: "-8 MiB\n+4 MiB",
    diffTruncated: false,
    migrationLinks: [
      {
        url: "https://docs.convex.dev/migration",
        title: "Migration guide",
        description: "How to move payloads",
      },
      { url: "javascript:alert(1)", title: "evil" },
    ],
    searchText: "limit",
    detectedAt: 1_734_300_000_000,
  },
  diffText: "-| argument size | 8 MiB |\n+| argument size | 4 MiB |",
  diffJson: [{ op: "replace", text: "4 MiB" }],
  diffExpired: false,
  page: {
    _id: "page1",
    url: "https://docs.convex.dev/production/state/limits",
    muted: false,
    pageStatus: "ok",
  },
  site: { _id: "site1", name: "Convex", rootUrl: "https://docs.convex.dev/", isOwner: true },
  relevant: true,
  acknowledged: false,
  alerts: [
    {
      _id: "alert1",
      channelType: "github",
      target: "octo/repo",
      status: "sent",
      attempts: 1,
      externalUrl: "https://github.com/octo/repo/issues/12",
      sentAt: 1_734_300_100_000,
    },
  ],
};

describe("ChangeDetail", () => {
  it("renders the raw diff, extracted items, links and alert history", () => {
    routeQueries({ "changes:get": () => DETAIL });
    spyWrites();
    renderRoute(<ChangeDetail ownerKey={OWNER} />, "/c/:changeId", `/c/${CHANGE_ID}`);
    expect(screen.getByRole("heading", { name: DETAIL.change.title })).toBeInTheDocument();
    expect(screen.getByTestId("diff")).toHaveTextContent("| argument size | 8 MiB |");
    expect(screen.getByTestId("diff")).toHaveTextContent("| argument size | 4 MiB |");
    expect(screen.getByText("Argument size limit lowered")).toBeInTheDocument();
    expect(screen.getByText("Scheduled function argument size | 4 MiB")).toBeInTheDocument();
    expect(screen.getByText(/1 further item/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Migration guide/ })).toHaveAttribute(
      "href",
      "https://docs.convex.dev/migration",
    );
    expect(screen.queryByRole("link", { name: "evil" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^link/ })).toHaveAttribute(
      "href",
      "https://github.com/octo/repo/issues/12",
    );
    expect(screen.getByText("sent")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Breaking changes/ })).toBeInTheDocument();
  });

  it("acknowledges the change through the mutation", async () => {
    routeQueries({ "changes:get": () => DETAIL });
    const spies = spyWrites();
    renderRoute(<ChangeDetail ownerKey={OWNER} />, "/c/:changeId", `/c/${CHANGE_ID}`);
    await userEvent.click(screen.getByRole("button", { name: "Acknowledge" }));
    await waitFor(() =>
      expect(spies.mutations.get("changes:acknowledge")).toHaveBeenCalledWith({
        ownerKey: OWNER,
        changeId: CHANGE_ID,
      }),
    );
  });

  it("shows loading and not-found states", () => {
    routeQueries({ "changes:get": () => undefined });
    const { unmount } = renderRoute(
      <ChangeDetail ownerKey={OWNER} />,
      "/c/:changeId",
      `/c/${CHANGE_ID}`,
    );
    expect(screen.getByText("Loading change…")).toBeInTheDocument();
    unmount();
    routeQueries({ "changes:get": () => null });
    renderRoute(<ChangeDetail ownerKey={OWNER} />, "/c/:changeId", `/c/${CHANGE_ID}`);
    expect(screen.getByText("Change not found.")).toBeInTheDocument();
  });
});
