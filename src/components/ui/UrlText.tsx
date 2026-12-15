/** A URL as data, not a link: muted host, ink path, middle-truncated. */
export function UrlText({
  url,
  maxChars = 56,
  showHost = true,
}: {
  url: string;
  maxChars?: number;
  showHost?: boolean;
}) {
  let host = "";
  let rest = url;
  try {
    const parsed = new URL(url);
    host = parsed.host;
    rest = parsed.pathname + parsed.search + parsed.hash;
  } catch {
    // Not a parseable URL: show it whole, truncated.
  }
  const full = showHost && host ? host + rest : rest || url;
  const shown =
    full.length > maxChars
      ? `${full.slice(0, Math.ceil(maxChars / 2) - 1)}…${full.slice(-Math.floor(maxChars / 2))}`
      : full;
  const hostPart = showHost && host && shown.startsWith(host) ? host : null;
  return (
    <span className="mono mono--wrap url-text" title={url}>
      {hostPart ? (
        <>
          <span className="url-host">{hostPart}</span>
          <span>{shown.slice(hostPart.length)}</span>
        </>
      ) : (
        shown
      )}
    </span>
  );
}
