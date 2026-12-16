// Browser checks on real Unity builds from build-matrix.mjs, in Chromium, WebKit and Firefox.
// Usage: node Tests/Tools/browser-checks.mjs <check ...> [--version 2022.3.62f3,6000.6.7f1]
// Checks: layout (D3), youtube (E1, E2), stress (F4), preroll (1.2.0). Builds are read from Tests/Builds/<version>/<scenario>. Exits 1 when a check fails, 2 when
// no check is named or a build is missing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowsers } from "./browsers.mjs";
import { serveFolder } from "./serve-folder.mjs";
import { recordAudio, checkLifecycle } from "./youtube-lifecycle.mjs";

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const argv = process.argv.slice(2);
const versionIndex = argv.indexOf("--version");
const versions = versionIndex >= 0 ? argv[versionIndex + 1].split(",") : ["2022.3.62f3", "6000.6.7f1"];
const selected = argv.filter((value, index) => !value.startsWith("--") && !(versionIndex >= 0 && index === versionIndex + 1));
if (!selected.length) {
    console.log("No check named. Checks: layout, youtube, stress, preroll.");
    process.exit(2);
}

const phone = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const gameOrigin = "https://game.dreams-template.test/";
const youtubeSdk = "https://www.youtube.com/game_api/v1";
const gameDistributionSdk = "https://html5.api.gamedistribution.com/main.min.js";
const gameDistributionMock = fs.readFileSync(path.join(repository, "Tests", "Harness", "gdsdk-mock.js"), "utf8");
const youtubeMock = fs.readFileSync(path.join(repository, "Tests", "Harness", "ytgame-mock.js"), "utf8");

function buildFolder(version, scenario) {
    const folder = path.join(repository, "Tests", "Builds", version, scenario);
    if (!fs.existsSync(path.join(folder, "index.html"))) {
        console.log(`Missing build ${version}/${scenario}: run node Tests/Tools/build-matrix.mjs --version ${version} --scenario ${scenario}`);
        process.exit(2);
    }
    return folder;
}

const nextFrame = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

// Opens a build and waits for the running scene. Console errors, page errors and dialogs are collected as problems.
async function openGame(browser, name, url, options = {}) {
    const contextOptions = { viewport: options.viewport || { width: 1280, height: 720 }, deviceScaleFactor: options.scale || 1 };
    if (options.userAgent) contextOptions.userAgent = options.userAgent;
    if (options.mobile && name !== "firefox") Object.assign(contextOptions, { isMobile: true, hasTouch: true });
    const context = await browser.newContext(contextOptions);
    for (const script of options.init || []) await context.addInitScript(script);
    const page = await context.newPage();
    const problems = [];
    const requests = [];
    page.on("request", (request) => requests.push(request.url()));
    // The Playables SDK is answered by the local mock, which the tests drive through window.ytgameMock.
    if (options.youtube) await page.route(youtubeSdk, (route) => route.fulfill({ contentType: "text/javascript", body: youtubeMock }));
    page.on("console", (message) => { if (message.type() === "error") problems.push(`console: ${message.text()}`); });
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    page.on("dialog", (dialog) => { problems.push(`dialog: ${dialog.message()}`); dialog.dismiss().catch(() => { }); });
    let target = page;
    if (options.portal) {
        // Embedded the way a portal embeds a game: the portal page frames the game served from its own https origin.
        await page.route(gameOrigin + "**", async (route) => route.fulfill({ response: await route.fetch({ url: url + route.request().url().slice(gameOrigin.length) }) }));
        await page.route(options.portal, (route) => route.fulfill({ contentType: "text/html", body: `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><iframe src="${gameOrigin}" allow="fullscreen" style="position:fixed;left:0;top:0;width:100vw;height:100vh;border:0"></iframe></body></html>` }));
        await page.goto(options.portal, { waitUntil: "load" });
        target = page.frames().find((frame) => frame.url().startsWith(gameOrigin));
    } else {
        await page.goto(url, { waitUntil: "load" });
    }
    await target.waitForFunction(() => window.pageLoader && window.pageLoader.state() === "hidden" && window.templateProbe && window.templateProbe.frame > 2, null, { timeout: 60000 });
    return {
        context, page, target, problems, requests,
        close: async () => { await page.unrouteAll({ behavior: "ignoreErrors" }); await context.close(); },
    };
}

