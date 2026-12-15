import type { ReactNode } from "react";

/**
 * The only way scraped or stored URLs become links (UI 19): http(s) only,
 * new tab, no referrer. Any other scheme renders as plain text.
 */
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  if (!/^https?:\/\//i.test(href)) {
    return <span className="mono">{children}</span>;
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow">
      {children}
      <span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}
