// Serves UnityTemplate the way a Unity build would see it, without Unity.
//
// index.html is preprocessed like Unity does ({{{ expression }}} and #if / #else / #endif lines, evaluated as
// JavaScript over the template variables). TemplateData is served unchanged. Build/ holds a scripted fake loader and
// generated build files, plain or zipped, streamed at a set speed.
//
// Usage: node Tests/Harness/serve.mjs [--port 8123] [--selftest]
// Page query: UPPER_CASE keys set template variables (SHOW_LOGO=false, YOUTUBE_PLAYABLES=true, DESKTOP_ASPECT_RATIO=16/9).
// Like Unity, a custom variable exists only when it is set; an unset one is undefined, not empty. unity=2022 switches
// the built-in variables from the Unity 6.6 set to the 2022.3 set.
// Lower-case keys drive the fake engine, read by fake-loader.js: stall, fail (download | engine), hideAfter, safety,
// prerollStart and prerollPlay (the preroll limits in ms), the gd... keys of gdsdk-mock.js, gdSnippet (GameDistribution's
// own snippet in the page: before or after the template's script, unnamed: before it and without the script id, loaded:
// before it and already run, declared: before it with var GD_OPTIONS, which no script can intercept),
// revalidate (build files answer 304 to the engine's cache check), speed (bytes per second), size (data bytes), nozip (every Build/*.zip answers 404), nonce (every page script tag gets
// this nonce and the page a policy that runs only scripts carrying it, as YouTube serves the page).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipSingle } from "../Tools/zip.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const templateRoot = path.resolve(here, "../../UnityTemplate");

// Built-in variables as Unity passes them for a WebAssembly build without threads: 6.6 by default, 2022.3 on request.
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
    DEVELOPMENT_PLAYER: false,
    PROGRESSIVE_ASSET_LOADING: false,
    PRIMARY_DATA_FILES: [],
    SECONDARY_DATA_FILES: [],
};
// 2022.3 to 6.4 know USE_THREADS and nothing of progressive asset loading.
const builtInVariables2022 = { ...builtInVariables, UNITY_VERSION: "2022.3.62f3", USE_THREADS: false };
delete builtInVariables2022.PROGRESSIVE_ASSET_LOADING;
delete builtInVariables2022.PRIMARY_DATA_FILES;
delete builtInVariables2022.SECONDARY_DATA_FILES;
const booleanVariables = new Set(["USE_WASM", "USE_THREADS", "DEVELOPMENT_PLAYER", "PROGRESSIVE_ASSET_LOADING"]);

