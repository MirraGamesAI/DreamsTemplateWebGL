// Builds the template test project with every installed Unity version in the matrix, in batch mode.
//
// Usage: node Tests/Tools/build-matrix.mjs [--version 2022.3.62f3,6000.6.7f1] [--scenario universal,youtube]
//        [--editors "C:/Program Files/Unity/Hub/Editor"]
//
// Each version gets its own project copy under Tests/Builds/<version>/Project (created on first use), refreshed from
// Tests/UnityProject and UnityTemplate on every run, so the committed sources never upgrade. One editor launch builds
// all scenarios of a version into Tests/Builds/<version>/<scenario>. The youtube scenario is zipped afterwards the way
// MirraSDK5's YouTubePlayablesBuildProcessor does. Every built index.html is checked for unresolved directives.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { zipSingle } from "./zip.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(here, "../..");
const sources = path.join(repository, "Tests", "UnityProject");
const template = path.join(repository, "UnityTemplate");
const buildsRoot = path.join(repository, "Tests", "Builds");

const allScenarios = ["universal", "uncompressed", "logo-off", "wait", "portrait", "gamedistribution", "youtube", "progressive", "youtube-progressive", "unregistered"];
const matrix = {
    "2022.3.62f3": allScenarios,
    "6000.0.85f1": ["universal", "gamedistribution", "youtube", "unregistered"],
    "6000.3.27f1": ["universal", "gamedistribution", "youtube", "unregistered"],
    "6000.5.11f1": ["universal", "gamedistribution", "youtube", "unregistered"],
    "6000.6.7f1": allScenarios,
};

function option(name) {
    const index = process.argv.indexOf(name);
    return index > 0 ? process.argv[index + 1] : null;
}
const onlyVersions = option("--version") ? option("--version").split(",") : null;
const onlyScenarios = option("--scenario") ? option("--scenario").split(",") : null;
const editors = option("--editors") || "C:/Program Files/Unity/Hub/Editor";

function copyFolder(from, to) {
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(from, to, { recursive: true });
}

function runUnity(version, args, logFile) {
    const unity = path.join(editors, version, "Editor", "Unity.exe");
    if (!fs.existsSync(unity)) throw new Error(`Unity ${version} is not installed at ${unity}`);
    const started = Date.now();
    const result = spawnSync(unity, ["-batchmode", "-nographics", "-logFile", logFile, ...args], { stdio: "ignore", timeout: 60 * 60 * 1000 });
    return { status: result.status, seconds: Math.round((Date.now() - started) / 1000) };
}

function prepareProject(version, name) {
    const project = path.join(buildsRoot, version, name);
    if (!fs.existsSync(path.join(project, "ProjectSettings", "ProjectVersion.txt"))) {
        fs.mkdirSync(path.dirname(project), { recursive: true });
        fs.rmSync(project, { recursive: true, force: true });
        const created = runUnity(version, ["-quit", "-createProject", project], path.join(buildsRoot, version, `create-${name}.log`));
        if (created.status !== 0) throw new Error(`Unity ${version} could not create the project (exit ${created.status}), see create.log`);
    }
    for (const folder of ["Editor", "Scripts", "Plugins"]) copyFolder(path.join(sources, "Assets", folder), path.join(project, "Assets", folder));
    copyFolder(template, path.join(project, "Assets", "WebGLTemplates", "DreamsTemplate"));
    // The copy keeps Unity's default package list, like a real game project: removing built-in modules makes newer
    // editors strip engine code the core still calls (6000.6 halts in ContentLoadingSystem.ProcessResults). The
    // committed manifest only names what the test scene needs on top.
    const manifestPath = path.join(project, "Packages", "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const required = JSON.parse(fs.readFileSync(path.join(sources, "Packages", "manifest.json"), "utf8")).dependencies;
    let changed = false;
    for (const [name, version] of Object.entries(required)) {
        if (manifest.dependencies[name]) continue;
        manifest.dependencies[name] = version;
        changed = true;
    }
    if (changed) {
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
        fs.rmSync(path.join(project, "Packages", "packages-lock.json"), { force: true });
    }
    return project;
}

// The SDK build processor replaces Build/<name>.data and Build/<name>.wasm with <file>.zip archives. With progressive
// asset loading every data file listed in index.html is zipped the same way, under its own name.
function zipForYouTube(folder) {
    const zip = (source) => {
        fs.writeFileSync(source + ".zip", zipSingle(path.basename(source), fs.readFileSync(source)));
        fs.rmSync(source);
    };
    const build = path.join(folder, "Build");
    for (const file of fs.readdirSync(build)) {
        if (/\.(data|wasm)$/.test(file)) zip(path.join(build, file));
    }
    const html = fs.readFileSync(path.join(folder, "index.html"), "utf8");
    for (const match of html.matchAll(/(?:primary|secondary)DataUrls: (\[[^\]]*\])/g)) {
        for (const url of JSON.parse(match[1])) zip(path.join(folder, url));
    }
}

