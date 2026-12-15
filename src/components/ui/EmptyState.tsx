import type { ReactNode } from "react";
import { Illustration } from "../visual/Illustration";

/** Empty or error state: an animated line illustration, one calm line of copy, and the next step. */
export function EmptyState({
  title,
  body,
  actions,
  glyph = "log",
}: {
  title: string;
  body?: ReactNode;
  actions?: ReactNode;
  glyph?: "log" | "search" | "site" | "plug" | "error";
}) {
  return (
    <div className={`empty empty--${glyph}`}>
      <Illustration scene={glyph} />
      <p className="empty-title">{title}</p>
      {body ? <div className="empty-body">{body}</div> : null}
      {actions ? <div className="empty-actions">{actions}</div> : null}
    </div>
  );
}
