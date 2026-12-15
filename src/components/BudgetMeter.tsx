import type { BudgetStatus } from "../lib/budgetGate";

const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * One rule for the whole pool: used fills in ink, the reserve is hatched,
 * the middle is open paper. Ticks are labelled, so state is never colour
 * alone (UI 13.2). The same facts sit in the list beside it.
 */
export function BudgetMeter({ budget }: { budget: BudgetStatus }) {
  const { cap, reserve, used, softTarget } = budget;
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / cap) * 100))}%`;
  const hardStop = cap - reserve;
  const spendable = Math.max(0, budget.spendable);
  const label = `${fmt(used)} of ${fmt(cap)} credits used. ${fmt(reserve)} held in reserve. ${fmt(spendable)} spendable.`;
  const ticks = [
    { at: softTarget, text: `${fmt(softTarget)} target` },
    { at: hardStop, text: `${fmt(hardStop)} stop` },
    { at: cap, text: fmt(cap) },
  ];
  return (
    <div className={`meter meter--${budget.state}`}>
      <div className="meter-bar" role="img" aria-label={label}>
        <span className="meter-used" style={{ width: pct(used) }} />
        <span className="meter-reserve" style={{ width: pct(reserve) }} />
        {ticks.slice(0, 2).map((t) => (
          <span key={t.at} className="meter-tick" style={{ left: pct(t.at) }} />
        ))}
      </div>
      <ol className="meter-labels" aria-hidden="true">
        {ticks.map((t) => (
          <li key={t.at} style={{ left: pct(t.at) }} data-end={t.at === cap || undefined}>
            {t.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
