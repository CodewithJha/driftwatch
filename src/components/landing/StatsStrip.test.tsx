import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatsStrip } from "./StatsStrip";

describe("StatsStrip", () => {
  it("shows the real totals straight away, never a blank or zero placeholder", () => {
    render(
      <StatsStrip
        sites={[
          { pageCount: 40, selectedCount: 12, creditsSpent: 90 },
          { pageCount: 2, selectedCount: 1, creditsSpent: 10 },
        ]}
      />,
    );
    const values = Array.from(document.querySelectorAll(".totals-value")).map((e) => e.textContent);
    expect(values).toEqual(["2", "42", "13", "100"]);
  });
});
