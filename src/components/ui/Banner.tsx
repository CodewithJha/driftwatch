import { useState, type ReactNode } from "react";
import { Button } from "./Button";

function wasDismissed(key: string): boolean {
  try {
    return sessionStorage.getItem(`driftwatch.banner.${key}`) === "1";
  } catch {
    return false;
  }
}

/**
 * Page-level message under the header. Info and warn are role="status",
 * error is role="alert" (UI 4.1). Dismissal is remembered per session;
 * budget banners stay non-dismissible by simply omitting dismissKey.
 */
export function Banner({
  tone,
  title,
  children,
  action,
  dismissKey,
}: {
  tone: "info" | "warn" | "error";
  title: string;
  children?: ReactNode;
  action?: { label: string; onClick: () => void; busy?: boolean };
  dismissKey?: string;
}) {
  const [dismissed, setDismissed] = useState(() => (dismissKey ? wasDismissed(dismissKey) : false));
  if (dismissed) return null;
  return (
    <div className={`banner banner--${tone}`} role={tone === "error" ? "alert" : "status"}>
      <span className="banner-stamp" aria-hidden="true">
        {tone === "error" ? "!!" : tone === "warn" ? "!" : "i"}
      </span>
      <div className="banner-body">
        <p className="banner-title">{title}</p>
        {children ? <div className="banner-text">{children}</div> : null}
      </div>
      {action ? (
        <Button variant="secondary" busy={action.busy} onClick={action.onClick}>
          {action.label}
        </Button>
      ) : null}
      {dismissKey ? (
        <button
          type="button"
          className="banner-dismiss"
          aria-label="Dismiss this message"
          onClick={() => {
            try {
              sessionStorage.setItem(`driftwatch.banner.${dismissKey}`, "1");
            } catch {
              // Storage blocked: dismissal simply lasts for this render.
            }
            setDismissed(true);
          }}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}
