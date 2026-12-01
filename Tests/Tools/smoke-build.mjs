// Loads one built scenario in a browser and reports what the template and the engine did.
// Usage: node Tests/Tools/smoke-build.mjs <build folder> [--browser chromium|webkit|firefox] [--shot file.png]
// Serves the folder with no compression headers (the Decompression Fallback path) and fails on console errors, page
// errors and dialogs. Checks the scenario's variables against the page: with LOADER_WAITS_FOR_GAME the loader waits for
// the scene's hide() call, without it the loader closes when the engine runs; SHOW_LOGO false hides the logo; the
// engine received the mapped autoSyncPersistentDataPath. Real input on the running game then cancels the browser
// defaults that scroll, select or open a context menu, and leaves Escape alone.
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
    response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Content-Length": fs.statSync(file).size, "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(0, resolve));
const url = `http://localhost:${server.address().port}/`;

// Records the loader state when the engine starts and on every hide() call, without changing what they do.
function watchLoader() {
    window.__smoke = { readyState: null, hides: [] };
    let current;
    Object.defineProperty(window, "pageLoader", {
        configurable: true,
        get() { return current; },
        set(loader) {
            const engineReady = loader.engineReady;
            const hide = loader.hide;
            loader.engineReady = function () {
                const result = engineReady.apply(this, arguments);
                window.__smoke.readyState = loader.state();
                return result;
            };
            loader.hide = function () {
                window.__smoke.hides.push(loader.state());
                return hide.apply(this, arguments);
            };
            current = loader;
        },
    });
}

// Real input on the running game: the browser defaults that scroll, select or open a context menu are cancelled, while
// Escape keeps its default. Recorders are added after the engine's own listeners, so they see the final result.
async function exerciseInput(page) {
    await page.evaluate(() => {
        window.__input = [];
        for (const type of ["contextmenu", "wheel", "keydown", "keypress"]) {
            document.addEventListener(type, (event) => window.__input.push({ type, key: event.key || "", prevented: event.defaultPrevented }), true);
            window.addEventListener(type, (event) => { const entry = window.__input.filter((item) => item.type === type).pop(); if (entry) entry.prevented = event.defaultPrevented; });
        }
    });
    await page.mouse.click(640, 360, { button: "right" });
    await page.mouse.wheel(0, 600);
    await page.mouse.move(300, 200);
    await page.mouse.down();
    await page.mouse.move(900, 500, { steps: 6 });
    await page.mouse.up();
    for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", "Space", "Escape"]) await page.keyboard.press(key);
    await page.keyboard.press("ControlOrMeta+A");
    await page.waitForTimeout(200);
    const result = await page.evaluate(() => ({ events: window.__input, scroll: [window.scrollX, window.scrollY], selection: String(window.getSelection()) }));
    const issues = [];
    const of = (type, key) => result.events.filter((event) => event.type === type && (key === undefined || event.key === key));
    for (const [type, key] of [["contextmenu"], ["wheel"], ...["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"].map((name) => ["keydown", name])]) {
        if (!of(type, key).length || of(type, key).some((event) => !event.prevented)) issues.push(`${type} ${key || ""} not cancelled`);
    }
    // Space scrolls on keypress; a game that cancels the keydown itself also stops it.
    if (!of("keypress", " ").concat(of("keydown", " ")).some((event) => event.prevented)) issues.push("Space not cancelled");
    if (!of("keydown", "Escape").length || of("keydown", "Escape").some((event) => event.prevented)) issues.push("Escape cancelled or missing");
    if (result.scroll.some((value) => value !== 0)) issues.push(`page scrolled ${result.scroll}`);
    if (result.selection) issues.push(`selection "${result.selection}"`);
    return issues;
}

let failed = false;
for (const { name, browser } of await launchBrowsers(browserIndex > 0 ? [process.argv[browserIndex + 1]] : undefined)) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.addInitScript(watchLoader);
    const page = await context.newPage();
    const problems = [];
    const warnings = [];
    page.on("console", (message) => {
        if (message.type() === "error") problems.push(message.text());
        if (message.type() === "warning") warnings.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("dialog", (dialog) => { problems.push(`dialog: ${dialog.message()}`); dialog.dismiss().catch(() => { }); });
    const started = Date.now();
    await page.goto(url);
    try {
        await page.waitForFunction(() => window.pageLoader && ["hidden", "failed"].includes(window.pageLoader.state()), null, { timeout: 60000 });
    } catch (error) {
        problems.push("loader did not finish within 60 s");
    }
    await page.waitForTimeout(800);
    const state = await page.evaluate(() => {
        const variables = (window.dreamsTemplateConfig || {}).variables || {};
        const instance = window.unityGameInstance;
        const logo = document.getElementById("dreams-logo");
        return {
            loader: window.pageLoader && window.pageLoader.state(),
            instance: !!instance,
            probe: window.templateProbe || null,
            canvas: (() => { const rect = document.getElementById("unity-canvas").getBoundingClientRect(); return [Math.round(rect.width), Math.round(rect.height)]; })(),
            waits: /^(true|1)$/i.test(String(variables.loaderWaitsForGame).trim()),
            showLogo: !/^false$/i.test(String(variables.showLogo).trim()),
            noLogoClass: document.documentElement.classList.contains("dreams-no-logo"),
            logoShown: !!logo && getComputedStyle(logo).display !== "none",
            autoSync: instance && instance.Module ? instance.Module.autoSyncPersistentDataPath : null,
            smoke: window.__smoke,
        };
    });
    const checks = [];
    if (state.loader !== "hidden") checks.push(`loader ${state.loader}`);
    if (!state.instance) checks.push("no unityGameInstance");
    if (!state.probe || !(state.probe.frame > 0)) checks.push("scene not running");
    if (state.waits) {
        if (state.smoke.readyState !== "waiting") checks.push(`engine start left the loader ${state.smoke.readyState}, expected waiting`);
        if (state.smoke.hides[0] !== "waiting") checks.push(`first hide() came in state ${state.smoke.hides[0]}, expected waiting`);
    } else if (state.smoke.readyState !== "closing") {
        checks.push(`engine start left the loader ${state.smoke.readyState}, expected closing`);
    }
    if (state.showLogo === state.noLogoClass) checks.push(`logo class ${state.noLogoClass} for showLogo ${state.showLogo}`);
    if (state.autoSync !== true) checks.push(`autoSyncPersistentDataPath ${state.autoSync}`);
    if (state.loader === "hidden") checks.push(...(await exerciseInput(page)).map((issue) => `input: ${issue}`));
    const pass = checks.length === 0 && problems.length === 0;
    failed ||= !pass;
    console.log(`${name}: ${pass ? "pass" : "fail"} ${((Date.now() - started) / 1000).toFixed(1)} s ${JSON.stringify({ loader: state.loader, waits: state.waits, readyState: state.smoke.readyState, hides: state.smoke.hides, showLogo: state.showLogo, canvas: state.canvas, probe: state.probe && [state.probe.width, state.probe.height, state.probe.frame] })}`);
    for (const check of checks) console.log(`  check: ${check}`);
    for (const problem of problems) console.log(`  error: ${problem}`);
    for (const warning of warnings) console.log(`  warning: ${warning}`);
    if (shotIndex > 0) await page.screenshot({ path: process.argv[shotIndex + 1] });
    await browser.close();
}
server.close();
process.exit(failed ? 1 : 0);
