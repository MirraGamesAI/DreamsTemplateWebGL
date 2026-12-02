// Serves a built Unity folder on a free local port the way a static host does: exact Content-Type and Content-Length,
// no caching. Precompressed .br and .gz files (a build without Decompression Fallback) get their Content-Encoding and the
// type of the file inside; .unityweb files of a Decompression Fallback build get no encoding. Resolves with
// { url, close }.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".json": "application/json" };
const encodings = { ".br": "br", ".gz": "gzip" };

export async function serveFolder(folder, options = {}) {
    const root = path.resolve(folder);
    const server = http.createServer((request, response) => {
        const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
        if (options.block && options.block(pathname)) {
            request.socket.destroy();
            return;
        }
        const file = path.resolve(root, "." + pathname.replace(/\/$/, "/index.html"));
        if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
            response.writeHead(404);
            return response.end();
        }
        // options.nonce: the page is served the way YouTube serves it, with a nonce on every script tag and a policy
        // that runs only scripts carrying it. Evaluation stays allowed: the engine's own needs are not under test.
        if (options.nonce && file.endsWith("index.html")) {
            const html = fs.readFileSync(file, "utf8").replace(/<script(?=[\s>])/g, `<script nonce="${options.nonce}"`);
            response.writeHead(200, { "Content-Type": types[".html"], "Cache-Control": "no-store", "Content-Security-Policy": `script-src 'nonce-${options.nonce}' 'wasm-unsafe-eval' 'unsafe-eval'` });
            return response.end(html);
        }
        const encoding = encodings[path.extname(file)];
        const typedName = encoding ? file.slice(0, -path.extname(file).length) : file;
        const headers = { "Content-Type": types[path.extname(typedName)] || "application/octet-stream", "Content-Length": fs.statSync(file).size, "Cache-Control": "no-store" };
        if (encoding) headers["Content-Encoding"] = encoding;
        response.writeHead(200, headers);
        fs.createReadStream(file).pipe(response);
    });
    await new Promise((resolve) => server.listen(0, resolve));
    return { url: `http://localhost:${server.address().port}/`, close: () => server.close() };
}
