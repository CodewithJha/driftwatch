import type { ReactNode } from "react";
import { AppHeader } from "./AppHeader";
import { BottomNav } from "./BottomNav";
import { ShaderBackdrop } from "./fx/ShaderBackdrop";

export function AppShell({ ownerKey, children }: { ownerKey: string; children: ReactNode }) {
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <ShaderBackdrop />
      <AppHeader ownerKey={ownerKey} />
      <main id="main" className="page" tabIndex={-1}>
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
