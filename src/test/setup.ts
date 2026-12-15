import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  useAction: vi.fn(),
  usePaginatedQuery: vi.fn(),
}));

// No test talks to a real Convex deployment; every hook is a spy the test routes by function name.
vi.mock("convex/react", () => ({
  useQuery: mocks.useQuery,
  useMutation: mocks.useMutation,
  useAction: mocks.useAction,
  usePaginatedQuery: mocks.usePaginatedQuery,
}));

// jsdom has no IntersectionObserver or ResizeObserver; scroll-triggered effects need a no-op.
class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
globalThis.IntersectionObserver ??= NoopObserver as unknown as typeof IntersectionObserver;
globalThis.ResizeObserver ??= NoopObserver as unknown as typeof ResizeObserver;

Object.defineProperty(globalThis, "__convexMocks", { value: mocks });

afterEach(() => {
  cleanup();
  mocks.useQuery.mockReset();
  mocks.useMutation.mockReset();
  mocks.useAction.mockReset();
  mocks.usePaginatedQuery.mockReset();
});
