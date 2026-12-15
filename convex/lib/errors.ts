import { ConvexError } from "convex/values";

export type ErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_ARGUMENT"
  | "INVALID_URL"
  | "PAGE_LIMIT"
  | "QUOTA_EXCEEDED"
  | "COOLDOWN"
  | "BUDGET_EXCEEDED"
  | "BUSY"
  | "RATE_LIMITED"
  | "DEMO_DISABLED"
  | "STATE_CONFLICT"
  | "UPSTREAM_FAILED";

export type AppErrorData = { code: ErrorCode; message: string; retryAfterMs?: number };

export const fail = (code: ErrorCode, message: string, extra?: { retryAfterMs?: number }) =>
  new ConvexError<AppErrorData>({ code, message, ...extra });
