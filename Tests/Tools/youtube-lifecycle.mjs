// Shared YouTube lifecycle assertions (E1) for the harness and real builds: pause holds frames, audio, input and network;
// resume releases them; the platform audio switch sets every master gain. The page must load the ytgame mock.

// Init script, runs before any page script: records every audio context and the gain nodes connected straight to a
// context destination, which are the masters TemplateData/youtube.js inserts.
export function recordAudio() {
    window.__audio = { contexts: [], masters: [] };
    const NativeContext = window.AudioContext;
    if (typeof NativeContext === "function") {
        window.AudioContext = function () {
            const context = new NativeContext(...arguments);
            window.__audio.contexts.push(context);
            return context;
        };
        window.AudioContext.prototype = NativeContext.prototype;
        const nativeConnect = AudioNode.prototype.connect;
        AudioNode.prototype.connect = function (target) {
            if (typeof AudioDestinationNode === "function" && target instanceof AudioDestinationNode && this instanceof GainNode) window.__audio.masters.push(this);
            return nativeConnect.apply(this, arguments);
        };
    }
}

// frames: a page expression that returns the engine frame counter. target: a Playwright page or frame.
export async function checkLifecycle(target, frames, fail, label) {
    const wait = (ms) => target.evaluate((delay) => new Promise((resolve) => setTimeout(resolve, delay)), ms);
    const read = () => target.evaluate((expression) => {
        const contexts = window.__audio ? window.__audio.contexts : [];
        return {
            frames: Function("return " + expression)(),
            states: contexts.map((context) => context.state),
            gains: window.__audio ? window.__audio.masters.map((master) => master.gain.value) : [],
            mousedowns: window.__mousedowns || 0,
            fetched: window.__fetched || 0,
            paused: window.playablesLifecycle && window.playablesLifecycle.isPaused(),
        };
    }, frames);

    // An engine audio context exists in every engine with Web Audio; one more is made here and started by a click.
    await target.evaluate(() => {
        window.__mousedowns = 0;
        document.getElementById("unity-canvas").addEventListener("mousedown", () => { window.__mousedowns += 1; });
        if (typeof AudioContext === "function") window.__testAudio = new AudioContext();
    });
    const box = await target.evaluate(() => { const rect = document.getElementById("unity-canvas").getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; });
    const page = target.page ? target.page() : target;
    await page.mouse.click(box.x, box.y);
    await target.evaluate(() => Promise.all((window.__audio ? window.__audio.contexts : []).map((context) => context.resume().catch(() => { }))));
    await wait(300);
    const before = await read();
    const hasAudio = before.states.length > 0;
    if (hasAudio && before.states.some((state) => state !== "running")) fail(`${label}: audio not running before pause ${before.states}`);
    if (hasAudio && (before.gains.length < before.states.length || before.gains.some((gain) => gain !== 1))) fail(`${label}: master gains before pause ${before.gains} for ${before.states.length} contexts`);
    if (before.mousedowns !== 1) fail(`${label}: canvas saw ${before.mousedowns} presses before pause`);

    await target.evaluate(() => {
        window.ytgameMock.pause();
        window.__fetched = 0;
        fetch("TemplateData/favicon.svg").then((response) => response.text()).then(() => { window.__fetched += 1; });
    });
    await wait(150);
    const paused = await read();
    await page.mouse.click(box.x, box.y);
    await wait(500);
    const held = await read();
    if (!paused.paused) fail(`${label}: playablesLifecycle not paused`);
    if (held.frames !== paused.frames) fail(`${label}: frames advanced during pause ${paused.frames} to ${held.frames}`);
    if (hasAudio && held.states.some((state) => state !== "suspended")) fail(`${label}: audio during pause ${held.states}`);
    if (held.fetched !== 0) fail(`${label}: fetch finished during pause`);
    if (held.mousedowns !== 1) fail(`${label}: canvas saw a press during pause`);

    await target.evaluate(() => window.ytgameMock.resume());
    await wait(600);
    // Firefox takes about 400 ms per AudioContext resume, longer under load.
    let resumed = await read();
    for (let waited = 600; hasAudio && waited < 3000 && resumed.states.some((state) => state !== "running"); waited += 100) {
        await wait(100);
        resumed = await read();
    }
    if (!(resumed.frames > held.frames)) fail(`${label}: frames did not advance after resume ${held.frames} to ${resumed.frames}`);
    if (hasAudio && resumed.states.some((state) => state !== "running")) fail(`${label}: audio after resume ${resumed.states}`);
    if (resumed.fetched !== 1) fail(`${label}: held fetch did not finish after resume`);
    await page.mouse.click(box.x, box.y);
    await wait(100);
    if ((await read()).mousedowns !== 2) fail(`${label}: canvas missed a press after resume`);

    await target.evaluate(() => window.ytgameMock.setAudio(false));
    const muted = await read();
    await target.evaluate(() => window.ytgameMock.setAudio(true));
    const unmuted = await read();
    if (hasAudio && (muted.gains.some((gain) => gain !== 0) || unmuted.gains.some((gain) => gain !== 1))) fail(`${label}: master gains off ${muted.gains} on ${unmuted.gains}`);
    return { contexts: before.states.length, frames: [paused.frames, held.frames, resumed.frames] };
}
