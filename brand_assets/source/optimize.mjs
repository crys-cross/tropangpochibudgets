// Makes the small WebP files the app loads from the full-size PNGs in brand_assets/.
//   node brand_assets/source/optimize.mjs
// Uses sharp, which Next.js already installs.
import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const assets = path.resolve(import.meta.dirname, "..");
const out = path.resolve(assets, "..", "public", "pochi");

/** File name prefix → width in pixels, about twice the size shown on screen. */
const WIDTHS = [
  ["pochi-mascot", 512],
  ["pochi-sit", 512],
  ["pochi-avatar", 320],
  ["icon-", 144],
  ["moon", 320],
  ["cloud-", 512],
  ["island", 1280],
  ["meadow-phone", 780],
  ["meadow-desktop", 1920],
];

const sources = [];
for (const dir of [assets, path.join(assets, "scene")]) {
  for (const file of await readdir(dir)) if (file.endsWith(".png")) sources.push(path.join(dir, file));
}

await mkdir(out, { recursive: true });
const made = await Promise.all(
  sources.map(async (file) => {
    const name = path.basename(file, ".png");
    const width = WIDTHS.find(([prefix]) => name.startsWith(prefix))?.[1];
    if (!width) return null; // pochi-sheet.png is for review only
    const target = path.join(out, `${name}.webp`);
    let image = sharp(file).resize({ width, withoutEnlargement: true });
    // The hills are rendered in daylight; dim them so panels and white text stand out at dusk.
    if (name.startsWith("meadow")) image = image.linear([0.8, 0.8, 0.8, 1], [0, 0, 0, 0]);
    await image.webp({ quality: 85, alphaQuality: 95, effort: 6 }).toFile(target);
    return { name, width, bytes: (await stat(target)).size };
  }),
);

const files = made.filter(Boolean);
for (const f of files) console.log(`${f.name.padEnd(24)} ${String(f.width).padStart(5)}px ${(f.bytes / 1024).toFixed(1).padStart(6)} KB`);
console.log(`${files.length} files, ${(files.reduce((n, f) => n + f.bytes, 0) / 1024).toFixed(0)} KB`);
