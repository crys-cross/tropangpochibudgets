// Films Pochi's tour from the real app screens, using demo data, and writes
// public/pochi/tour-portrait.mp4 and tour-landscape.mp4. Needs Chrome and ffmpeg.
//
//   1. On an empty throwaway LOCAL database: npm run db:migrate, then
//      npm run demo:seed -- --skip-password-change, then start the app.
//   2. TOUR_PASSWORD=<mika's demo password> npm run tour:render
//
// The scenes and captions are in src/shared/tour.json, which the app also shows as text.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";

const ROOT = path.resolve(import.meta.dirname, "../..");
const BASE = process.env.TOUR_URL ?? "http://localhost:3000";
const LOGIN = process.env.TOUR_LOGIN ?? "mika";
const FPS = 24;
const LENGTH = 60;
const WORKERS = 4;
const SCENES = JSON.parse(readFileSync(path.join(ROOT, "src/shared/tour.json"), "utf8"));
const FORMATS = [
  { name: "portrait", w: 720, h: 1280, band: 300, view: { width: 390, height: 844, deviceScaleFactor: 2 } },
  { name: "landscape", w: 1280, h: 720, band: 150, view: { width: 1040, height: 640, deviceScaleFactor: 1.5 } },
];

if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("The tour is only filmed from a local demo app.");
if (!process.env.TOUR_PASSWORD) throw new Error("Set TOUR_PASSWORD to the demo member's password.");
const chrome = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/sbin/google-chrome", "/usr/bin/chromium"].find((p) => p && existsSync(p));
if (!chrome) throw new Error("Chrome not found. Set CHROME_PATH to its location.");
const encoders = spawnSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8" }).stdout ?? "";
const encoder = encoders.includes("libx264")
  ? ["-c:v", "libx264", "-crf", "25", "-preset", "slow"]
  : encoders.includes("libopenh264")
    ? ["-c:v", "libopenh264", "-b:v", "620k"]
    : null;
