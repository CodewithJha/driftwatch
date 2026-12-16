// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/vite-plugin", () => ({
  sentryVitePlugin: vi.fn(() => ({ name: "sentry-vite-plugin-mock" })),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function load(token: string) {
  vi.stubEnv("SENTRY_AUTH_TOKEN", token);
  vi.stubEnv("VITE_RELEASE", "abc123");
  vi.stubEnv("SENTRY_ORG", "");
  const plugin = await import("@sentry/vite-plugin");
  const config = (await import("../vite.config")).default;
  return { plugin, config };
}

describe("vite config source maps", () => {
  it("does nothing without SENTRY_AUTH_TOKEN", async () => {
    const { plugin, config } = await load("");
    expect(plugin.sentryVitePlugin).not.toHaveBeenCalled();
    expect(config.build?.sourcemap).toBe(false);
  });

  it("uploads hidden source maps for the release and deletes them afterwards", async () => {
    const { plugin, config } = await load("token-for-test");
    expect(config.build?.sourcemap).toBe("hidden");
    expect(plugin.sentryVitePlugin).toHaveBeenCalledWith(
      expect.objectContaining({
        org: "driftwatch",
        project: "driftwatch-web",
        release: { name: "abc123" },
        sourcemaps: { delete: true },
      }),
    );
  });
});
