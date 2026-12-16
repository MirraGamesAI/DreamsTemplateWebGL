// Harness checks of the loading experience, in Chromium, WebKit and Firefox.
// Usage: node Tests/Harness/checks.mjs <check ...> [--shots <folder>]
// Checks: shell (B1), background (dots, 1.1.0), logo (B3), cutout (comet intro), progress (B4), liveness (B6), boot (D1), guards (D2), layout (D3), youtube (E1, E2), resilience (F4), parallax (1.1.0), preroll (1.2.0).
import path from "node:path";
import fs from "node:fs";
import { startServer } from "./serve.mjs";
import { launchBrowsers } from "../Tools/browsers.mjs";
import { recordAudio, checkLifecycle } from "../Tools/youtube-lifecycle.mjs";

const argv = process.argv.slice(2);
const shotsIndex = argv.indexOf("--shots");
const shots = shotsIndex >= 0 ? argv[shotsIndex + 1] : null;
const selected = argv.filter((value, index) => !value.startsWith("--") && !(shotsIndex >= 0 && index === shotsIndex + 1));
if (!selected.length) {
    console.log("No check named. Checks: shell, background, logo, cutout, progress, liveness, boot, guards, layout, youtube, resilience, parallax, preroll.");
    process.exit(2);
}
if (shots) fs.mkdirSync(shots, { recursive: true });

// The brand D path, the reference for the landed logo, from the geometry sheet.
const brandD = /var dPath = "([^"]+)"/.exec(fs.readFileSync(new URL("./brand-geometry.html", import.meta.url), "utf8"))[1];

// The version in the first row of the changelog table, the release the template belongs to.
const newestVersion = /^\| DreamsTemplateWebGL \| (\d+\.\d+\.\d+) \|/m.exec(fs.readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8"))[1];

// Runs in the page: the template version and how the loading screen shows it.
function readVersionMark() {
    const style = getComputedStyle(document.body, "::after");
    const selection = getSelection();
    selection.selectAllChildren(document.body);
    const selected = String(selection).trim();
    selection.removeAllRanges();
    return {
        version: document.body.getAttribute("data-dreams-template"),
        visibility: style.visibility,
        opacity: parseFloat(style.opacity),
        width: parseFloat(style.width),
        right: parseFloat(style.right),
        bottom: parseFloat(style.bottom),
        pointerEvents: style.pointerEvents,
        selected,
    };
}

// Opens a scenario and records console errors, page errors and failed requests until the caller is done.
async function open(browser, url, viewport, options = {}) {
    const contextOptions = { viewport, deviceScaleFactor: options.scale || 1, reducedMotion: options.reducedMotion || "no-preference" };
    if (options.isMobile) Object.assign(contextOptions, { isMobile: true, hasTouch: true });
    if (options.userAgent) contextOptions.userAgent = options.userAgent;
    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();
    const problems = [];
    page.on("console", (message) => { if (message.type() === "error") problems.push(`console: ${message.text()}`); });
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    page.on("requestfailed", (request) => problems.push(`requestfailed: ${request.url()}`));
    page.on("response", (response) => { if (response.status() >= 400 && !options.allow404) problems.push(`http ${response.status()}: ${response.url()}`); });
    // The SDK arrives after the scripts of the page, as from the network: a copy that runs before the template's script
    // is another case, the snippet kind "loaded".
    if (options.gameDistributionMock) {
        const answer = async (route) => {
            await new Promise((resolve) => setTimeout(resolve, 400));
            await route.fulfill({ contentType: "text/javascript", body: fs.readFileSync(new URL("./gdsdk-mock.js", import.meta.url), "utf8") });
        };
        await page.route("https://html5.api.gamedistribution.com/**", answer);
        await page.route("**/Harness/gdsdk-mock.js", answer);
    }
    await page.goto(url, { waitUntil: "load" });
    return { context, page, problems };
}

async function shot(page, name) {
    if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
}

// Counts pixels that differ between two screenshots inside each corner square, decoding both PNGs in the page.
async function cornerDifferences(page, first, second, size) {
    return page.evaluate(async ({ first, second, size }) => {
        async function pixels(base64) {
            const image = new Image();
            image.src = "data:image/png;base64," + base64;
            await image.decode();
            const canvas = document.createElement("canvas");
            canvas.width = image.width;
            canvas.height = image.height;
            const context = canvas.getContext("2d");
            context.drawImage(image, 0, 0);
            return context.getImageData(0, 0, image.width, image.height);
        }
        const a = await pixels(first);
        const b = await pixels(second);
        const corners = [[0, 0], [a.width - size, 0], [0, a.height - size], [a.width - size, a.height - size]];
        return corners.map(([left, top]) => {
            let count = 0;
            for (let y = top; y < top + size; y++) {
                for (let x = left; x < left + size; x++) {
                    const index = (y * a.width + x) * 4;
                    if (Math.abs(a.data[index] - b.data[index]) + Math.abs(a.data[index + 1] - b.data[index + 1]) + Math.abs(a.data[index + 2] - b.data[index + 2]) >= 6) count++;
                }
            }
            return count;
        });
    }, { first: first.toString("base64"), second: second.toString("base64"), size });
}

// 1.1.1: the YouTube lifecycle when the platform acts first: the host audio capture redefines
// window.AudioContext; a preroll pause arrives before any game script; the SDK dispatches its stored state again on each
// subscription; the MirraSDK5 provider follows the pause through addPauseListener.
async function youtubeStartup({ browser, name, base, fail }) {
    const waitFor = async (page, label, predicate, timeout) => {
        try {
            await page.waitForFunction(predicate, null, { timeout: timeout || 20000 });
            return true;
        } catch (error) {
            fail(`${label}: timed out waiting for ${predicate.toString()}`);
            return false;
        }
    };

    // The host audio capture: the template still loads, pauses and mutes through its master gains.
    {
        const label = `${name} audio capture`;
        const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
        await context.addInitScript(recordAudio);
        const page = await context.newPage();
        const problems = [];
        page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
        page.on("pageerror", (error) => problems.push(error.message));
        await page.goto(`${base}?YOUTUBE_PLAYABLES=true&ytAudioCapture=1&stall=200&hideAfter=300`, { waitUntil: "load" });
        if (!await page.evaluate(() => !!window.playablesLifecycle)) {
            fail(`${label}: playablesLifecycle missing (${problems.join("; ")})`);
        } else if (await waitFor(page, label, () => window.unityGameInstance && window.unityGameInstance.Module.frames > 2)) {
            await page.evaluate(() => window.pageLoader.hide());
            await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 20000 });
            const result = await checkLifecycle(page, "window.unityGameInstance.Module.frames", fail, label);
            console.log(`  youtube ${label}: ${result.contexts} audio contexts, frames ${result.frames.join(" / ")}`);
        }
        if (problems.length) fail(`${label}: ${problems.join("; ")}`);
        await context.close();
    }

    // A read-only audio constructor: contexts are recorded on their first connection to their output, then pause and mute
    // work as with the constructor wrap.
    {
        const label = `${name} locked audio constructor`;
        const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
        await context.addInitScript(recordAudio);
        const page = await context.newPage();
        const problems = [];
        page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
        page.on("pageerror", (error) => problems.push(error.message));
        await page.goto(`${base}?YOUTUBE_PLAYABLES=true&ytLockAudio=1&stall=200&hideAfter=300`, { waitUntil: "load" });
        if (!await page.evaluate(() => !!window.playablesLifecycle)) {
            fail(`${label}: playablesLifecycle missing (${problems.join("; ")})`);
        } else if (await waitFor(page, label, () => window.unityGameInstance && window.unityGameInstance.Module.frames > 2) && await page.evaluate(() => typeof AudioContext === "function")) {
            await page.evaluate(() => window.pageLoader.hide());
            await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 20000 });
            const box = await page.evaluate(() => { const rect = document.getElementById("unity-canvas").getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; });
            await page.mouse.click(box.x, box.y);
            const read = () => page.evaluate(() => ({ state: window.__lockedAudio.state, gains: window.__audio.masters.filter((master) => master.context === window.__lockedAudio).map((master) => master.gain.value) }));
            await page.evaluate(async () => {
                window.__lockedAudio = new AudioContext();
                // A silent source: the zero gain keeps the speakers quiet, and its connection to the output still
                // records the context.
                const tone = window.__lockedAudio.createOscillator();
                const silence = window.__lockedAudio.createGain();
                silence.gain.value = 0;
                tone.connect(silence);
                silence.connect(window.__lockedAudio.destination);
                tone.start();
                await window.__lockedAudio.resume();
            });
            await page.waitForTimeout(200);
            const before = await read();
            await page.evaluate(() => { window.ytgameMock.pause(); window.__lockedAudio.resume(); });
            await page.waitForTimeout(300);
            const paused = await read();
            await page.evaluate(() => window.ytgameMock.setAudio(false));
            const muted = await read();
            await page.evaluate(() => { window.ytgameMock.setAudio(true); window.ytgameMock.resume(); });
            // Firefox takes about 400 ms per AudioContext resume, longer under load.
            await page.waitForFunction(() => window.__lockedAudio.state === "running", null, { timeout: 3000 }).catch(() => { });
            const resumed = await read();
            if (before.state !== "running" || before.gains.join() !== "1") fail(`${label}: before pause ${JSON.stringify(before)}`);
            if (paused.state !== "suspended") fail(`${label}: audio during pause ${JSON.stringify(paused)}`);
            if (muted.gains.join() !== "0") fail(`${label}: YouTube mute ${JSON.stringify(muted)}`);
            if (resumed.state !== "running" || resumed.gains.join() !== "1") fail(`${label}: after resume ${JSON.stringify(resumed)}`);
            console.log(`  youtube ${label}: ${[before, paused, muted, resumed].map((step) => step.state + " " + step.gains.join()).join(" / ")}`);
        }
        if (problems.length) fail(`${label}: ${problems.join("; ")}`);
        await context.close();
    }

    // A preroll pause before any game script: nothing downloads, no engine frame runs, no game request finishes and no
    // audio starts until resume; then the game loads and runs. Then duplicate and replayed events change nothing.
    {
        const label = `${name} paused at start`;
        const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
        const page = await context.newPage();
        const problems = [];
        page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
        page.on("pageerror", (error) => problems.push(error.message));
        await page.goto(`${base}?YOUTUBE_PLAYABLES=true&ytPausedAtStart=1&stall=200&hideAfter=300`, { waitUntil: "load" });
        const held = await page.evaluate(() => {
            window.__fetched = 0;
            fetch("TemplateData/favicon.svg").then((response) => response.text()).then(() => { window.__fetched += 1; });
            if (typeof AudioContext === "function") {
                window.__startAudio = new AudioContext();
                window.__startAudio.resume();
            }
            return { paused: !!window.playablesLifecycle && window.playablesLifecycle.isPaused() };
        });
        await page.waitForTimeout(1500);
        const after = await page.evaluate(() => ({
            frames: window.unityGameInstance ? window.unityGameInstance.Module.frames || 0 : 0,
            fetched: window.__fetched,
            audio: window.__startAudio ? window.__startAudio.state : "none",
        }));
        if (!held.paused) fail(`${label}: playablesLifecycle not paused`);
        if (after.frames !== 0) fail(`${label}: engine frames ran during the start pause ${after.frames}`);
        if (after.fetched !== 0) fail(`${label}: a request finished during the start pause`);
        if (after.audio === "running") fail(`${label}: audio started during the start pause`);
        if (held.paused) {
            await page.evaluate(() => window.ytgameMock.resume());
            const resumed = await waitFor(page, `${label} resume`, () => window.unityGameInstance && window.unityGameInstance.Module.frames > 2 && window.__fetched === 1, 20000);
            if (resumed) {
                // Duplicate pauses, a replay on a new subscription, then one resume and another replay.
                const frames = await page.evaluate(() => {
                    window.ytgameMock.pause();
                    window.ytgameMock.pause();
                    window.ytgame.system.onPause(() => { });
                    return window.unityGameInstance.Module.frames;
                });
                await page.waitForTimeout(300);
                const duplicate = await page.evaluate(() => ({ frames: window.unityGameInstance.Module.frames, paused: window.playablesLifecycle.isPaused() }));
                if (!duplicate.paused || duplicate.frames !== frames) fail(`${label}: duplicate pause ${JSON.stringify(duplicate)} from ${frames} frames`);
                await page.evaluate(() => {
                    window.ytgameMock.resume();
                    window.ytgame.system.onResume(() => { });
                });
                await waitFor(page, `${label} duplicate resume`, () => !window.playablesLifecycle.isPaused() && window.unityGameInstance.Module.frames > 10, 5000);
            }
        }
        if (problems.length) fail(`${label}: ${problems.join("; ")}`);
        console.log(`  youtube ${label}: checked`);
        await context.close();
    }

    // The provider contract: contractVersion 2 and addPauseListener with the current state at once, then each change.
    {
        const label = `${name} pause listener`;
        const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
        const page = await context.newPage();
        await page.goto(`${base}?YOUTUBE_PLAYABLES=true&ytPausedAtStart=1&stall=200&hideAfter=300`, { waitUntil: "load" });
        const result = await page.evaluate(() => {
            const lifecycle = window.playablesLifecycle;
            if (!lifecycle || typeof lifecycle.addPauseListener !== "function") return { missing: true, version: lifecycle && lifecycle.contractVersion };
            const seen = [];
            const stop = lifecycle.addPauseListener((isPaused) => seen.push(isPaused));
            const broken = lifecycle.addPauseListener(() => { throw new Error("listener failure"); });
            window.ytgameMock.resume();
            window.ytgameMock.pause();
            window.ytgameMock.pause();
            stop();
            broken();
            window.ytgameMock.resume();
            window.ytgameMock.setAudio(false);
            const events = lifecycle.history().map((entry) => entry.event + (entry.changed ? "" : "=") + (entry.value === undefined ? "" : ":" + entry.value));
            return { version: lifecycle.contractVersion, seen, events };
        });
        // The SDK dispatches the stored pause again when the template subscribes onResume, and the audio state on its
        // subscription; those repeats are recorded as unchanged ("=").
        const expectedEvents = ["pause", "pause=", "audio=:true", "audio=:true", "resume", "pause", "pause=", "resume", "audio:false"];
        if (result.missing) fail(`${label}: addPauseListener missing (contractVersion ${result.version})`);
        else if (result.version !== 2 || JSON.stringify(result.seen) !== JSON.stringify([true, false, true])) fail(`${label}: ${JSON.stringify(result)}`);
        else if (JSON.stringify(result.events) !== JSON.stringify(expectedEvents)) fail(`${label}: history ${result.events.join(", ")}`);
        console.log(`  youtube ${label}: ${JSON.stringify(result)}`);
        await context.close();
    }
}