// Unity defines only the variables it passes; any other name is a ReferenceError, which stops a Unity build.
export function evaluate(expression, variables) {
    const scope = new Proxy(variables, {
        has: (target, key) => typeof key === "string" && key in target,
        get: (target, key) => (key === Symbol.unscopables ? undefined : target[key]),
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
    const variables = { ...(query.get("unity") === "2022" ? builtInVariables2022 : builtInVariables) };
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

const contentTypes = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".json": "application/json" };

function serveStatic(response, root, relative) {
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404, { "Content-Type": "text/plain" });
        return response.end("not found");
    }
    response.writeHead(200, { "Content-Type": contentTypes[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(response);
}

// A GameDistribution snippet that someone adds to index.html, with its own options; window.snippetEvents lists its events.
function gameDistributionSnippet(kind) {
    const options = `window.snippetEvents = []; ${kind === "declared" ? "var GD_OPTIONS" : `window["GD_OPTIONS"]`} = { gameId: "snippet", onEvent: function (event) { window.snippetEvents.push(event.name); } };`;
    if (kind === "loaded") return `<script>${options}</script>\n<script src="Harness/gdsdk-mock.js"></script>`;
    // The unnamed tag keeps the real address, which the check answers with the mock.
    const tag = kind === "unnamed" ? `js.src = "https://html5.api.gamedistribution.com/main.min.js";` : `if (d.getElementById(id)) return; js.id = id; js.src = "Harness/gdsdk-mock.js";`;
    return `<script>${options} (function (d, s, id) { var js = d.createElement(s), first = d.getElementsByTagName(s)[0]; ${tag} first.parentNode.insertBefore(js, first); }(document, "script", "gamedistribution-jssdk"));</script>`;
}

function servePage(response, query) {
    let html = preprocess(fs.readFileSync(path.join(templateRoot, "index.html"), "utf8"), variablesFrom(query));
    // The real YouTube SDK needs the YouTube frame; the harness answers with a local mock instead.
    html = html.replace("https://www.youtube.com/game_api/v1", "Harness/ytgame-mock.js");
    html = html.replace("https://sdk.crazygames.com/crazygames-sdk-v3.js", "Harness/crazygames-mock.js");
    const snippet = query.get("gdSnippet");
    if (snippet) html = html.replace(/<script src="TemplateData\/gamedistribution\.js"[^>]*><\/script>/, (tag) => snippet === "after" ? tag + gameDistributionSnippet(snippet) : gameDistributionSnippet(snippet) + tag);
    const overrides = {};
    if (query.has("safety")) overrides.safetyTimeoutMs = Number(query.get("safety"));
    if (query.has("prerollStart")) overrides.prerollStartLimitMs = Number(query.get("prerollStart"));
    if (query.has("prerollPlay")) overrides.prerollPlayLimitMs = Number(query.get("prerollPlay"));
    if (Object.keys(overrides).length) html = html.replace("<head>", `<head>\n<script>window.dreamsTemplateOverrides = ${JSON.stringify(overrides)};</script>`);
    const headers = { "Content-Type": contentTypes[".html"], "Cache-Control": "no-store" };
    // YouTube serves the page with a nonce on every script tag and a policy that runs only scripts carrying it.
    const nonce = query.get("nonce");
    if (nonce) {
        html = html.replace(/<script(?=[\s>])/g, `<script nonce="${nonce}"`);
        headers["Content-Security-Policy"] = `script-src 'nonce-${nonce}' 'wasm-unsafe-eval'`;
    }
    response.writeHead(200, headers);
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
    if (pathname === "/TemplateData/gamedistribution.js") {
        // The real GameDistribution SDK requests ads from its servers; the harness answers with a local mock instead.
        const script = fs.readFileSync(path.join(templateRoot, "TemplateData/gamedistribution.js"), "utf8");
        response.writeHead(200, { "Content-Type": contentTypes[".js"], "Cache-Control": "no-store" });
        return response.end(script.replace("https://html5.api.gamedistribution.com/main.min.js", pageQuery.has("gdBlocked") ? "Harness/blocked.js" : "Harness/gdsdk-mock.js"));
    }
    if (pathname.startsWith("/Build/")) {
        const name = pathname.slice("/Build/".length);
        const isZip = name.endsWith(".zip");
        const bytes = isZip && pageQuery.has("nozip") ? null : fileBytes(isZip ? name.slice(0, -4) : name, pageQuery);
        if (!bytes) {
            response.writeHead(404, { "Content-Type": "text/plain" });
            return response.end("not found");
        }
        // A cache check from the fake engine's revalidate option: the file is unchanged.
        if (request.headers["if-none-match"] === "\"fake\"") {
            response.writeHead(304, { ETag: "\"fake\"", "Cache-Control": "no-cache" });
            return response.end();
        }
        if (isZip) return stream(response, zipSingle(name.slice(0, -4), bytes), "application/zip", speed);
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
    const actual = preprocess(fixture, { FLAG: true, NAME: "n", OTHER: "y", LIST: [1, "a"], MISSING_FLAG: "", MISSING: "" });
    if (actual !== expected) {
        console.log(`selftest: fail\n--- expected\n${expected}\n--- actual\n${actual}`);
        process.exit(1);
    }
    // Like Unity, an undefined name must stop the build.
    let threw = false;
    try {
        preprocess("#if NOT_DEFINED\n#endif", {});
    } catch (error) {
        threw = error instanceof ReferenceError;
    }
    if (!threw) {
        console.log("selftest: fail\nan undefined name did not throw");
        process.exit(1);
    }
    // The template must build with no custom variable registered, on both built-in sets.
    const page = fs.readFileSync(path.join(templateRoot, "index.html"), "utf8");
    for (const [label, variables] of [["6.6", builtInVariables], ["2022.3", builtInVariables2022]]) {
        const html = preprocess(page, { ...variables });
        if (html.includes("{{{") || /^\s*#(if|else|endif)\b/m.test(html)) {
            console.log(`selftest: fail\nunresolved directives with ${label} built-ins`);
            process.exit(1);
        }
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
