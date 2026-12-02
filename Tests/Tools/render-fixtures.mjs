// Draws the parallax test images of the harness and encodes them as WebP: a landscape and a portrait pair, each an
// opaque background and a transparent foreground, at most 50 KiB per file.
// Usage: node Tests/Tools/render-fixtures.mjs --ffmpeg <path to ffmpeg>
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launchBrowsers } from "./browsers.mjs";

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const argv = process.argv.slice(2);
const ffmpeg = argv.indexOf("--ffmpeg") >= 0 ? argv[argv.indexOf("--ffmpeg") + 1] : process.env.FFMPEG || "ffmpeg";
const output = path.join(repository, "Tests", "Harness", "fixtures");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "dreams-fixtures-"));
fs.mkdirSync(output, { recursive: true });

// A sky with a sun and two ranges of hills.
const background = (width, height) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B4C9B"/><stop offset="0.6" stop-color="#6FA8DC"/><stop offset="1" stop-color="#F4C27A"/></linearGradient>
    <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFF4D6"/><stop offset="0.4" stop-color="#FFE08A" stop-opacity="0.9"/><stop offset="1" stop-color="#FFE08A" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#sky)"/>
  <circle cx="860" cy="330" r="170" fill="url(#sun)"/>
  <path d="M0 470 C 180 400 320 430 480 380 C 640 330 760 420 920 390 C 1080 360 1180 400 1280 380 L1280 720 L0 720 Z" fill="#4E7A6B"/>
  <path d="M0 540 C 220 480 420 520 620 490 C 820 460 1000 520 1280 480 L1280 720 L0 720 Z" fill="#2F5D4A"/>
</svg>`;

// Ground, grass and a few shapes in front, transparent above.
const foreground = (width, height) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice">
  <path d="M0 600 C 200 570 420 590 640 580 C 860 570 1060 595 1280 575 L1280 720 L0 720 Z" fill="#1E4D2B"/>
  <path d="M0 640 C 240 620 460 640 640 632 C 820 624 1040 645 1280 628 L1280 720 L0 720 Z" fill="#163B21"/>
  <circle cx="300" cy="610" r="46" fill="#F5F5F5"/><circle cx="300" cy="610" r="46" fill="none" stroke="#202020" stroke-width="6"/>
  <path d="M286 592 L314 592 L322 616 L300 632 L278 616 Z" fill="#202020"/>
  <path d="M1040 610 L1040 470 L1180 470 L1180 610" fill="none" stroke="#EDEDED" stroke-width="12"/>
  <path d="M120 600 C 130 560 150 540 170 600 Z M200 605 C 214 548 236 548 248 605 Z" fill="#2E6B3A"/>
</svg>`;

const pairs = [
    { name: "Background", svg: background, width: 1280, height: 720, alpha: false },
    { name: "Foreground", svg: foreground, width: 1280, height: 720, alpha: true },
    { name: "PortraitBackground", svg: background, width: 720, height: 1280, alpha: false },
    { name: "PortraitForeground", svg: foreground, width: 720, height: 1280, alpha: true },
];

const [{ browser }] = await launchBrowsers(["chromium"]);
for (const pair of pairs) {
    const page = await browser.newPage({ viewport: { width: pair.width, height: pair.height }, deviceScaleFactor: 1 });
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:transparent">${pair.svg(pair.width, pair.height)}</body></html>`);
    const png = path.join(scratch, pair.name + ".png");
    await page.screenshot({ path: png, omitBackground: pair.alpha, clip: { x: 0, y: 0, width: pair.width, height: pair.height } });
    await page.close();
    const target = path.join(output, pair.name + ".webp");
    const codec = pair.alpha ? ["-c:v", "libwebp", "-quality", "70", "-pix_fmt", "yuva420p"] : ["-c:v", "libwebp", "-quality", "70"];
    const result = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", "-i", png, ...codec, "-compression_level", "6", target], { stdio: "inherit" });
    if (result.status !== 0) throw new Error("ffmpeg failed for " + pair.name);
    console.log(`${pair.name}.webp ${pair.width}x${pair.height} ${(fs.statSync(target).size / 1024).toFixed(1)} KiB`);
}
await browser.close();
fs.rmSync(scratch, { recursive: true, force: true });
