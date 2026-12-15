import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";

/**
 * The one button. `busy` keeps the label, sets aria-busy and blocks a second
 * press. `disabledReason` is a visible hint under the button, because a
 * disabled control cannot show a tooltip reliably (UI 4.2).
 */
export function Button({
  variant = "secondary",
  busy = false,
  disabled = false,
  disabledReason,
  children,
  type = "button",
  className = "",
  ...rest
}: {
  variant?: "primary" | "secondary" | "quiet" | "danger";
  busy?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  children: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const hintId = useId();
  const isDisabled = disabled || busy;
  const button = (
    <button
      type={type}
      className={`btn btn--${variant} ${className}`.trim()}
      disabled={isDisabled}
      aria-busy={busy || undefined}
      aria-describedby={disabledReason ? hintId : undefined}
      {...rest}
    >
      {children}
      {busy ? (
        <span className="btn-ellipsis" aria-hidden="true">
          …
        </span>
      ) : null}
    </button>
  );
  if (!disabledReason) return button;
  return (
    <span className="btn-wrap">
      {button}
      <span className="btn-hint" id={hintId}>
        {disabledReason}
      </span>
    </span>
  );
}
