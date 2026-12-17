import type { ReactNode } from "react";
import { Link } from "react-router";
import { HeroVisual } from "./landing/HeroVisual";

/** Landing hero: headline and actions beside the torn-page visual. */
export function Masthead({
  changeCount,
  children,
}: {
  changeCount?: number;
  children?: ReactNode;
}) {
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
          {children}
        </div>
        <HeroVisual />
      </div>
      <div className="tape" aria-hidden="true" />
      {changeCount !== undefined && changeCount > 0 ? (
        <p className="visually-hidden">{changeCount} changes loaded on the log below.</p>
      ) : null}
    </header>
  );
}
