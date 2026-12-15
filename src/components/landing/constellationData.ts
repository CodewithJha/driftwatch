export interface SkyNode {
  id: string;
  label: string;
  /** Position on a unit-ish sphere; the scene scales it. */
  home: [number, number, number];
  /** Present when this node has drifted: severity and the one-line change. */
  drift?: { severity: "high" | "medium" | "low"; line: string };
  /** In-app route opened on click. */
  to: string;
}

const SAMPLE: Array<Pick<SkyNode, "label" | "drift">> = [
  { label: "payments-api", drift: { severity: "high", line: "timeout default 30s to 10s" } },
  { label: "auth-sdk" },
  { label: "cloud-cli", drift: { severity: "medium", line: "--region flag deprecated" } },
  { label: "search-docs" },
  { label: "email-api" },
  { label: "sms-gateway", drift: { severity: "low", line: "new optional field: locale" } },
  { label: "queue-sdk" },
  { label: "maps-api" },
  { label: "ledger-docs" },
  { label: "storage-api" },
  { label: "webhooks" },
  { label: "cdn-config" },
  { label: "billing-docs" },
  { label: "edge-runtime" },
  { label: "graph-api" },
  { label: "vector-store" },
];

/** Evenly spread points on a sphere (golden-angle spiral), deterministic. */
function spherePoint(i: number, n: number): [number, number, number] {
  const y = 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(1 - y * y);
  const theta = Math.PI * (3 - Math.sqrt(5)) * i;
  return [Math.cos(theta) * r, y, Math.sin(theta) * r];
}

export const SKY_NODES: SkyNode[] = SAMPLE.map((s, i) => ({
  id: s.label,
  label: s.label,
  home: spherePoint(i, SAMPLE.length),
  drift: s.drift,
  to: "/sites/new",
}));

/** Each node links to its two nearest neighbours on the sphere (deduplicated). */
export const SKY_LINKS: Array<[number, number]> = (() => {
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  SKY_NODES.forEach((a, i) => {
    const near = SKY_NODES.map((b, j) => ({
      j,
      d: (a.home[0] - b.home[0]) ** 2 + (a.home[1] - b.home[1]) ** 2 + (a.home[2] - b.home[2]) ** 2,
    }))
      .filter((o) => o.j !== i)
      .sort((p, q) => p.d - q.d)
      .slice(0, 2);
    for (const { j } of near) {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push([i, j]);
      }
    }
  });
  return out;
})();

export const SEVERITY_WORD = { high: "HIGH", medium: "MED", low: "LOW" } as const;
