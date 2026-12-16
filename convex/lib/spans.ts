import { startSpan } from "@sentry/core";

// Not a "use node" module: the Firecrawl and Composio clients are also imported by
// non-Node Convex files, which cannot bundle @sentry/node. @sentry/core shares the
// client that sentryNode.initSentry registers, and records nothing when none exists.
/** Times an outbound call as a span. Errors pass through unchanged. */
export function withSpan<T>(name: string, op: string, fn: () => Promise<T>): Promise<T> {
  return startSpan({ name, op }, fn);
}
