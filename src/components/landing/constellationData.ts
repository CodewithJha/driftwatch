export interface SkyNode {
  id: string;
  label: string;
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

export const SKY_NODES: SkyNode[] = SAMPLE.map((s) => ({
  id: s.label,
  label: s.label,
  drift: s.drift,
  to: "/sites/new",
}));

export const SEVERITY_WORD = { high: "HIGH", medium: "MED", low: "LOW" } as const;
