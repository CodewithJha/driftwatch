import { Suspense, lazy } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router";
import { AppShell } from "./components/AppShell";
import { RouteAnnouncer } from "./components/RouteAnnouncer";
import { EmptyState } from "./components/ui";
import { OwnerGate } from "./components/OwnerGate";
import { getOwnerKey } from "./lib/owner";
import { Feed } from "./routes/Feed";

const AddSite = lazy(() => import("./routes/AddSite").then((m) => ({ default: m.AddSite })));
const SitePicker = lazy(() =>
  import("./routes/SitePicker").then((m) => ({ default: m.SitePicker })),
);
const ChangeDetail = lazy(() =>
  import("./routes/ChangeDetail").then((m) => ({ default: m.ChangeDetail })),
);
const SiteDetail = lazy(() =>
  import("./routes/SiteDetail").then((m) => ({ default: m.SiteDetail })),
);
const Sites = lazy(() => import("./routes/Sites").then((m) => ({ default: m.Sites })));
const Settings = lazy(() => import("./routes/Settings").then((m) => ({ default: m.Settings })));

export default function App() {
  const ownerKey = getOwnerKey();
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <OwnerGate ownerKey={ownerKey}>
        <AppShell ownerKey={ownerKey}>
          <RouteAnnouncer />
          <Suspense
            fallback={
              <p className="muted" role="status">
                Loading…
              </p>
            }
          >
            <Routes>
              <Route path="/" element={<Feed ownerKey={ownerKey} />} />
              <Route path="/c/:changeId" element={<ChangeDetail ownerKey={ownerKey} />} />
              <Route path="/sites" element={<Sites ownerKey={ownerKey} />} />
              <Route path="/sites/new" element={<AddSite ownerKey={ownerKey} />} />
              <Route path="/sites/:siteId/select" element={<SitePicker ownerKey={ownerKey} />} />
              <Route path="/sites/:siteId" element={<SiteDetail ownerKey={ownerKey} />} />
              <Route path="/settings" element={<Settings ownerKey={ownerKey} />} />
              <Route
                path="*"
                element={
                  <EmptyState
                    title="Page not found."
                    body="That address does not exist."
                    actions={
                      <Link to="/" className="btn">
                        Back to timeline
                      </Link>
                    }
                  />
                }
              />
            </Routes>
          </Suspense>
        </AppShell>
      </OwnerGate>
    </BrowserRouter>
  );
}
