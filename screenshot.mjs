// Usage: node screenshot.mjs <url> [label] [--width=1440] [--height=900] [--full]
// Saves to "./temporary screenshots/screenshot-N[-label].png" (auto-incremented, never overwritten).
import puppeteer from "puppeteer-core";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const flags = Object.fromEntries(args.filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("=")));
const [url = "http://localhost:3000", label] = args.filter((a) => !a.startsWith("--"));

const CHROME =
  process.env.CHROME_PATH ||
  ["/usr/sbin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p));
if (!CHROME) {
  console.error("No Chrome found. Set CHROME_PATH.");
  process.exit(1);
}

const dir = path.join(import.meta.dirname, "temporary screenshots");
mkdirSync(dir, { recursive: true });
const n = readdirSync(dir).reduce((max, f) => Math.max(max, Number(f.match(/^screenshot-(\d+)/)?.[1] ?? 0)), 0) + 1;
const file = path.join(dir, `screenshot-${n}${label ? "-" + label : ""}.png`);

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: Number(flags.width ?? 1440), height: Number(flags.height ?? 900), deviceScaleFactor: 1 });
  await page.goto(url, { waitUntil: "networkidle0", timeout: 60_000 });
  await new Promise((r) => setTimeout(r, Number(flags.wait ?? 1200)));
  await page.screenshot({ path: file, fullPage: flags.full !== undefined });
  console.log(file);
} finally {
  await browser.close();
}
