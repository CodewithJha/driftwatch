import { getFunctionName } from "convex/server";
import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { vi, type Mock } from "vitest";

export type ConvexMocks = {
  useQuery: Mock;
  useMutation: Mock;
  useAction: Mock;
  usePaginatedQuery: Mock;
};

export function convexMocks(): ConvexMocks {
  return (globalThis as { __convexMocks?: ConvexMocks }).__convexMocks as ConvexMocks;
}

export type QueryHandlers = Record<string, (args: unknown) => unknown>;

type FnRef = Parameters<typeof getFunctionName>[0];

function fnName(fn: unknown): string {
  return getFunctionName(fn as FnRef);
}

/**
 * Routes useQuery and usePaginatedQuery calls to handlers keyed by function
 * name, for example "changes:list". usePaginatedQuery handlers return the
 * whole { results, status, loadMore } triple. A "skip" args value yields
 * undefined, matching the real client.
 */
export function routeQueries(handlers: QueryHandlers): void {
  const m = convexMocks();
  m.useQuery.mockImplementation((fn: unknown, args: unknown) => {
    if (args === "skip") return undefined;
    const handler = handlers[fnName(fn)];
    if (!handler) throw new Error(`Unexpected useQuery: ${fnName(fn)}`);
    return handler(args);
  });
  m.usePaginatedQuery.mockImplementation((fn: unknown, args: unknown) => {
    const handler = handlers[fnName(fn)];
    if (!handler) throw new Error(`Unexpected usePaginatedQuery: ${fnName(fn)}`);
    return handler(args);
  });
}

export type SpySet = { mutations: Map<string, Mock>; actions: Map<string, Mock> };

/**
 * Makes useMutation and useAction return one spy per function name. Each spy
 * resolves with results[name] (or null); override with mockRejectedValueOnce
 * to test error paths.
 */
export function spyWrites(results: Record<string, unknown> = {}): SpySet {
  const m = convexMocks();
  const spies: SpySet = { mutations: new Map(), actions: new Map() };
  const make = (map: Map<string, Mock>) => (fn: unknown) => {
    const name = fnName(fn);
    let spy = map.get(name);
    if (!spy) {
      spy = vi.fn(() => Promise.resolve(results[name] ?? null));
      map.set(name, spy);
    }
    return spy;
  };
  m.useMutation.mockImplementation(make(spies.mutations));
  m.useAction.mockImplementation(make(spies.actions));
  return spies;
}

/** Renders a single route inside a MemoryRouter, for screens that use useParams or Link. */
export function renderRoute(element: ReactElement, path: string, initial: string) {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route path={path} element={element} />
      </Routes>
    </MemoryRouter>,
  );
}
