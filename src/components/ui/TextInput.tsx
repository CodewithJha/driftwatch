import { useId, type InputHTMLAttributes } from "react";
import { InlineError } from "./InlineError";

/**
 * Labelled text input with help and error wiring (UI 17: every input has a
 * visible label; help and errors are linked with aria-describedby).
 */
export function TextInput({
  label,
  help,
  error,
  id,
  required = false,
  className = "",
  ...rest
}: {
  label: string;
  help?: string;
  error?: string;
} & InputHTMLAttributes<HTMLInputElement>) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const helpId = `${inputId}-help`;
  const errorId = `${inputId}-error`;
  const describedBy = [error ? errorId : null, help ? helpId : null].filter(Boolean).join(" ");
  return (
    <span className={`field ${className}`.trim()}>
      <label className="field-label" htmlFor={inputId}>
        {label}
        {required ? <span className="field-required"> (required)</span> : null}
      </label>
      <input
        id={inputId}
        className="input"
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...rest}
      />
      {help ? (
        <span className="field-help" id={helpId}>
          {help}
        </span>
      ) : null}
      {error ? <InlineError id={errorId}>{error}</InlineError> : null}
    </span>
  );
}
