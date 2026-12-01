// Measures how the traced star path fits the star-shaped hole of the Dreams icon, in Chromium, WebKit and Firefox.
// Usage: node Tests/Harness/check-geometry.mjs [--screenshot <file.png>]
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
import { launchBrowsers } from "../Tools/browsers.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const page = pathToFileURL(path.join(here, "brand-geometry.html")).href;
const screenshotIndex = process.argv.indexOf("--screenshot");
const screenshot = screenshotIndex > 0 ? process.argv[screenshotIndex + 1] : null;

let failed = false;
for (const { name, browser } of await launchBrowsers()) {
    try {
        const tab = await browser.newPage({ viewport: { width: 1100, height: 900 } });
        await tab.goto(page);
        const result = await tab.evaluate(() => window.geometryResult);
        const pass = !result.error && !result.leaked && result.gapWide === 0 && result.overlapWide === 0 && result.outsideWide === 0 && result.cometWide === 0;
        failed ||= !pass;
        console.log(`${name}: ${pass ? "pass" : "fail"} ${JSON.stringify(result)}`);
        if (screenshot && name === "chromium") await tab.screenshot({ path: screenshot, fullPage: true });
    } finally {
        await browser.close();
    }
}
process.exit(failed ? 1 : 0);
