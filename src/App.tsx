import { BrowserRouter, Route, Routes } from "react-router";
import { AppShell } from "./components/AppShell";
import { OwnerGate } from "./components/OwnerGate";
import { getOwnerKey } from "./lib/owner";
import { AddSite } from "./routes/AddSite";
import { SitePicker } from "./routes/SitePicker";
import { ChangeDetail } from "./routes/ChangeDetail";
import { Feed } from "./routes/Feed";
import { SiteDetail } from "./routes/SiteDetail";
import { Sites } from "./routes/Sites";
import { Settings } from "./routes/Settings";

export default function App() {
  const ownerKey = getOwnerKey();
  return (
    <BrowserRouter>
      <OwnerGate ownerKey={ownerKey}>
        <AppShell ownerKey={ownerKey}>
          <Routes>
            <Route path="/" element={<Feed ownerKey={ownerKey} />} />
            <Route path="/c/:changeId" element={<ChangeDetail ownerKey={ownerKey} />} />
            <Route path="/sites" element={<Sites ownerKey={ownerKey} />} />
            <Route path="/sites/new" element={<AddSite ownerKey={ownerKey} />} />
            <Route path="/sites/:siteId/select" element={<SitePicker ownerKey={ownerKey} />} />
            <Route path="/sites/:siteId" element={<SiteDetail ownerKey={ownerKey} />} />
            <Route path="/settings" element={<Settings ownerKey={ownerKey} />} />
            <Route path="*" element={<p>Page not found.</p>} />
          </Routes>
        </AppShell>
      </OwnerGate>
    </BrowserRouter>
  );
}
