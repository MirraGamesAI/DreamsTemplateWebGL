// Checks the size budget of the files a universal build requests from the template: index.html, template.css,
// template.js and favicon.svg, at most 72 KB uncompressed and 24 KB with gzip -9 in total (1 KB is 1,024 bytes).
// YouTube mode adds youtube.js, and inflate.js only where DecompressionStream lacks deflate-raw; a GameDistribution game
// ID adds gamedistribution.js. All three are listed apart.
// Usage: node Tests/Tools/size-budget.mjs
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const template = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../UnityTemplate");
const universal = ["index.html", "TemplateData/template.css", "TemplateData/template.js", "TemplateData/favicon.svg"];
const youtube = ["TemplateData/youtube.js", "TemplateData/inflate.js"];
const gameDistribution = ["TemplateData/gamedistribution.js"];
const limits = { raw: 72 * 1024, gzip: 24 * 1024 };

function measure(files) {
    return files.map((file) => {
        const bytes = fs.readFileSync(path.join(template, file));
        return { file, raw: bytes.length, gzip: zlib.gzipSync(bytes, { level: 9 }).length };
    });
}

const kilobytes = (bytes) => (bytes / 1024).toFixed(1) + " KB";
const rows = measure(universal);
const total = rows.reduce((sum, row) => ({ raw: sum.raw + row.raw, gzip: sum.gzip + row.gzip }), { raw: 0, gzip: 0 });
for (const row of rows) console.log(`${row.file}: ${kilobytes(row.raw)}, ${kilobytes(row.gzip)} gzip`);
console.log(`universal total: ${kilobytes(total.raw)} of ${kilobytes(limits.raw)}, ${kilobytes(total.gzip)} of ${kilobytes(limits.gzip)} gzip`);
for (const row of measure(youtube)) console.log(`YouTube mode adds ${row.file}: ${kilobytes(row.raw)}, ${kilobytes(row.gzip)} gzip`);
for (const row of measure(gameDistribution)) console.log(`GameDistribution adds ${row.file}: ${kilobytes(row.raw)}, ${kilobytes(row.gzip)} gzip`);
const pass = total.raw <= limits.raw && total.gzip <= limits.gzip;
console.log(pass ? "size budget: pass" : "size budget: fail");
process.exit(pass ? 0 : 1);
