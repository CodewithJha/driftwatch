import { beforeEach, describe, expect, it, vi } from "vitest";
import { getOwnerKey, isStorageBlocked, resetOwnerKeyForTests } from "./owner";

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe("getOwnerKey", () => {
  beforeEach(() => {
    localStorage.clear();
    resetOwnerKeyForTests();
    vi.restoreAllMocks();
  });

  it("creates a UUID v4 and reuses it", () => {
    const first = getOwnerKey();
    expect(first).toMatch(V4);
    expect(getOwnerKey()).toBe(first);
    expect(localStorage.getItem("driftwatch.ownerKey")).toBe(first);
  });

  it("regenerates a stored value that is not a UUID v4", () => {
    localStorage.setItem("driftwatch.ownerKey", "not-a-uuid");
    const key = getOwnerKey();
    expect(key).toMatch(V4);
    expect(key).not.toBe("not-a-uuid");
    expect(localStorage.getItem("driftwatch.ownerKey")).toBe(key);
  });

  it("falls back to a stable in-memory key when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const first = getOwnerKey();
    expect(first).toMatch(V4);
    expect(getOwnerKey()).toBe(first);
    expect(isStorageBlocked()).toBe(true);
  });
});
