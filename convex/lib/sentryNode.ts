"use node";

import * as Sentry from "@sentry/node";

let ready = false;

/** No-op without SENTRY_DSN. Sentry must never break an action. */
export function initSentry(): void {
  if (ready || !process.env.SENTRY_DSN) return;
  try {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.SENTRY_ENVIRONMENT ?? "production",
      // v11 replaced sendDefaultPii with dataCollection: collect nothing user-identifying.
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [] },
      // Node auto-instrumentation needs --import preloading, which Convex does not allow,
      // so only the manual spans from withSpan are recorded. 10% stays well inside the free quota.
      tracesSampleRate: 0.1,
      ...(process.env.SENTRY_RELEASE ? { release: process.env.SENTRY_RELEASE } : {}),
    });
    ready = true;
  } catch {
    /* ignore */
  }
}

export function captureAction(
  err: unknown,
  ctx: { tags?: Record<string, string>; extra?: Record<string, unknown> } = {},
): void {
  if (!ready) return;
  try {
    Sentry.withScope((scope) => {
      if (ctx.tags) scope.setTags(ctx.tags);
      if (ctx.extra) scope.setExtras(ctx.extra);
      Sentry.captureException(err);
    });
  } catch {
    /* ignore */
  }
}

/** Reports a cron run to a Sentry monitor (in_progress, then ok or error). Always rethrows fn's error. */
export function withCronMonitor<T>(
  slug: string,
  schedule: { value: number; unit: "minute" | "hour" | "day" },
  fn: () => Promise<T>,
): Promise<T> {
  if (!ready) return fn();
  return Sentry.withMonitor(slug, fn, {
    schedule: { type: "interval", ...schedule },
    checkinMargin: 10,
    maxRuntime: 10,
    timezone: "UTC",
  });
}

export function captureWarning(message: string, tags?: Record<string, string>): void {
  if (!ready) return;
  try {
    Sentry.captureMessage(message, { level: "warning", ...(tags ? { tags } : {}) });
  } catch {
    /* ignore */
  }
}

export function addBreadcrumb(message: string, data?: Record<string, unknown>): void {
  if (!ready) return;
  try {
    Sentry.addBreadcrumb({
      category: "driftwatch",
      message,
      level: "info",
      ...(data ? { data } : {}),
    });
  } catch {
    /* ignore */
  }
}

/** flush keeps the client enabled; close would disable it for the lifetime of a reused isolate. */
export async function flush(timeoutMs = 2000): Promise<void> {
  if (!ready) return;
  try {
    await Sentry.flush(timeoutMs);
  } catch {
    /* ignore */
  }
}

/** Test hook: forget that init ran. */
export function resetSentryForTests(): void {
  ready = false;
}
