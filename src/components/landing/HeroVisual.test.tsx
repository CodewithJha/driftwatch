import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HeroVisual } from "./HeroVisual";

function mount() {
  return render(
    <MemoryRouter>
      <HeroVisual />
    </MemoryRouter>,
  );
}

describe("HeroVisual fallback", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the static page and no canvas without WebGL", () => {
    const { container } = mount();
    expect(container.querySelector(".sky-stage")).toHaveAttribute("data-still", "true");
    expect(container.querySelector("svg.sky-static")).toBeInTheDocument();
    expect(container.querySelector("canvas")).toBeNull();
    expect(screen.getByRole("img", { name: /30s to 10s/ })).toBeInTheDocument();
  });

  it("shows the static page under prefers-reduced-motion", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("reduce"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { container } = mount();
    expect(container.querySelector(".sky-stage")).toHaveAttribute("data-still", "true");
    expect(container.querySelector("canvas")).toBeNull();
    expect(container.querySelector(".sky-hint")).toBeNull();
  });

  it("static frame shows two halves with a visible gap and the changed row", () => {
    const { container } = mount();
    expect(container.querySelector(".tp-top")).toBeInTheDocument();
    expect(container.querySelector(".tp-bot")).toBeInTheDocument();
    const gap = container.querySelector(".tp-gap");
    expect(gap?.querySelector(".tp-crack")).toBeInTheDocument();
    expect(gap?.textContent).toContain("30s");
    expect(gap?.textContent).toContain("10s");
  });

  it("keeps the drifted sites reachable as links", () => {
    mount();
    expect(screen.getByRole("link", { name: /payments-api/ })).toHaveAttribute(
      "href",
      "/sites/new",
    );
    expect(screen.getAllByRole("link")).toHaveLength(3);
  });
});
