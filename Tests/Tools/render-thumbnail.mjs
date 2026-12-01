// Renders UnityTemplate/thumbnail.png, the 128x128 picture of the template in Unity's Player Settings: the brand D in the
// logo gradient on the loader's dark background, from the geometry in Tests/Harness/brand-geometry.html.
// Usage: node Tests/Tools/render-thumbnail.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowsers } from "./browsers.mjs";

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const geometry = fs.readFileSync(path.join(repository, "Tests", "Harness", "brand-geometry.html"), "utf8");
const dPath = /var dPath = "([^"]+)"/.exec(geometry)[1];
const output = path.join(repository, "UnityTemplate", "thumbnail.png");

const html = `<!DOCTYPE html><html><body style="margin:0;width:128px;height:128px;overflow:hidden;background:#14141D">
<div style="position:absolute;inset:0;background:radial-gradient(circle at 50% 46%, rgba(138,99,255,0.32), rgba(66,165,251,0.10) 45%, rgba(20,20,29,0) 72%)"></div>
<svg width="128" height="128" viewBox="0 0 128 128" style="position:absolute;left:0;top:0">
  <defs>
    <linearGradient id="fill" x1="0" y1="0" x2="100" y2="101" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#42A5FB"/><stop offset="1" stop-color="#DA5FE7"/>
    </linearGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4"/></filter>
  </defs>
  <g transform="translate(28 27.5) scale(0.72)">
    <path d="${dPath}" fill="url(#fill)" opacity="0.45" filter="url(#glow)"/>
    <path d="${dPath}" fill="url(#fill)"/>
  </g>
</svg></body></html>`;

const [{ browser }] = await launchBrowsers(["chromium"]);
const page = await browser.newPage({ viewport: { width: 128, height: 128 }, deviceScaleFactor: 1 });
await page.setContent(html);
await page.screenshot({ path: output, clip: { x: 0, y: 0, width: 128, height: 128 } });
await browser.close();
console.log(`wrote ${path.relative(repository, output)} (${fs.statSync(output).size} bytes)`);