// Waits until the layout has run for the current size and the engine renders at the canvas size times the pixel ratio,
// then returns what the engine, the canvas and the page report. A state that never settles is returned as it is.
async function settle(target) {
    await nextFrame(target);
    await target.waitForFunction(() => {
        const canvas = document.getElementById("unity-canvas");
        const probe = window.templateProbe;
        const ratio = window.devicePixelRatio;
        return probe && probe.width === canvas.width && probe.height === canvas.height
            && Math.abs(canvas.width - canvas.clientWidth * ratio) <= 1 && Math.abs(canvas.height - canvas.clientHeight * ratio) <= 1;
    }, null, { timeout: 5000 }).catch(() => { });
    return target.evaluate(() => {
        const canvas = document.getElementById("unity-canvas");
        const rotate = document.getElementById("dreams-rotate");
        return {
            screen: [window.templateProbe.width, window.templateProbe.height],
            backing: [canvas.width, canvas.height],
            client: [canvas.clientWidth, canvas.clientHeight],
            ratio: window.devicePixelRatio,
            overlay: !rotate.hidden && getComputedStyle(rotate).display !== "none",
        };
    });
}

function expectedBox(width, height, ratio) {
    if (!(ratio > 0)) return [width, height];
    return width / height > ratio ? [Math.round(height * ratio), height] : [width, Math.round(width / ratio)];
}

// The engine renders at the canvas size times the pixel ratio, within the rounding of one device pixel.
function checkScreen(state, fail, label) {
    const wanted = state.client.map((value) => value * state.ratio);
    const off = Math.max(...state.backing.map((value, index) => Math.abs(value - wanted[index])));
    if (state.screen.join() !== state.backing.join() || off > 1) fail(`${label}: Screen ${state.screen} canvas ${state.backing} client ${state.client} at pixel ratio ${state.ratio}`);
}

