import { ConvexError } from "convex/values";
import type { ErrorCode } from "../../convex/lib/errors";

export type AppError = { code: ErrorCode | "UNKNOWN"; message: string; retryAfterMs?: number };

/** Decodes a ConvexError thrown by a mutation or action into the shared shape (BACKEND 3). */
export function readError(e: unknown): AppError {
  if (e instanceof ConvexError) {
    const data: unknown = e.data;
    if (typeof data === "object" && data !== null && "code" in data && "message" in data) {
      return data as AppError;
    }
  }
  return { code: "UNKNOWN", message: e instanceof Error ? e.message : "Something went wrong" };
}

/** Milliseconds as whole seconds, for cooldown messages. */
export function retryAfterSeconds(ms: number | undefined): number | null {
  return ms === undefined ? null : Math.max(1, Math.ceil(ms / 1000));
}
