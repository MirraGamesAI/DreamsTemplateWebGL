// Serves UnityTemplate the way a Unity build would see it, without Unity.
//
// index.html is preprocessed like Unity does ({{{ expression }}} and #if / #else / #endif lines, evaluated as
// JavaScript over the template variables). TemplateData is served unchanged. Build/ holds a scripted fake loader and
// generated build files, plain or zipped, streamed at a set speed.
//
// Usage: node Tests/Harness/serve.mjs [--port 8123] [--selftest]
// Page query: UPPER_CASE keys set template variables (SHOW_LOGO=false, YOUTUBE_PLAYABLES=true, DESKTOP_ASPECT_RATIO=16/9).
// Lower-case keys drive the fake engine, read by fake-loader.js: stall, fail (download | engine), hideAfter, safety,
// speed (bytes per second), size (data bytes).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const templateRoot = path.resolve(here, "../../UnityTemplate");

// Built-in variables as a Unity 6.6 build with WebAssembly and no threads would set them.
const builtInVariables = {
    PRODUCT_NAME: "Harness Game",
    COMPANY_NAME: "Dreams",
    PRODUCT_VERSION: "1.0.0",
    UNITY_VERSION: "6000.6.7f1",
    WIDTH: 960,
    HEIGHT: 600,
    BACKGROUND_COLOR: "#14141D",
    SPLASH_SCREEN_STYLE: "Dark",
    LOADER_FILENAME: "fake.loader.js",
    FRAMEWORK_FILENAME: "fake.framework.js",
    DATA_FILENAME: "fake.data",
    CODE_FILENAME: "fake.wasm",
    WORKER_FILENAME: "",
    SYMBOLS_FILENAME: "",
    USE_WASM: true,
    USE_THREADS: false,
    DEVELOPMENT_PLAYER: false,
    PROGRESSIVE_ASSET_LOADING: false,
    PRIMARY_DATA_FILES: [],
    SECONDARY_DATA_FILES: [],
};
const booleanVariables = new Set(["USE_WASM", "USE_THREADS", "DEVELOPMENT_PLAYER", "PROGRESSIVE_ASSET_LOADING"]);

// Unity treats every unknown upper-case name in a template expression as a custom variable with an empty value.
export function evaluate(expression, variables) {
    const scope = new Proxy(variables, {
        has: (target, key) => typeof key === "string" && (key in target || (/^[A-Z][A-Z0-9_]*$/.test(key) && !(key in globalThis))),
        get: (target, key) => (key === Symbol.unscopables ? undefined : key in target ? target[key] : ""),
    });
    // The Function constructor builds a sloppy-mode function, where "with" is allowed.
    return new Function("scope", `with (scope) { return (${expression}); }`)(scope);
}

