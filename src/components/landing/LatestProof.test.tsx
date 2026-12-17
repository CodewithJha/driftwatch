import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderRoute, routeQueries } from "../../test/mockConvex";
import { LatestProof } from "./LatestProof";

const ITEM = {
  _id: "chg1",
  siteName: "Sample",
  title: "Renamed limit to page_size",
  severity: "high",
};

const ALERTS = [
  {
    _id: "a1",
    channelType: "github",
    status: "sent",
    externalUrl: "https://github.com/o/r/issues/1",
  },
  {
    _id: "a2",
    channelType: "slack",
    status: "sent",
    externalUrl: "https://example.slack.com/archives/C1/p1",
  },
  { _id: "a3", channelType: "slack", status: "failed", externalUrl: "https://example.com/never" },
];

function open() {
  return renderRoute(<LatestProof ownerKey="owner" />, "/", "/");
}

describe("LatestProof", () => {
  it("links the latest change and its delivered alerts", () => {
    routeQueries({
      "changes:list": () => ({ page: [ITEM] }),
      "changes:get": () => ({ alerts: ALERTS }),
    });
    open();
    expect(screen.getByRole("link", { name: ITEM.title })).toHaveAttribute("href", "/c/chg1");
    expect(screen.getByRole("link", { name: /GitHub issue/ })).toHaveAttribute(
      "href",
      "https://github.com/o/r/issues/1",
    );
    expect(screen.getByRole("link", { name: /Slack alert/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /never/ })).toBeNull();
  });

  it("renders nothing while there is no change", () => {
    routeQueries({ "changes:list": () => ({ page: [] }) });
    open();
    expect(screen.queryByLabelText("Latest detected change")).toBeNull();
  });
});