function checkPage(folder, scenario) {
    const index = path.join(folder, "index.html");
    if (!fs.existsSync(index)) return ["no index.html"];
    const html = fs.readFileSync(index, "utf8");
    const problems = [];
    if (html.includes("{{{") || html.includes("}}}")) problems.push("unresolved {{{ }}}");
    if (/^\s*#(if|else|endif)\b/m.test(html)) problems.push("unresolved #if");
    const firstScript = /<script\b[^>]*>/.exec(html);
    const youtubeFirst = !!firstScript && firstScript[0].includes("youtube.com/game_api");
    const isYouTube = scenario.startsWith("youtube");
    if (isYouTube && !youtubeFirst) problems.push("YouTube SDK is not the first script");
    if (!isYouTube && html.includes("youtube.com/game_api")) problems.push("YouTube SDK in a non-YouTube build");
    // A build of a project that never registered the template variables must receive none of them.
    if (scenario === "unregistered" && !/desktopAspectRatio: ""/.test(html)) problems.push("template variables were passed to an unregistered build");
    return problems;
}

const summary = [];
let failed = false;
for (const [version, scenarios] of Object.entries(matrix)) {
    if (onlyVersions && !onlyVersions.includes(version)) continue;
    const selected = scenarios.filter((scenario) => !onlyScenarios || onlyScenarios.includes(scenario));
    if (!selected.length) continue;
    const versionRoot = path.join(buildsRoot, version);
    console.log(`${version}: building ${selected.join(", ")}`);
    const results = {};
    // The unregistered scenario needs a project copy that never registered a template variable, so it gets its own.
    const launches = [
        { name: "Project", scenarios: selected.filter((scenario) => scenario !== "unregistered") },
        { name: "ProjectUnregistered", scenarios: selected.filter((scenario) => scenario === "unregistered") },
    ];
    for (const launch of launches) {
        if (!launch.scenarios.length) continue;
        try {
            const project = prepareProject(version, launch.name);
            const logFile = path.join(versionRoot, `build-${launch.name}.log`);
            const run = runUnity(version, ["-buildTarget", "WebGL", "-projectPath", project, "-executeMethod", "TemplateBuild.Run", "-scenario", launch.scenarios.join(","), "-output", versionRoot], logFile);
            const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
            for (const match of log.matchAll(/\[TemplateBuild\] ([\w-]+): (\w+) ([\d.]+) s/g)) results[match[1]] = { result: match[2], seconds: Number(match[3]) };
            console.log(`${version} ${launch.name}: editor exited ${run.status} after ${run.seconds} s`);
        } catch (error) {
            console.log(`${version} ${launch.name}: ${error.message}`);
        }
    }
    for (const scenario of selected) {
        const entry = { version, scenario, ...(results[scenario] || { result: "Missing" }), problems: [] };
        const folder = path.join(versionRoot, scenario);
        if (entry.result === "Succeeded") {
            if (scenario.startsWith("youtube")) zipForYouTube(folder);
            entry.problems = checkPage(folder, scenario);
        }
        if (entry.result !== "Skipped" && (entry.result !== "Succeeded" || entry.problems.length)) failed = true;
        summary.push(entry);
        console.log(`  ${scenario}: ${entry.result}${entry.seconds !== undefined ? ` ${entry.seconds} s` : ""}${entry.problems.length ? ` (${entry.problems.join("; ")})` : ""}`);
    }
}
fs.mkdirSync(buildsRoot, { recursive: true });
fs.writeFileSync(path.join(buildsRoot, "summary.json"), JSON.stringify(summary, null, 2));
process.exit(failed ? 1 : 0);
