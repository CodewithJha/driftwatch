import { Chip } from "./ui";

const LABELS: Record<string, { label: string; tone: "neutral" | "info" | "warn" }> = {
  discovering: { label: "Finding pages", tone: "info" },
  needs_selection: { label: "Pick pages", tone: "warn" },
  baselining: { label: "First snapshot", tone: "info" },
  watching: { label: "Watching", tone: "neutral" },
  paused_budget: { label: "Paused: credits", tone: "warn" },
  error: { label: "Needs attention", tone: "warn" },
};

/** Stamp for a site's lifecycle state (UI 7.4). Text always carries the state. */
export function SiteStatusChip({ status }: { status: string }) {
  const entry = LABELS[status] ?? { label: status, tone: "neutral" as const };
  return <Chip tone={entry.tone}>{entry.label}</Chip>;
}
