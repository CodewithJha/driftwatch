/** Shared layout (fractions of the stage) for the live page texture and the static SVG frame. */
export const PAGE_ROWS: ReadonlyArray<readonly [string, string, string]> = [
  ["retries", "int", "3"],
  ["currency", "string", "usd"],
  ["capture", "bool", "true"],
  ["timeout", "duration", "30s"],
  ["idempotency", "string", "none"],
  ["locale", "string", "en"],
  ["metadata", "object", "{}"],
];

export const DRIFT_ROW = 3;
export const NEW_VALUE = "10s";
export const ROW_TOP = 0.3;
export const ROW_STEP = 0.085;
export const COL_X = [0.08, 0.42, 0.7] as const;
export const HEADING = "payments-api";
export const SUBHEAD = "POST /v1/charges";

/** Vertical centre of the drifted row, as a fraction of stage height. */
export const CRACK_Y = ROW_TOP + ROW_STEP * DRIFT_ROW;