const checks = {
    // B1: no visible text, no page scroll, no console error, at desktop and phone sizes.
    // 1.2.1: the template version is the newest one in CHANGELOG.md, shows faintly in the corner of the loading screen,
    // cannot be selected or clicked, and leaves with the loader while the attribute stays.
    async shell({ browser, name, base, fail }) {
        for (const viewport of [{ width: 1280, height: 720 }, { width: 375, height: 812 }]) {
            const { context, page, problems } = await open(browser, base + "?hideAfter=-1&stall=600000", viewport);
            await page.waitForTimeout(500);
            const state = await page.evaluate(() => ({
                text: document.body.innerText.trim(),
                scrollWidth: document.scrollingElement.scrollWidth,
                scrollHeight: document.scrollingElement.scrollHeight,
                width: innerWidth,
                height: innerHeight,
            }));
            const label = `${name} ${viewport.width}x${viewport.height}`;
            if (state.text !== "") fail(`${label}: visible text "${state.text}"`);
            const mark = await page.evaluate(readVersionMark);
            if (mark.version !== newestVersion) fail(`${label}: data-dreams-template is ${mark.version}, the newest version in CHANGELOG.md is ${newestVersion}`);
            // The letter alone is under 10 px wide, so the width tells that the number is there.
            if (mark.visibility !== "visible" || !(mark.opacity > 0.1 && mark.opacity < 0.35) || !(mark.width > 18 && mark.width < 60) || mark.right !== 10 || mark.bottom !== 8 || mark.pointerEvents !== "none" || mark.selected !== "") fail(`${label}: version mark ${JSON.stringify(mark)}`);
            if (state.scrollWidth !== state.width || state.scrollHeight !== state.height) fail(`${label}: page scrolls ${state.scrollWidth}x${state.scrollHeight}`);
            for (const problem of problems) fail(`${label}: ${problem}`);
            await shot(page, `shell-${name}-${viewport.width}x${viewport.height}`);
            await context.close();
        }
        const { context, page } = await open(browser, base + "?stall=100", { width: 1280, height: 720 });
        await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 15000 });
        await page.waitForTimeout(100);
        const mark = await page.evaluate(readVersionMark);
        if (mark.visibility !== "hidden" || mark.opacity !== 0 || mark.version !== newestVersion) fail(`${name} running game: version mark ${JSON.stringify(mark)}`);
        await context.close();
    },

    // B2: the icon pattern reaches all four corners at every size and after swaps, the layers cover the viewport, and
    // the background runs at most one transform and one opacity transition per layer.
    // 1.1.0: the veil and the static dot grid cover the viewport at every size, nothing in the background moves, the
    // dots are visible in the lower corners, and no Material icon or image is left without parallax variables.
    async background({ browser, name, base, fail }) {
        const sizes = [[1280, 720], [360, 640], [2560, 1080], [640, 360], [720, 1280], [360, 640]];
        const { context, page, problems } = await open(browser, base + "?hideAfter=-1&stall=600000", { width: sizes[0][0], height: sizes[0][1] });
        const requests = [];
        page.on("request", (request) => requests.push(request.url()));
        await page.waitForTimeout(1000);
        let step = 0;
        for (const [width, height] of sizes) {
            const label = `${name} ${width}x${height}`;
            await page.setViewportSize({ width, height });
            await page.evaluate((progress) => window.dreamsTemplate.background.setProgress(progress), [0, 0.5, 1][step++ % 3]);
            await page.waitForTimeout(250);
            const state = await page.evaluate(() => {
                const parts = Array.from(document.querySelectorAll("#dreams-background .dreams-veil, #dreams-background .dreams-dots"));
                const dots = getComputedStyle(document.querySelector(".dreams-dots"));
                return {
                    parts: parts.length,
                    covers: parts.every((part) => {
                        const rect = part.getBoundingClientRect();
                        return rect.left <= 0.5 && rect.top <= 0.5 && rect.right >= innerWidth - 0.5 && rect.bottom >= innerHeight - 0.5;
                    }),
                    moving: document.getAnimations().filter((animation) => animation.effect && animation.effect.target && animation.effect.target.closest && animation.effect.target.closest("#dreams-background")).length,
                    transition: dots.transitionDuration,
                    animation: dots.animationName,
                    images: document.querySelectorAll("#dreams-background img").length,
                    icons: Array.from(document.querySelectorAll("symbol")).map((symbol) => symbol.id).filter((id) => !/refresh|rotate/.test(id)),
                };
            });
            if (state.parts !== 2 || !state.covers) fail(`${label}: veil and dots do not cover the viewport ${JSON.stringify(state)}`);
            if (state.moving || state.transition !== "0s" || state.animation !== "none") fail(`${label}: the background moves ${JSON.stringify(state)}`);
            if (state.images || state.icons.length) fail(`${label}: images ${state.images}, icons ${state.icons.join(", ")}`);
            const visible = await page.screenshot();
            await page.addStyleTag({ content: ".dreams-dots, .dreams-dots::before, .dreams-dots::after { visibility: hidden !important; }" });
            const hidden = await page.screenshot();
            await page.evaluate(() => document.head.lastElementChild.remove());
            const corners = await cornerDifferences(page, visible, hidden, 100);
            if (corners[2] < 40 || corners[3] < 40) fail(`${label}: dots missing in a lower corner ${JSON.stringify(corners)}`);
            if (step === 1 || step === 3) await shot(page, `background-${name}-${width}x${height}`);
        }
        const images = requests.filter((url) => /\.(webp|png|jpe?g|gif|avif)(\?|$)/i.test(url) && !/favicon/.test(url));
        if (images.length) fail(`${name}: image requests without parallax variables ${images.join(", ")}`);
        for (const problem of problems) fail(`${name}: ${problem}`);
        await context.close();
    },

    // B3: logo and bar inside the viewport and centered within 1 px at small, phone, desktop and grown-from-1x1 sizes;
    // the star flight ends with the star faded into its slot; the bar halves move together; logo off centers the bar.
    async logo({ browser, name, base, fail }) {
        const cases = [
            { label: "640x360", viewport: { width: 640, height: 360 } },
            { label: "375x812@3", viewport: { width: 375, height: 812 }, scale: 3, isMobile: name !== "firefox" },
            { label: "1920x1080", viewport: { width: 1920, height: 1080 } },
            { label: "1x1-to-400x700", viewport: { width: 1, height: 1 }, grow: { width: 400, height: 700 } },
            { label: "logo-off-1280x720", viewport: { width: 1280, height: 720 }, query: "&SHOW_LOGO=false" },
        ];
        for (const item of cases) {
            const label = `${name} ${item.label}`;
            const { context, page, problems } = await open(browser, base + "?hideAfter=-1&stall=600000" + (item.query || ""), item.viewport, item);
            if (item.grow) await page.setViewportSize(item.grow);
            await page.waitForTimeout(900);
            if (item.label === "1920x1080") await shot(page, `logo-flight-${name}`);
            await page.waitForTimeout(2000);
            await page.evaluate(() => window.dreamsTemplate.view.setProgress(0.6));
            await page.waitForTimeout(900);
            const state = await page.evaluate(() => {
                const box = (element) => {
                    if (!element || getComputedStyle(element).display === "none") return null;
                    const rect = element.getBoundingClientRect();
                    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
                };
                const star = document.querySelector(".dreams-star");
                const matrix = (element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).m41;
                const fill = document.querySelector(".dreams-bar-fill");
                const color = document.querySelector(".dreams-bar-color");
                return {
                    width: innerWidth,
                    height: innerHeight,
                    logo: box(document.getElementById("dreams-logo")),
                    bar: box(document.getElementById("dreams-bar")),
                    starOpacity: Number(getComputedStyle(star).opacity),
                    starRunning: star.getAnimations().filter((animation) => animation.playState === "running").length,
                    fillShift: matrix(fill) / fill.offsetWidth,
                    colorShift: matrix(color) / color.offsetWidth,
                };
            });
            const parts = [state.logo, state.bar].filter(Boolean);
            if (item.query && state.logo) fail(`${label}: logo shown with SHOW_LOGO=false`);
            if (!item.query && !state.logo) fail(`${label}: logo missing`);
            const union = {
                left: Math.min(...parts.map((part) => part.left)),
                top: Math.min(...parts.map((part) => part.top)),
                right: Math.max(...parts.map((part) => part.right)),
                bottom: Math.max(...parts.map((part) => part.bottom)),
            };
            if (union.left < 0 || union.top < 0 || union.right > state.width || union.bottom > state.height) fail(`${label}: loader outside the viewport ${JSON.stringify(union)}`);
            if (Math.abs((union.left + union.right) / 2 - state.width / 2) > 1 || Math.abs((union.top + union.bottom) / 2 - state.height / 2) > 1) fail(`${label}: loader off center ${JSON.stringify(union)}`);
            if (!item.query && (state.starRunning !== 0 || state.starOpacity > 0.01)) fail(`${label}: star still flying or visible (${state.starRunning}, ${state.starOpacity})`);
            if (Math.abs(state.fillShift + state.colorShift) > 0.01 || state.fillShift >= 0) fail(`${label}: bar halves at ${state.fillShift.toFixed(3)} and ${state.colorShift.toFixed(3)} do not cancel`);
            for (const problem of problems) fail(`${label}: ${problem}`);
            await shot(page, `logo-${name}-${item.label}`);
            await context.close();
        }
    },

    // The comet intro: with every animation paused at chosen times, the star slot and the swoosh area at the lower left
    // are filled before the flight (a solid D) and empty after it, and the landed logo matches the plain brand D within
    // antialiasing.
    async cutout({ browser, name, base, fail }) {
        const { context, page, problems } = await open(browser, base + "?hideAfter=-1&stall=600000", { width: 1280, height: 720 });
        await page.waitForTimeout(300);
        const region = await page.evaluate(() => {
            const rect = document.getElementById("dreams-logo").getBoundingClientRect();
            return {
                x: Math.floor(rect.left) - 4, y: Math.floor(rect.top) - 4, width: Math.ceil(rect.width) + 8, height: Math.ceil(rect.height) + 8,
                points: [[rect.left + rect.width * 0.488, rect.top + rect.height * 49.6 / 101], [rect.left + rect.width * 0.14, rect.top + rect.height * 90 / 101]],
            };
        });
        async function at(time) {
            await page.evaluate(async (time) => {
                document.getAnimations().forEach((animation) => animation.pause());
                for (const cutout of document.querySelectorAll(".dreams-logo-cutout")) {
                    for (const animation of cutout.getAnimations()) animation.currentTime = time;
                }
                await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            }, time);
            return page.screenshot({ clip: { x: region.x, y: region.y, width: region.width, height: region.height } });
        }
        async function measure(first, second) {
            return page.evaluate(async ({ first, second, points }) => {
                async function pixels(base64) {
                    const image = new Image();
                    image.src = "data:image/png;base64," + base64;
                    await image.decode();
                    const canvas = document.createElement("canvas");
                    canvas.width = image.width;
                    canvas.height = image.height;
                    const context = canvas.getContext("2d");
                    context.drawImage(image, 0, 0);
                    return context.getImageData(0, 0, image.width, image.height);
                }
                const a = await pixels(first);
                const brightness = points.map(([px, py]) => {
                    let sum = 0;
                    for (let y = py - 2; y <= py + 2; y++) {
                        for (let x = px - 2; x <= px + 2; x++) {
                            const index = (y * a.width + x) * 4;
                            sum += (a.data[index] + a.data[index + 1] + a.data[index + 2]) / 3 / 25;
                        }
                    }
                    return sum;
                });
                let differing = 0;
                if (second) {
                    const b = await pixels(second);
                    for (let index = 0; index < a.data.length; index += 4) {
                        if (Math.abs(a.data[index] - b.data[index]) + Math.abs(a.data[index + 1] - b.data[index + 1]) + Math.abs(a.data[index + 2] - b.data[index + 2]) > 30) differing++;
                    }
                }
                return { brightness, differing, total: a.width * a.height };
            }, { first: first.toString("base64"), second: second ? second.toString("base64") : null, points: region.points.map(([x, y]) => [Math.round(x - region.x), Math.round(y - region.y)]) });
        }

        // B7: the trail and the star fly as separate cut-outs, the star with its own spin.
        const parts = await page.evaluate(() => ({
            names: Array.from(document.querySelectorAll(".dreams-logo-cutout")).map((cutout) => cutout.getAnimations().map((animation) => animation.animationName).join(",")),
        }));
        if (JSON.stringify(parts.names) !== JSON.stringify(["dreams-cutout-flight", "dreams-cutout-star"])) fail(`${name}: cut-out animations ${JSON.stringify(parts.names)}`);

        const before = await measure(await at(100));
        const middle = await at(900);
        if (shots) fs.writeFileSync(path.join(shots, `cutout-${name}-middle.png`), middle);
        const landed = await at(1750);
        if (shots) fs.writeFileSync(path.join(shots, `cutout-${name}-landed.png`), landed);
        await page.evaluate((brandPath) => {
            const shape = document.querySelector(".dreams-logo-body > path");
            shape.removeAttribute("mask");
            shape.setAttribute("d", brandPath);
        }, brandD);
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const reference = await page.screenshot({ clip: { x: region.x, y: region.y, width: region.width, height: region.height } });
        const after = await measure(landed, reference);
        const names = ["star slot", "swoosh area"];
        before.brightness.forEach((value, index) => { if (value < 100) fail(`${name}: ${names[index]} not filled before the flight (brightness ${value.toFixed(0)})`); });
        after.brightness.forEach((value, index) => { if (value > 70) fail(`${name}: ${names[index]} not empty after the flight (brightness ${value.toFixed(0)})`); });
        if (after.differing > after.total * 0.005) fail(`${name}: landed logo differs from the brand D in ${after.differing} of ${after.total} pixels`);
        console.log(`  cutout ${name}: slot ${before.brightness[0].toFixed(0)} -> ${after.brightness[0].toFixed(0)}, swoosh ${before.brightness[1].toFixed(0)} -> ${after.brightness[1].toFixed(0)}, ${after.differing} of ${after.total} pixels differ from the plain D`);
        for (const problem of problems) fail(`${name}: ${problem}`);
        await context.close();
    },

    // B6: during a stall the bar turns live within 1.5 s of the last progress report and calms within 100 ms of the
    // next one; the glow and the sweep animate only while the bar is live or calming.
    async liveness({ browser, name, base, fail }) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
        await context.addInitScript(() => {
            window.__barLog = [];
            window.__strays = 0;
            document.addEventListener("DOMContentLoaded", () => {
                const bar = document.getElementById("dreams-bar");
                const fill = document.querySelector(".dreams-bar-fill");
                new MutationObserver(() => {
                    window.__barLog.push({ time: performance.now(), kind: "class", live: bar.classList.contains("dreams-bar-live"), calming: bar.classList.contains("dreams-bar-calming") });
                }).observe(bar, { attributes: true, attributeFilter: ["class"] });
                new MutationObserver(() => {
                    window.__barLog.push({ time: performance.now(), kind: fill.style.transitionDuration === "600ms" ? "report" : "move" });
                }).observe(fill, { attributes: true, attributeFilter: ["style"] });
                const timer = setInterval(() => {
                    if (!document.getElementById("dreams-loader")) return clearInterval(timer);
                    // Only the pulse animations count: the glow also has a transition that makes it follow the fill.
                    const animated = document.getAnimations().filter((animation) => animation.animationName && animation.effect && animation.effect.target && /dreams-bar-(glow|sweep)/.test(animation.effect.target.className)).length;
                    const active = bar.classList.contains("dreams-bar-live") || bar.classList.contains("dreams-bar-calming");
                    if (animated && !active) window.__strays++;
                }, 100);
            });
        });
        const page = await context.newPage();
        const problems = [];
        page.on("console", (message) => { if (message.type() === "error") problems.push(`console: ${message.text()}`); });
        page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
        await page.goto(base + "?stall=8000", { waitUntil: "load" });
        await page.waitForTimeout(3500);
        await shot(page, `liveness-${name}`);
        await page.waitForFunction(() => window.pageLoader && window.pageLoader.state() === "hidden", null, { timeout: 30000 });
        const { log, strays } = await page.evaluate(() => ({ log: window.__barLog, strays: window.__strays }));
        const liveOn = log.find((entry) => entry.kind === "class" && entry.live);
        if (!liveOn) {
            fail(`${name}: the bar never turned live during an 8 s stall`);
        } else {
            const lastReport = log.filter((entry) => entry.kind === "report" && entry.time <= liveOn.time).pop();
            const idle = lastReport ? liveOn.time - lastReport.time : null;
            if (idle === null || idle < 900 || idle > 1500) fail(`${name}: live ${idle && idle.toFixed(0)} ms after the last report, expected 900 to 1500`);
            const nextReport = log.find((entry) => entry.kind === "report" && entry.time > liveOn.time);
            const calm = nextReport && log.find((entry) => entry.kind === "class" && !entry.live && entry.time >= liveOn.time);
            if (!nextReport || !calm || calm.time - nextReport.time > 100) fail(`${name}: the bar did not calm within 100 ms of the next report`);
        }
        if (strays) fail(`${name}: glow or sweep animated ${strays} times while the bar was not live`);
        for (const problem of problems) fail(`${name}: ${problem}`);
        await context.close();
    },

    // B4: each scenario reaches its end state; the drawn bar, sampled every 50 ms, never moves back; a stall creeps;
    // after the loader leaves no animation runs and the loader element is gone.
    async progress({ browser, name, base, fail }) {
        const scenarios = [
            { label: "default", query: "?stall=1500", end: "hidden" },
            { label: "stall", query: "?stall=8000", end: "hidden", creep: true },
            { label: "wait", query: "?LOADER_WAITS_FOR_GAME=true&hideAfter=3000&stall=500", end: "hidden", holds: true },
            { label: "revalidate", query: "?revalidate=1&stall=500", end: "hidden" },
            { label: "fail-download", query: "?fail=download", end: "failed", expectErrors: true },
            { label: "fail-engine", query: "?fail=engine&stall=500", end: "failed", expectErrors: true },
            { label: "safety", query: "?LOADER_WAITS_FOR_GAME=true&hideAfter=-1&safety=2000&stall=300", end: "hidden" },
        ];
        for (const scenario of scenarios) {
            const label = `${name} ${scenario.label}`;
            const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
            await context.addInitScript(() => {
                window.__samples = [];
                const timer = setInterval(() => {
                    const template = window.dreamsTemplate;
                    if (!template || !document.getElementById("dreams-loader")) {
                        if (window.__samples.length) clearInterval(timer);
                        return;
                    }
                    window.__samples.push({ time: performance.now(), value: template.view.visible(), state: window.pageLoader && window.pageLoader.state() });
                }, 50);
            });
            const page = await context.newPage();
            const problems = [];
            page.on("console", (message) => { if (message.type() === "error") problems.push(`console: ${message.text()}`); });
            page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
            await page.goto(base + scenario.query, { waitUntil: "load" });

            if (scenario.holds) {
                await page.waitForFunction(() => window.unityGameInstance, null, { timeout: 15000 });
                await page.waitForTimeout(1200);
                const held = await page.evaluate(() => ({ loader: !!document.getElementById("dreams-loader"), visible: document.documentElement.classList.contains("dreams-game-visible") }));
                if (!held.loader || held.visible) fail(`${label}: loader did not hold for the game ${JSON.stringify(held)}`);
            }

            const expected = scenario.end;
            try {
                await page.waitForFunction((end) => window.pageLoader && window.pageLoader.state() === end, expected, { timeout: 30000 });
            } catch (error) {
                fail(`${label}: state ${await page.evaluate(() => window.pageLoader && window.pageLoader.state())}, expected ${expected}`);
            }
            if (expected === "hidden") await page.waitForTimeout(1600);
            else await page.waitForTimeout(500);

            const result = await page.evaluate(() => ({
                samples: window.__samples,
                loader: !!document.getElementById("dreams-loader"),
                animations: document.getAnimations().length,
                failed: document.documentElement.classList.contains("dreams-failed"),
                retry: (() => { const retry = document.getElementById("dreams-retry"); return !!retry && !retry.hidden && getComputedStyle(retry).display !== "none"; })(),
                bar: (() => { const bar = document.getElementById("dreams-bar"); return !!bar && getComputedStyle(bar).display !== "none"; })(),
                mark: performance.getEntriesByName("game-ready").length,
                ytgame: window.ytgameMock ? window.ytgameMock.calls.map((call) => call.name) : null,
            }));

            // A failed load removes the bar from layout, so samples after the failure carry no position.
            const drawn = result.samples.filter((sample) => sample.state !== "failed");
            let backwards = 0;
            for (let index = 1; index < drawn.length; index++) {
                if (drawn[index].value < drawn[index - 1].value - 0.002) backwards++;
            }
            if (backwards) fail(`${label}: the bar moved back ${backwards} times`);

            if (expected === "hidden") {
                if (result.loader) fail(`${label}: loader still present`);
                if (result.animations !== 0) fail(`${label}: ${result.animations} animations still running after hide`);
                if (result.mark !== 1) fail(`${label}: game-ready mark count ${result.mark}`);
                const last = result.samples[result.samples.length - 1];
                if (!last || last.value < 0.99) fail(`${label}: bar ended at ${last && last.value.toFixed(3)}`);
            } else {
                if (!result.loader || !result.failed || !result.retry || result.bar) fail(`${label}: failure view wrong ${JSON.stringify({ loader: result.loader, failed: result.failed, retry: result.retry, bar: result.bar })}`);
            }

            // The creep starts 0.7 s after the last report; measured from the moment the download is complete (0.85 of
            // the bar without a wait), so a slow end of the download cannot eat the window.
            if (scenario.creep) {
                const downloaded = result.samples.find((sample) => sample.value >= 0.849);
                const later = downloaded && result.samples.find((sample) => sample.time >= downloaded.time + 4000);
                if (!downloaded || !later || later.value - downloaded.value < 0.02 || later.value >= 1) fail(`${label}: no creep during the stall (${downloaded && downloaded.value.toFixed(3)} to ${later && later.value.toFixed(3)})`);
            }

            const unexpected = problems.filter((problem) => !scenario.expectErrors);
            for (const problem of unexpected) fail(`${label}: ${problem}`);
            if (scenario.label === "fail-download" || scenario.label === "stall") await shot(page, `progress-${name}-${scenario.label}`);
            await context.close();
        }
    },

    // D1: template variables reach Unity's config with Unity's defaults kept for empty values; engine notices print as
    // warnings; an error banner fails the loader only before the engine runs; a runtime error never alerts, never covers
    // the game and reaches ytgame.health.logError on YouTube.
    async boot({ browser, name, base, fail }) {
        const mappings = [
            { label: "defaults", query: "", present: { autoSyncPersistentDataPath: true }, absent: ["matchWebGLToCanvasSize", "devicePixelRatio", "loaderUrl"] },
            { label: "off", query: "&MATCH_WEBGL_TO_CANVAS_SIZE=FALSE&AUTO_SYNC_PERSISTENT_DATA_PATH=false&DEVICE_PIXEL_RATIO=1.5", present: { matchWebGLToCanvasSize: false, autoSyncPersistentDataPath: false, devicePixelRatio: 1.5 }, absent: [] },
            { label: "on", query: "&MATCH_WEBGL_TO_CANVAS_SIZE=True&AUTO_SYNC_PERSISTENT_DATA_PATH=1&DEVICE_PIXEL_RATIO=0", present: { matchWebGLToCanvasSize: true, autoSyncPersistentDataPath: true }, absent: ["devicePixelRatio"] },
            { label: "invalid", query: "&AUTO_SYNC_PERSISTENT_DATA_PATH=0&DEVICE_PIXEL_RATIO=abc", present: { autoSyncPersistentDataPath: false }, absent: ["devicePixelRatio", "matchWebGLToCanvasSize"] },
        ];
        for (const mapping of mappings) {
            const label = `${name} ${mapping.label}`;
            const { context, page, problems } = await open(browser, `${base}?stall=200${mapping.query}`, { width: 960, height: 540 });
            const dialogs = [];
            page.on("dialog", (dialog) => { dialogs.push(dialog.message()); dialog.dismiss().catch(() => { }); });
            const messages = [];
            page.on("console", (message) => messages.push({ type: message.type(), text: message.text() }));
            await page.waitForFunction(() => window.pageLoader && window.pageLoader.state() === "hidden", null, { timeout: 20000 });
            const result = await page.evaluate(() => {
                const config = window.fakeUnity.config;
                const values = {};
                for (const key of Object.keys(config)) values[key] = typeof config[key] === "function" ? "function" : config[key];
                return { values, instance: !!window.unityGameInstance && typeof window.unityGameInstance.SendMessage === "function" };
            });
            for (const [key, value] of Object.entries(mapping.present)) {
                if (result.values[key] !== value) fail(`${label}: ${key} is ${JSON.stringify(result.values[key])}, expected ${JSON.stringify(value)}`);
            }
            for (const key of mapping.absent) {
                if (key in result.values) fail(`${label}: ${key} should be absent, is ${JSON.stringify(result.values[key])}`);
            }
            for (const key of ["showBanner", "errorHandler", "printErr"]) {
                if (result.values[key] !== "function") fail(`${label}: ${key} is not a function`);
            }
            if (!Array.isArray(result.values.arguments) || !result.values.frameworkUrl || !result.values.dataUrl || !result.values.codeUrl) fail(`${label}: build file entries missing ${JSON.stringify(result.values)}`);
            if (!result.instance) fail(`${label}: window.unityGameInstance not set`);
            if (problems.length) fail(`${label}: ${problems.join("; ")}`);

            if (mapping.label === "defaults") {
                // The engine's own messages and late errors, sent the way Unity sends them.
                const handled = await page.evaluate(() => {
                    const config = window.fakeUnity.config;
                    config.printErr("Applying workaround to Firefox bug 1397977");
                    config.printErr("wasm streaming compile failed: TypeError: Incorrect response MIME type");
                    config.showBanner("late banner", "error");
                    const handledError = config.errorHandler("runtime boom", "game.js", 12);
                    window.alert("Web Audio API is not supported in this browser");
                    return { handledError, state: window.pageLoader.state(), loader: !!document.getElementById("dreams-loader"), visible: document.documentElement.classList.contains("dreams-game-visible") };
                });
                await page.waitForTimeout(100);
                const of = (type, text) => messages.some((message) => message.type === type && message.text.includes(text));
                if (!of("warning", "Applying workaround to Firefox bug") || of("error", "Applying workaround")) fail(`${label}: Firefox notice not printed as a warning`);
                if (!of("error", "wasm streaming compile failed") || !of("warning", "application/wasm")) fail(`${label}: streaming hint missing`);
                if (handled.handledError !== true) fail(`${label}: errorHandler returned ${handled.handledError}`);
                if (handled.state !== "hidden" || handled.loader || !handled.visible) fail(`${label}: a late error changed the page ${JSON.stringify(handled)}`);
                if (dialogs.length || !of("warning", "Blocked alert: Web Audio API")) fail(`${label}: alert not guarded, dialogs ${dialogs.join("; ")}`);
            }
            await context.close();
        }

        // An error banner while loading ends in the failure view.
        {
            const label = `${name} banner`;
            const { context, page } = await open(browser, `${base}?stall=8000`, { width: 960, height: 540 });
            await page.waitForFunction(() => window.fakeUnity && window.fakeUnity.config, null, { timeout: 10000 });
            await page.evaluate(() => window.fakeUnity.config.showBanner("Unable to load file Build/fake.data", "error"));
            const state = await page.evaluate(() => ({ state: window.pageLoader.state(), retry: !document.getElementById("dreams-retry").hidden }));
            if (state.state !== "failed" || !state.retry) fail(`${label}: ${JSON.stringify(state)}`);
            await context.close();
        }

        // Once the engine runs, an error banner never covers the game, even while the loader waits for it.
        {
            const label = `${name} late banner`;
            const { context, page } = await open(browser, `${base}?LOADER_WAITS_FOR_GAME=true&hideAfter=-1&stall=200`, { width: 960, height: 540 });
            await page.waitForFunction(() => window.unityGameInstance, null, { timeout: 10000 });
            await page.evaluate(() => window.fakeUnity.config.showBanner("late banner", "error"));
            const state = await page.evaluate(() => ({ state: window.pageLoader.state(), retry: !document.getElementById("dreams-retry").hidden }));
            if (state.state !== "waiting" || state.retry) fail(`${label}: ${JSON.stringify(state)}`);
            await context.close();
        }

        // YouTube: a runtime error is logged to the platform. TemplateData/youtube.js comes with E1.
        {
            const label = `${name} youtube`;
            const { context, page } = await open(browser, `${base}?YOUTUBE_PLAYABLES=true&stall=200`, { width: 960, height: 540 }, { allow404: true });
            await page.waitForFunction(() => window.fakeUnity && window.fakeUnity.config, null, { timeout: 10000 });
            const calls = await page.evaluate(() => {
                window.fakeUnity.config.errorHandler("runtime boom", "game.js", 12);
                return window.ytgameMock.calls.map((call) => call.name);
            });
            if (!calls.includes("logError")) fail(`${label}: logError not called (${calls.join(", ")})`);
            await context.close();
        }
    },

    // D2: real input during load and in the game cancels the browser defaults that scroll, zoom, select, drag or open a
    // context menu; the game still receives every event; text fields and Escape keep their defaults; a refused pointer
    // lock is no unhandled rejection.
    async guards({ browser, name, base, fail }) {
        const { context, page, problems } = await open(browser, `${base}?stall=2500`, { width: 960, height: 540 });
        await page.evaluate(() => {
            window.__guard = [];
            for (const type of ["contextmenu", "dragstart", "selectstart", "wheel", "keydown", "keypress", "gesturestart", "gesturechange"]) {
                document.addEventListener(type, (event) => window.__guard.push({ type, key: event.key || "", prevented: event.defaultPrevented, field: event.target.tagName === "INPUT" }), true);
                // Added after the template's listeners, so this one sees their result.
                window.addEventListener(type, (event) => { const entry = window.__guard.filter((item) => item.type === type).pop(); if (entry) entry.prevented = event.defaultPrevented; });
            }
            window.__rejections = [];
            window.addEventListener("unhandledrejection", (event) => window.__rejections.push(String(event.reason)));
        });
        const center = { x: 480, y: 270 };
        const logo = await page.evaluate(() => { const rect = document.getElementById("dreams-logo").getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; });

        // While the loader shows: right click and a drag across the logo, select all.
        await page.mouse.click(logo.x, logo.y, { button: "right" });
        await page.mouse.move(logo.x - 80, logo.y - 40);
        await page.mouse.down();
        await page.mouse.move(logo.x + 80, logo.y + 60, { steps: 6 });
        await page.mouse.up();
        await page.keyboard.press("ControlOrMeta+A");
        const loading = await page.evaluate(() => ({ state: window.pageLoader.state(), selection: String(window.getSelection()) }));
        if (loading.state !== "loading") fail(`${name}: input during load ran in state ${loading.state}`);
        if (loading.selection) fail(`${name}: selection during load "${loading.selection}"`);

        // In the game.
        await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 20000 });
        await page.mouse.click(center.x, center.y, { button: "right" });
        await page.mouse.wheel(0, 600);
        await page.mouse.wheel(0, -300);
        for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", "Space", "Escape"]) await page.keyboard.press(key);
        await page.keyboard.press("ControlOrMeta+A");
        const synthetic = await page.evaluate(() => {
            const canvas = document.getElementById("unity-canvas");
            const fire = (target, type) => !target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
            const result = { dragstart: fire(canvas, "dragstart"), selectstart: fire(canvas, "selectstart"), gesturestart: fire(canvas, "gesturestart"), gesturechange: fire(canvas, "gesturechange") };
            let lock;
            try { lock = canvas.requestPointerLock(); } catch (error) { result.lockThrew = String(error); }
            result.lockIsPromise = !!(lock && typeof lock.then === "function");
            return result;
        });
        // A text field keeps its keys and selection.
        await page.evaluate(() => {
            const input = document.createElement("input");
            input.id = "guard-input";
            input.value = "abc def";
            input.style.cssText = "position:fixed;left:10px;top:10px;z-index:10;user-select:text;-webkit-user-select:text";
            document.body.appendChild(input);
            input.focus();
        });
        for (const key of ["ArrowLeft", "Home", "Space"]) await page.keyboard.press(key);
        const field = await page.evaluate(() => {
            const input = document.getElementById("guard-input");
            const selectstart = !input.dispatchEvent(new Event("selectstart", { bubbles: true, cancelable: true }));
            const value = input.value;
            input.remove();
            return { selectstart, value };
        });
        await page.waitForTimeout(300);
        const result = await page.evaluate(() => {
            const body = getComputedStyle(document.body);
            return {
                events: window.__guard,
                rejections: window.__rejections,
                scroll: [window.scrollX, window.scrollY, document.scrollingElement ? document.scrollingElement.scrollTop : 0],
                selection: String(window.getSelection()),
                userSelect: body.userSelect || body.webkitUserSelect,
                touchAction: body.touchAction,
                callout: body.webkitTouchCallout,
                calloutSupported: !!(window.CSS && CSS.supports("-webkit-touch-callout", "none")),
            };
        });

        const game = (type, key) => result.events.filter((event) => event.type === type && !event.field && (key === undefined || event.key === key));
        const expectPrevented = (type, key) => {
            const events = game(type, key);
            if (!events.length) fail(`${name}: no ${type} ${key || ""} reached the page`);
            else if (events.some((event) => !event.prevented)) fail(`${name}: ${type} ${key || ""} not cancelled`);
        };
        expectPrevented("contextmenu");
        expectPrevented("wheel");
        for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"]) expectPrevented("keydown", key);
        expectPrevented("keypress", " ");
        if (game("keydown", " ").some((event) => event.prevented)) fail(`${name}: Space keydown cancelled, so typed spaces would be lost`);
        if (!game("keydown", "Escape").length || game("keydown", "Escape").some((event) => event.prevented)) fail(`${name}: Escape keydown cancelled or missing`);
        for (const [type, cancelled] of Object.entries({ dragstart: synthetic.dragstart, selectstart: synthetic.selectstart, gesturestart: synthetic.gesturestart, gesturechange: synthetic.gesturechange })) {
            if (!cancelled) fail(`${name}: ${type} not cancelled`);
        }
        const fieldKeys = result.events.filter((event) => event.field && (event.type === "keydown" || event.type === "keypress"));
        if (!fieldKeys.length || fieldKeys.some((event) => event.prevented)) fail(`${name}: text field keys cancelled ${JSON.stringify(fieldKeys)}`);
        if (field.selectstart || field.value !== " abc def") fail(`${name}: text field lost its defaults ${JSON.stringify(field)}`);
        if (synthetic.lockThrew) fail(`${name}: requestPointerLock threw ${synthetic.lockThrew}`);
        if (result.rejections.length) fail(`${name}: unhandled rejections ${result.rejections.join("; ")}`);
        if (result.scroll.some((value) => value !== 0)) fail(`${name}: page scrolled ${result.scroll}`);
        if (result.selection) fail(`${name}: selection "${result.selection}"`);
        if (result.userSelect !== "none" || result.touchAction !== "none") fail(`${name}: body styles ${result.userSelect} ${result.touchAction}`);
        // iOS shows the long-press callout; only engines that implement the property can report it.
        if (result.calloutSupported ? result.callout !== "none" : !/-webkit-touch-callout:\s*none/.test(fs.readFileSync(new URL("../../UnityTemplate/TemplateData/template.css", import.meta.url), "utf8"))) fail(`${name}: touch callout ${result.callout}`);
        if (problems.length) fail(`${name}: ${problems.join("; ")}`);
        await context.close();

        // Automation grants every pointer lock, so a refusing browser is stubbed before the page loads: a rejected
        // promise (Chrome) and a thrown error must both end as a warning, never as an unhandled rejection or page error.
        const refused = await browser.newContext({ viewport: { width: 640, height: 360 } });
        await refused.addInitScript(() => {
            let calls = 0;
            HTMLCanvasElement.prototype.requestPointerLock = function () {
                calls += 1;
                if (calls === 1) return Promise.reject(new DOMException("Pointer lock refused by the stub", "NotAllowedError"));
                throw new DOMException("Pointer lock refused by the stub", "WrongDocumentError");
            };
            window.__rejections = [];
            window.addEventListener("unhandledrejection", (event) => window.__rejections.push(String(event.reason)));
        });
        const lockPage = await refused.newPage();
        const lockProblems = [];
        lockPage.on("pageerror", (error) => lockProblems.push(error.message));
        const lockWarnings = [];
        lockPage.on("console", (message) => { if (message.type() === "warning" && message.text().includes("Pointer lock refused")) lockWarnings.push(message.text()); });
        await lockPage.goto(`${base}?stall=200`, { waitUntil: "load" });
        await lockPage.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 20000 });
        const lock = await lockPage.evaluate(async () => {
            const canvas = document.getElementById("unity-canvas");
            const outcomes = [];
            for (let index = 0; index < 2; index++) {
                try {
                    const result = canvas.requestPointerLock();
                    outcomes.push(result && result.then ? await result.then(() => "settled", (error) => "rejected " + error) : "returned");
                } catch (error) {
                    outcomes.push("threw " + error);
                }
            }
            await new Promise((resolve) => setTimeout(resolve, 200));
            return { outcomes, rejections: window.__rejections };
        });
        if (lock.outcomes.join() !== "settled,returned" || lock.rejections.length || lockProblems.length || lockWarnings.length !== 2) fail(`${name}: refused pointer lock ${JSON.stringify({ ...lock, lockProblems, lockWarnings: lockWarnings.length })}`);
        await refused.close();
    },

    // D3: the canvas is the expected ratio box, centered inside the container, in the frame of every resize (read by a
    // ResizeObserver created after the template's, which runs right before paint); the rotate overlay follows
    // orientation on phones only and never on portals that forbid it; a zero-size container keeps the canvas at 100%.
    async layout({ browser, name, base, fail }) {
        const phone = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
        const ipad = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
        const expectedBox = (width, height, ratio) => {
            if (!(ratio > 0)) return [width, height];
            return width / height > ratio ? [Math.round(height * ratio), height] : [width, Math.round(width / ratio)];
        };
        // ratio(width, height) gives the expected ratio for a container size, 0 for the full container.
        const sweeps = [
            { label: "desktop 16/9", query: "DESKTOP_ASPECT_RATIO=16/9", ratio: () => 16 / 9 },
            { label: "desktop cap", query: "", ratio: (width, height) => (width / height > 2 ? 2 : 0) },
            { label: "desktop no cap", query: "DESKTOP_MAX_ASPECT_RATIO=0", ratio: () => 0 },
            { label: "phone", query: "MOBILE_PORTRAIT_ASPECT_RATIO=9:16&MOBILE_LANDSCAPE_ASPECT_RATIO=16/9", ratio: (width, height) => (height > width ? 9 / 16 : 16 / 9), userAgent: phone, mobile: true },
            { label: "ipad", query: "MOBILE_LANDSCAPE_ASPECT_RATIO=4/3&DESKTOP_ASPECT_RATIO=16/9", ratio: (width, height) => (height > width ? 0 : 4 / 3), userAgent: ipad, touchPoints: 5 },
        ];
        const sizes = [];
        for (let index = 0; index < 30; index++) {
            const width = 320 + Math.round(((index * 397) % 1700));
            const height = 240 + Math.round(((index * 211) % 900));
            sizes.push(index % 3 === 2 ? [height, width] : [width, height]);
        }
        for (const sweep of sweeps) {
            const label = `${name} ${sweep.label}`;
            const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...(sweep.userAgent ? { userAgent: sweep.userAgent } : {}), ...(sweep.mobile ? { isMobile: name !== "firefox", hasTouch: true } : {}) });
            if (sweep.touchPoints) await context.addInitScript((points) => Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => points }), sweep.touchPoints);
            const page = await context.newPage();
            const problems = [];
            page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
            page.on("pageerror", (error) => problems.push(error.message));
            await page.goto(`${base}?stall=200&${sweep.query}`, { waitUntil: "load" });
            await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 20000 });
            const mobile = await page.evaluate(() => window.dreamsTemplate.layout.isMobile);
            if (mobile !== !!(sweep.mobile || sweep.touchPoints)) fail(`${label}: isMobile ${mobile}`);
            await page.evaluate(() => {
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
            let worst = 0;
            for (const [width, height] of sizes) {
                await page.setViewportSize({ width, height });
                const frame = await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.__frames[window.__frames.length - 1])))));
                const [x, y, outerWidth, outerHeight] = frame.outer;
                const [innerX, innerY, innerWidth, innerHeight] = frame.inner;
                const [boxWidth, boxHeight] = expectedBox(outerWidth, outerHeight, sweep.ratio(outerWidth, outerHeight));
                const centerX = x + (outerWidth - innerWidth) / 2;
                const centerY = y + (outerHeight - innerHeight) / 2;
                const error = Math.max(Math.abs(innerWidth - boxWidth), Math.abs(innerHeight - boxHeight), Math.abs(innerX - centerX), Math.abs(innerY - centerY));
                const outside = innerX < x - 0.5 || innerY < y - 0.5 || innerX + innerWidth > x + outerWidth + 0.5 || innerY + innerHeight > y + outerHeight + 0.5;
                worst = Math.max(worst, error);
                if (error > 1 || outside) fail(`${label}: ${width}x${height} container ${outerWidth}x${outerHeight} canvas ${innerWidth}x${innerHeight} at ${innerX},${innerY}, expected ${boxWidth}x${boxHeight}`);
            }
            const seconds = (Date.now() - started) / 1000;
            if (problems.length) fail(`${label}: ${problems.join("; ")}`);
            console.log(`  layout ${label}: 30 sizes in ${seconds.toFixed(1)} s, worst ${worst.toFixed(2)} px`);
            await context.close();
        }

        // The rotate overlay: phones in the wrong orientation only; never on a desktop, on portals that forbid it, on
        // YouTube, or with both locks set.
        const overlays = [
            { label: "portrait-only phone", query: "PORTRAIT_ONLY=true", userAgent: phone, expect: { portrait: false, landscape: true } },
            { label: "landscape-only phone", query: "LANDSCAPE_ONLY=1", userAgent: phone, expect: { portrait: true, landscape: false } },
            { label: "desktop", query: "PORTRAIT_ONLY=true", expect: { portrait: false, landscape: false } },
            // Embedded the way a portal embeds the game: a routed portal page with the game in a full-size frame. The
            // GameDistribution embed proves the frame setup shows the overlay where it is allowed.
            { label: "gamedistribution frame", query: "PORTRAIT_ONLY=true", userAgent: phone, portal: "https://html5.gamedistribution.com/test/", expect: { portrait: false, landscape: true } },
            { label: "crazygames frame", query: "PORTRAIT_ONLY=true", userAgent: phone, portal: "https://www.crazygames.com/game/test", expect: { portrait: false, landscape: false } },
            { label: "app-id url", query: "PORTRAIT_ONLY=true&app-id=12345", userAgent: phone, expect: { portrait: false, landscape: false } },
            { label: "youtube", query: "PORTRAIT_ONLY=true&YOUTUBE_PLAYABLES=true", userAgent: phone, expect: { portrait: false, landscape: false }, allow404: true },
            { label: "both locks", query: "PORTRAIT_ONLY=true&LANDSCAPE_ONLY=true", userAgent: phone, expect: { portrait: false, landscape: false }, warns: true },
        ];
        for (const overlay of overlays) {
            const label = `${name} overlay ${overlay.label}`;
            const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...(overlay.userAgent ? { userAgent: overlay.userAgent } : {}) });
            const page = await context.newPage();
            const warnings = [];
            page.on("console", (message) => { if (message.type() === "warning" && message.text().includes("PORTRAIT_ONLY and LANDSCAPE_ONLY")) warnings.push(message.text()); });
            let target = page;
            if (overlay.portal) {
                // The game comes from its own https origin, routed to the harness, as a portal CDN serves it.
                const gameOrigin = "https://game.dreams-template.test/";
                await page.route(gameOrigin + "**", async (route) => route.fulfill({ response: await route.fetch({ url: base + route.request().url().slice(gameOrigin.length) }) }));
                const frameHtml = `<!DOCTYPE html><html><body style="margin:0"><iframe src="${gameOrigin}?stall=200&${overlay.query}" style="position:fixed;left:0;top:0;width:100vw;height:100vh;border:0"></iframe></body></html>`;
                await page.route(overlay.portal, (route) => route.fulfill({ contentType: "text/html", body: frameHtml }));
                await page.goto(overlay.portal, { waitUntil: "load" });
                target = page.frames().find((frame) => frame.url().startsWith(gameOrigin));
                if (!target) { fail(`${label}: game frame missing`); await context.close(); continue; }
            } else {
                await page.goto(`${base}?stall=200&${overlay.query}`, { waitUntil: "load" });
            }
            await target.waitForFunction(() => window.dreamsTemplate && window.dreamsTemplate.layout);
            const referrer = await target.evaluate(() => document.referrer);
            const shown = {};
            for (const [orientation, size] of [["portrait", { width: 390, height: 844 }], ["landscape", { width: 844, height: 390 }], ["portrait", { width: 390, height: 844 }]]) {
                await page.setViewportSize(size);
                shown[orientation] = await target.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => {
                    const element = document.getElementById("dreams-rotate");
                    resolve(!element.hidden && getComputedStyle(element).display !== "none");
                }))));
            }
            if (shown.portrait !== overlay.expect.portrait || shown.landscape !== overlay.expect.landscape) fail(`${label}: shown ${JSON.stringify(shown)}, expected ${JSON.stringify(overlay.expect)}, referrer "${referrer}"`);
            if (overlay.warns && warnings.length !== 1) fail(`${label}: ${warnings.length} warnings for both locks`);
            await page.unrouteAll({ behavior: "ignoreErrors" });
            await context.close();
        }

        // A container without a size keeps the canvas at 100%, then takes the ratio box when the size arrives.
        {
            const label = `${name} zero size`;
            const { context, page } = await open(browser, `${base}?stall=200&DESKTOP_ASPECT_RATIO=16/9`, { width: 1000, height: 1000 });
            await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 20000 });
            const sizes = await page.evaluate(async () => {
                const container = document.getElementById("unity-container");
                const canvas = document.getElementById("unity-canvas");
                const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                container.style.right = "100%";
                container.style.bottom = "100%";
                await frame();
                const zero = [canvas.style.width, canvas.style.height];
                container.style.right = "";
                container.style.bottom = "";
                await frame();
                return { zero, real: [canvas.style.width, canvas.style.height] };
            });
            if (sizes.zero.join() !== "100%,100%" || sizes.real.join() !== "100%,563px") fail(`${label}: ${JSON.stringify(sizes)}`);
            await context.close();
        }
    },

    // E1: the YouTube pause holds the engine frames, every audio context, input and new requests; resume releases them;
    // the platform audio switch sets the master gains; the boot hands preMainLoop and the instance to the lifecycle.
    async youtube({ browser, name, base, fail }) {
        const label = `${name} lifecycle`;
        const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
        await context.addInitScript(recordAudio);
        const page = await context.newPage();
        const problems = [];
        page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
        page.on("pageerror", (error) => problems.push(error.message));
        await page.goto(`${base}?YOUTUBE_PLAYABLES=true&stall=200&hideAfter=300`, { waitUntil: "load" });
        await page.waitForFunction(() => window.unityGameInstance && window.unityGameInstance.Module.frames > 2, null, { timeout: 20000 });
        const wiring = await page.evaluate(() => ({
            lifecycle: !!window.playablesLifecycle && Object.isFrozen(window.playablesLifecycle),
            preMainLoop: window.fakeUnity.config.preMainLoop === window.playablesLifecycle.preMainLoop,
        }));
        if (!wiring.lifecycle || !wiring.preMainLoop) fail(`${label}: wiring ${JSON.stringify(wiring)}`);
        // The game is playable once the loader leaves; input goes to the canvas from then on.
        await page.evaluate(() => window.pageLoader.hide());
        await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 20000 });
        const result = await checkLifecycle(page, "window.unityGameInstance.Module.frames", fail, label);
        console.log(`  youtube ${label}: ${result.contexts} audio contexts, frames ${result.frames.join(" / ")}`);
        if (problems.length) fail(`${label}: ${problems.join("; ")}`);
        await context.close();

        await youtubeStartup({ browser, name, base, fail });

        // E2: zipped build files under the YouTube script policy, the platform calls in order, the loader leaving with
        // gameReady, a quiet console in release builds, the plain-file fallback, the bundled inflate, development builds.
        const cases = [
            { label: "zip with nonce", query: "nonce=yt3Nonce", zip: true, quiet: true },
            { label: "missing zips", query: "nozip=1", zip: false, quiet: true, allow404: true },
            { label: "no DecompressionStream", query: "nonce=yt3Nonce", zip: true, quiet: true, inflate: true },
            { label: "development build", query: "DEVELOPMENT_PLAYER=true", zip: true, quiet: false },
            // Unity 6.6 names progressive data files after their URLs, so they stay file paths answered from memory.
            { label: "progressive", query: "PROGRESSIVE_ASSET_LOADING=true&nonce=yt3Nonce", zip: true, quiet: true, progressive: true },
        ];
        for (const item of cases) {
            const caseLabel = `${name} ${item.label}`;
            const caseContext = await browser.newContext({ viewport: { width: 960, height: 540 } });
            if (item.inflate) await caseContext.addInitScript(() => { delete window.DecompressionStream; });
            const casePage = await caseContext.newPage();
            const errors = [];
            const logs = [];
            const requests = [];
            casePage.on("console", (message) => {
                if (message.type() === "error" && !(item.allow404 && /404|Not Found/i.test(message.text()))) errors.push(message.text());
                if (message.type() === "log" && message.text() === "dreams-console-probe") logs.push(message.text());
            });
            casePage.on("pageerror", (error) => errors.push(error.message));
            casePage.on("request", (request) => requests.push(request.url()));
            await casePage.goto(`${base}?YOUTUBE_PLAYABLES=true&stall=200&hideAfter=400&${item.query}`, { waitUntil: "load" });
            try {
                await casePage.waitForFunction(() => window.pageLoader && window.pageLoader.state() === "hidden", null, { timeout: 20000 });
            } catch (error) {
                fail(`${caseLabel}: loader did not leave with gameReady (${await casePage.evaluate(() => window.pageLoader && window.pageLoader.state())})`);
            }
            const state = await casePage.evaluate(() => {
                console.log("dreams-console-probe");
                const calls = window.ytgameMock.calls.map((call) => call.name);
                return {
                    calls,
                    first: calls.indexOf("firstFrameReady"),
                    ready: calls.indexOf("gameReady"),
                    firstCount: calls.filter((call) => call === "firstFrameReady").length,
                    readyCount: calls.filter((call) => call === "gameReady").length,
                    flag: window.mirraYouTubeFirstFrameSent === true,
                    dataUrl: window.fakeUnity && window.fakeUnity.config ? String(window.fakeUnity.config.dataUrl) : "no engine",
                    codeUrl: window.fakeUnity && window.fakeUnity.config ? String(window.fakeUnity.config.codeUrl) : "no engine",
                    dataLists: window.fakeUnity && window.fakeUnity.config ? JSON.stringify([window.fakeUnity.config.primaryDataUrls, window.fakeUnity.config.secondaryDataUrls]) : "no engine",
                    running: window.unityGameInstance && window.unityGameInstance.Module.frames > 0,
                };
            });
            await casePage.waitForTimeout(100);
            const paths = requests.filter((url) => url.startsWith(base)).map((url) => new URL(url).pathname);
            const outside = requests.filter((url) => !url.startsWith(base) && !url.startsWith("blob:") && !url.startsWith("data:"));
            if (!state.running) fail(`${caseLabel}: game not running`);
            if (state.firstCount !== 1 || state.readyCount !== 1 || state.first < 0 || state.first > state.ready || !state.flag) fail(`${caseLabel}: platform calls ${state.calls.join(", ")}`);
            if (item.progressive) {
                const zips = ["/Build/fake.data.zip", "/Build/fake.secondary.data.zip", "/Build/fake.wasm.zip"];
                const plain = ["/Build/fake.data", "/Build/fake.secondary.data", "/Build/fake.wasm"];
                if (zips.some((zip) => !paths.includes(zip)) || plain.some((file) => paths.includes(file))) fail(`${caseLabel}: build requests ${paths.join(", ")}`);
                if (state.dataLists !== JSON.stringify([["Build/fake.data"], ["Build/fake.secondary.data"]]) || state.codeUrl !== "Build/fake.wasm") fail(`${caseLabel}: file URLs changed ${state.dataLists} ${state.codeUrl}`);
            } else if (item.zip) {
                if (!paths.includes("/Build/fake.data.zip") || !paths.includes("/Build/fake.wasm.zip") || paths.includes("/Build/fake.data") || paths.includes("/Build/fake.wasm")) fail(`${caseLabel}: build requests ${paths.join(", ")}`);
                if (!state.dataUrl.startsWith("blob:") || !state.codeUrl.startsWith("blob:")) fail(`${caseLabel}: unzipped files not published as blobs ${state.dataUrl} ${state.codeUrl}`);
            } else if (!paths.includes("/Build/fake.data") || !paths.includes("/Build/fake.wasm") || state.dataUrl !== "Build/fake.data") {
                fail(`${caseLabel}: plain fallback ${paths.join(", ")} ${state.dataUrl}`);
            }
            if (paths.includes("/TemplateData/inflate.js") !== !!item.inflate) fail(`${caseLabel}: inflate.js requested ${paths.includes("/TemplateData/inflate.js")}`);
            if (item.quiet === (logs.length > 0)) fail(`${caseLabel}: console.log ${logs.length ? "printed" : "silent"}`);
            if (outside.length) fail(`${caseLabel}: requests outside the build ${outside.join(", ")}`);
            if (errors.length) fail(`${caseLabel}: ${errors.join("; ")}`);
            console.log(`  youtube ${caseLabel}: ${state.calls.join(" > ")}`);
            await caseContext.close();
        }
    },

    // F4: no long task during load (the fake engine does no heavy work, so every long task would be template code;
    // Chromium only, the others have no long task entries); the game starts when the portal SDK is blocked (A13); a
    // failed download shows the retry icon and a tap reloads the page.
    async resilience({ browser, name, base, fail }) {
        if (name === "chromium") {
            const label = `${name} long tasks`;
            const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
            await context.addInitScript(() => {
                window.__longTasks = [];
                new PerformanceObserver((list) => list.getEntries().forEach((entry) => window.__longTasks.push(Math.round(entry.duration)))).observe({ type: "longtask", buffered: true });
            });
            const page = await context.newPage();
            await page.goto(`${base}?stall=1500`, { waitUntil: "load" });
            await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 20000 });
            await page.waitForTimeout(500);
            const result = await page.evaluate(() => ({ tasks: window.__longTasks, paint: Math.round((performance.getEntriesByName("first-contentful-paint")[0] || {}).startTime || -1) }));
            if (result.tasks.some((duration) => duration > 50)) fail(`${label}: long tasks ${result.tasks.join(", ")} ms`);
            console.log(`  resilience ${label}: ${result.tasks.length ? result.tasks.join(", ") + " ms" : "none"}, first paint at ${result.paint} ms`);
            await context.close();
        }

        for (const portal of [
            { label: "CrazyGames SDK blocked", query: "CRAZYGAMES_SDK=true", script: "**/Harness/crazygames-mock.js" },
            { label: "YouTube SDK blocked", query: "YOUTUBE_PLAYABLES=true&hideAfter=300", script: "**/Harness/ytgame-mock.js" },
        ]) {
            const label = `${name} ${portal.label}`;
            const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
            const page = await context.newPage();
            const errors = [];
            // The blocked request itself is the only expected console line.
            page.on("console", (message) => { if (message.type() === "error" && !/Failed to load resource|net::ERR|blocked/i.test(message.text())) errors.push(message.text()); });
            page.on("pageerror", (error) => errors.push(error.message));
            await page.route(portal.script, (route) => route.abort());
            await page.goto(`${base}?stall=200&${portal.query}`, { waitUntil: "load" });
            try {
                await page.waitForFunction(() => window.pageLoader.state() === "hidden" && window.unityGameInstance && window.unityGameInstance.Module.frames > 2, null, { timeout: 20000 });
            } catch (error) {
                fail(`${label}: the game did not start (${await page.evaluate(() => window.pageLoader.state())})`);
            }
            if (errors.length) fail(`${label}: ${errors.join("; ")}`);
            await context.close();
        }

        {
            const label = `${name} offline retry`;
            const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
            const page = await context.newPage();
            await page.goto(`${base}?fail=download`, { waitUntil: "load" });
            await page.waitForFunction(() => window.pageLoader.state() === "failed", null, { timeout: 20000 });
            const retry = await page.evaluate(() => { const button = document.getElementById("dreams-retry"); const rect = button.getBoundingClientRect(); return { shown: !button.hidden && rect.width > 0, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; });
            if (!retry.shown) fail(`${label}: retry icon hidden`);
            await page.evaluate(() => { window.__beforeReload = true; });
            await Promise.all([page.waitForEvent("load", { timeout: 10000 }), page.mouse.click(retry.x, retry.y)]).catch(() => fail(`${label}: a tap did not reload the page`));
            if (await page.evaluate(() => window.__beforeReload === true)) fail(`${label}: the page was not reloaded`);
            await context.close();
        }
    },

    // 1.1.0 parallax: images appear only with their variables, fade in only once decoded, cover the viewport at every
    // ratio without an edge showing, push in with progress (the foreground more), keep their order under the veil, and
    // are gone with 0 animations after the loader leaves. A missing file warns once and the page still loads.
    async parallax({ browser, name, base, fail }) {
        const fixtures = "Harness/fixtures/";
        const cases = [
            { label: "both", query: `PARALLAX_BACKGROUND=${fixtures}Background.webp&PARALLAX_FOREGROUND=${fixtures}Foreground.webp`, expect: ["background", "foreground"], sizes: [[1280, 720], [390, 844], [2560, 1080], [800, 800]] },
            { label: "foreground only", query: `PARALLAX_FOREGROUND=${fixtures}Foreground.webp`, expect: ["foreground"], sizes: [[1280, 720]] },
            { label: "portrait pair", query: `PARALLAX_BACKGROUND=${fixtures}PortraitBackground.webp&PARALLAX_FOREGROUND=${fixtures}PortraitForeground.webp`, expect: ["background", "foreground"], sizes: [[390, 844], [844, 390]] },
            { label: "missing file", query: `PARALLAX_BACKGROUND=${fixtures}Missing.webp&PARALLAX_FOREGROUND=${fixtures}Foreground.webp`, expect: ["foreground"], sizes: [[1280, 720]], missing: true },
            { label: "reduced motion", query: `PARALLAX_BACKGROUND=${fixtures}Background.webp&PARALLAX_FOREGROUND=${fixtures}Foreground.webp`, expect: ["background", "foreground"], sizes: [[1280, 720]], reduced: true },
        ];
        for (const item of cases) {
            const label = `${name} ${item.label}`;
            const context = await browser.newContext({ viewport: { width: item.sizes[0][0], height: item.sizes[0][1] }, reducedMotion: item.reduced ? "reduce" : "no-preference" });
            // Records, for every image, whether it was decoded when its fade-in began.
            await context.addInitScript(() => {
                window.__shown = [];
                new MutationObserver((records) => {
                    for (const record of records) {
                        const image = record.target;
                        if (image.classList && image.classList.contains("dreams-parallax-shown") && !image.__recorded) {
                            image.__recorded = true;
                            window.__shown.push({ name: image.className.replace(/.*dreams-parallax-(background|foreground).*/, "$1"), decoded: image.complete && image.naturalWidth > 0 });
                        }
                    }
                }).observe(document, { attributes: true, attributeFilter: ["class"], subtree: true });
            });
            const page = await context.newPage();
            const errors = [];
            const warnings = [];
            page.on("console", (message) => {
                if (message.type() === "error" && !(item.missing && /404|Not Found|Failed to load resource/i.test(message.text()))) errors.push(message.text());
                if (message.type() === "warning" && message.text().includes("Parallax image skipped")) warnings.push(message.text());
            });
            page.on("pageerror", (error) => errors.push(error.message));
            // The engine starts and the loader waits for the game, so progress stays still while the test sets it.
            await page.goto(`${base}?LOADER_WAITS_FOR_GAME=true&hideAfter=-1&stall=200&${item.query}`, { waitUntil: "load" });
            try {
                await page.waitForFunction((count) => window.__shown.length >= count && window.pageLoader.state() === "waiting", item.expect.length, { timeout: 15000 });
            } catch (error) {
                fail(`${label}: images not shown ${JSON.stringify(await page.evaluate(() => window.__shown))}`);
            }
            await page.waitForTimeout(800);
            const order = await page.evaluate(() => Array.from(document.getElementById("dreams-background").children).map((child) => child.className.replace("dreams-parallax ", "").replace(" dreams-parallax-shown", "")));
            const expectedOrder = item.expect.map((part) => "dreams-parallax-" + part).concat(["dreams-veil", "dreams-dots"]);
            if (order.join() !== expectedOrder.join()) fail(`${label}: layer order ${order.join(", ")}`);
            const shown = await page.evaluate(() => window.__shown);
            if (shown.some((entry) => !entry.decoded)) fail(`${label}: an image faded in before it was decoded ${JSON.stringify(shown)}`);
            if (item.missing && warnings.length !== 1) fail(`${label}: ${warnings.length} warnings for the missing file`);

            // Cover at every ratio: the layout box is the viewport, the picture is cropped, not squeezed, and the
            // transformed box still covers the viewport at the lowest and the highest progress.
            const scales = {};
            const emulated = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
            if (item.reduced && !emulated) console.log(`  parallax ${label}: reduced motion not emulated by this driver`);
            // The loader keeps applying its own progress while it waits; the test holds it and sets the value itself.
            await page.evaluate(() => {
                const background = window.dreamsTemplate.background;
                const setProgress = background.setProgress;
                background.setProgress = () => { };
                window.__setParallax = (value) => setProgress.call(background, value);
            });
            for (const [width, height] of item.sizes) {
                await page.setViewportSize({ width, height });
                for (const progress of [0, 1]) {
                    await page.evaluate((value) => window.__setParallax(value), progress);
                    await page.waitForTimeout(1400);
                    const state = await page.evaluate(() => Array.from(document.querySelectorAll(".dreams-parallax")).map((image) => {
                        const style = getComputedStyle(image);
                        const rect = image.getBoundingClientRect();
                        return {
                            name: image.className.replace(/.*dreams-parallax-(background|foreground).*/, "$1"),
                            box: [image.offsetWidth, image.offsetHeight],
                            fit: style.objectFit,
                            opacity: style.opacity,
                            covers: rect.left <= 0.5 && rect.top <= 0.5 && rect.right >= innerWidth - 0.5 && rect.bottom >= innerHeight - 0.5,
                            // The smallest overhang past a viewport edge, as a share of that dimension.
                            margin: Math.min(-rect.left / innerWidth, -rect.top / innerHeight, (rect.right - innerWidth) / innerWidth, (rect.bottom - innerHeight) / innerHeight),
                            scale: new DOMMatrix(style.transform).a,
                            viewport: [innerWidth, innerHeight],
                        };
                    }));
                    for (const image of state) {
                        if (image.box.join() !== image.viewport.join() || image.fit !== "cover" || image.opacity !== "1" || !image.covers) fail(`${label} ${width}x${height} at ${progress}: ${JSON.stringify(image)}`);
                        if (image.margin < 0.039) fail(`${label} ${width}x${height} at ${progress}: ${image.name} overhangs an edge by only ${(image.margin * 100).toFixed(1)}%`);
                        (scales[image.name] = scales[image.name] || []).push(image.scale);
                    }
                }
            }
            for (const [part, values] of Object.entries(scales)) {
                const grows = values.every((value, index) => index % 2 === 0 || value > values[index - 1] + 0.01);
                const still = values.every((value) => Math.abs(value - values[0]) < 0.001);
                if (item.reduced ? emulated && !still : !grows) fail(`${label}: ${part} scales ${values.map((value) => value.toFixed(3)).join(" ")}`);
            }
            if (!(item.reduced && emulated) && scales.background && scales.foreground && !(scales.foreground[1] - scales.foreground[0] > scales.background[1] - scales.background[0])) fail(`${label}: the foreground does not move more than the background`);

            // The loader leaves: images fade out with it and are gone, with nothing still animating.
            await page.evaluate(() => window.pageLoader.hide());
            await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 20000 }).catch(() => fail(`${label}: loader did not hide`));
            await page.waitForTimeout(200);
            const after = await page.evaluate(() => ({ images: document.querySelectorAll(".dreams-parallax").length, animations: document.getAnimations().length }));
            if (after.images || after.animations) fail(`${label}: after hide ${JSON.stringify(after)}`);
            if (errors.length) fail(`${label}: ${errors.join("; ")}`);
            await context.close();
        }

        // Without variables the page requests no image at all.
        {
            const label = `${name} off`;
            const { context, page, problems } = await open(browser, `${base}?stall=200`, { width: 1280, height: 720 });
            const requests = [];
            page.on("request", (request) => requests.push(request.url()));
            await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 20000 });
            await page.waitForTimeout(400);
            const images = requests.filter((url) => url.includes("fixtures") || /\.webp/.test(url));
            const left = await page.evaluate(() => document.querySelectorAll(".dreams-parallax").length);
            if (images.length || left) fail(`${label}: ${images.length} image requests, ${left} images`);
            if (problems.length) fail(`${label}: ${problems.join("; ")}`);
            await context.close();
        }
    },

    // 1.2.0: the GameDistribution preroll. The ad plays while the build downloads, and the engine starts after it; the
    // game starts in time whatever the ad does; a game SDK that comes later gets the events of its own ads; a page that
    // is not GameDistribution, or a build without the game ID, never loads the SDK.
    async preroll({ browser, name, base, fail }) {
        const viewport = { width: 960, height: 540 };
        const local = "GAMEDISTRIBUTION_GAME_ID=0123456789abcdef&mirraPlatform=GameDistribution&stall=100&size=1000000";
        const read = (page) => page.evaluate(() => ({
            preroll: window.dreamsPreroll ? window.dreamsPreroll.state() : "none",
            ads: window.gdsdkMock ? window.gdsdkMock.log.join(", ") : "none",
            started: window.fakeUnity ? window.fakeUnity.startedAt || 0 : 0,
            downloaded: window.fakeUnity ? window.fakeUnity.downloadedAt || 0 : 0,
            tag: !!document.getElementById("gamedistribution-jssdk"),
            loader: window.pageLoader.state(),
        }));
        const run = async (label, query, options, inspect) => {
            const { context, page, problems } = await open(browser, base + "?" + query, viewport, options);
            const warnings = [];
            page.on("console", (message) => { if (message.type() === "warning") warnings.push(message.text()); });
            try {
                await inspect(page, warnings);
            } catch (error) {
                fail(`${name} ${label}: ${error.message.split("\n")[0]} ${JSON.stringify(await read(page))}`);
            }
            const unexpected = problems.filter((problem) => !(options.blocked && /blocked\.js|Failed to load resource/.test(problem)));
            for (const problem of unexpected) fail(`${name} ${label}: ${problem}`);
            await context.close();
        };
        const hidden = (page) => page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 15000 });

        await run("ad during the download", local + "&gdDuration=3000", {}, async (page) => {
            await page.waitForFunction(() => window.dreamsPreroll.state() === "playing" && window.fakeUnity && window.fakeUnity.downloadedAt, null, { timeout: 10000 });
            await page.waitForTimeout(400);
            const during = await read(page);
            const covers = await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2).id);
            await shot(page, `preroll-${name}`);
            if (during.started || during.loader !== "loading" || covers !== "gdsdk__advertisement") fail(`${name}: during the ad ${JSON.stringify({ ...during, covers })}`);
            await hidden(page);
            const after = await read(page);
            const gameId = await page.evaluate(() => window.gdsdkMock.options.gameId);
            if (after.ads !== "show interstitial, open interstitial, close interstitial" || !(after.started > after.downloaded) || gameId !== "0123456789abcdef") fail(`${name}: after the ad ${JSON.stringify({ ...after, gameId })}`);
            console.log(`  preroll ${name}: downloaded at ${Math.round(after.downloaded)} ms, engine started after the ad at ${Math.round(after.started)} ms`);
        });

        // The game SDK sets its options after the preroll, finds GD loaded, hears SDK_READY, and its rewarded ad reaches it.
        await run("later game SDK", local + "&gdDuration=300", {}, async (page) => {
            await hidden(page);
            const result = await page.evaluate(async () => {
                const events = [];
                window.GD_OPTIONS = { gameId: "game", onEvent: (event) => events.push(event.name) };
                await new Promise((resolve) => setTimeout(resolve, 100));
                const second = await window.gdsdk.showAd("interstitial").then(() => "shown", (error) => String(error));
                await window.gdsdk.showAd("rewarded");
                return { events: events.join(), second, options: window.GD_OPTIONS.gameId, tag: !!document.getElementById("gamedistribution-jssdk") };
            });
            if (result.events !== "SDK_READY,SDK_GAME_START,AD_SDK_MANAGER_READY,SDK_GAME_PAUSE,STARTED,SDK_REWARDED_WATCH_COMPLETE,SDK_GAME_START" || result.options !== "game" || !result.tag || !/too soon/.test(result.second)) fail(`${name} later game SDK: ${JSON.stringify(result)}`);
        });

        // A GameDistribution snippet in the page: one copy of the SDK serves the page, the template and a later game SDK,
        // whoever loads it first. The preroll plays through it, and the snippet hears every event.
        for (const kind of ["before", "after", "unnamed"]) {
            await run(`snippet ${kind}`, local + "&gdDuration=300&gdSnippet=" + kind, { gameDistributionMock: true }, async (page, warnings) => {
                await hidden(page);
                const state = await read(page);
                const result = await page.evaluate(async () => {
                    const snippet = window.snippetEvents.join();
                    const events = [];
                    window.GD_OPTIONS = { gameId: "game", onEvent: (event) => events.push(event.name) };
                    await new Promise((resolve) => setTimeout(resolve, 100));
                    await window.gdsdk.showAd("rewarded");
                    return { loads: window.gdsdkLoads, snippet, gameId: window.gdsdkMock.options.gameId, game: events.join() };
                });
                if (result.loads !== 1 || state.preroll !== "over" || state.ads !== "show interstitial, open interstitial, close interstitial" || state.started < state.downloaded || result.gameId !== "snippet" || result.snippet !== "SDK_READY,AD_SDK_MANAGER_READY,SDK_GAME_PAUSE,STARTED,SDK_GAME_START" || result.game !== "SDK_READY,AD_SDK_MANAGER_READY,SDK_GAME_PAUSE,STARTED,SDK_REWARDED_WATCH_COMPLETE,SDK_GAME_START" || warnings.length) fail(`${name} snippet ${kind}: ${JSON.stringify({ ...state, ...result })} ${warnings.join("; ")}`);
            });
        }

        // An SDK that already runs, or options that no script can intercept, report only to their owner, so the template
        // leaves the ads to it and loads nothing.
        for (const kind of ["loaded", "declared"]) {
            await run(`snippet ${kind}`, local + "&gdDuration=300&gdSnippet=" + kind, {}, async (page) => {
                await hidden(page);
                const state = await read(page);
                const loads = await page.evaluate(() => window.gdsdkLoads);
                if (loads !== 1 || state.preroll !== "none" || state.ads !== "" || state.started - state.downloaded > 1000) fail(`${name} snippet ${kind}: ${JSON.stringify({ ...state, loads })}`);
            });
        }

        // Options that build on the previous ones, or fill in their callback later, neither loop nor lose an event.
        await run("chained options", local + "&gdDuration=300", {}, async (page) => {
            await hidden(page);
            const result = await page.evaluate(async () => {
                const events = [];
                const previous = window.GD_OPTIONS;
                const before = previous.onEvent;
                window.GD_OPTIONS = { onEvent: (event) => { before(event); events.push("wrapped " + event.name); } };
                await new Promise((resolve) => setTimeout(resolve, 50));
                window.GD_OPTIONS = {};
                window.GD_OPTIONS.onEvent = (event) => events.push("late " + event.name);
                await new Promise((resolve) => setTimeout(resolve, 50));
                window.GD_OPTIONS = window.GD_OPTIONS;
                await new Promise((resolve) => setTimeout(resolve, 50));
                return events.join();
            });
            if (result !== "wrapped SDK_READY,late SDK_READY,late SDK_READY") fail(`${name} chained options: ${result}`);
        });

        // Every way an ad can fail: the game starts, at once where the failure is known and at the limit otherwise.
        const failures = [
            { label: "refused", query: "&gdAd=refuse", within: 1000, warning: /too soon/, ads: "show interstitial" },
            { label: "SDK error", query: "&gdError=1", within: 1000, warning: /SDK failed/, ads: "" },
            { label: "SDK blocked", query: "&gdBlocked=1", within: 1000, warning: /did not load/, ads: "none", blocked: true },
            { label: "never ready", query: "&gdReady=-1&prerollStart=700", atLeast: 600, within: 2000, warning: /no ad within/, ads: "" },
            { label: "never opens", query: "&gdAd=hang&prerollStart=700", atLeast: 600, within: 2000, warning: /no ad within/, ads: "show interstitial, cancel" },
            { label: "never ends", query: "&gdAd=stuck&prerollPlay=1500", within: 2500, warning: /did not report its end/, ads: "show interstitial, open interstitial" },
        ];
        for (const item of failures) {
            await run(item.label, local + item.query, { blocked: item.blocked, allow404: item.blocked }, async (page, warnings) => {
                await hidden(page);
                const state = await read(page);
                const waited = state.started - state.downloaded;
                if (state.preroll !== "over" || state.ads !== item.ads || waited > item.within || waited < (item.atLeast || 0) || state.tag === !!item.blocked) fail(`${name} ${item.label}: waited ${Math.round(waited)} ms ${JSON.stringify(state)}`);
                // The blocked script fails before the console listener is attached.
                if (!item.blocked && !warnings.some((warning) => item.warning.test(warning))) fail(`${name} ${item.label}: no warning, got ${warnings.join("; ")}`);
            });
        }

        // The live SDK plays ads that send no SDK_GAME_PAUSE: such an ad, longer than the start limit, plays to its end. The
        // limit starts over at SDK_READY, so a slow SDK does not take time from the ad request.
        await run("ad without a pause event", local + "&gdNoPause=1&gdDuration=1800&gdReady=900&gdLoad=500&prerollStart=1000", {}, async (page, warnings) => {
            await hidden(page);
            const state = await read(page);
            if (state.ads !== "show interstitial, open interstitial, close interstitial" || warnings.length) fail(`${name} ad without a pause event: ${JSON.stringify(state)} ${warnings.join("; ")}`);
        });

        // An SDK slower than the start limit still gets its ad while the download runs: the limit counts from the moment
        // the game is ready.
        await run("slow download", local + "&speed=500000&gdReady=1500&prerollStart=700&gdDuration=300", {}, async (page) => {
            await page.waitForFunction(() => window.pageLoader.state() === "hidden", null, { timeout: 30000 });
            const state = await read(page);
            if (!/close interstitial/.test(state.ads) || state.started - state.downloaded > 500) fail(`${name} slow download: ${JSON.stringify(state)}`);
        });

        // Nothing loads without the game ID, outside GameDistribution, or in YouTube mode.
        for (const [label, query] of [
            ["no game ID", "mirraPlatform=GameDistribution&stall=100"],
            ["blank game ID", "GAMEDISTRIBUTION_GAME_ID=%20&mirraPlatform=GameDistribution&stall=100"],
            ["other page", "GAMEDISTRIBUTION_GAME_ID=0123456789abcdef&stall=100"],
            ["YouTube", local + "&YOUTUBE_PLAYABLES=true&hideAfter=200"],
        ]) {
            await run(label, query, {}, async (page) => {
                await hidden(page);
                const state = await read(page);
                if (state.preroll !== "none" || state.ads !== "none" || state.tag) fail(`${name} ${label}: ${JSON.stringify(state)}`);
            });
        }

        // YouTube mode wins over every other portal field: its SDK is the first script, and the page is the same, byte for
        // byte, as without those fields.
        for (const value of ["true", "1", "TRUE"]) {
            const plain = await (await fetch(base + "?YOUTUBE_PLAYABLES=" + value)).text();
            const filled = await (await fetch(base + "?YOUTUBE_PLAYABLES=" + value + "&GAMEDISTRIBUTION_GAME_ID=0123456789abcdef&CRAZYGAMES_SDK=true")).text();
            const first = (/<script[^>]*>/i.exec(filled) || [""])[0];
            if (!first.includes("ytgame-mock.js")) fail(`${name} YouTube ${value}: the first script is ${first}`);
            if (filled !== plain) fail(`${name} YouTube ${value}: the GameDistribution or CrazyGames field changes the page`);
        }

        // The portal host itself: the same build served as html5.gamedistribution.com needs no switch.
        {
            const context = await browser.newContext({ viewport });
            const page = await context.newPage();
            const origin = "https://html5.gamedistribution.com/";
            await page.route(origin + "**", async (route) => route.fulfill({ response: await route.fetch({ url: base + route.request().url().slice(origin.length) }) }));
            await page.goto(origin + "?GAMEDISTRIBUTION_GAME_ID=0123456789abcdef&stall=100&gdDuration=300");
            await hidden(page).catch(() => fail(`${name} portal host: the loader stayed`));
            const state = await read(page);
            if (!/close interstitial/.test(state.ads)) fail(`${name} portal host: ${JSON.stringify(state)}`);
            await page.unrouteAll({ behavior: "ignoreErrors" });
            await context.close();
        }
    },
};

const { server, url: base } = await startServer();
const failures = [];
try {
    for (const { name, browser } of await launchBrowsers()) {
        try {
            for (const check of selected) {
                if (!checks[check]) throw new Error(`Unknown check: ${check}`);
                const before = failures.length;
                await checks[check]({ browser, name, base, fail: (message) => failures.push(`${check}: ${message}`) });
                console.log(`${check} ${name}: ${failures.length === before ? "pass" : "fail"}`);
            }
        } finally {
            await browser.close();
        }
    }
} finally {
    server.close();
}
for (const failure of failures) console.log(`  ${failure}`);
process.exit(failures.length ? 1 : 0);
