import type { ReactNode } from "react";

/**
 * Stamp chip for counts and state words ("muted", "paused", "demo data").
 * Square corners, outlined, Commit Mono — never colour-only (UI 2.3).
 */
export function Chip({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: "neutral" | "info" | "warn";
  children: ReactNode;
  className?: string;
}) {
  return <span className={`chip chip--${tone} ${className}`.trim()}>{children}</span>;
}

/** The "demo data" marker for seeded rows and demo sites (FR-DEMO-1). */
export function DemoChip() {
  return <span className="chip chip--demo">demo data</span>;
}
