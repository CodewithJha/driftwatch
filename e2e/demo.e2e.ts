/**
 * End-to-end walk of every route and main UI flow in demo mode (seeded data, no
 * backend), at desktop and phone sizes. Dev tool, not part of the unit tests.
 * Fails on any console error, uncaught page error or horizontal overflow.
 *
 * Usage: npm run e2e
 * Env:   E2E_BASE_URL  use an already running demo server instead of starting Vite
 *        E2E_OUT       directory for screenshots (default: none)
 *        E2E_BROWSER   chromium (default) or webkit
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, webkit, type Browser, type Page } from "playwright";

const PORT = 5198;
const BASE = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;
const OUT = process.env.E2E_OUT;
const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900, mobile: false },
  { name: "phone", width: 390, height: 844, mobile: true },
] as const;

type Failure = { viewport: string; step: string; message: string };
const failures: Failure[] = [];
let checks = 0;

function assert(cond: unknown, message: string): asserts cond {
  checks++;
  if (!cond) throw new Error(message);
}

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("demo server did not start");
}

async function overflow(page: Page): Promise<string | null> {
  const [scroll, inner] = await page.evaluate<[number, number]>(
    "[document.documentElement.scrollWidth, window.innerWidth]",
  );
  return scroll > inner ? `horizontal overflow: scrollWidth ${scroll} > ${inner}` : null;
}

async function main(): Promise<void> {
  if (OUT) mkdirSync(OUT, { recursive: true });
  const server = process.env.E2E_BASE_URL
    ? undefined
    : spawn(
        process.execPath,
        ["node_modules/vite/bin/vite.js", "--port", String(PORT), "--strictPort"],
        { env: { ...process.env, VITE_DEMO_DATA: "1", VITE_BASE: "/" }, stdio: "ignore" },
      );
  let browser: Browser | undefined;
  try {
    await waitForServer();
    // Software GL so the WebGL scenes render in headless browsers.
    const type = process.env.E2E_BROWSER === "webkit" ? webkit : chromium;
    browser = await type.launch(
      type === chromium
        ? {
            args: [
              "--use-gl=angle",
              "--use-angle=swiftshader",
              "--enable-unsafe-swiftshader",
              "--ignore-gpu-blocklist",
            ],
          }
        : {},
    );
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.mobile && type === chromium,
        hasTouch: vp.mobile,
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      const problems: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") problems.push(`console: ${m.text()}`);
      });
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));

      const step = async (name: string, fn: () => Promise<void>) => {
        problems.length = 0;
        try {
          await fn();
          await page.waitForTimeout(250);
          const ov = await overflow(page);
          if (ov) problems.push(ov);
          if (problems.length) throw new Error(problems.join("; "));
          console.log(`ok   [${vp.name}] ${name}`);
        } catch (e) {
          const message =
            e instanceof Error ? e.message.split("\n").slice(0, 6).join(" | ") : String(e);
          failures.push({ viewport: vp.name, step: name, message });
          console.log(`FAIL [${vp.name}] ${name}: ${message}`);
        }
        if (OUT) {
          const file = `${vp.name}-${name.replace(/\W+/g, "-")}.png`;
          await page.screenshot({ path: join(OUT, file), fullPage: true }).catch(() => undefined);
        }
      };
      const go = async (path: string) => {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 30_000 });
        await page.evaluate("document.fonts.ready");
        await page.waitForTimeout(600);
      };
      const rows = () => page.locator(".log-row");
      // Rows animate out after a filter change, so poll until the count settles.
      const rowsWhere = async (ok: (n: number) => boolean): Promise<number> => {
        for (let i = 0; i < 25; i++) {
          const n = await rows().count();
          if (ok(n)) return n;
          await page.waitForTimeout(200);
        }
        return rows().count();
      };

      await step("landing", async () => {
        await go("/");
        assert(
          (await page.locator("h1").innerText()).toLowerCase().includes("read the diff"),
          "hero heading",
        );
        assert((await rows().count()) > 3, "timeline rows render on the landing page");
      });

      await step("feed search", async () => {
        await go("/");
        const all = await rows().count();
        await page.locator("#feed-search").fill("deprecated");
        const n = await rowsWhere((c) => c < all);
        assert(n > 0 && n < all, `search narrows rows (${n} of ${all})`);
        await page.locator("#feed-search").fill("zzzzqqq");
        assert((await rowsWhere((c) => c === 0)) === 0, "nonsense search shows no rows");
        await page.locator("#feed-search").fill("");
        assert((await rowsWhere((c) => c === all)) === all, "clearing search restores rows");
      });

      await step("feed filters", async () => {
        await go("/");
        const all = await rows().count();
        const sev = page.locator(".filters select").nth(1);
        const site = page.locator(".filters select").nth(0);
        await sev.selectOption("high");
        const high = await rowsWhere((c) => c < all);
        assert(high > 0 && high < all, `severity filter narrows rows (${high} of ${all})`);
        await sev.selectOption("");
        assert((await rowsWhere((c) => c === all)) === all, "clearing severity restores rows");
        await site.selectOption({ index: 1 });
        const one = await rowsWhere((c) => c < all);
        assert(one > 0 && one < all, `site filter narrows rows (${one} of ${all})`);
        await site.selectOption("");
        assert((await rowsWhere((c) => c === all)) === all, "clearing filters restores rows");
      });

      await step("change detail", async () => {
        await go("/");
        await page.locator(".log-link").first().click();
        await page.waitForSelector(".cd-diff");
        for (const mode of ["Unified", "Split"]) {
          await page.getByRole("button", { name: mode, exact: true }).click();
          await page.waitForTimeout(300);
          const checked = await page
            .getByRole("button", { name: mode, exact: true })
            .getAttribute("aria-pressed");
          assert(checked === "true", `${mode} view selected`);
          const ov = await overflow(page);
          assert(!ov, `${mode}: ${ov}`);
        }
        await page.getByRole("button", { name: "Acknowledge" }).click();
      });

      await step("sites list", async () => {
        await go("/sites");
        assert(
          (await page.locator("a[href^='/sites/demosite']").count()) >= 3,
          "demo sites listed",
        );
      });

      await step("site detail tabs", async () => {
        await go("/sites/demosite00000001");
        for (const tab of ["Pages", "Scans", "Settings", "Changes"]) {
          await page
            .getByRole("navigation", { name: "Site sections" })
            .getByRole("link", { name: tab, exact: true })
            .click();
          await page.waitForTimeout(300);
        }
      });

      await step("add site", async () => {
        await go("/sites/new");
        await page.getByRole("textbox").first().fill("http://192.168.0.1/docs");
        await page.getByRole("button", { name: "Find pages" }).click();
        await page.waitForTimeout(300);
        assert(
          (await page.locator("body").innerText()).toLowerCase().includes("private"),
          "private address is refused with a message",
        );
        await page.getByRole("textbox").first().fill("https://docs.example.com");
        await page.getByRole("button", { name: "Find pages" }).click();
        await page.waitForURL(/\/sites\/demosite/);
        await go("/sites/new");
        await page.getByRole("button", { name: /^Watch Convex/ }).click();
        await page.waitForURL(/\/sites\/demosite/);
      });

      await step("settings channels and budget", async () => {
        await go("/settings");
        const body = await page.locator("body").innerText();
        assert(body.includes("Alerts and integrations"), "alerts section");
        assert(body.includes("Budget and usage"), "budget section");
        assert(body.includes("1,000"), "budget total shown");
        await page.getByRole("button", { name: "Add channel" }).click();
        await page.waitForTimeout(300);
        assert(
          (await page.locator("input:invalid").count()) > 0,
          "empty target is rejected before submit",
        );
        await page.getByLabel(/^Target/).fill("acme/app");
        await page.getByRole("button", { name: "Add channel" }).click();
        await page.waitForTimeout(300);
      });

      await step("not found", async () => {
        await go("/nope");
        assert((await page.locator("body").innerText()).includes("Page not found"), "404 copy");
      });

      await ctx.close();
    }
  } finally {
    await browser?.close();
    server?.kill();
  }
  console.log(`\n${checks} assertions, ${failures.length} failed step(s)`);
  if (failures.length) process.exit(1);
}

await main();