if (!encoder) throw new Error("This needs ffmpeg with an H.264 encoder (libx264 or libopenh264).");
// TOUR_STILLS=<folder> saves one picture per scene instead, to check them quickly.
const stills = process.env.TOUR_STILLS;
const launch = () => puppeteer.launch({ executablePath: chrome, args: ["--no-sandbox", "--hide-scrollbars"] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Real screens, plus where each thing worth pointing at sits on them. */
async function capture(format) {
  const browser = await launch();
  const page = await browser.newPage();
  await page.setViewport(format.view);
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle0" });
  await page.type("#loginName", LOGIN);
  await page.type("#password", process.env.TOUR_PASSWORD);
  await page.click(".login__submit");
  await page.waitForSelector(".hero__group", { timeout: 60_000 });
  const group = await page.$eval(".hero__group", (e) => e.textContent);
  if (!group.startsWith("Example")) throw new Error("This isn't the demo data. Refusing to film it.");
  await page.waitForFunction(() => new URL(location.href).searchParams.has("group"));
  const id = new URL(page.url()).searchParams.get("group");

  const shots = {};
  const snap = async (name, targets, whole = true) => {
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    // The meadow is fixed to the window, so stretch the window instead of stitching.
    if (whole) await page.setViewport({ ...format.view, height: Math.min(3200, await page.evaluate(() => document.documentElement.scrollHeight)) });
    await page.evaluate(() => document.activeElement?.blur());
    await wait(400);
    const rects = await page.evaluate((t) => {
      const box = (sels) => {
        const rs = sels.map((s) => {
          const [css, i] = s.split("@");
          const el = document.querySelectorAll(css)[Number(i ?? 0)];
          if (!el) throw new Error(`Nothing matches ${s}`);
          return el.getBoundingClientRect();
        });
        const x = Math.min(...rs.map((r) => r.left)), y = Math.min(...rs.map((r) => r.top));
        return { x, y, w: Math.max(...rs.map((r) => r.right)) - x, h: Math.max(...rs.map((r) => r.bottom)) - y };
      };
      return Object.fromEntries(Object.entries(t).map(([k, { box: b, tap }]) => [k, { ...box(b), tap: tap && box([tap]) }]));
    }, targets);
    const data = await page.screenshot({ encoding: "base64" });
    const { width, height } = page.viewport();
    shots[name] = { src: `data:image/png;base64,${data}`, w: width, h: height, rects };
    if (whole) await page.setViewport(format.view);
  };
  const open = async (url, ready) => {
    await page.goto(BASE + url, { waitUntil: "networkidle0" });
    await page.waitForSelector(ready);
    await wait(2200); // Pochi finishes typing and the cards are dealt
  };
  const click = (css, text) =>
    page.evaluate((c, t) => [...document.querySelectorAll(c)].find((e) => e.textContent.includes(t)).click(), css, text);
  const fill = (css, value) =>
    page.$eval(css, (el, v) => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
      el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    }, value);

  const board = { board: { box: [".tabs", ".pay-card"] } };
  await open(`/?group=${id}`, ".pay-card");
  await snap("active", {
    ...board,
    hero: { box: [".hero"] },
    requestPay: { box: [".action"], tap: ".action" },
    postPay: { box: [".action@1"], tap: ".action@1" },
    filterButton: { box: [".board__filter"], tap: ".board__filter" },
  });
  for (const tab of ["overdue", "paid", "cancelled"]) {
    await open(`/?group=${id}&tab=${tab}`, ".pay-card");
    await snap(tab, board);
  }

  const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  await open(`/request-pay?group=${id}`, "#payName");
  await fill("#payName", "Samgyupsal dinner");
  await fill("#dueDate", soon);
  await fill("#total", "2400.00");
  for (const name of ["Mika", "Jun", "Bea"]) await click(".chip__face", name);
  await snap("request", {
    bill: { box: ["#payName", "#total"] },
    people: { box: [".chips.people", ".segmented"] },
    preview: { box: [".form-side"], tap: ".form-side .btn--gold" },
  });

  await open(`/post-pay?group=${id}`, ".share-opt");
  await page.evaluate(() => document.querySelectorAll('input[name="share"]')[2].click());
  await snap("post", {
    shares: { box: [".share-wrap@0", ".share-wrap@2"] },
    tally: { box: [".pay-tally"] },
    amounts: { box: [".pay-items", ".submit-btn"], tap: ".submit-btn" },
  });

  await open(`/?group=${id}`, ".pay-card");
  await page.click(".board__filter");
  await page.waitForFunction(() => document.querySelectorAll(".filter select")[0]?.options.length > 1);
  await fill('.filter input[type="date"]', new Date().toISOString().slice(0, 10));
  await page.evaluate(() => {
    const s = document.querySelectorAll(".filter select")[0];
    const o = [...s.options].find((x) => x.text === "Mika");
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, o.value);
    s.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.evaluate(() => {
    const s = document.querySelectorAll(".filter select")[1];
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "to-pay");
    s.dispatchEvent(new Event("change", { bubbles: true }));
    document.activeElement?.blur();
  });
  await snap("filter", {
    filterWho: { box: [".filter__range", ".filter select@0"] },
    filterDirection: { box: [".filter select@1", '.filter [type="submit"]'], tap: '.filter [type="submit"]' },
  }, false);
  await page.click('.filter [type="submit"]');
  await page.waitForSelector(".board__clear");
  await wait(600);
  await snap("filtered", { results: { box: [".board__bar", ".pay-card"] } });
  await browser.close();
  return shots;
}

/** Builds the stage in a page that already has the app's fonts and color tokens. */
async function stage(browser, format, shots) {
  const page = await browser.newPage();
  await page.setJavaScriptEnabled(false);
  await page.setViewport({ width: format.w, height: format.h });
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle0" });
  await page.evaluate(
    async ({ w, h, band, shots, scenes, length }) => {
      const winH = h - band;
      const tall = h > w;
      const css = `
        html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:var(--pine-900)}
        .win{position:absolute;inset:0 0 auto 0;height:${winH}px;overflow:hidden;background:var(--sky-top)}
        .win img{position:absolute;left:0;top:0;transform-origin:0 0;max-width:none}
        .ring{position:absolute;border-radius:22px;box-shadow:0 0 0 5px var(--gold),0 0 0 9px var(--outline),0 0 0 2000px rgb(8 30 32/.38)}
        .tap{position:absolute;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:rgb(255 244 214/.55);box-shadow:0 0 0 5px var(--gold),0 0 0 8px var(--outline)}
        .label{position:absolute;right:14px;bottom:16px;padding:5px 14px;border-radius:99px;background:var(--mint-50);color:var(--cocoa);font:700 ${tall ? 20 : 17}px var(--font-text);box-shadow:0 0 0 3px var(--outline)}
        .band{position:absolute;inset:auto 0 0 0;height:${band}px;background:var(--pine-900);box-shadow:inset 0 6px 0 var(--cream),0 0 0 3px var(--outline);display:flex;align-items:center;
          padding:0 ${tall ? 32 : 48}px 0 ${tall ? 250 : 236}px}
        .band p{margin:0;color:var(--mint-50);font:700 ${tall ? 36 : 32}px/1.25 var(--font-display);text-wrap:balance}
        .who{position:absolute;left:${tall ? -6 : 14}px;bottom:${tall ? 6 : -8}px;width:${tall ? 256 : 212}px;height:${tall ? 256 : 212}px}
        .who img{position:absolute;inset:0;width:100%;height:100%}
        .bar{position:absolute;left:0;bottom:0;height:6px;background:var(--gold)}`;
      document.body.innerHTML = `<style>${css}</style><div class="win"></div><div class="band"><p></p></div>
        <div class="who">${["", "-blink", "-happy", "-worried"].map((f) => `<img data-face="${f}" src="/pochi/pochi-mascot${f}.webp">`).join("")}</div>
        <div class="label">Example bills</div>`;
      const win = document.querySelector(".win");
      const imgs = {};
      for (const [k, s] of Object.entries(shots)) {
        const img = new Image();
        img.src = s.src;
        img.style.width = `${s.w}px`;
        win.append(img);
        imgs[k] = img;
      }
      const ring = win.appendChild(Object.assign(document.createElement("div"), { className: "ring" }));
      const tap = win.appendChild(Object.assign(document.createElement("div"), { className: "tap" }));
      const text = document.querySelector(".band p");
      const faces = [...document.querySelectorAll(".who img")];
      await Promise.all([...document.images].map((i) => i.decode()));
      await document.fonts.ready;

      const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - (1 - x) ** 3);
      const camera = (scene, into = 99) => {
        const s = shots[scene.shot], r = s.rects[scene.focus], base = w / s.w, pad = tall ? 24 : 40;
        const k = Math.min(Math.max(Math.min(w / (r.w + pad * 2), winH / (r.h + pad * 2)), base), base * (tall ? 1.15 : 1.5));
        const keep = (v, size, room) => Math.min(0, Math.max(room - size, v));
        // Center it, or show its top when it is taller than the window.
        const y = r.h * k > winH - 40 ? 30 - r.y * k : winH / 2 - (r.y + r.h / 2) * k;
        if (scene.pan && r.h * k > winH - 40) {
          const end = winH - 30 - (r.y + r.h) * k;
          return { k, x: keep(w / 2 - (r.x + r.w / 2) * k, s.w * k, w), y: keep(y + (end - y) * ease((into - 1.2) / 1.2), s.h * k, winH) };
        }
        return { k, x: keep(w / 2 - (r.x + r.w / 2) * k, s.w * k, w), y: keep(y, s.h * k, winH) };
      };
      const put = (img, c) => (img.style.transform = `translate(${c.x}px,${c.y}px) scale(${c.k})`);

      window.seek = (t) => {
        const i = scenes.findLastIndex((s) => s.at <= t);
        const scene = scenes[i], prev = scenes[i - 1], end = scenes[i + 1]?.at ?? length;
        const into = t - scene.at, move = ease(into / 0.6), to = camera(scene, into);
        let c = to;
        if (prev?.shot === scene.shot) {
          const from = camera(prev);
          c = { k: from.k + (to.k - from.k) * move, x: from.x + (to.x - from.x) * move, y: from.y + (to.y - from.y) * move };
        }
        for (const [k, img] of Object.entries(imgs)) img.style.opacity = 0;
        put(imgs[scene.shot], c);
        imgs[scene.shot].style.opacity = 1; // a clean cut: fades leave ghosts at this file size
        win.append(imgs[scene.shot], ring, tap);

        const r = shots[scene.shot].rects[scene.focus], m = 8;
        const top = Math.max(16, r.y * c.k + c.y - m), bottom = Math.min(winH - 16, (r.y + r.h) * c.k + c.y + m);
        Object.assign(ring.style, {
          left: `${Math.max(14, r.x * c.k + c.x - m)}px`, top: `${top}px`, height: `${bottom - top}px`,
          width: `${Math.min(w - 14, (r.x + r.w) * c.k + c.x + m) - Math.max(14, r.x * c.k + c.x - m)}px`,
          opacity: scene.focus === "hero" ? 0 : Math.min(ease((into - 0.45) / 0.35), ease((end - t) / 0.2)),
        });
        const press = scene.tap && r.tap ? (t - (end - 1)) / 0.7 : -1;
        tap.style.opacity = press > 0 && press < 1 ? Math.sin(press * Math.PI) : 0;
        if (r.tap) {
          tap.style.left = `${(r.tap.x + r.tap.w / 2) * c.k + c.x}px`;
          tap.style.top = `${(r.tap.y + r.tap.h / 2) * c.k + c.y}px`;
          tap.style.transform = `scale(${1.3 - 0.4 * Math.sin(Math.max(0, press) * Math.PI)})`;
        }
        text.textContent = scene.text;
        text.style.opacity = i ? ease(into / 0.25) : 1;
        const face = t % 3.4 > 3.25 ? "-blink" : scene.face ? `-${scene.face}` : "";
        for (const f of faces) f.style.opacity = f.dataset.face === face ? 1 : 0;
        const hop = into < 0.5 ? Math.sin((into / 0.5) * Math.PI) * 14 : 0;
        document.querySelector(".who").style.transform = `translateY(${-hop + Math.sin(t * 2.2) * 2}px)`;
      };
    },
    { ...format, shots, scenes: SCENES, length: LENGTH },
  );
  return page;
}

