/**
 * Static placeholder blocks — no shimmer, per the motion rules (UI 2.6).
 * The busy parent carries aria-busy; the blocks themselves are hidden.
 */
export function Skeleton({ lines = 3, height }: { lines?: number; height?: number }) {
  return (
    <span className="skeleton" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <span
          key={i}
          className="skeleton-block"
          style={height !== undefined ? { height: `${height}px` } : undefined}
        />
      ))}
    </span>
  );
}
