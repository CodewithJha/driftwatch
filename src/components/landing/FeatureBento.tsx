import { BentoCell, BentoGrid, PixelBar, SeverityGauge } from "../fx";
import { Bell, Clock, FileDiff, Gauge, ShieldAlert, Zap } from "../fx/icons";

export function FeatureBento() {
  return (
    <section className="feat" aria-labelledby="feat-h">
      <h2 id="feat-h" className="sect-title">
        <span className="sect-kicker">What you get</span>
        Built to be read in ten seconds
      </h2>
      <BentoGrid>
        <BentoCell
          title="Real diffs, not summaries"
          icon={<FileDiff size={20} />}
          cols={2}
          rows={2}
        >
          <p>Every change keeps the raw added and removed lines, one click away.</p>
          <pre className="mini-diff" aria-label="Example diff">
            <span className="mini-del">- retries: 5</span>
            <span className="mini-add">+ retries: 3</span>
            <span className="mini-del">- Authorization: ApiKey</span>
            <span className="mini-add">+ Authorization: Bearer</span>
          </pre>
          <blockquote className="mini-quote">
            <span className="mini-quote-tag">EVIDENCE</span>
            “Bearer tokens are now required on every request.”
          </blockquote>
          <div className="ill-chips">
            <span className="ill-chip">breaking</span>
            <span className="ill-chip">auth header</span>
          </div>
        </BentoCell>
        <BentoCell title="Graded by risk" icon={<Gauge size={20} />}>
          <SeverityGauge severity="medium" size={150} />
        </BentoCell>
        <BentoCell title="Evidence first" icon={<ShieldAlert size={20} />}>
          <p>A model-written claim always sits beside the quote that backs it.</p>
        </BentoCell>
        <BentoCell title="Alerts where you work" icon={<Bell size={20} />}>
          <p>Slack or email through Composio, only for changes that matter.</p>
        </BentoCell>
        <BentoCell title="Honest about cost" icon={<Zap size={20} />}>
          <p>Credits are shown before you spend them.</p>
          <PixelBar value={4} max={10} label="Example credit budget, 4 of 10 used" />
        </BentoCell>
        <BentoCell title="Always on the clock" icon={<Clock size={20} />}>
          <p>Scheduled re-scans keep the log current without a refresh button.</p>
        </BentoCell>
      </BentoGrid>
    </section>
  );
}
