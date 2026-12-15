/**
 * Loading marker. A static ring (the "nothing loops" motion rule bans a
 * spinning indicator, UI 2.6); under reduced motion it is three static dots.
 * The label reaches assistive tech through role="status".
 */
export function Spinner({ label }: { label: string }) {
  return (
    <span className="spinner" role="status">
      <span className="spinner-ring" aria-hidden="true" />
      <span className="spinner-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="visually-hidden">{label}</span>
    </span>
  );
}
