/**
 * Dev tool, not part of the unit tests. Starts the Vite dev server in demo mode
 * (seeded data, no backend) and saves screenshots plus a hero video.
 * Usage: npm run screenshots
 */
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "playwright";

const OUT = process.env.OUT ?? "/workspace/buildbreak/screenshots-ui";
const PORT = 5199;
const BASE = `http://localhost:${PORT}`;
const DESKTOP = { width: 1440, height: 900 };

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Vite dev server did not start");
}

async function settle(page: Page, ms = 1800): Promise<void> {
  await page.evaluate("document.fonts.ready");
  if (page.url().replace(BASE, "") === "/") {
    await page.waitForSelector("canvas", { timeout: 15000 }).catch(() => undefined);
  }
  await page.waitForTimeout(ms);
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const server = spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "--port", String(PORT), "--strictPort"],
    {
      env: { ...process.env, VITE_DEMO_DATA: "1" },
      stdio: "ignore",
    },
  );
  try {
    await waitForServer();
    // Software GL so the WebGL scenes render in headless Chromium.
    const browser = await chromium.launch({
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
      ],
    });
    const shot = (page: Page, file: string, fullPage = false) =>
      page.screenshot({ path: join(OUT, file), fullPage });

    const ctx = await browser.newContext({ viewport: DESKTOP });
    const page = await ctx.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });
    page.on("pageerror", (e) => consoleErrors.push(e.message));

    await page.goto(BASE + "/");
    await settle(page);
    await shot(page, "01-hero-1440.png");
    console.log(
      consoleErrors.length
        ? "Landing console errors:\n" + consoleErrors.join("\n")
        : "Landing console: no errors",
    );

    await page.locator("#log").scrollIntoViewIfNeeded();
    await page.evaluate('document.getElementById("log")?.scrollIntoView()');
    await settle(page, 600);
    await shot(page, "02-feed-1440.png");

    await page.locator(".log-link").first().click();
    await page.waitForSelector(".cd-diff");
    const split = page.getByRole("radio", { name: "Split" });
    if (await split.count()) await split.click();
    await settle(page, 800);
    await shot(page, "03-change-detail-1440.png", true);

    await page.goto(BASE + "/sites/new");
    await settle(page, 800);
    await shot(page, "04-add-site-1440.png");
    await ctx.close();

    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const mp = await mobile.newPage();
    await mp.goto(BASE + "/");
    await settle(mp);
    await shot(mp, "05-mobile-390.png");
    await mobile.close();

    const tmp = join(OUT, ".video");
    rmSync(tmp, { recursive: true, force: true });
    const rec = await browser.newContext({
      viewport: DESKTOP,
      recordVideo: { dir: tmp, size: DESKTOP },
    });
    const rp = await rec.newPage();
    await rp.goto(BASE + "/");
    await rp.waitForSelector("canvas", { timeout: 15000 }).catch(() => undefined);
    await rp.waitForTimeout(1500);
    // Cursor sweeps over the page, rests on the fault line, then clicks.
    const stage = await rp.locator(".sky-stage").boundingBox();
    if (stage) {
      const at = (fx: number, fy: number) => ({
        x: stage.x + stage.width * fx,
        y: stage.y + stage.height * fy,
      });
      await rp.mouse.move(at(0.1, 0.2).x, at(0.1, 0.2).y);
      await rp.mouse.move(at(0.8, 0.3).x, at(0.8, 0.3).y, { steps: 40 });
      await rp.mouse.move(at(0.4, 0.55).x, at(0.4, 0.55).y, { steps: 40 });
      await rp.waitForTimeout(1800);
      await rp.mouse.down();
      await rp.mouse.up();
      await rp.waitForTimeout(3800);
    } else {
      await rp.waitForTimeout(7500);
    }
    await rec.close();
    const webm = readdirSync(tmp).find((f) => f.endsWith(".webm"));
    if (webm) {
      renameSync(join(tmp, webm), join(OUT, "hero.webm"));
      try {
        execFileSync(
          "ffmpeg",
          [
            "-y",
            "-loglevel",
            "error",
            "-i",
            join(OUT, "hero.webm"),
            "-t",
            "9",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            join(OUT, "hero.mp4"),
          ],
          { stdio: "inherit" },
        );
        rmSync(join(OUT, "hero.webm"));
      } catch {
        console.warn("ffmpeg unavailable; kept hero.webm");
      }
    }
    rmSync(tmp, { recursive: true, force: true });
    await browser.close();
    console.log("Saved to " + OUT);
  } finally {
    server.kill();
  }
}

await main();
