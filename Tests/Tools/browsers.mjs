// Launches the three engines the checks run in: Chromium through the installed Chrome, the WebKit build of
// playwright-core, and the installed Firefox through WebDriver BiDi ("moz-firefox"; the Firefox build of
// playwright-core fails to start on Windows 11 with a side-by-side error for mozglue). Set BROWSERS=chromium,webkit to
// run a subset.
import { chromium, webkit, firefox } from "playwright-core";

// Chrome 159 divides the size of a cross-site frame by an emulated pixel ratio, even for an empty page; a real
// high-resolution screen is not affected. Frames in the process of their page keep their size.
const sameProcessFrames = ["--disable-features=IsolateOrigins,site-per-process", "--disable-site-isolation-trials"];

const engines = {
    chromium: () => chromium.launch({ channel: "chrome", args: sameProcessFrames }),
    webkit: () => webkit.launch(),
    firefox: () => firefox.launch({ channel: "moz-firefox" }),
};

export async function launchBrowsers(names = (process.env.BROWSERS || "chromium,webkit,firefox").split(",")) {
    const launched = [];
    for (const name of names) {
        const launch = engines[name.trim()];
        if (!launch) throw new Error(`Unknown browser: ${name}`);
        launched.push({ name: name.trim(), browser: await launch() });
    }
    return launched;
}
