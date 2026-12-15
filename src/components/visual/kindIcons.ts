import {
  Activity,
  FileText,
  GitCompare,
  Hourglass,
  Plus,
  ShieldAlert,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import type { ChangeKind } from "../../../convex/lib/validators";

export const KIND_ICON: Record<ChangeKind, LucideIcon> = {
  breaking: ShieldAlert,
  deprecation: Hourglass,
  removed: Trash2,
  behavior_change: GitCompare,
  new_api: Plus,
  docs_only: FileText,
  other: Activity,
};

export const KIND_PLAIN: Record<ChangeKind, string> = {
  breaking: "Breaks existing calls",
  deprecation: "Going away soon",
  removed: "Page removed",
  behavior_change: "Behaves differently",
  new_api: "New capability",
  docs_only: "Wording only",
  other: "Changed",
};
