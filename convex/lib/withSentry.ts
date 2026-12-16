"use node";

import { addBreadcrumb, captureAction, flush, initSentry } from "./sentryNode";

const asRecord = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null ? (x as Record<string, unknown>) : {};

function appCode(err: unknown): string | undefined {
  const data = asRecord(asRecord(err)["data"]);
  return typeof data["code"] === "string" ? data["code"] : undefined;
}

/**
 * Business errors (budget, rate limit, bad input, state conflicts) are breadcrumbs, not events.
 * Only UPSTREAM_FAILED and unexpected exceptions are reported.
 */
export const isExpectedError = (err: unknown): boolean => {
  const code = appCode(err);
  return code !== undefined && code !== "UPSTREAM_FAILED";
};

const tagOf = (args: unknown, key: string): string | undefined => {
  const v = asRecord(args)[key];
  return typeof v === "string" ? v : undefined;
};

/** Wraps a Convex action handler: reports unexpected errors, flushes, and rethrows. */
export function withSentry<Ctx, Args, R>(
  name: string,
  handler: (ctx: Ctx, args: Args) => Promise<R>,
): (ctx: Ctx, args: Args) => Promise<R> {
  return async (ctx, args) => {
    initSentry();
    try {
      return await handler(ctx, args);
    } catch (err) {
      const code = appCode(err);
      if (isExpectedError(err)) {
        addBreadcrumb(`${name} failed`, { code });
      } else {
        const tags: Record<string, string> = { op: name };
        const siteId = tagOf(args, "siteId");
        const runId = tagOf(args, "runId");
        if (siteId) tags["siteId"] = siteId;
        if (runId) tags["runId"] = runId;
        const cause = asRecord(err)["cause"];
        captureAction(cause ?? err, { tags, ...(code ? { extra: { code } } : {}) });
      }
      await flush(2000);
      throw err;
    }
  };
}
