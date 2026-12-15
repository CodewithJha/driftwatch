import { useRef, useState } from "react";

/**
 * Clipboard writes only, never reads (UI 19). On failure the text is
 * selected in a temporary field so Ctrl+C still works; the outcome is
 * announced in a local live region until the toast region ships.
 */
export function CopyButton({
  text,
  label,
  copiedLabel = "Copied",
}: {
  text: string;
  label: string;
  copiedLabel?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flash = (next: "copied" | "manual") => {
    setState(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 4000);
  };

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      flash("copied");
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.className = "visually-hidden";
      document.body.appendChild(area);
      area.focus();
      area.select();
      flash("manual");
    }
  };

  return (
    <span className="copy-btn-wrap">
      <button type="button" className="btn btn--quiet btn--sm" onClick={() => void onCopy()}>
        {state === "manual" ? "Press Ctrl+C" : label}
      </button>
      <span role="status" className="visually-hidden">
        {state === "copied" ? copiedLabel : ""}
      </span>
    </span>
  );
}
