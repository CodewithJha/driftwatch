import { useReducedMotion } from "motion/react";
import { useRef } from "react";
import type { BudgetStatus } from "../lib/budgetGate";
import { useAnimatedNumber } from "./visual/Charts";

const fmt = (n: number) => n.toLocaleString("en-US");

// 270 degree dial, opening at the bottom.
const START = 135;
const SWEEP = 270;
const R = 78;
const C = 100;

function polar(angle: number, r = R): [number, number] {
  const t = (angle * Math.PI) / 180;
  return [C + r * Math.cos(t), C + r * Math.sin(t)];
}

function arc(from: number, to: number, r = R): string {
  const [x0, y0] = polar(START + from * SWEEP, r);
  const [x1, y1] = polar(START + to * SWEEP, r);
  const large = (to - from) * SWEEP > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * Credit pool as a dial. Used credits sweep in (needle and counter ease up),
 * the reserve is a hatched band at the end of the scale and the soft target
 * has its own tick. State is also written in words, so colour is never alone.
 */
export function BudgetMeter({ budget }: { budget: BudgetStatus }) {
  const { cap, reserve, used, softTarget } = budget;
  const reduced = useReducedMotion();
  const frac = (n: number) => Math.min(1, Math.max(0, n / cap));
  const hardStop = cap - reserve;
  const spendable = Math.max(0, budget.spendable);
  const label = `${fmt(used)} of ${fmt(cap)} credits used. ${fmt(reserve)} held in reserve. ${fmt(spendable)} spendable.`;
  const needle = useRef<SVGGElement>(null);
  const arcRef = useRef<SVGPathElement>(null);
  const num = useRef<SVGTextElement>(null);
  const usedFrac = frac(used);
  useAnimatedNumber(
    used,
    (v) => {
      const f = frac(v);
      needle.current?.setAttribute("transform", `rotate(${START + f * SWEEP} ${C} ${C})`);
      arcRef.current?.setAttribute("d", f > 0.001 ? arc(0, f) : "");
      if (num.current) num.current.textContent = fmt(Math.round(v));
    },
    !reduced,
  );
  const tick = (at: number) => {
    const [x0, y0] = polar(START + frac(at) * SWEEP, R - 12);
    const [x1, y1] = polar(START + frac(at) * SWEEP, R + 9);
    return { x0, y0, x1, y1 };
  };
  const goal = tick(softTarget);
  return (
    <div className={`meter meter--${budget.state}`}>
      <svg className="dial" viewBox="0 0 200 175" role="img" aria-label={label}>
        <path className="dial-track" d={arc(0, 1)} />
        <path className="dial-reserve" d={arc(frac(hardStop), 1)} />
        <path
          ref={arcRef}
          className="dial-used"
          d={reduced ? arc(0, Math.max(usedFrac, 0.001)) : ""}
        />
        <line className="dial-tick" x1={goal.x0} y1={goal.y0} x2={goal.x1} y2={goal.y1} />
        <g ref={needle} transform={`rotate(${START + (reduced ? usedFrac : 0) * SWEEP} ${C} ${C})`}>
          <path className="dial-needle" d={`M ${C + 18} ${C} L ${C + R - 16} ${C}`} />
        </g>
        <circle className="dial-hub" cx={C} cy={C} r="7" />
        <text ref={num} className="dial-num" x={C} y="146" textAnchor="middle">
          {reduced ? fmt(used) : "0"}
        </text>
        <text className="dial-sub" x={C} y="164" textAnchor="middle">
          of {fmt(cap)} credits
        </text>
      </svg>
      <ul className="dial-key" aria-hidden="true">
        <li>
          <i className="key key--used" />
          used
        </li>
        <li>
          <i className="key key--reserve" />
          reserve {fmt(reserve)}
        </li>
        <li>
          <i className="key key--goal" />
          target {fmt(softTarget)}
        </li>
      </ul>
    </div>
  );
}
