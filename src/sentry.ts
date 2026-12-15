import * as Sentry from "@sentry/react";
import { ConvexError } from "convex/values";

/** Business errors the UI already explains; they are not bugs (API 6.1). UPSTREAM_FAILED is reported. */
export const EXPECTED_CODES = new Set([
  "UNAUTHORIZED",
  "INVALID_ARGUMENT",
  "INVALID_URL",
  "PAGE_LIMIT",
  "QUOTA_EXCEEDED",
  "COOLDOWN",
  "BUDGET_EXCEEDED",
  "BUSY",
  "STATE_CONFLICT",
  "DEMO_DISABLED",
  "NOT_FOUND",
  "FORBIDDEN",
]);

export function isExpectedError(err: unknown): boolean {
  if (!(err instanceof ConvexError)) return false;
  const code = (err.data as { code?: unknown } | undefined)?.code;
  return typeof code === "string" && EXPECTED_CODES.has(code);
}

/** The owner key is a bearer secret and can appear in URLs, so query strings never leave the browser. */
export function stripQuery(url: string): string {
  const i = url.search(/[?#]/);
  return i === -1 ? url : url.slice(0, i);
}

const URL_KEYS = ["url", "from", "to"] as const;

export function scrubBreadcrumb(crumb: Sentry.Breadcrumb): Sentry.Breadcrumb {
  const data = crumb.data;
  if (!data) return crumb;
  const next: Record<string, unknown> = { ...data };
  for (const key of URL_KEYS) {
    const value = next[key];
    if (typeof value === "string") next[key] = stripQuery(value);
  }
  return { ...crumb, data: next };
}

export function beforeSend(
  event: Sentry.ErrorEvent,
  hint: Sentry.EventHint,
): Sentry.ErrorEvent | null {
  return isExpectedError(hint.originalException) ? null : event;
}

/** Does nothing without a DSN, so local development and tests never talk to Sentry. */
export function initSentry(
  dsn: string | undefined = import.meta.env.VITE_SENTRY_DSN,
  release: string | undefined = import.meta.env.VITE_RELEASE,
): boolean {
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    ...(release ? { release } : {}),
    dataCollection: { userInfo: false, cookies: false, urlQueryParams: false },
    tracesSampleRate: 0.2,
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({ maskAllText: true, blockAllMedia: true }),
    ],
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 1.0,
    beforeSend,
    beforeBreadcrumb: scrubBreadcrumb,
  });
  return true;
}

/** Reports an unexpected Convex call failure, tagged with the function name (no ownerKey). */
export function captureConvexError(fn: string, err: unknown): void {
  if (isExpectedError(err)) return;
  Sentry.captureException(err, { tags: { convexFn: fn } });
}

export { Sentry };
