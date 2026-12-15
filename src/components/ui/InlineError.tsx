import type { ReactNode } from "react";

/** Field-level error, linked to its input with aria-describedby (UI 17). */
export function InlineError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p className="inline-error" id={id} role="alert">
      <span className="inline-error-mark" aria-hidden="true">
        !
      </span>
      <span>{children}</span>
    </p>
  );
}
