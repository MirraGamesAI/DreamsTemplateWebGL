// Loads built scenarios in browsers and reports what the template and the engine did.
// Usage: node Tests/Tools/smoke-build.mjs <build folder ...> [--browser chromium|webkit|firefox] [--shot file.png]
// Serves each folder with no compression headers (the Decompression Fallback path) and fails on console errors, page
// errors and dialogs. A YouTube build gets the local Playables SDK mock. Checks the scenario's variables against the
// page: with LOADER_WAITS_FOR_GAME or YOUTUBE_PLAYABLES the loader waits for the scene's hide() call, without them it
// closes when the engine runs; SHOW_LOGO false hides the logo; the engine received the mapped
// autoSyncPersistentDataPath. Real input on the running game then cancels the browser defaults that scroll, select or
// open a context menu, and leaves Escape alone.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowsers } from "./browsers.mjs";
import { serveFolder } from "./serve-folder.mjs";

const argv = process.argv.slice(2);
const browserIndex = argv.indexOf("--browser");
const shotIndex = argv.indexOf("--shot");
const folders = argv.filter((value, index) => !value.startsWith("--") && !(browserIndex >= 0 && index === browserIndex + 1) && !(shotIndex >= 0 && index === shotIndex + 1)).map((folder) => path.resolve(folder));
if (!folders.length) {
    console.log("No build folder named.");
    process.exit(2);
}
const youtubeMock = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../Harness/ytgame-mock.js"), "utf8");

// Records the loader state when the engine starts and on every hide() call, without changing what they do. Also counts
// animation frame requests: a real game has no test probe, and its running main loop shows as a steady stream of them.
function watchLoader() {
    window.__smoke = { readyState: null, hides: [], frames: 0 };
    const nativeFrame = window.requestAnimationFrame;
    window.requestAnimationFrame = function () {
        window.__smoke.frames += 1;
        return nativeFrame.apply(window, arguments);
    };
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
const summary = [];
for (const { name, browser } of await launchBrowsers(browserIndex >= 0 ? [argv[browserIndex + 1]] : undefined)) {
    for (const folder of folders) {
        const server = await serveFolder(folder);
        const label = `${path.basename(path.dirname(folder))}/${path.basename(folder)} ${name}`;
        const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
        await context.addInitScript(watchLoader);
        const page = await context.newPage();
        await page.route("https://www.youtube.com/game_api/v1", (route) => route.fulfill({ contentType: "text/javascript", body: youtubeMock }));
        const problems = [];
        const warnings = new Map();
        page.on("console", (message) => {
            if (message.type() === "error") problems.push(message.text());
            if (message.type() === "warning") warnings.set(message.text(), (warnings.get(message.text()) || 0) + 1);
        });
        page.on("pageerror", (error) => problems.push(error.message));
        page.on("dialog", (dialog) => { problems.push(`dialog: ${dialog.message()}`); dialog.dismiss().catch(() => { }); });
        const started = Date.now();
        await page.goto(server.url);
        try {
            await page.waitForFunction(() => window.pageLoader && ["hidden", "failed"].includes(window.pageLoader.state()), null, { timeout: 60000 });
        } catch (error) {
            problems.push("loader did not finish within 60 s");
        }
        const seconds = (Date.now() - started) / 1000;
        await page.waitForTimeout(800);
        const state = await page.evaluate(() => {
            const variables = (window.dreamsTemplateConfig || {}).variables || {};
            const instance = window.unityGameInstance;
            const yes = (value) => /^(true|1)$/i.test(String(value).trim());
            return {
                loader: window.pageLoader && window.pageLoader.state(),
                instance: !!instance,
                probe: window.templateProbe || null,
                canvas: (() => { const rect = document.getElementById("unity-canvas").getBoundingClientRect(); return [Math.round(rect.width), Math.round(rect.height)]; })(),
                waits: yes(variables.loaderWaitsForGame) || yes(variables.youtubePlayables),
                showLogo: !/^false$/i.test(String(variables.showLogo).trim()),
                noLogoClass: document.documentElement.classList.contains("dreams-no-logo"),
                autoSync: instance && instance.Module ? instance.Module.autoSyncPersistentDataPath : null,
                smoke: window.__smoke,
            };
        });
        const checks = [];
        if (state.loader !== "hidden") checks.push(`loader ${state.loader}`);
        if (!state.instance) checks.push("no unityGameInstance");
        if (state.probe) {
            if (!(state.probe.frame > 0)) checks.push("scene not running");
        } else {
            // A real game: its main loop keeps asking for frames once the loader is gone.
            const before = state.smoke.frames;
            await page.waitForTimeout(1000);
            const frames = (await page.evaluate(() => window.__smoke.frames)) - before;
            // 10 frames prove the loop runs; the Windows WebKit build renders WebGL in software, at 17 to 19 frames for a real game.
            if (frames < 10) checks.push(`scene not running (${frames} frames in 1 s, no test probe)`);
        }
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
        summary.push(`${label}: ${pass ? "pass" : "fail"} ${seconds.toFixed(1)} s`);
        console.log(`${label}: ${pass ? "pass" : "fail"} ${seconds.toFixed(1)} s ${JSON.stringify({ loader: state.loader, waits: state.waits, readyState: state.smoke.readyState, hides: state.smoke.hides, showLogo: state.showLogo, canvas: state.canvas, probe: state.probe && [state.probe.width, state.probe.height, state.probe.frame] })}`);
        for (const check of checks) console.log(`  check: ${check}`);
        for (const problem of problems) console.log(`  error: ${problem}`);
        for (const [warning, count] of warnings) console.log(`  warning${count > 1 ? ` x${count}` : ""}: ${warning}`);
        if (shotIndex >= 0) await page.screenshot({ path: argv[shotIndex + 1] });
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
        server.close();
    }
    await browser.close();
}
console.log(`${summary.filter((line) => line.includes(": pass")).length} of ${summary.length} runs pass`);
process.exit(failed ? 1 : 0);
