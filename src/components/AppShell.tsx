import { Suspense, lazy, type ReactNode } from "react";
import { AppHeader } from "./AppHeader";
import { BottomNav } from "./BottomNav";

// The trace is decoration: it loads after first paint and never blocks content.
const DrumTrace = lazy(() => import("./DrumTrace"));

export function AppShell({ ownerKey, children }: { ownerKey: string; children: ReactNode }) {
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <Suspense fallback={null}>
        <DrumTrace />
      </Suspense>
      <AppHeader ownerKey={ownerKey} />
      <main id="main" className="page" tabIndex={-1}>
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
