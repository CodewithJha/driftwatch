import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { budgetStateLine } from "../lib/budgetGate";
import { BudgetMeter } from "./BudgetMeter";
import { Progress, RelativeTime, Skeleton } from "./ui";

const fmt = (n: number) => n.toLocaleString("en-US");

/** The shared Firecrawl credit pool and today's guard (UI 13). Global, not per visitor. */
export function BudgetPanel({ ownerKey }: { ownerKey: string }) {
  const budget = useQuery(api.budget.status, {});
  const sites = useQuery(api.sites.list, { ownerKey });
  if (budget === undefined) {
    return (
      <div aria-busy="true" aria-label="Loading credit usage">
        <Skeleton lines={4} />
      </div>
    );
  }
  const stateLine = budgetStateLine(budget);
  const guardTone =
    budget.dailyRemaining <= 0
      ? "error"
      : budget.dailyRemaining <= budget.dailyCap * 0.15
        ? "warn"
        : "normal";
  const perSite = [...(sites ?? [])]
    .filter((s) => s.creditsSpent > 0)
    .sort((a, b) => b.creditsSpent - a.creditsSpent);

  return (
    <div className="budget">
      <BudgetMeter budget={budget} />
      <p className={`state-line state-line--${stateLine.tone}`}>
        <span className="chip">{stateLine.label}</span> {stateLine.copy}
      </p>
      <dl className="kv">
        <dt>Used</dt>
        <dd className="mono">
          {fmt(budget.used)} of {fmt(budget.cap)}
        </dd>
        <dt>Reserve kept back</dt>
        <dd className="mono">{fmt(budget.reserve)}</dd>
        <dt>Spendable</dt>
        <dd className="mono">{fmt(Math.max(0, budget.spendable))}</dd>
        <dt>Migration searches today</dt>
        <dd className="mono">
          {budget.searchesToday} of {budget.searchCap}
        </dd>
        <dt>Last checked</dt>
        <dd title="Firecrawl reports usage with a delay, so the count is corrected once a day.">
          {budget.lastRollupAt ? <RelativeTime at={budget.lastRollupAt} /> : "not yet"}
        </dd>
      </dl>
      {budget.overSoftTarget ? (
        <p className="muted">Past the {fmt(budget.softTarget)} credit target for this event.</p>
      ) : null}

      <h3 className="budget-sub">Daily guard</h3>
      <Progress
        value={Math.min(budget.creditsToday, budget.dailyCap)}
        max={budget.dailyCap}
        tone={guardTone}
        label={`Credits today (${budget.dayKey} UTC)`}
      />
      <p className="muted">
        {budget.dailyRemaining > 0
          ? `${fmt(budget.dailyRemaining)} of ${fmt(budget.dailyCap)} credits left today, `
          : `The daily limit of ${fmt(budget.dailyCap)} credits is reached. Scans resume at 00:00 UTC, `}
        {budget.extractsToday} analys{budget.extractsToday === 1 ? "is" : "es"} so far.
      </p>

      <h3 className="budget-sub">Public limits</h3>
      <dl className="kv">
        <dt>New sites per visitor</dt>
        <dd className="mono">{budget.limits.ownerAddsPerDay} a day</dd>
        <dt>New sites, all visitors</dt>
        <dd className="mono">
          {budget.limits.globalAddsToday} of {budget.limits.globalAddsPerDay} today
        </dd>
        <dt>Pages per site</dt>
        <dd className="mono">up to {budget.limits.maxPagesPerSite}</dd>
        <dt>Pages watched in total</dt>
        <dd className="mono">
          {budget.limits.watchedPages} of {budget.limits.maxWatchedPages}
        </dd>
      </dl>

      <h3 className="budget-sub">Credits by site</h3>
      {sites === undefined ? (
        <Skeleton lines={2} />
      ) : perSite.length === 0 ? (
        <p className="muted">No site has used credits yet.</p>
      ) : (
        <ul className="by-site">
          {perSite.map((s) => (
            <li key={s._id}>
              <span>{s.name}</span>
              <span className="mono">{fmt(s.creditsSpent)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted budget-notes">
        While spendable credits are under 300, scans run every 24 hours instead of 12. Each browser
        can add {budget.limits.ownerAddsPerDay} sites and 20 rescans per day. Credits are for this
        event, and no refresh date is promised.
      </p>
    </div>
  );
}