const checks = {
    // 1.2.0: on a real engine the preroll holds the start while every build file downloads: no Unity code runs and no
    // audio context exists until the ad ends, then the scene runs. Without the switch the same build starts with no ad.
    async preroll({ browser, name, version, fail }) {
        const server = await serveFolder(buildFolder(version, "gamedistribution"));
        try {
            for (const isPortal of [true, false]) {
                const label = `${name} ${version} ${isPortal ? "GameDistribution" : "other page"}`;
                const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
                await context.addInitScript(() => {
                    window.__contexts = 0;
                    for (const key of ["AudioContext", "webkitAudioContext"]) {
                        const Native = window[key];
                        if (typeof Native !== "function") continue;
                        window[key] = function () { window.__contexts++; return new Native(...arguments); };
                        window[key].prototype = Native.prototype;
                    }
                });
                const page = await context.newPage();
                const problems = [];
                const finished = [];
                page.on("console", (message) => { if (message.type() === "error") problems.push(`console: ${message.text()}`); });
                page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
                page.on("requestfinished", (request) => { if (/\/Build\//.test(request.url())) finished.push(request.url()); });
                await page.route(gameDistributionSdk, (route) => route.fulfill({ contentType: "text/javascript", body: gameDistributionMock }));
                // The ad outlasts the local download and the WebAssembly compilation.
                await page.goto(server.url + (isPortal ? "?mirraPlatform=GameDistribution&gdDuration=9000" : ""), { waitUntil: "load" });
                if (isPortal) {
                    await page.waitForFunction(() => window.dreamsPreroll && window.dreamsPreroll.state() === "playing", null, { timeout: 20000 });
                    await page.waitForTimeout(8000);
                    const during = await page.evaluate(() => ({ preroll: window.dreamsPreroll.state(), instance: !!window.unityGameInstance, probe: !!window.templateProbe, contexts: window.__contexts, loader: window.pageLoader.state() }));
                    if (during.preroll !== "playing" || during.instance || during.probe || during.contexts || during.loader !== "loading" || finished.length < 4) fail(`${label}: during the ad ${JSON.stringify({ ...during, files: finished.length })}`);
                }
                const adEnd = Date.now();
                await page.waitForFunction(() => window.pageLoader.state() === "hidden" && window.templateProbe && window.templateProbe.frame > 2, null, { timeout: 60000 }).catch(() => fail(`${label}: the scene did not start`));
                const after = await page.evaluate(() => ({ ads: window.gdsdkMock ? window.gdsdkMock.log.join(", ") : "none", frame: window.templateProbe ? window.templateProbe.frame : 0 }));
                if (after.ads !== (isPortal ? "show interstitial, open interstitial, close interstitial" : "none")) fail(`${label}: ${JSON.stringify(after)}`);
                for (const problem of problems) fail(`${label}: ${problem}`);
                console.log(`  preroll ${label}: ${finished.length} build files, scene running ${((Date.now() - adEnd) / 1000).toFixed(1)} s later`);
                await page.unrouteAll({ behavior: "ignoreErrors" });
                await context.close();
            }
        } finally {
            server.close();
        }
    },

    // D3: on real builds the canvas is the ratio box, centered, in the frame of every resize; Unity's Screen size equals
    // the canvas size times the pixel ratio once it settles; the rotate overlay follows orientation on phones only and
    // never inside a CrazyGames page.
    async layout({ browser, name, version, fail }) {
        const sizes = [];
        for (let index = 0; index < 30; index++) {
            const width = 320 + ((index * 397) % 1700);
            const height = 240 + ((index * 211) % 900);
            sizes.push(index % 3 === 2 ? [height, width] : [width, height]);
        }
        const universal = await serveFolder(buildFolder(version, "universal"));
        const portrait = await serveFolder(buildFolder(version, "portrait"));
        try {
            for (const scale of [1, 2]) {
                const label = `${name} ${version} universal x${scale}`;
                const game = await openGame(browser, name, universal.url, { scale });
                await game.page.evaluate(() => {
                    const container = document.getElementById("unity-container");
                    const canvas = document.getElementById("unity-canvas");
                    window.__frames = [];
                    new ResizeObserver(() => {
                        const outer = container.getBoundingClientRect();
                        const inner = canvas.getBoundingClientRect();
                        window.__frames.push({ outer: [outer.x, outer.y, outer.width, outer.height], inner: [inner.x, inner.y, inner.width, inner.height] });
                    }).observe(container);
                });
                const started = Date.now();
                for (const [width, height] of sizes) {
                    await game.page.setViewportSize({ width, height });
                    await nextFrame(game.page);
                    const frame = await game.page.evaluate(() => window.__frames[window.__frames.length - 1]);
                    const [x, y, outerWidth, outerHeight] = frame.outer;
                    const [innerX, innerY, innerWidth, innerHeight] = frame.inner;
                    const [boxWidth, boxHeight] = expectedBox(outerWidth, outerHeight, 16 / 9);
                    const error = Math.max(Math.abs(innerWidth - boxWidth), Math.abs(innerHeight - boxHeight), Math.abs(innerX - (x + (outerWidth - innerWidth) / 2)), Math.abs(innerY - (y + (outerHeight - innerHeight) / 2)));
                    if (error > 1) fail(`${label}: ${width}x${height} canvas ${innerWidth}x${innerHeight} at ${innerX},${innerY}, expected ${boxWidth}x${boxHeight}`);
                }
                const seconds = (Date.now() - started) / 1000;
                for (const size of [{ width: 1280, height: 720 }, { width: 720, height: 1280 }]) {
                    await game.page.setViewportSize(size);
                    checkScreen(await settle(game.page), fail, `${label} ${size.width}x${size.height}`);
                }
                console.log(`  layout ${label}: 30 sizes in ${seconds.toFixed(1)} s`);
                if (game.problems.length) fail(`${label}: ${game.problems.join("; ")}`);
                await game.close();
            }

            // PORTRAIT_ONLY with 9/16 on desktop and for a phone held sideways.
            {
                const label = `${name} ${version} portrait desktop`;
                const game = await openGame(browser, name, portrait.url, { viewport: { width: 1280, height: 720 } });
                const state = await settle(game.page);
                const [boxWidth, boxHeight] = expectedBox(1280, 720, 9 / 16);
                if (Math.abs(state.client[0] - boxWidth) > 1 || Math.abs(state.client[1] - boxHeight) > 1 || state.overlay) fail(`${label}: ${JSON.stringify(state)}`);
                checkScreen(state, fail, label);
                if (game.problems.length) fail(`${label}: ${game.problems.join("; ")}`);
                await game.close();
            }
            for (const portal of [null, "https://www.crazygames.com/game/test"]) {
                const label = `${name} ${version} portrait phone${portal ? " in crazygames" : ""}`;
                const game = await openGame(browser, name, portrait.url, { viewport: { width: 390, height: 844 }, userAgent: phone, mobile: true, scale: 2, portal });
                const seen = [];
                for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 390, height: 844 }]) {
                    await game.page.setViewportSize(size);
                    const state = await settle(game.target);
                    const [boxWidth, boxHeight] = expectedBox(size.width, size.height, size.width > size.height ? 9 / 16 : 0);
                    if (Math.abs(state.client[0] - boxWidth) > 1 || Math.abs(state.client[1] - boxHeight) > 1) fail(`${label} ${size.width}x${size.height}: canvas ${state.client}, expected ${boxWidth}x${boxHeight}`);
                    checkScreen(state, fail, `${label} ${size.width}x${size.height}`);
                    seen.push(state.overlay);
                }
                const expected = portal ? [false, false, false] : [false, true, false];
                if (seen.join() !== expected.join()) fail(`${label}: overlay ${seen}, expected ${expected}`);
                if (game.problems.length) fail(`${label}: ${game.problems.join("; ")}`);
                await game.close();
            }
        } finally {
            universal.close();
            portrait.close();
        }
    },

    // E1: on the real engine the YouTube pause holds frames, audio, input and new requests, and resume releases them;
    // the platform audio switch sets the master gains; preMainLoop is the lifecycle hook.
    // E2: under the YouTube script policy the zipped .data and .wasm are unpacked into blobs, natively or through
    // inflate.js; firstFrameReady comes before gameReady, once each; nothing is requested outside the build but the SDK.
    async youtube({ browser, name, version, fail }) {
        const youtube = await serveFolder(buildFolder(version, "youtube"), { nonce: "yt3Nonce" });
        try {
            for (const inflate of [false, true]) {
                const label = `${name} ${version} youtube${inflate ? " without DecompressionStream" : ""}`;
                const init = [recordAudio];
                if (inflate) init.push(() => { delete window.DecompressionStream; });
                const started = Date.now();
                const game = await openGame(browser, name, youtube.url, { youtube: true, init });
                const seconds = (Date.now() - started) / 1000;
                const state = await game.page.evaluate(() => {
                    // The game's SDK reports readiness; the loader has already left through the scene's hide() call.
                    window.ytgame.game.gameReady();
                    const calls = window.ytgameMock.calls.map((call) => call.name);
                    return {
                        wired: window.unityGameInstance.Module.preMainLoop === window.playablesLifecycle.preMainLoop,
                        calls,
                        dataUrl: String(window.unityGameInstance.Module.dataUrl || ""),
                    };
                });
                if (!state.wired) fail(`${label}: preMainLoop is not the lifecycle hook`);
                const platform = state.calls.filter((call) => call === "firstFrameReady" || call === "gameReady");
                if (platform.join() !== "firstFrameReady,gameReady") fail(`${label}: platform calls ${state.calls.join(", ")}`);
                const paths = game.requests.filter((url) => url.startsWith(youtube.url)).map((url) => new URL(url).pathname);
                const outside = game.requests.filter((url) => !url.startsWith(youtube.url) && !url.startsWith("blob:") && !url.startsWith("data:") && url !== "https://www.youtube.com/game_api/v1");
                if (!paths.includes("/Build/youtube.data.zip") || !paths.includes("/Build/youtube.wasm.zip") || paths.includes("/Build/youtube.data") || paths.includes("/Build/youtube.wasm")) fail(`${label}: build requests ${paths.join(", ")}`);
                if (paths.includes("/TemplateData/inflate.js") !== inflate) fail(`${label}: inflate.js requested ${paths.includes("/TemplateData/inflate.js")}`);
                if (outside.length) fail(`${label}: requests outside the build ${outside.join(", ")}`);
                if (!inflate) {
                    const result = await checkLifecycle(game.page, "window.templateProbe.frame", fail, label);
                    console.log(`  youtube ${label}: ${seconds.toFixed(1)} s to the scene, ${result.contexts} audio contexts, frames ${result.frames.join(" / ")}`);
                } else {
                    console.log(`  youtube ${label}: ${seconds.toFixed(1)} s to the scene`);
                }
                if (game.problems.length) fail(`${label}: ${game.problems.join("; ")}`);
                await game.close();
            }
        } finally {
            youtube.close();
        }

        // Unity 6.6 progressive asset loading in YouTube mode: every listed data file and the .wasm come only as zips,
        // and the engine finds them under their own paths.
        const progressiveFolder = path.join(repository, "Tests", "Builds", version, "youtube-progressive");
        if (!fs.existsSync(path.join(progressiveFolder, "index.html"))) return;
        const progressive = await serveFolder(progressiveFolder, { nonce: "yt3Nonce" });
        try {
            const label = `${name} ${version} youtube progressive`;
            const started = Date.now();
            const game = await openGame(browser, name, progressive.url, { youtube: true });
            const seconds = (Date.now() - started) / 1000;
            const lists = await game.page.evaluate(() => [window.dreamsTemplateConfig.unity.primaryDataUrls, window.dreamsTemplateConfig.unity.secondaryDataUrls]);
            const files = lists[0].concat(lists[1]).map((url) => "/" + encodeURI(url));
            const paths = game.requests.filter((url) => url.startsWith(progressive.url)).map((url) => new URL(url).pathname);
            const missing = files.filter((file) => !paths.includes(file + ".zip"));
            const plain = paths.filter((file) => files.includes(file) || /\.wasm$/.test(file));
            if (!files.length || missing.length || plain.length || !paths.some((file) => /\.wasm\.zip$/.test(file))) fail(`${label}: missing zips ${missing.join(", ")}, plain requests ${plain.join(", ")}`);
            console.log(`  youtube ${label}: ${seconds.toFixed(1)} s to the scene, ${files.length} data files from zips`);
            if (game.problems.length) fail(`${label}: ${game.problems.join("; ")}`);
            await game.close();
        } finally {
            progressive.close();
        }
    },

    // F4: the real engine under hard conditions: pixel ratio 3 in a 640x360 view; a start inside a 0x0 cross-origin
    // frame that gets its size later (YouTube's first frame); reduced motion; blocked storage; the YouTube SDK blocked;
    // a failed engine download (retry icon, a tap reloads). After the loader leaves no animation runs.
    async stress({ browser, name, version, fail }) {
        const universal = await serveFolder(buildFolder(version, "universal"));
        const youtube = await serveFolder(buildFolder(version, "youtube"));
        const idle = async (target, label) => {
            await target.waitForTimeout(1000);
            const animations = await target.evaluate(() => document.getAnimations().length);
            if (animations !== 0) fail(`${label}: ${animations} animations after the loader left`);
        };
        try {
            {
                const label = `${name} ${version} pixel ratio 3 at 640x360`;
                const game = await openGame(browser, name, universal.url, { viewport: { width: 640, height: 360 }, scale: 3 });
                const state = await settle(game.page);
                if (state.client.join() !== "640,360") fail(`${label}: canvas ${state.client}`);
                checkScreen(state, fail, label);
                await idle(game.page, label);
                if (game.problems.length) fail(`${label}: ${game.problems.join("; ")}`);
                await game.close();
            }

            {
                const label = `${name} ${version} 0x0 frame start`;
                const context = await browser.newContext({ viewport: { width: 800, height: 800 } });
                const page = await context.newPage();
                const problems = [];
                page.on("console", (message) => { if (message.type() === "error") problems.push(`${message.text()} at ${JSON.stringify(message.location())}`); });
                page.on("pageerror", (error) => problems.push(error.message));
                const portal = "https://portal.dreams-template.test/";
                await page.route(gameOrigin + "**", async (route) => route.fulfill({ response: await route.fetch({ url: universal.url + route.request().url().slice(gameOrigin.length) }) }));
                await page.route(portal, (route) => route.fulfill({ contentType: "text/html", body: `<!DOCTYPE html><html><body style="margin:0"><iframe id="game" src="${gameOrigin}" allow="fullscreen" style="width:0;height:0;border:0;display:block"></iframe></body></html>` }));
                await page.goto(portal, { waitUntil: "load" });
                await page.waitForTimeout(2500);
                await page.evaluate(() => { const frame = document.getElementById("game"); frame.style.width = "400px"; frame.style.height = "700px"; });
                const target = page.frames().find((frame) => frame.url().startsWith(gameOrigin));
                try {
                    await target.waitForFunction(() => window.pageLoader.state() === "hidden" && window.templateProbe && window.templateProbe.frame > 2, null, { timeout: 30000 });
                    const state = await settle(target);
                    if (state.client.join() !== "400,225") fail(`${label}: canvas ${state.client}, expected 400,225`);
                    checkScreen(state, fail, label);
                } catch (error) {
                    fail(`${label}: the game did not start after the frame got its size (${await target.evaluate(() => window.pageLoader.state())})`);
                }
                if (problems.length) fail(`${label}: ${problems.join("; ")}`);
                await page.unrouteAll({ behavior: "ignoreErrors" });
                await context.close();
            }

            {
                const label = `${name} ${version} reduced motion`;
                const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
                const page = await context.newPage();
                const problems = [];
                page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
                await page.goto(universal.url, { waitUntil: "domcontentloaded" });
                // Playwright's Firefox driver does not emulate the setting; there only the idle state is checked.
                const motion = await page.evaluate(() => ({
                    emulated: matchMedia("(prefers-reduced-motion: reduce)").matches,
                    moving: [...document.querySelectorAll(".dreams-logo-cutout")].map((element) => getComputedStyle(element).animationName),
                }));
                if (motion.emulated && motion.moving.some((animation) => animation !== "none")) fail(`${label}: the comet still flies (${motion.moving})`);
                if (!motion.emulated) console.log(`  stress ${label}: not emulated by this driver`);
                await page.waitForFunction(() => window.pageLoader.state() === "hidden" && window.templateProbe && window.templateProbe.frame > 2, null, { timeout: 30000 });
                await idle(page, label);
                if (problems.length) fail(`${label}: ${problems.join("; ")}`);
                await context.close();
            }

            {
                const label = `${name} ${version} blocked storage`;
                const block = () => {
                    for (const storage of ["localStorage", "sessionStorage"]) {
                        Object.defineProperty(window, storage, { configurable: true, get() { throw new DOMException("The operation is insecure.", "SecurityError"); } });
                    }
                };
                const game = await openGame(browser, name, universal.url, { init: [block] });
                const memory = await game.page.evaluate(() => { localStorage.setItem("dreams", "1"); return localStorage.getItem("dreams"); });
                if (memory !== "1") fail(`${label}: storage fallback returned ${memory}`);
                if (game.problems.length) fail(`${label}: ${game.problems.join("; ")}`);
                await game.close();
            }

            {
                const label = `${name} ${version} YouTube SDK blocked`;
                const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
                const page = await context.newPage();
                const problems = [];
                page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource|net::ERR|blocked/i.test(message.text())) problems.push(message.text()); });
                page.on("pageerror", (error) => problems.push(error.message));
                await page.route(youtubeSdk, (route) => route.abort());
                await page.goto(youtube.url, { waitUntil: "load" });
                try {
                    await page.waitForFunction(() => window.pageLoader.state() === "hidden" && window.templateProbe && window.templateProbe.frame > 2, null, { timeout: 30000 });
                } catch (error) {
                    fail(`${label}: the game did not start (${await page.evaluate(() => window.pageLoader.state())})`);
                }
                if (problems.length) fail(`${label}: ${problems.join("; ")}`);
                await page.unrouteAll({ behavior: "ignoreErrors" });
                await context.close();
            }

            {
                const label = `${name} ${version} offline engine`;
                const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
                const page = await context.newPage();
                await page.route("**/*.wasm*", (route) => route.abort("internetdisconnected"));
                await page.goto(universal.url, { waitUntil: "load" });
                try {
                    await page.waitForFunction(() => window.pageLoader.state() === "failed", null, { timeout: 30000 });
                    const retry = await page.evaluate(() => { const button = document.getElementById("dreams-retry"); const rect = button.getBoundingClientRect(); return { shown: !button.hidden && rect.width > 0, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; });
                    if (!retry.shown) fail(`${label}: retry icon hidden`);
                    await page.unrouteAll({ behavior: "ignoreErrors" });
                    await page.evaluate(() => { window.__beforeReload = true; });
                    await Promise.all([page.waitForEvent("load", { timeout: 15000 }), page.mouse.click(retry.x, retry.y)]);
                    await page.waitForFunction(() => window.pageLoader.state() === "hidden" && window.templateProbe && window.templateProbe.frame > 2, null, { timeout: 30000 });
                } catch (error) {
                    fail(`${label}: ${error.message.split("\n")[0]} (${await page.evaluate(() => window.pageLoader && window.pageLoader.state()).catch(() => "no page")})`);
                }
                await context.close();
            }
        } finally {
            universal.close();
            youtube.close();
        }
    },
};

const failures = [];
for (const { name, browser } of await launchBrowsers()) {
    try {
        for (const check of selected) {
            if (!checks[check]) throw new Error(`Unknown check: ${check}`);
            for (const version of versions) {
                const before = failures.length;
                await checks[check]({ browser, name, version, fail: (message) => failures.push(`${check}: ${message}`) });
                console.log(`${check} ${name} ${version}: ${failures.length === before ? "pass" : "fail"}`);
            }
        }
    } finally {
        await browser.close();
    }
}
for (const failure of failures) console.log(`  ${failure}`);
process.exit(failures.length ? 1 : 0);
