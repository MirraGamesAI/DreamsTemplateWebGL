// Loads one built scenario in a browser and reports what the template and the engine did.
// Usage: node Tests/Tools/smoke-build.mjs <build folder> [--browser chromium|webkit|firefox] [--shot file.png]
// Serves the folder with no compression headers (the Decompression Fallback path) and fails on console errors.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { launchBrowsers } from "./browsers.mjs";

const folder = path.resolve(process.argv[2] || "");
const browserIndex = process.argv.indexOf("--browser");
const shotIndex = process.argv.indexOf("--shot");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".png": "image/png" };

const server = http.createServer((request, response) => {
    const file = path.resolve(folder, "." + decodeURIComponent(new URL(request.url, "http://localhost").pathname).replace(/\/$/, "/index.html"));
    if (!file.startsWith(folder) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404);
        return response.end();
    }
    response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(0, resolve));
const url = `http://localhost:${server.address().port}/`;

let failed = false;
for (const { name, browser } of await launchBrowsers(browserIndex > 0 ? [process.argv[browserIndex + 1]] : undefined)) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const problems = [];
    page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
    page.on("pageerror", (error) => problems.push(error.message));
    const started = Date.now();
    await page.goto(url);
    try {
        await page.waitForFunction(() => window.pageLoader && ["hidden", "failed"].includes(window.pageLoader.state()), null, { timeout: 60000 });
    } catch (error) {
        problems.push("loader did not finish within 60 s");
    }
    await page.waitForTimeout(800);
    const state = await page.evaluate(() => ({
        loader: window.pageLoader && window.pageLoader.state(),
        instance: !!window.unityGameInstance,
        probe: window.templateProbe || null,
        canvas: (() => { const rect = document.getElementById("unity-canvas").getBoundingClientRect(); return [Math.round(rect.width), Math.round(rect.height)]; })(),
    }));
    const pass = state.loader === "hidden" && state.instance && state.probe && state.probe.frame > 0 && problems.length === 0;
    failed ||= !pass;
    console.log(`${name}: ${pass ? "pass" : "fail"} ${((Date.now() - started) / 1000).toFixed(1)} s ${JSON.stringify(state)}`);
    for (const problem of problems) console.log(`  ${problem}`);
    if (shotIndex > 0) await page.screenshot({ path: process.argv[shotIndex + 1] });
    await browser.close();
}
server.close();
process.exit(failed ? 1 : 0);
