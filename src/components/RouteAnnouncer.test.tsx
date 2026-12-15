import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Link, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import { RouteAnnouncer } from "./RouteAnnouncer";

describe("RouteAnnouncer", () => {
  it("sets the title and moves focus to main after navigation", async () => {
    render(
      <MemoryRouter initialEntries={["/a"]}>
        <RouteAnnouncer />
        <Link to="/b">go</Link>
        <main id="main" tabIndex={-1}>
          <Routes>
            <Route path="/a" element={<h1>Alpha</h1>} />
            <Route path="/b" element={<h1>Beta</h1>} />
          </Routes>
        </main>
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.title).toBe("Alpha · driftwatch"));
    expect(screen.getByRole("main")).not.toHaveFocus();
    await userEvent.click(screen.getByRole("link", { name: "go" }));
    await waitFor(() => expect(document.title).toBe("Beta · driftwatch"));
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
  });
});