async function film(format, dir) {
  const shots = await capture(format);
  if (stills) {
    const browser = await launch();
    const page = await stage(browser, format, shots);
    for (const { at } of SCENES) {
      await page.evaluate((t) => window.seek(t), at + Number(process.env.TOUR_AT ?? 1.6));
      await page.screenshot({ path: path.join(stills, `${format.name}-${String(at).padStart(2, "0")}.jpg`), type: "jpeg", quality: 90 });
    }
    return browser.close();
  }
  const frames = FPS * LENGTH;
  await Promise.all(
    Array.from({ length: WORKERS }, async (_, n) => {
      const browser = await launch();
      const page = await stage(browser, format, shots);
      for (let f = n; f < frames; f += WORKERS) {
        await page.evaluate((t) => window.seek(t), f / FPS);
        await page.screenshot({ path: path.join(dir, `${format.name}-${String(f).padStart(5, "0")}.jpg`), type: "jpeg", quality: 95 });
      }
      await browser.close();
    }),
  );
  const out = path.join(ROOT, "public/pochi", `tour-${format.name}.mp4`);
  const res = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(dir, `${format.name}-%05d.jpg`),
    ...encoder, "-vf", "scale=out_range=tv,format=yuv420p", "-g", String(FPS), "-movflags", "+faststart", "-an", out], { stdio: "inherit" });
  if (res.status !== 0) throw new Error(`ffmpeg failed for ${format.name}`);
  console.log(`${path.relative(ROOT, out)}: ${(statSync(out).size / 1e6).toFixed(1)} MB`);
}

const dir = mkdtempSync(path.join(os.tmpdir(), "pochi-tour-"));
try {
  await Promise.all(FORMATS.map((f) => film(f, dir)));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
