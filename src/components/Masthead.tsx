import { Link } from "react-router";

// Hand-authored seismograph: quiet line, a low tick, a medium bump, then one
// tall spike. The spikes line up with the HIGH/MED/LOW labels below.
const TRACE =
  "M0 100 L120 100 L150 98 L180 102 L260 100 L300 100 L312 92 L324 108 L336 100 L520 100 L540 98 L560 100 L600 100 L612 74 L626 126 L640 100 L760 100 L800 101 L860 100 L880 100 L892 40 L904 164 L918 8 L932 190 L946 60 L958 100 L1060 100 L1074 90 L1086 110 L1098 100 L1200 100";
// Sample hunk shown on the paper slip (same text as the demo data).
const SLIP: Array<["ctx" | "del" | "add", string]> = [
  ["ctx", "  ## Create a charge"],
  ["del", "- | amount | integer | yes |"],
  ["add", "+ | amount_minor | integer | yes |"],
  ["add", "+ Requests without an Idempotency-"],
  ["add", "+ Key header are rejected with 422."],
  ["ctx", "  | currency | string | yes |"],
];
const SPIKE = "M880 100 L892 40 L904 164 L918 8 L932 190 L946 60 L958 100";

/**
 * Landing masthead (UI 2.8). Not a separate page: the band sits on top of the
 * feed, the trace draws once, and the heavy rule at the bottom turns into the
 * rail of the log below. Pure SVG + CSS; nothing here needs a script to look
 * finished, so reduced motion simply shows the drawn state.
 */
export function Masthead({ changeCount }: { changeCount?: number }) {
  return (
    <header className="mast">
      <div className="mast-grid">
        <div className="mast-copy">
          <p className="mast-kicker">
            <span aria-hidden="true">~</span> field log for documentation
          </p>
          <h1 className="mast-title">
            <span className="mast-line">Docs drift.</span>
            <span className="mast-line mast-line--red">Read the diff.</span>
          </h1>
          <p className="mast-lede">
            Driftwatch watches the documentation and changelogs you depend on. Every change lands on
            the log as a real diff, graded by how likely it is to break your code.
          </p>
          <div className="mast-actions">
            <Link className="btn btn--primary" to="/sites/new">
              Watch a site
            </Link>
            <a className="btn btn--secondary" href="#log">
              Jump to the log
            </a>
          </div>
        </div>
        <figure className="mast-slip" aria-hidden="true">
          <figcaption className="mast-slip-head">
            <span>change 0000001</span>
            <span>docs.ledgerly.dev/api/charges/create</span>
          </figcaption>
          <pre className="mast-slip-diff">
            {SLIP.map(([kind, text]) => (
              <span key={text} className={`mast-ln mast-ln--${kind}`}>
                {text}
              </span>
            ))}
          </pre>
          <p className="mast-slip-foot">
            <span className="mast-slip-sev">HIGH</span> charges.create now requires an idempotency
            key
          </p>
        </figure>
      </div>

      <div className="mast-trace" aria-hidden="true">
        <svg viewBox="0 0 1200 200" preserveAspectRatio="none" focusable="false">
          <path className="mast-path" d={TRACE} pathLength={1} />
          <path className="mast-path mast-path--hi" d={SPIKE} pathLength={1} />
        </svg>
        <span className="mast-tag mast-tag--low">LOW</span>
        <span className="mast-tag mast-tag--med">MED</span>
        <span className="mast-tag mast-tag--high">HIGH</span>
        <span className="mast-stamp">drift detected</span>
      </div>
      <div className="mast-rule" aria-hidden="true">
        <span className="mast-stem" />
      </div>
      {changeCount !== undefined && changeCount > 0 ? (
        <p className="visually-hidden">{changeCount} changes loaded on the log below.</p>
      ) : null}
    </header>
  );
}
