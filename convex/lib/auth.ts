import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { fail } from "./errors";

export const SYSTEM_OWNER = "system";
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isOwnerKey = (k: string): boolean => k !== SYSTEM_OWNER && UUID_V4.test(k);

export const canSee = (rowOwnerKey: string, ownerKey: string | null): boolean =>
  rowOwnerKey === SYSTEM_OWNER || rowOwnerKey === ownerKey;

/** Loads the owner row, or returns null for a malformed or unknown key. */
export async function readOwner(
  ctx: Pick<QueryCtx, "db">,
  ownerKey: string,
): Promise<Doc<"owners"> | null> {
  if (!isOwnerKey(ownerKey)) return null;
  return ctx.db
    .query("owners")
    .withIndex("by_key", (q) => q.eq("ownerKey", ownerKey))
    .unique();
}

export async function requireOwner(
  ctx: Pick<MutationCtx, "db">,
  ownerKey: string,
): Promise<Doc<"owners">> {
  const owner = await readOwner(ctx, ownerKey);
  if (!owner) throw fail("UNAUTHORIZED", "Unknown owner key");
  return owner;
}
