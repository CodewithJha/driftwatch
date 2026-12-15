/**
 * Renders a stored Firecrawl change diff as plain text. The diffJson shape is
 * not verified yet, so it is shown as formatted JSON next to the raw text.
 * Never HTML: everything goes through React escaping (UI 1.6).
 */
export function Diff({ diffText, diffJson }: { diffText: string; diffJson?: unknown }) {
  return (
    <div>
      <pre data-testid="diff-text">{diffText || "No diff text stored."}</pre>
      {diffJson !== undefined && diffJson !== null ? (
        <details>
          <summary>Structured diff (diffJson)</summary>
          <pre data-testid="diff-json">
            {typeof diffJson === "string" ? diffJson : JSON.stringify(diffJson, null, 2)}
          </pre>
        </details>
      ) : null}
    </div>
  );
}
