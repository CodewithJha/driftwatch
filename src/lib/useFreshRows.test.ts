import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ChangeListItem } from "./feedFilters";
import { useFreshRows } from "./useFreshRows";

const row = (id: string, detectedAt: number) => ({ _id: id, detectedAt }) as ChangeListItem;

describe("useFreshRows", () => {
  it("treats the first render as seen, flags newer arrivals, ignores older pages", () => {
    const first = [row("a", 100), row("b", 90)];
    const { result, rerender } = renderHook(({ rows }) => useFreshRows(rows), {
      initialProps: { rows: first },
    });
    expect(result.current.isFresh(first[0]!)).toBe(false);

    const arrived = row("c", 200);
    const older = row("d", 10);
    rerender({ rows: [arrived, ...first, older] });
    expect(result.current.isFresh(arrived)).toBe(true);
    expect(result.current.isFresh(older)).toBe(false);
    expect(result.current.announce).toBe(1);
    expect(result.current.count).toBe(0);
  });

  it("only shows the pill once scrolled past a screen, and clears on show", () => {
    window.scrollTo = () => {};
    const first = [row("a", 100)];
    const { result, rerender } = renderHook(({ rows }) => useFreshRows(rows), {
      initialProps: { rows: first },
    });
    const next = [row("c", 200), ...first];
    rerender({ rows: next });
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 900, configurable: true });
      window.dispatchEvent(new Event("scroll"));
    });
    expect(result.current.count).toBe(1);
    act(() => result.current.show());
    expect(result.current.announce).toBe(0);
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });
});
