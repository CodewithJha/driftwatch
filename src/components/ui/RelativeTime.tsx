import { useEffect, useState } from "react";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// One shared 30s ticker for every RelativeTime on the page (UI 4.2), instead
// of an interval per row.
const listeners = new Set<(at: number) => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(fn: (at: number) => void): () => void {
  listeners.add(fn);
  if (timer === undefined) {
    timer = setInterval(() => {
      const at = Date.now();
      listeners.forEach((fn) => fn(at));
    }, 30_000);
  }
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

export function formatRelative(at: number, ref: number): string {
  const diff = ref - at;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} h ago`;
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)} d ago`;
  const date = new Date(at);
  const base = `${MONTHS[date.getMonth()]} ${date.getDate()}`;
  return date.getFullYear() === new Date(ref).getFullYear()
    ? base
    : `${base}, ${date.getFullYear()}`;
}

/** <time> with relative text and the absolute UTC time in the title. */
export function RelativeTime({ at, now }: { at: number; now?: number }) {
  const [ticked, setTicked] = useState(() => Date.now());
  useEffect(() => (now === undefined ? subscribe(setTicked) : undefined), [now]);
  const ref = now ?? ticked;
  const iso = new Date(at).toISOString();
  const title = `${iso.slice(0, 19).replace("T", " ")} UTC`;
  return (
    <time className="reltime" dateTime={iso} title={title}>
      {formatRelative(at, ref)}
    </time>
  );
}
