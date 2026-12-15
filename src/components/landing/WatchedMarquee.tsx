import { Marquee } from "../fx";

const SAMPLE = [
  "docs.ledgerly.dev",
  "postwave.example/docs",
  "nimbus.example/changelog",
  "tidepool.example/docs/auth",
  "kestrel.example/docs",
  "api.payments.example",
  "sdk.queue.example/releases",
  "edge.example/docs/runtime",
];

export function WatchedMarquee({ hosts }: { hosts?: string[] }) {
  const items = hosts && hosts.length >= 3 ? hosts : SAMPLE;
  return (
    <div className="watched">
      <Marquee label="Watched documentation sites" duration={36}>
        {items.map((h) => (
          <span key={h} className="watched-item">
            <span className="watched-dot" aria-hidden="true" />
            {h}
          </span>
        ))}
      </Marquee>
    </div>
  );
}
