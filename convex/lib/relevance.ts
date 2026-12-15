import type { Id } from "../_generated/dataModel";

export type StackLike = { items: Array<{ siteId: Id<"sites">; keywords: string[] }> };
export type RelevanceInput = {
  siteId: Id<"sites">;
  title: string;
  items: Array<{ affectedApi?: string }>;
  searchText: string;
  diffPreview: string;
};

/** BACKEND 4.5. Shared by the feed, the detail view and alert eligibility. */
export function relevant(change: RelevanceInput, stack: StackLike | null | undefined): boolean {
  const entry = stack?.items.find((i) => i.siteId === change.siteId);
  if (!entry) return false;
  if (entry.keywords.length === 0) return true;
  const haystack = [
    change.title,
    ...change.items.map((i) => i.affectedApi ?? ""),
    change.searchText + " " + change.diffPreview,
  ]
    .join("\n")
    .toLowerCase();
  return entry.keywords.some((k) => haystack.includes(k.toLowerCase()));
}
