import { initSentry } from "./sentry";

// Imported first by main.tsx so the SDK is active before the rest of the app loads.
initSentry();
