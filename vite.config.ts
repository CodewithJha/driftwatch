import { copyFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const demo = process.env.VITE_DEMO_DATA === "1";

// Demo mode swaps the Convex React client for seeded local data so the UI can
// be viewed without a backend. It never applies to a normal build.
// GitHub Pages has no SPA rewrites: it serves 404.html for unknown paths, so
// the app shell is duplicated there. .nojekyll stops Pages from ignoring files.
function githubPagesFallback(): Plugin {
  let outDir = "dist";
  return {
    name: "github-pages-fallback",
    apply: "build",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      copyFileSync(`${outDir}/index.html`, `${outDir}/404.html`);
      writeFileSync(`${outDir}/.nojekyll`, "");
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE || "/",
  plugins: [react(), githubPagesFallback()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return undefined;
          if (/node_modules\/(@sentry|@sentry-internal)\//.test(id)) return "vendor-sentry";
          if (/node_modules\/(motion|framer-motion|motion-dom|motion-utils)\//.test(id)) {
            return "vendor-motion";
          }
          if (/node_modules\/(react|react-dom|react-router|scheduler)\//.test(id)) {
            return "vendor-react";
          }
          if (/node_modules\/convex\//.test(id)) return "vendor-convex";
          return undefined;
        },
      },
    },
  },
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
