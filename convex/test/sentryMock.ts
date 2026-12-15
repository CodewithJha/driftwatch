import { vi } from "vitest";

/** Stand-in for @sentry/node. Install it with vi.mock("@sentry/node", ...sentryMock). */
export const sentry = {
  init: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  addBreadcrumb: vi.fn(),
  flush: vi.fn(() => Promise.resolve(true)),
  scope: { setTags: vi.fn(), setExtras: vi.fn() },
  reset(): void {
    this.init.mockReset();
    this.captureException.mockReset();
    this.captureMessage.mockReset();
    this.addBreadcrumb.mockReset();
    this.flush.mockReset();
    this.flush.mockResolvedValue(true);
    this.scope.setTags.mockReset();
    this.scope.setExtras.mockReset();
  },
};

export const sentryMock = () => ({
  init: sentry.init,
  captureException: sentry.captureException,
  captureMessage: sentry.captureMessage,
  addBreadcrumb: sentry.addBreadcrumb,
  flush: sentry.flush,
  withScope: (cb: (scope: typeof sentry.scope) => void) => cb(sentry.scope),
});
