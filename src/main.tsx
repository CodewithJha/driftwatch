import "./sentryInit";
import "@fontsource-variable/unbounded/wght.css";
import "@fontsource-variable/instrument-sans/wght.css";
import "@fontsource/silkscreen/400.css";
import "@fontsource/silkscreen/700.css";
import "@fontsource/commit-mono/400.css";
import "@fontsource/commit-mono/500.css";
import "@fontsource/commit-mono/700.css";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/components.css";
import "./styles/landing.css";
import "./styles/feed.css";
import "./styles/screens.css";
import "./styles/diff.css";
import "./styles/fx.css";
import "./styles/visual.css";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import AppError from "./AppError";
import { Sentry } from "./sentry";

// VITE_DEMO_DATA=1 aliases convex/react to seeded local data (vite.config.ts).
const url =
  import.meta.env.VITE_DEMO_DATA === "1" ? "demo://local" : import.meta.env.VITE_CONVEX_URL;
if (!url) {
  throw new Error("VITE_CONVEX_URL is not set. Copy .env.example to .env.local and fill it in.");
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root, {
  onUncaughtError: Sentry.reactErrorHandler(),
  onCaughtError: Sentry.reactErrorHandler(),
  onRecoverableError: Sentry.reactErrorHandler(),
}).render(
  <StrictMode>
    <Sentry.ErrorBoundary fallback={<AppError />}>
      <ConvexProvider client={new ConvexReactClient(url)}>
        <App />
      </ConvexProvider>
    </Sentry.ErrorBoundary>
  </StrictMode>,
);
