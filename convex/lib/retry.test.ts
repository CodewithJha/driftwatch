import { describe, expect, it, vi } from "vitest";
import { withBackoff } from "./retry";

const boom = new Error("boom");

function setup(extra: Partial<Parameters<typeof withBackoff>[1]> = {}) {
  const sleeps: number[] = [];
  const opts = {
    delaysMs: [5000, 15000, 45000],
    jitter: 0.2,
    retryOn: () => true,
    label: "t",
    sleep: (ms: number) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    random: () => 0.5,
    ...extra,
  };
  return { sleeps, opts };
}

describe("withBackoff", () => {
  it("returns on first success without sleeping", async () => {
    const { sleeps, opts } = setup();
    expect(await withBackoff(() => Promise.resolve(7), opts)).toBe(7);
    expect(sleeps).toEqual([]);
  });

  it("sleeps 5, 15, 45 s with zero jitter and then throws the last error", async () => {
    const { sleeps, opts } = setup();
    const fn = vi.fn().mockRejectedValue(boom);
    await expect(withBackoff(fn, opts)).rejects.toBe(boom);
    expect(fn).toHaveBeenCalledTimes(4);
    expect(sleeps).toEqual([5000, 15000, 45000]);
    expect(sleeps.reduce((a, b) => a + b)).toBeLessThanOrEqual(65_000);
  });

  it("succeeds after transient failures", async () => {
    const { opts } = setup();
    const fn = vi.fn().mockRejectedValueOnce(boom).mockResolvedValue("ok");
    expect(await withBackoff(fn, opts)).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("applies jitter bounds of plus or minus 20%", async () => {
    const low = setup({ random: () => 0 });
    await withBackoff(vi.fn().mockRejectedValueOnce(boom).mockResolvedValue(1), low.opts);
    expect(low.sleeps).toEqual([4000]);
    const high = setup({ random: () => 1 });
    await withBackoff(vi.fn().mockRejectedValueOnce(boom).mockResolvedValue(1), high.opts);
    expect(high.sleeps).toEqual([6000]);
  });

  it("lets a longer Retry-After win and ignores a shorter one", async () => {
    const longer = setup({ retryAfterMs: () => 20_000 });
    await withBackoff(vi.fn().mockRejectedValueOnce(boom).mockResolvedValue(1), longer.opts);
    expect(longer.sleeps).toEqual([20_000]);
    const shorter = setup({ retryAfterMs: () => 1_000 });
    await withBackoff(vi.fn().mockRejectedValueOnce(boom).mockResolvedValue(1), shorter.opts);
    expect(shorter.sleeps).toEqual([5_000]);
  });

  it("caps a single wait", async () => {
    const { sleeps, opts } = setup({ retryAfterMs: () => 600_000 });
    await withBackoff(vi.fn().mockRejectedValueOnce(boom).mockResolvedValue(1), opts);
    expect(sleeps).toEqual([60_000]);
  });

  it("stops at once when retryOn is false", async () => {
    const { sleeps, opts } = setup({ retryOn: () => false });
    const fn = vi.fn().mockRejectedValue(boom);
    await expect(withBackoff(fn, opts)).rejects.toBe(boom);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });

  it("runs once with an empty delays array", async () => {
    const { opts } = setup({ delaysMs: [] });
    const fn = vi.fn().mockRejectedValue(boom);
    await expect(withBackoff(fn, opts)).rejects.toBe(boom);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("passes the attempt number", async () => {
    const { opts } = setup();
    const seen: number[] = [];
    await withBackoff((a) => {
      seen.push(a);
      return a < 2 ? Promise.reject(boom) : Promise.resolve(a);
    }, opts);
    expect(seen).toEqual([0, 1, 2]);
  });
});
