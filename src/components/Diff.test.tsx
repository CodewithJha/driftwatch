import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { Diff } from "./Diff";

const text = (n: number) =>
  [
    "@@ -1,20 +1,20 @@",
    ...Array.from({ length: n }, (_, i) => ` line ${i}`),
    "-old value",
    "+new value",
  ].join("\n");

beforeEach(() => window.localStorage.clear());

describe("Diff", () => {
  it("toggles between unified and split with the keyboard and remembers it", async () => {
    render(<Diff diffText={"@@ -1 +1 @@\n-old\n+new"} />);
    const unified = screen.getByRole("button", { name: "Unified" });
    const split = screen.getByRole("button", { name: "Split" });
    expect(unified).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector(".diff-table--unified")).not.toBeNull();
    split.focus();
    await userEvent.keyboard("{Enter}");
    expect(split).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector(".diff-table--split")).not.toBeNull();
    expect(window.localStorage.getItem("driftwatch.diff.mode")).toBe("split");
  });

  it("announces added and removed lines and totals", () => {
    render(<Diff diffText={"@@ -1 +1 @@\n-old\n+new"} />);
    expect(screen.getByText("removed")).toBeInTheDocument();
    expect(screen.getByText("added")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
    expect(screen.getByText("\u22121")).toBeInTheDocument();
  });

  it("collapses long unchanged runs behind an expander", async () => {
    render(<Diff diffText={text(12)} />);
    const btn = screen.getByRole("button", { name: /Show 9 unchanged lines/ });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("line 4")).not.toBeInTheDocument();
    await userEvent.click(btn);
    expect(screen.getByText("line 4")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Hide 9/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("has a focusable scroll region and marks evidence lines", () => {
    render(
      <Diff diffText={"@@ -1 +1 @@\n-a\n+| size | 4 MiB |"} evidenceQuotes={["size | 4 MiB"]} />,
    );
    expect(screen.getByRole("region", { name: /Diff lines/ })).toHaveAttribute("tabindex", "0");
    expect(document.getElementById("diff-evidence-0")).not.toBeNull();
    expect(screen.getByText(/evidence for item 1/)).toBeInTheDocument();
  });

  it("prefers diffJson and renders text safely", () => {
    render(
      <Diff
        diffText=""
        diffJson={{
          files: [
            {
              chunks: [{ content: "@@", changes: [{ type: "add", ln: 4, content: "+<b>x</b>" }] }],
            },
          ],
        }}
      />,
    );
    const region = screen.getByRole("region", { name: /Diff lines/ });
    expect(within(region).getByText("<b>x</b>")).toBeInTheDocument();
    expect(region.querySelector("b")).toBeNull();
  });

  it("caps very long diffs until asked", async () => {
    const many = [
      "@@ -1,500 +1,500 @@",
      ...Array.from({ length: 450 }, (_, i) => `+row ${i}`),
    ].join("\n");
    render(<Diff diffText={many} />);
    expect(screen.queryByText("row 300")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Show 250 more lines/ }));
    expect(screen.getByText("row 300")).toBeInTheDocument();
  });
});
