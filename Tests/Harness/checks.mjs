// Harness checks of the loading experience, in Chromium, WebKit and Firefox.
// Usage: node Tests/Harness/checks.mjs <check ...> [--shots <folder>]
// Checks: shell (B1).
import path from "node:path";
import fs from "node:fs";
import { startServer } from "./serve.mjs";
import { launchBrowsers } from "../Tools/browsers.mjs";

const argv = process.argv.slice(2);
const shotsIndex = argv.indexOf("--shots");
const shots = shotsIndex >= 0 ? argv[shotsIndex + 1] : null;
const selected = argv.filter((value, index) => !value.startsWith("--") && index !== shotsIndex + 1);
if (shots) fs.mkdirSync(shots, { recursive: true });

// Opens a scenario and records console errors, page errors and failed requests until the caller is done.
async function open(browser, url, viewport, options = {}) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: options.scale || 1, reducedMotion: options.reducedMotion || "no-preference", isMobile: options.isMobile, hasTouch: options.isMobile, userAgent: options.userAgent });
    const page = await context.newPage();
    const problems = [];
    page.on("console", (message) => { if (message.type() === "error") problems.push(`console: ${message.text()}`); });
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    page.on("requestfailed", (request) => problems.push(`requestfailed: ${request.url()}`));
    page.on("response", (response) => { if (response.status() >= 400 && !options.allow404) problems.push(`http ${response.status()}: ${response.url()}`); });
    await page.goto(url, { waitUntil: "load" });
    return { context, page, problems };
}

async function shot(page, name) {
    if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
}

const checks = {
    // B1: no visible text, no page scroll, no console error, at desktop and phone sizes.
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
            if (state.scrollWidth !== state.width || state.scrollHeight !== state.height) fail(`${label}: page scrolls ${state.scrollWidth}x${state.scrollHeight}`);
            for (const problem of problems) fail(`${label}: ${problem}`);
            await shot(page, `shell-${name}-${viewport.width}x${viewport.height}`);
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
