// Adapted from Magic UI "Bento Grid" (MIT, https://magicui.design), plain CSS grid.
import type { ReactNode } from "react";
import { SpotlightCard } from "./SpotlightCard";

export function BentoGrid({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`bento ${className}`}>{children}</div>;
}

interface BentoCellProps {
  title: string;
  icon?: ReactNode;
  /** Grid footprint on desktop: columns (1-3) by rows (1-2). */
  cols?: 1 | 2 | 3;
  rows?: 1 | 2;
  children?: ReactNode;
}

export function BentoCell({ title, icon, cols = 1, rows = 1, children }: BentoCellProps) {
  return (
    <SpotlightCard className={`bento-cell bento-cell--c${cols} bento-cell--r${rows}`}>
      <div className="bento-head">
        {icon ? (
          <span className="bento-icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <h3 className="bento-title">{title}</h3>
      </div>
      <div className="bento-body">{children}</div>
    </SpotlightCard>
  );
}
