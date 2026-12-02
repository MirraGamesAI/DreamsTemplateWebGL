// Records the README preview of the loading screen from a real Unity build: the comet intro, the bar through a slowed
// download, a stall with the creep and the liveness beat, and the finish into the game. Writes
// Documentation/Media/<name>.mp4 (H.264, 1280x720, 30 fps) and Documentation/Media/<name>.gif (640 px, 15 fps).
// Usage: node Tests/Tools/record-preview.mjs [--build Tests/Builds/6000.6.7f1/universal] [--name preview]
//        [--duration 6] [--ffmpeg <path to ffmpeg>]
// --duration is the download time in seconds: each file streams at the speed that takes the largest one that long, so a
// big game and the small test build make previews of the same length. The build needs Decompression Fallback or no
// compression: this server sends no Content-Encoding.
// Chrome's screencast gives lossless-quality frames with timestamps; ffmpeg turns them into evenly timed video.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launchBrowsers } from "./browsers.mjs";

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const argv = process.argv.slice(2);
const option = (name, fallback) => (argv.indexOf(name) >= 0 ? argv[argv.indexOf(name) + 1] : fallback);
const folder = path.resolve(repository, option("--build", "Tests/Builds/6000.6.7f1/universal"));
const ffmpeg = option("--ffmpeg", process.env.FFMPEG || "ffmpeg");
const name = option("--name", "preview");
const duration = Number(option("--duration", "6"));
const media = path.join(repository, "Documentation", "Media");
const frames = fs.mkdtempSync(path.join(os.tmpdir(), "dreams-preview-"));

// Timing of the story: the build downloads at this speed, the last part of the engine file waits for the stall.
const buildFolder = path.join(folder, "Build");
const largest = Math.max(...fs.readdirSync(buildFolder).filter((file) => !file.endsWith(".loader.js")).map((file) => fs.statSync(path.join(buildFolder, file)).size));
const bytesPerSecond = largest / duration;
const stallMs = 4200;
const heldTail = 96 * 1024;
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".wasm": "application/wasm" };

const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const file = path.resolve(folder, "." + pathname.replace(/\/$/, "/index.html"));
    if (!file.startsWith(folder) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404);
        return response.end();
    }
    const bytes = fs.readFileSync(file);
    response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Content-Length": bytes.length, "Cache-Control": "no-store" });
    if (!pathname.startsWith("/Build/") || pathname.endsWith(".loader.js")) return response.end(bytes);
    // Streams in 32 KB chunks at the set speed; the engine file keeps its tail back for the stall.
    const isEngine = /\.wasm/.test(pathname);
    const chunk = 32 * 1024;
    let offset = 0;
    const next = () => {
        if (response.destroyed) return;
        if (offset >= bytes.length) return response.end();
        const end = Math.min(bytes.length, offset + chunk);
        response.write(bytes.subarray(offset, end));
        offset = end;
        const holdNow = isEngine && offset >= bytes.length - heldTail && offset - chunk < bytes.length - heldTail;
        setTimeout(next, holdNow ? stallMs : (chunk / bytesPerSecond) * 1000);
    };
    next();
});
await new Promise((resolve) => server.listen(0, resolve));
const url = `http://localhost:${server.address().port}/`;

const [{ browser }] = await launchBrowsers(["chromium"]);
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const session = await page.context().newCDPSession(page);
const shots = [];
session.on("Page.screencastFrame", (frame) => {
    const name = `frame-${String(shots.length).padStart(5, "0")}.jpg`;
    fs.writeFileSync(path.join(frames, name), Buffer.from(frame.data, "base64"));
    shots.push({ name, time: frame.metadata.timestamp });
    session.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => { });
});
// A dark first frame, the way a player sees the page before the template paints.
await page.setContent("<body style='margin:0;background:#14141D'></body>");
await session.send("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 });
await page.waitForTimeout(300);
await page.goto(url);
await page.waitForFunction(() => window.pageLoader && window.pageLoader.state() === "hidden", null, { timeout: 120000 });
await page.waitForTimeout(1800);
await session.send("Page.stopScreencast");
await browser.close();
server.close();

// Each frame lasts until the next one; the last one shows for one 30 fps frame.
const list = shots.map((shot, index) => {
    const duration = index + 1 < shots.length ? Math.max(0.001, shots[index + 1].time - shot.time) : 1 / 30;
    return `file '${shot.name}'\nduration ${duration.toFixed(4)}`;
}).join("\n") + `\nfile '${shots[shots.length - 1].name}'\n`;
fs.writeFileSync(path.join(frames, "frames.txt"), list);
fs.mkdirSync(media, { recursive: true });

function run(args) {
    const result = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args], { cwd: frames, stdio: "inherit" });
    if (result.status !== 0) throw new Error(`ffmpeg failed: ${args.join(" ")}`);
}
const input = ["-f", "concat", "-safe", "0", "-i", "frames.txt"];
run([...input, "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-movflags", "+faststart", path.join(media, name + ".mp4")]);
// The GIF must stay within 3 MB for the README: a busy game scene steps down in frame rate, width and colors until it fits.
const gifSteps = [[15, 640, 192, "sierra2_4a"], [12, 560, 128, "bayer:bayer_scale=3"], [10, 480, 96, "bayer:bayer_scale=3"]];
for (const [fps, width, colors, dither] of gifSteps) {
    run([...input, "-vf", `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff:max_colors=${colors}[p];[b][p]paletteuse=dither=${dither}:diff_mode=rectangle`, "-loop", "0", path.join(media, name + ".gif")]);
    if (fs.statSync(path.join(media, name + ".gif")).size <= 3 * 1024 * 1024) break;
}

const seconds = (shots[shots.length - 1].time - shots[0].time).toFixed(1);
for (const file of [name + ".mp4", name + ".gif"]) console.log(`${file}: ${(fs.statSync(path.join(media, file)).size / 1024 / 1024).toFixed(2)} MB`);
console.log(`${shots.length} frames over ${seconds} s`);
fs.rmSync(frames, { recursive: true, force: true });
