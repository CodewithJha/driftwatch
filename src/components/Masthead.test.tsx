import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { Masthead } from "./Masthead";

function view() {
  return render(
    <MemoryRouter>
      <Masthead />
    </MemoryRouter>,
  );
}

describe("Masthead", () => {
  it("has one h1 and links to add a site and to the log", () => {
    view();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Docs drift.Read the diff.",
    );
    expect(screen.getByRole("link", { name: "Watch a site" })).toHaveAttribute(
      "href",
      "/sites/new",
    );
    expect(screen.getByRole("link", { name: "Jump to the log" })).toHaveAttribute("href", "#log");
  });

  it("hides the decorative trace from assistive tech", () => {
    const { container } = view();
    const trace = container.querySelector(".mast-trace");
    expect(trace).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelectorAll(".mast-path")).toHaveLength(2);
  });

  it("shows a decorative diff slip and a stamp", () => {
    const { container } = view();
    const slip = container.querySelector(".mast-slip");
    expect(slip).toHaveAttribute("aria-hidden", "true");
    expect(slip?.querySelectorAll(".mast-ln--add").length).toBeGreaterThan(0);
    expect(slip?.querySelectorAll(".mast-ln--del").length).toBeGreaterThan(0);
    expect(container.querySelector(".mast-stamp")).toBeInTheDocument();
  });

  it("makes no claim of safety", () => {
    const { container } = view();
    expect(container.textContent).not.toMatch(/\b(safe|all clear)\b/i);
  });
});
