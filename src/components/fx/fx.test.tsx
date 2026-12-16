import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { BentoCell, BentoGrid } from "./BentoGrid";
import { Marquee } from "./Marquee";
import { NumberTicker } from "./NumberTicker";
import { PixelBadge, PixelBar } from "./PixelAccent";
import { SeverityGauge } from "./SeverityGauge";
import { SpotlightCard } from "./SpotlightCard";
import { ShaderBackdrop } from "./ShaderBackdrop";
import { AnimatedBeam } from "./AnimatedBeam";
import { Radar } from "./icons";

describe("fx primitives", () => {
  it("NumberTicker exposes its final value to assistive tech", () => {
    render(<NumberTicker value={1234} />);
    expect(screen.getByLabelText("1,234")).toBeInTheDocument();
  });

  it("NumberTicker renders the final value before it is ever in view", () => {
    const { container } = render(<NumberTicker value={4821} />);
    expect(container.querySelector(".ticker [aria-hidden]")).toHaveTextContent("4,821");
  });

  it("Marquee duplicates its content and hides the copy", () => {
    const { container } = render(
      <Marquee label="Watched docs">
        <span>docs.ledgerly.dev</span>
      </Marquee>,
    );
    expect(screen.getByRole("group", { name: "Watched docs" })).toBeInTheDocument();
    expect(container.querySelectorAll(".marquee-set")).toHaveLength(2);
    expect(container.querySelector('.marquee-set[aria-hidden="true"]')).toBeInTheDocument();
  });

  it("SpotlightCard tracks the pointer through CSS variables", () => {
    const { container } = render(<SpotlightCard>card</SpotlightCard>);
    const card = container.querySelector(".spot") as HTMLElement;
    card.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 10, clientY: 20 }));
    expect(card.style.getPropertyValue("--mx")).toBe("10px");
    expect(card.style.getPropertyValue("--my")).toBe("20px");
  });

  it("BentoGrid renders titled cells with span classes", () => {
    const { container } = render(
      <BentoGrid>
        <BentoCell title="Diff first" cols={2} rows={2} icon={<Radar />}>
          body
        </BentoCell>
      </BentoGrid>,
    );
    expect(screen.getByRole("heading", { name: "Diff first" })).toBeInTheDocument();
    expect(container.querySelector(".bento-cell--c2.bento-cell--r2")).toBeInTheDocument();
  });

  it("PixelBar reports lit cells and clamps", () => {
    render(<PixelBar label="Credits used" value={14} max={10} />);
    expect(screen.getByRole("progressbar", { name: "Credits used" })).toHaveAttribute(
      "aria-valuenow",
      "10",
    );
    render(<PixelBadge tone="acid">new</PixelBadge>);
    expect(screen.getByText("new")).toHaveClass("pixel-badge--acid");
  });

  it("SeverityGauge names the level in text", () => {
    render(<SeverityGauge severity="high" />);
    expect(screen.getByLabelText("High severity")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
  });

  it("ShaderBackdrop is decorative and falls back to the static grid without WebGL", () => {
    const { container } = render(<ShaderBackdrop />);
    const bd = container.querySelector(".backdrop");
    expect(bd).toHaveAttribute("aria-hidden", "true");
    expect(bd).toHaveAttribute("data-still", "true");
    expect(container.querySelector(".backdrop-canvas")).toBeNull();
  });

  it("AnimatedBeam renders nothing until both ends exist", () => {
    const ref = createRef<HTMLElement>();
    const { container } = render(<AnimatedBeam containerRef={ref} fromRef={ref} toRef={ref} />);
    expect(container.querySelector("svg")).toBeNull();
  });
});
