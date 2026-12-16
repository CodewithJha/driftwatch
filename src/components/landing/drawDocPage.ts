import {
  COL_X,
  CRACK_Y,
  DRIFT_ROW,
  HEADING,
  NEW_VALUE,
  PAGE_ROWS,
  ROW_STEP,
  ROW_TOP,
  SUBHEAD,
} from "./pageLayout";

const INK = "#0b0b0a";
const PAPER = "#1a1917";
const BONE = "#ece7d6";
const MUTED = "#9a9484";
const ACID = "#c6ff3d";
const DEL = "#ffb4a0";
const MONO = '"Commit Mono", ui-monospace, monospace';
const PIXEL = '"Silkscreen", ui-monospace, monospace';

function drawVariant(ctx: CanvasRenderingContext2D, w: number, h: number, changed: boolean): void {
  const m = Math.min(w, h);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#2a2823";
  ctx.lineWidth = Math.max(1, m * 0.003);
  ctx.strokeRect(w * 0.03, h * 0.03, w * 0.94, h * 0.94);
  ctx.fillStyle = INK;
  ctx.fillRect(w * 0.03, h * 0.03, w * 0.94, h * 0.012);
  ctx.textBaseline = "middle";

  ctx.fillStyle = BONE;
  ctx.font = `700 ${m * 0.075}px ${MONO}`;
  ctx.fillText(HEADING, w * COL_X[0], h * 0.12);
  ctx.fillStyle = MUTED;
  ctx.font = `${m * 0.038}px ${MONO}`;
  ctx.fillText(SUBHEAD, w * COL_X[0], h * 0.195);

  ctx.font = `${m * 0.03}px ${PIXEL}`;
  ctx.fillStyle = MUTED;
  ["PARAM", "TYPE", "DEFAULT"].forEach((t, i) => ctx.fillText(t, w * COL_X[i]!, h * 0.238));
  ctx.fillStyle = "#3a382f";
  ctx.fillRect(w * 0.08, h * 0.256, w * 0.84, Math.max(1, h * 0.003));

  PAGE_ROWS.forEach((row, i) => {
    const y = h * (ROW_TOP + ROW_STEP * i);
    const drift = i === DRIFT_ROW;
    if (drift && changed) {
      ctx.fillStyle = "rgba(198,255,61,0.12)";
      ctx.fillRect(w * 0.06, y - h * ROW_STEP * 0.46, w * 0.88, h * ROW_STEP * 0.92);
    }
    ctx.font = `${m * 0.04}px ${MONO}`;
    row.forEach((cell, c) => {
      const x = w * COL_X[c]!;
      ctx.fillStyle = c === 0 ? BONE : MUTED;
      if (drift && c === 2) {
        if (changed) {
          ctx.fillStyle = DEL;
          ctx.fillText(cell, x, y);
          const cw = ctx.measureText(cell).width;
          ctx.fillRect(x, y, cw, Math.max(1.5, m * 0.004));
          ctx.fillStyle = ACID;
          ctx.font = `700 ${m * 0.045}px ${MONO}`;
          ctx.fillText(NEW_VALUE, x + cw + m * 0.03, y);
          ctx.font = `${m * 0.04}px ${MONO}`;
        } else {
          ctx.fillStyle = BONE;
          ctx.fillText(cell, x, y);
        }
        return;
      }
      ctx.fillText(cell, x, y);
    });
  });
}

/**
 * Draws two square copies of the page side by side into one texture: the page
 * as it was (left half) and as it is now (right half). The shader shows the
 * right half through the tear.
 */
export function drawDocPage(canvas: HTMLCanvasElement, size: number): void {
  const w = size;
  const h = size;
  canvas.width = w * 2;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  drawVariant(ctx, w, h, false);
  ctx.save();
  ctx.translate(w, 0);
  drawVariant(ctx, w, h, true);
  ctx.restore();
}

export { CRACK_Y };
