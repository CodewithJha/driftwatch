import type { ChangeKind } from "../../../convex/lib/validators";

const KINDS: Record<ChangeKind, { label: string; glyph: string }> = {
  breaking: { label: "breaking", glyph: "[!]" },
  deprecation: { label: "deprecation", glyph: "[~]" },
  removed: { label: "removed", glyph: "[x]" },
  behavior_change: { label: "behavior", glyph: "[*]" },
  new_api: { label: "new api", glyph: "[+]" },
  docs_only: { label: "docs only", glyph: "[=]" },
  other: { label: "other", glyph: "[?]" },
};

/** Kind chip: outlined square, ASCII glyph plus word (UI 2.3). */
export function KindChip({ kind }: { kind: ChangeKind }) {
  const entry = KINDS[kind];
  return (
    <span className="kind-chip">
      <span className="kind-glyph" aria-hidden="true">
        {entry.glyph}
      </span>
      {entry.label}
    </span>
  );
}
