import { NumberTicker } from "../fx";

export interface SiteStat {
  pageCount?: number;
  selectedCount?: number;
  creditsSpent?: number;
}

/** Totals counted up from the owner's own sites. */
export function StatsStrip({ sites }: { sites: SiteStat[] | undefined }) {
  const list = sites ?? [];
  const sum = (k: keyof SiteStat) => list.reduce((n, s) => n + (s[k] ?? 0), 0);
  const items = [
    { label: "Sites watched", value: list.length },
    { label: "Pages mapped", value: sum("pageCount") },
    { label: "Pages under watch", value: sum("selectedCount") },
    { label: "Credits spent", value: sum("creditsSpent") },
  ];
  return (
    <section className="totals" aria-label="Your totals">
      <dl className="totals-grid">
        {items.map((it) => (
          <div key={it.label} className="total">
            <dd className="totals-value">
              <NumberTicker value={it.value} />
            </dd>
            <dt className="totals-label">{it.label}</dt>
          </div>
        ))}
      </dl>
    </section>
  );
}
