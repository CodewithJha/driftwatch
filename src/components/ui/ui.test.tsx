import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  Banner,
  Button,
  EmptyState,
  SegmentedControl,
  SeverityMark,
  TextInput,
  formatRelative,
} from "./index";

describe("ui primitives", () => {
  it("Button blocks presses while busy and explains why it is disabled", async () => {
    const onClick = vi.fn();
    render(
      <Button busy onClick={onClick} disabledReason="Scan running">
        Rescan
      </Button>,
    );
    const btn = screen.getByRole("button", { name: /Rescan/ });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
    expect(btn).toHaveAccessibleDescription("Scan running");
    await userEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("SeverityMark exposes severity by name, not colour", () => {
    render(<SeverityMark severity="high" provisional />);
    expect(screen.getByLabelText("High severity, provisional")).toBeInTheDocument();
  });

  it("TextInput links label, help and error", () => {
    render(<TextInput label="URL" help="Docs page" error="Not a URL" />);
    const input = screen.getByLabelText("URL");
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription("Not a URL Docs page");
  });

  it("SegmentedControl reports the pressed segment and changes", async () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="Diff layout"
        value="unified"
        onChange={onChange}
        options={[
          { value: "unified", label: "Unified" },
          { value: "split", label: "Side by side" },
        ]}
      />,
    );
    expect(screen.getByRole("button", { name: "Unified" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Side by side" }));
    expect(onChange).toHaveBeenCalledWith("split");
  });

  it("Banner uses alert for errors and stays dismissed", async () => {
    sessionStorage.clear();
    const { unmount } = render(<Banner tone="error" title="Boom" dismissKey="t" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Boom");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss this message" }));
    expect(screen.queryByText("Boom")).not.toBeInTheDocument();
    unmount();
    render(<Banner tone="error" title="Boom" dismissKey="t" />);
    expect(screen.queryByText("Boom")).not.toBeInTheDocument();
  });

  it("EmptyState renders title, body and actions", () => {
    render(<EmptyState title="Nothing yet" body="Add a site." actions={<button>Add</button>} />);
    expect(screen.getByText("Nothing yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
  });

  it("formatRelative buckets times", () => {
    const now = Date.UTC(2026, 11, 15, 12);
    expect(formatRelative(now - 5_000, now)).toBe("just now");
    expect(formatRelative(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(formatRelative(now - 3 * 3_600_000, now)).toBe("3 h ago");
    expect(formatRelative(now - 2 * 86_400_000, now)).toBe("2 d ago");
  });
});
