const TOKEN = /(ghp_|gho_|github_pat_|xox[abprs]-|Bearer\s+)\S+/g;

/** Token-shaped strings must never be stored or sent to a third party (SECURITY). */
export const redactTokens = (s: string): string => s.replace(TOKEN, "[redacted]");

export const MAX_ERROR_TEXT = 300;

const isControl = (code: number) => code < 0x20 || code === 0x7f;

/** Redacts, replaces control characters with spaces, and caps stored error text at 300 characters. */
export function sanitizeError(s: string): string {
  let clean = "";
  for (const ch of redactTokens(s)) clean += isControl(ch.codePointAt(0) ?? 0) ? " " : ch;
  return clean.length > MAX_ERROR_TEXT ? clean.slice(0, MAX_ERROR_TEXT) : clean;
}
