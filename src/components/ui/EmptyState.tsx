import type { ReactNode } from "react";

/**
 * Empty state: a small line-art glyph, one calm line of copy, and the next
 * step. Line art only — no illustration packs (UI 2.1, 4.2).
 */
const GLYPHS: Record<string, ReactNode> = {
  log: (
    <>
      <path d="M10 4v28" />
      <circle cx="10" cy="10" r="3" />
      <circle cx="10" cy="20" r="3" fill="none" />
      <circle cx="10" cy="30" r="3" fill="none" />
      <path d="M18 10h22M18 20h16M18 30h20" />
    </>
  ),
  search: (
    <>
      <circle cx="18" cy="16" r="10" fill="none" />
      <path d="M25.5 23.5 34 32" />
    </>
  ),
  site: (
    <>
      <rect x="6" y="6" width="36" height="26" fill="none" />
      <path d="M6 13h36" />
      <circle cx="10.5" cy="9.5" r="1" />
      <circle cx="14.5" cy="9.5" r="1" />
      <path d="M11 19h16M11 24h22" />
    </>
  ),
  plug: (
    <>
      <path d="M16 6v10M28 6v10" />
      <path d="M12 16h20v6a10 8 0 0 1-20 0z" fill="none" />
      <path d="M22 30v6" />
    </>
  ),
};

export function EmptyState({
  title,
  body,
  actions,
  glyph = "log",
}: {
  title: string;
  body?: ReactNode;
  actions?: ReactNode;
  glyph?: "log" | "search" | "site" | "plug";
}) {
  return (
    <div className="empty">
      <svg
        className="empty-glyph"
        viewBox="0 0 48 36"
        width="48"
        height="36"
        aria-hidden="true"
        focusable="false"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="currentColor"
      >
        {GLYPHS[glyph]}
      </svg>
      <p className="empty-title">{title}</p>
      {body ? <div className="empty-body">{body}</div> : null}
      {actions ? <div className="empty-actions">{actions}</div> : null}
    </div>
  );
}
