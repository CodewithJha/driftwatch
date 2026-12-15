import { normalizeUrl } from "../../convex/lib/normalizeUrl";
import { readError } from "./errors";

export type UrlCheck = { ok: true; normalized: string } | { ok: false; message: string };

/**
 * Client precheck that mirrors the server's SSRF guard so obvious mistakes
 * fail without a network call. The server stays authoritative (UI 6.2).
 * A bare host such as docs.example.com is read as https.
 */
export function checkUrl(input: string): UrlCheck {
  const raw = input.trim();
  if (raw === "") return { ok: false, message: "Enter an address." };
  const withScheme =
    /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^/]*:\d+(\/|$)/.test(raw) ? raw : `https://${raw}`;
  try {
    return { ok: true, normalized: normalizeUrl(withScheme) };
  } catch (e) {
    return { ok: false, message: readError(e).message };
  }
}
