// DEMO DATA ONLY. Stand-in for "convex/react" when VITE_DEMO_DATA=1 (see
// vite.config.ts). It serves the seeded data from ./seed through the same
// hooks the real screens call, and every write resolves without storing anything.
import { getFunctionName } from "convex/server";
import { useCallback, useMemo, type ReactNode } from "react";
import {
  demoBudget,
  demoChangeDetail,
  demoChanges,
  demoChannels,
  demoPages,
  demoRuns,
  demoSites,
} from "./seed";

type Args = Record<string, unknown> | "skip" | undefined;

export class ConvexReactClient {
  readonly url: string;
  constructor(url: string) {
    this.url = url;
  }
}

export function ConvexProvider({ children }: { client: ConvexReactClient; children: ReactNode }) {
  return <>{children}</>;
}

const name = (fn: unknown) => getFunctionName(fn as Parameters<typeof getFunctionName>[0]);

function sitesWithUnread() {
  return demoSites.map((s) => ({
    ...s,
    unreadChanges: demoChanges.filter(
      (c) => c.list.siteId === s._id && c.list.severity !== "low" && !c.list.acknowledged,
    ).length,
  }));
}

function matchRows(a: Record<string, unknown>) {
  let rows = demoChanges.map((c) => c.list);
  if (a.siteId) rows = rows.filter((r) => r.siteId === a.siteId);
  if (a.severity) rows = rows.filter((r) => r.severity === a.severity);
  if (a.kind) rows = rows.filter((r) => r.kind === a.kind);
  if (a.stackOnly) rows = rows.filter((r) => r.relevant);
  return rows.sort((x, y) => y.detectedAt - x.detectedAt);
}

function answer(fn: string, a: Record<string, unknown>): unknown {
  switch (fn) {
    case "sites:list":
      return sitesWithUnread();
    case "sites:get": {
      const s = sitesWithUnread().find((x) => x._id === a.siteId);
      return s
        ? {
            ...s,
            ignorePatterns: [],
            discoveryNote: undefined,
            alertAll: false,
            scanIntervalHours: 6,
            activeRun: undefined,
          }
        : null;
    }
    case "sites:listPages":
      return demoPages(String(a.siteId));
    case "sites:recentRuns":
      return demoRuns(String(a.siteId));
    case "budget:status":
      return demoBudget;
    case "owners:quota":
      return { addsToday: 0, addsPerDay: 2, addsLeft: 2 };
    case "notify:channels":
      return demoChannels;
    case "changes:unreadCount":
      return {
        total: demoChanges.filter((c) => !c.list.acknowledged).length,
        inStack: demoChanges.filter(
          (c) => c.list.severity !== "low" && c.list.relevant && !c.list.acknowledged,
        ).length,
      };
    case "changes:get":
      return demoChangeDetail(String(a.changeId));
    case "changes:search": {
      const words = (typeof a.text === "string" ? a.text : "")
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      const hay = (r: { title: string; summary: string }) =>
        `${r.title} ${r.summary}`.toLowerCase();
      return matchRows(a).filter((r) => words.every((w) => hay(r).includes(w)));
    }
    default:
      return undefined;
  }
}

export function useQuery(fn: unknown, args?: Args) {
  if (args === "skip") return undefined;
  return answer(name(fn), args ?? {});
}

export function usePaginatedQuery(_fn: unknown, args: Args) {
  const key = JSON.stringify(args);
  // The serialized key keeps the result stable across renders with equal args.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const results = useMemo(() => matchRows(args === "skip" ? {} : (args ?? {})), [key]);
  return { results, status: "Exhausted" as const, loadMore: () => {} };
}

export function useMutation(fn: unknown) {
  const n = name(fn);
  return useCallback(
    (): Promise<unknown> =>
      Promise.resolve(
        n === "owners:ensure"
          ? { created: false }
          : n === "sites:add"
            ? { siteId: demoSites[0]!._id, existing: true }
            : null,
      ),
    [n],
  );
}

export function useAction(fn: unknown) {
  return useMutation(fn);
}
