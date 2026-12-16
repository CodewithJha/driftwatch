/**
 * Read-only smoke test of the deployed site and its production backend. It adds no
 * sites, starts no scans and spends no Firecrawl credits. Opt in with E2E_LIVE=1.
 * A fresh anonymous owner key is created, as for any new visitor.
 *
 * Usage: E2E_LIVE=1 npm run e2e:live
 * Env:   E2E_LIVE_URL  site to test (default the GitHub Pages deployment)
 *        E2E_OUT       directory for screenshots (default: none)
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "playwright";

if (process.env.E2E_LIVE !== "1") {
  console.log("skipped: set E2E_LIVE=1 to run the live smoke test");
  process.exit(0);
}

const BASE = (process.env.E2E_LIVE_URL ?? "https://codewithjha.github.io/driftwatch").replace(
  /\/+$/,
  "",
);
const OUT = process.env.E2E_OUT;
const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;

let checks = 0;
function assert(cond: unknown, message: string): asserts cond {
  checks++;
  if (!cond) throw new Error(message);
}

async function main(): Promise<void> {
  if (OUT) mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const failures: string[] = [];
  try {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      page.setDefaultTimeout(30_000);
      const problems: string[] = [];
      // GitHub Pages answers a deep link with a 404 page before the SPA redirect, so
      // only the console and uncaught errors from our own pages count here.
      page.on("console", (m) => {
        if (m.type() === "error" && !m.text().includes("status of 404")) {
          problems.push(`console: ${m.text()}`);
        }
      });
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));

      const step = async (name: string, fn: (p: Page) => Promise<void>) => {
        problems.length = 0;
        try {
          await fn(page);
          if (problems.length) throw new Error(problems.join("; "));
          console.log(`ok   [${vp.name}] ${name}`);
        } catch (e) {
          const message = e instanceof Error ? e.message.split("\n")[0] : String(e);
          failures.push(`[${vp.name}] ${name}: ${message}`);
          console.log(`FAIL [${vp.name}] ${name}: ${message}`);
        }
        if (OUT) {
          await page
            .screenshot({
              path: join(OUT, `live-smoke-${vp.name}-${name.replace(/\W+/g, "-")}.png`),
            })
            .catch(() => undefined);
        }
      };

      await step("landing", async (p) => {
        await p.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
        await p.locator("h1").first().waitFor();
        assert(/read the diff/i.test(await p.locator("h1").first().innerText()), "hero heading");
      });

      await step("backend answers on the add page", async (p) => {
        await p.goto(`${BASE}/sites/new`, { waitUntil: "domcontentloaded" });
        await p.getByRole("heading", { name: "Watch a docs site" }).waitFor();
        // Rendered only after budget.status and owners.quota return from production.
        await p.getByText(/Limits on this public demo/).waitFor();
      });

      await step("budget panel", async (p) => {
        await p.goto(`${BASE}/settings`, { waitUntil: "domcontentloaded" });
        await p.getByText(/OF 1,000 CREDITS/i).waitFor();
        await p.getByText(/Daily guard/i).waitFor();
        assert(await p.locator("#alerts").count(), "alerts section present");
      });

      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  console.log(`\n${checks} assertions, ${failures.length} failed step(s)`);
  if (failures.length) {
    for (const f of failures) console.log(` - ${f}`);
    process.exit(1);
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