export function preprocess(text, variables) {
    const output = [];
    const stack = [];
    const isActive = () => stack.every((frame) => frame.active);
    for (const line of text.split("\n")) {
        const directive = line.match(/^\s*#(if|else|endif)\b(.*)$/);
        if (directive) {
            const [, kind, rest] = directive;
            if (kind === "if") {
                const parent = isActive();
                const taken = parent && Boolean(evaluate(rest.trim(), variables));
                stack.push({ parent, taken, active: taken });
            } else if (kind === "else") {
                const frame = stack[stack.length - 1];
                if (!frame) throw new Error("#else without #if");
                frame.active = frame.parent && !frame.taken;
            } else {
                if (!stack.pop()) throw new Error("#endif without #if");
            }
            continue;
        }
        if (!isActive()) continue;
        output.push(line.replace(/\{\{\{([\s\S]*?)\}\}\}/g, (match, expression) => String(evaluate(expression, variables))));
    }
    if (stack.length) throw new Error("#if without #endif");
    return output.join("\n");
}

function variablesFrom(query) {
    const variables = { ...builtInVariables };
    for (const [key, value] of query) {
        if (!/^[A-Z][A-Z0-9_]*$/.test(key)) continue;
        variables[key] = booleanVariables.has(key) ? value === "true" : value;
    }
    if (variables.PROGRESSIVE_ASSET_LOADING) {
        variables.PRIMARY_DATA_FILES = ["Build/fake.data"];
        variables.SECONDARY_DATA_FILES = ["Build/fake.secondary.data"];
    }
    return variables;
}

// Generated build files: compressible bytes of a fixed size, so the zipped variants are realistic.
function fileBytes(name, query) {
    const sizes = { "fake.data": Number(query.get("size")) || 3 * 1024 * 1024, "fake.secondary.data": 1024 * 1024, "fake.wasm": 1536 * 1024, "fake.framework.js": 160 * 1024 };
    const size = sizes[name];
    if (!size) return null;
    const bytes = Buffer.alloc(size);
    let seed = name.length * 7919;
    for (let index = 0; index < size; index++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        bytes[index] = index % 64 < 48 ? 65 + (index % 26) : seed & 0xff;
    }
    return bytes;
}

// A single-entry zip with a deflated entry, as YouTubePlayablesBuildProcessor writes it.
function zipOf(name, bytes) {
    const compressed = zlib.deflateRawSync(bytes, { level: 6 });
    const nameBytes = Buffer.from(name, "utf8");
    const crc = zlib.crc32(bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(0, 10);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(bytes.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(0, 42);
    const centralOffset = local.length + nameBytes.length + compressed.length;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(central.length + nameBytes.length, 12);
    end.writeUInt32LE(centralOffset, 16);
    return Buffer.concat([local, nameBytes, compressed, central, nameBytes, end]);
}

// Streams a body in 64 KB chunks at the requested speed, so the page sees real download progress.
function stream(response, bytes, type, speed) {
    response.writeHead(200, { "Content-Type": type, "Content-Length": bytes.length, "Cache-Control": "no-store" });
    const chunk = 64 * 1024;
    const delay = Math.max(0, (chunk / speed) * 1000);
    let offset = 0;
    const next = () => {
        if (response.destroyed) return;
        if (offset >= bytes.length) return response.end();
        response.write(bytes.subarray(offset, offset + chunk));
        offset += chunk;
        setTimeout(next, delay);
    };
    next();
}

const contentTypes = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };

function serveStatic(response, root, relative) {
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404, { "Content-Type": "text/plain" });
        return response.end("not found");
    }
    response.writeHead(200, { "Content-Type": contentTypes[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(response);
}

function servePage(response, query) {
    let html = preprocess(fs.readFileSync(path.join(templateRoot, "index.html"), "utf8"), variablesFrom(query));
    // The real YouTube SDK needs the YouTube frame; the harness answers with a local mock instead.
    html = html.replace("https://www.youtube.com/game_api/v1", "Harness/ytgame-mock.js");
    html = html.replace("https://sdk.crazygames.com/crazygames-sdk-v3.js", "Harness/crazygames-mock.js");
    const overrides = {};
    if (query.has("safety")) overrides.safetyTimeoutMs = Number(query.get("safety"));
    if (Object.keys(overrides).length) html = html.replace("</head>", `<script>window.dreamsTemplateOverrides = ${JSON.stringify(overrides)};</script>\n</head>`);
    response.writeHead(200, { "Content-Type": contentTypes[".html"], "Cache-Control": "no-store" });
    response.end(html);
}

function handle(request, response) {
    const url = new URL(request.url, "http://localhost");
    const query = url.searchParams;
    const pathname = decodeURIComponent(url.pathname);
    // Build files are requested without the page query; the page passes its options through the Referer.
    const pageQuery = request.headers.referer ? new URL(request.headers.referer).searchParams : query;
    const speed = Number(pageQuery.get("speed")) || 4 * 1024 * 1024;

    if (pathname === "/" || pathname === "/index.html") return servePage(response, query);
    if (pathname === "/Build/fake.loader.js") return serveStatic(response, here, "fake-loader.js");
    if (pathname.startsWith("/Harness/")) return serveStatic(response, here, pathname.slice("/Harness/".length));
    if (pathname.startsWith("/Build/")) {
        const name = pathname.slice("/Build/".length);
        const isZip = name.endsWith(".zip");
        const bytes = fileBytes(isZip ? name.slice(0, -4) : name, pageQuery);
        if (!bytes) {
            response.writeHead(404, { "Content-Type": "text/plain" });
            return response.end("not found");
        }
        if (isZip) return stream(response, zipOf(name.slice(0, -4), bytes), "application/zip", speed);
        return stream(response, bytes, name.endsWith(".js") ? contentTypes[".js"] : name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream", speed);
    }
    return serveStatic(response, templateRoot, pathname.slice(1));
}

function selftest() {
    const fixture = [
        "A",
        "    #if FLAG",
        "B {{{ NAME }}}",
        "  #if OTHER == \"x\"",
        "C",
        "  #else",
        "D",
        "  #endif",
        "#else",
        "E",
        "#endif",
        "#if MISSING_FLAG",
        "G",
        "#endif",
        "F {{{ JSON.stringify(LIST) }}} {{{ MISSING }}}|",
    ].join("\n");
    const expected = ["A", "B n", "D", "F [1,\"a\"] |"].join("\n");
    const actual = preprocess(fixture, { FLAG: true, NAME: "n", OTHER: "y", LIST: [1, "a"] });
    if (actual !== expected) {
        console.log(`selftest: fail\n--- expected\n${expected}\n--- actual\n${actual}`);
        process.exit(1);
    }
    console.log("selftest: pass");
}

const argv = process.argv.slice(2);
if (argv.includes("--selftest")) {
    selftest();
} else if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    const portIndex = argv.indexOf("--port");
    const port = portIndex >= 0 ? Number(argv[portIndex + 1]) : 8123;
    http.createServer(handle).listen(port, () => console.log(`harness: http://localhost:${port}/`));
}

export function startServer(port = 0) {
    return new Promise((resolve) => {
        const server = http.createServer(handle).listen(port, () => resolve({ server, url: `http://localhost:${server.address().port}/` }));
    });
}
