import { useQuery } from "convex/react";
import { Link } from "react-router";
import { api } from "../../convex/_generated/api";
import { BUDGET_STATE_COPY, BUDGET_STATE_TITLE, budgetTone } from "../lib/budgetGate";
import { Banner } from "./ui";
import { NavList } from "./BottomNav";

export function AppHeader({ ownerKey }: { ownerKey: string }) {
  const unread = useQuery(api.changes.unreadCount, { ownerKey });
  const budget = useQuery(api.budget.status, {});
  return (
    <>
      <header className="app-header">
        <div className="app-header-inner">
          <Link to="/" className="wordmark">
            <span className="wordmark-mark">~</span> driftwatch
          </Link>
          <nav aria-label="Primary">
            <NavList />
          </nav>
          <span className="header-spacer" />
          <div className="header-chips">
            <Link
              to="/?unread=1"
              className="chip"
              aria-label={`${unread ?? 0} unread relevant changes`}
            >
              unread {unread === undefined ? "…" : unread > 99 ? "99+" : unread}
            </Link>
            <Link to="/settings" className="chip">
              {budget === undefined ? "…" : `${budget.used}/${budget.cap}`}
              {budget && budget.state !== "ok" ? ` ${budget.state}` : ""}
            </Link>
          </div>
        </div>
      </header>
      {budget && budget.state !== "ok" ? (
        <Banner tone={budgetTone(budget.state)} title={BUDGET_STATE_TITLE[budget.state]}>
          {BUDGET_STATE_COPY[budget.state]}
        </Banner>
      ) : null}
    </>
  );
}
