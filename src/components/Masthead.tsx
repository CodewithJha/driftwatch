import { Link } from "react-router";
import { ConstellationHero } from "./landing/ConstellationHero";

/** Landing hero: headline and actions beside the interactive constellation. */
export function Masthead({ changeCount }: { changeCount?: number }) {
  return (
    <header className="mast">
      <div className="mast-grid">
        <div className="mast-copy">
          <p className="mast-kicker">Docs change. Code breaks.</p>
          <h1 className="mast-title">
            <span className="mast-line">Docs drift.</span>
            <span className="mast-line mast-line--signal">Read the diff.</span>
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
        <ConstellationHero />
      </div>
      <div className="tape" aria-hidden="true" />
      {changeCount !== undefined && changeCount > 0 ? (
        <p className="visually-hidden">{changeCount} changes loaded on the log below.</p>
      ) : null}
    </header>
  );
}
