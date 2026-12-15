import { v, type Infer } from "convex/values";

export const severity = v.union(v.literal("high"), v.literal("medium"), v.literal("low"));

export const itemKind = v.union(
  v.literal("breaking"),
  v.literal("deprecation"),
  v.literal("new_api"),
  v.literal("behavior_change"),
  v.literal("docs_only"),
);

// changes.kind is itemKind plus kinds that only the scanner can produce.
export const changeKind = v.union(
  v.literal("breaking"),
  v.literal("deprecation"),
  v.literal("new_api"),
  v.literal("behavior_change"),
  v.literal("docs_only"),
  v.literal("removed"),
  v.literal("other"),
);

export const changeItem = v.object({
  kind: itemKind,
  severity,
  title: v.string(),
  affectedApi: v.optional(v.string()),
  versionFrom: v.optional(v.string()),
  versionTo: v.optional(v.string()),
  removalDate: v.optional(v.string()), // ISO date as stated on the page, not parsed
  evidenceQuote: v.string(),
  suggestedFix: v.optional(v.string()),
});

export const siteStatus = v.union(
  v.literal("discovering"),
  v.literal("needs_selection"),
  v.literal("baselining"),
  v.literal("watching"),
  v.literal("paused_budget"),
  v.literal("error"),
);

export const changeStatus = v.union(
  v.literal("new"),
  v.literal("same"),
  v.literal("changed"),
  v.literal("removed"),
);

export type Severity = Infer<typeof severity>;
export type ItemKind = Infer<typeof itemKind>;
export type ChangeKind = Infer<typeof changeKind>;
export type ChangeItem = Infer<typeof changeItem>;
export type SiteStatus = Infer<typeof siteStatus>;
export type ChangeStatus = Infer<typeof changeStatus>;
