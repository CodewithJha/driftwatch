import type { ReactNode } from "react";

/** Inline monospace for code-like data: urls, ids, timestamps, versions (UI 2.1). */
export function Mono({
  children,
  wrap = "none",
  className = "",
}: {
  children: ReactNode;
  wrap?: "none" | "anywhere";
  className?: string;
}) {
  const cls = ["mono", wrap === "anywhere" ? "mono--wrap" : "", className]
    .filter(Boolean)
    .join(" ");
  return <span className={cls}>{children}</span>;
}
