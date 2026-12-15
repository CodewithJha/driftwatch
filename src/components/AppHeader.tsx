import { useQuery } from "convex/react";
import { Link, NavLink } from "react-router";
import { api } from "../../convex/_generated/api";

export function AppHeader({ ownerKey }: { ownerKey: string }) {
  const unread = useQuery(api.changes.unreadCount, { ownerKey });
  const budget = useQuery(api.budget.status, {});
  return (
    <header>
      <nav aria-label="Primary">
        <Link to="/">
          <code>~ driftwatch</code>
        </Link>{" "}
        <NavLink to="/">Timeline</NavLink> <NavLink to="/sites">Sites</NavLink>{" "}
        <NavLink to="/settings">Settings</NavLink>{" "}
        <Link to="/?unread=1" aria-label={`${unread ?? 0} unread relevant changes`}>
          ⚑ {unread === undefined ? "…" : unread > 99 ? "99+" : unread}
        </Link>{" "}
        <Link to="/settings">
          ● {budget === undefined ? "…" : `${budget.used}/${budget.cap}`}
          {budget && budget.state !== "ok" ? ` (${budget.state})` : ""}
        </Link>
      </nav>
      {budget && budget.state !== "ok" ? (
        <p role="status">
          Budget state: {budget.state}. {budget.state === "exhausted" ? "Scanning is paused." : ""}
        </p>
      ) : null}
    </header>
  );
}
