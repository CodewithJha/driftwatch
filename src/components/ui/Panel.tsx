import type { ReactNode } from "react";

/**
 * Flat outlined block for grouped content. One level only — no
 * cards-on-cards (UI 2.6). The optional hard shadow is a 1px ink offset.
 */
export function Panel({
  title,
  actions,
  children,
  shadow = false,
  className = "",
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  shadow?: boolean;
  className?: string;
}) {
  return (
    <section className={`panel${shadow ? " panel--shadow" : ""} ${className}`.trim()}>
      {title || actions ? (
        <header className="panel-head">
          {title ? <h2 className="panel-title">{title}</h2> : null}
          {actions ? <div className="panel-actions">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}
