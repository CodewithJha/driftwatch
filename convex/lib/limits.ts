import {
  ADDS_PER_DAY,
  DAILY_CREDIT_CAP,
  GLOBAL_ADDS_PER_DAY,
  MAX_WATCHED_PAGES,
} from "./constants";

/** Reads a non-negative integer Convex env var, falling back on anything unset or malformed. */
function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

export const dailyCreditCap = (): number => intEnv("DAILY_CREDIT_CAP", DAILY_CREDIT_CAP);
export const ownerAddsPerDay = (): number => intEnv("OWNER_ADDS_PER_DAY", ADDS_PER_DAY);
export const globalAddsPerDay = (): number => intEnv("GLOBAL_ADDS_PER_DAY", GLOBAL_ADDS_PER_DAY);
export const maxWatchedPages = (): number => intEnv("MAX_WATCHED_PAGES", MAX_WATCHED_PAGES);

/** URL adds spend credits, so the operator can switch them off. Presets stay allowed. */
export const publicAddsAllowed = (): boolean => process.env.ALLOW_PUBLIC_ADDS !== "false";
