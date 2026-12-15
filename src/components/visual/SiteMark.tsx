const TONES = ["acid", "signal", "tape", "mint", "bone"] as const;

function hash(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h;
}

function monogram(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}

/**
 * Site icon. No favicon request leaves the browser: the tile is a pixel-notched
 * monogram whose colour comes from a hash of the name, so a site always looks the same.
 */
export function SiteMark({ name, size = 40 }: { name: string; size?: number }) {
  const tone = TONES[hash(name) % TONES.length]!;
  return (
    <span
      className={`site-mark site-mark--${tone}`}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {monogram(name)}
    </span>
  );
}
