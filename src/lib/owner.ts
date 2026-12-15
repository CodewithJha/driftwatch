const STORAGE_KEY = "driftwatch.ownerKey";
const V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let memoryKey: string | null = null;
let storageBlocked = false;

function readStored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    storageBlocked = true;
    return null;
  }
}

/**
 * Returns the anonymous owner key (UUID v4) for this browser, creating and
 * storing it on first use. Falls back to an in-memory key when storage is
 * unavailable (private mode); the key is then lost when the tab closes.
 */
export function getOwnerKey(): string {
  const stored = readStored();
  if (stored && V4_PATTERN.test(stored)) return stored;
  const key = memoryKey ?? crypto.randomUUID();
  memoryKey = key;
  try {
    localStorage.setItem(STORAGE_KEY, key);
  } catch {
    storageBlocked = true;
  }
  return key;
}

/** True when localStorage threw, meaning the key lives only in memory. */
export function isStorageBlocked(): boolean {
  return storageBlocked;
}

/** Test hook: clears the in-memory fallback and the blocked flag. */
export function resetOwnerKeyForTests(): void {
  memoryKey = null;
  storageBlocked = false;
}
