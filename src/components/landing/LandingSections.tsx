import { StackStrip } from "./StackStrip";
import { PipelineStory } from "./PipelineStory";
import { FeatureBento } from "./FeatureBento";
import { StatsStrip, type SiteStat } from "./StatsStrip";
import { WatchedMarquee } from "./WatchedMarquee";

interface SiteLike extends SiteStat {
  host?: string;
  rootUrl?: string;
}

function hostOf(s: SiteLike): string | undefined {
  if (s.host) return s.host;
  try {
    return s.rootUrl ? new URL(s.rootUrl).host : undefined;
  } catch {
    return undefined;
  }
}

/** Everything between the hero and the live log. */
export function LandingSections({ sites }: { sites: SiteLike[] | undefined }) {
  const hosts = (sites ?? []).map(hostOf).filter((h): h is string => Boolean(h));
  return (
    <>
      <StatsStrip sites={sites} />
      <WatchedMarquee hosts={hosts} />
      <StackStrip />
      <PipelineStory />
      <FeatureBento />
      <div className="tape" aria-hidden="true" />
      <div className="live-intro">
        <span className="live-dot" aria-hidden="true" />
        <span className="sect-kicker">Live feed</span>
        <p>Every change below arrived through the pipeline above.</p>
      </div>
    </>
  );
}
