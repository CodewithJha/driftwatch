import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const demo = process.env.VITE_DEMO_DATA === "1";

// Demo mode swaps the Convex React client for seeded local data so the UI can
// be viewed without a backend. It never applies to a normal build.
export default defineConfig({
  plugins: [react()],
  resolve: demo
    ? {
        alias: [
          {
            find: /^convex\/react$/,
            replacement: fileURLToPath(new URL("./src/demo/convexReact.tsx", import.meta.url)),
          },
        ],
      }
    : {},
});
