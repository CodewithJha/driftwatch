import { useQuery } from "convex/react";
import { Link } from "react-router";
import { api } from "../../convex/_generated/api";
import {
  BUDGET_STATE_COPY,
  BUDGET_STATE_TITLE,
  budgetStateLine,
  budgetTone,
} from "../lib/budgetGate";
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
            <Link to="/" className="chip">
              unread {unread === undefined ? "…" : unread.total > 99 ? "99+" : unread.total}{" "}
              <span className="visually-hidden">changes</span>
            </Link>
            {unread && unread.inStack > 0 ? (
              <Link to="/?stack=1" className="chip">
                {unread.inStack} <span className="visually-hidden">unread changes</span> in your
                stack
              </Link>
            ) : null}
            <Link to="/settings" className="chip">
              <span className="visually-hidden">Credits used</span>{" "}
              {budget === undefined ? "…" : `${budget.used}/${budget.cap}`}
              {budget && budget.state !== "ok" ? ` ${budget.state}` : ""}
            </Link>
          </div>
        </div>
      </header>
      {budget && budget.state === "ok" && budget.dailyRemaining <= 0 ? (
        <Banner tone="warn" title="Daily credit limit reached">
          {budgetStateLine(budget).copy}
        </Banner>
      ) : null}
      {budget && budget.state !== "ok" ? (
        <Banner tone={budgetTone(budget.state)} title={BUDGET_STATE_TITLE[budget.state]}>
          {BUDGET_STATE_COPY[budget.state]}
        </Banner>
      ) : null}
    </>
  );
}
