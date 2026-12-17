import { useQuery } from "convex/react";
import { Component, type ReactNode } from "react";
import { Link } from "react-router";
import { api } from "../../../convex/_generated/api";
import { Sentry } from "../../sentry";
import { ExternalLink } from "../ui/ExternalLink";

const CHANNEL_NAME: Record<string, string> = { github: "GitHub issue", slack: "Slack alert" };

/**
 * Under the hero: the newest change on the public log and, when its alerts
 * were delivered, direct links to the GitHub issue and the Slack message.
 * Reads the same queries as the timeline and the change page; renders nothing
 * until a change exists.
 */
/** The strip is optional context, so a failing query hides it instead of the page. */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown): void {
    Sentry.captureException(error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function LatestProof({ ownerKey }: { ownerKey: string }) {
  return (
    <Quiet>
      <Strip ownerKey={ownerKey} />
    </Quiet>
  );
}

function Strip({ ownerKey }: { ownerKey: string }) {
  const first = useQuery(api.changes.list, {
    ownerKey,
    paginationOpts: { numItems: 1, cursor: null },
  });
  const latest = first && Array.isArray(first.page) ? first.page[0] : undefined;
  const detail = useQuery(api.changes.get, latest ? { ownerKey, changeId: latest._id } : "skip");
  if (!latest) return null;
  const proofs = (detail?.alerts ?? []).filter(
    (a) => a.status === "sent" && a.externalUrl && CHANNEL_NAME[a.channelType],
  );
  return (
    <aside className="proof" aria-label="Latest detected change">
      <p className="proof-label">Latest detected change</p>
      <p className="proof-title">
        <span className={`proof-sev proof-sev--${latest.severity}`}>{latest.severity}</span>{" "}
        <Link to={`/c/${latest._id}`}>{latest.title}</Link>
        <span className="proof-site"> on {latest.siteName}</span>
      </p>
      <p className="proof-links">
        <Link to={`/c/${latest._id}`}>Diff and extracted items</Link>
        {proofs.map((a) => (
          <ExternalLink key={a._id} href={a.externalUrl!}>
            {CHANNEL_NAME[a.channelType]}
          </ExternalLink>
        ))}
      </p>
    </aside>
  );
}
