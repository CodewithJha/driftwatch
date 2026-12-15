import { useCallback, useEffect, useState } from "react";
import type { ChangeListItem } from "./feedFilters";

/**
 * New rows are those that arrive after the first render and are newer than
 * everything already seen; older rows from "Load more" never count.
 */
function snapshot(rows: ChangeListItem[]) {
  return {
    ids: new Set(rows.map((r) => r._id)),
    newest: Math.max(...rows.map((r) => r.detectedAt)),
  };
}

export function useFreshRows(rows: ChangeListItem[] | undefined) {
  const [base, setBase] = useState<{ ids: Set<string>; newest: number } | null>(null);
  const [scrolled, setScrolled] = useState(false);

  if (base === null && rows && rows.length > 0) setBase(snapshot(rows));

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 600);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isFresh = useCallback(
    (r: ChangeListItem) => base !== null && !base.ids.has(r._id) && r.detectedAt >= base.newest,
    [base],
  );
  const count = rows ? rows.filter(isFresh).length : 0;
  const show = useCallback(() => {
    window.scrollTo({ top: 0 });
    if (rows) {
      setBase(snapshot(rows));
    }
  }, [rows]);
  return { isFresh, count: scrolled ? count : 0, announce: count, show };
}
