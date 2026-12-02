// YouTube Playables mode, loaded right after the Playables SDK and before any engine script. Static file, like
// template.js: it reads no template variable.
//
// Lifecycle: the page honors the YouTube pause and audio state from the first byte, before the engine and its SDK
// bindings exist and whatever the game code does. Pause: input stays away from the engine, the engine main loop and
// every audio context are suspended, and network requests and response reads wait for resume. Audio: every audio
// context plays through a master gain that stays at zero while YouTube audio is off. window.playablesLifecycle keeps
// the contract of the YouTube template, and from contract version 2 lets the game SDK follow the same pause
// (addPauseListener), so the page and the game never disagree about it.
//
// Robustness: the pause and audio state is subscribed before anything else, and each gate is built and driven on its
// own, so a gate that fails leaves the state, the other gates and the game SDK working.
(function () {
    "use strict";

    const ytgame = window.ytgame;
    const system = ytgame && ytgame.system;

    // Outside a YouTube frame there is no host: the SDK reports audio as off on subscription and never pauses.
    const isHosted = !!(ytgame && ytgame.IN_PLAYABLES_ENV);

    let isPaused = false;
    let isAudioEnabled = true;
    let resumeWaiters = [];
    const pauseListeners = [];

    // The last host events, for QA in the console: playablesLifecycle.history(). "changed" is false for a repeat of the
    // current state, which the SDK sends on every new subscription.
    const historyLimit = 50;
    const history = [];
    function remember(event, changed, value) {
        if (history.length >= historyLimit) history.shift();
        const entry = { event: event, changed: changed, time: Math.round(performance.now()) };
        if (value !== undefined) entry.value = value;
        history.push(entry);
    }

    // Built after the subscriptions below. A pause that arrives first is applied to each gate once it exists.
    let input = null;
    let audio = null;
    let mainLoop = null;

    const waitForResume = () => isPaused ? new Promise((resolve) => resumeWaiters.push(resolve)) : Promise.resolve();
    const isHeld = () => isPaused;

    function drive(gate, action) {
        if (!gate) return;
        try {
            gate[action]();
        } catch (error) {
            console.error(error);
        }
    }

    function holdGates() {
        drive(input, "hold");
        drive(mainLoop, "hold");
        drive(audio, "hold");
    }

    function notifyPauseListeners() {
        for (const listener of pauseListeners.slice()) {
            try {
                listener(isPaused);
            } catch (error) {
                console.error(error);
            }
        }
    }

    function pause() {
        remember("pause", !isPaused);
        if (isPaused) return;
        isPaused = true;
        holdGates();
        notifyPauseListeners();
    }

    function resume() {
        remember("resume", isPaused);
        if (!isPaused) return;
        isPaused = false;
        drive(input, "release");
        drive(audio, "release");
        drive(mainLoop, "release");

        const waiters = resumeWaiters;
        resumeWaiters = [];
        for (const resolve of waiters) resolve();
        notifyPauseListeners();
    }

    function setAudioEnabled(value) {
        const isEnabled = value !== false;
        remember("audio", isEnabled !== isAudioEnabled, isEnabled);
        isAudioEnabled = isEnabled;
        if (!audio) return;
        try {
            audio.setEnabled(isEnabled);
        } catch (error) {
            console.error(error);
        }
    }

    // The SDK reports these calls to YouTube, and it dispatches the latest state again to every listener on each new
    // subscription, so the handlers above are idempotent.
    if (system) {
        try {
            system.onPause(pause);
            system.onResume(resume);
        } catch (error) {
            console.error(error);
        }
        try {
            if (isHosted) {
                setAudioEnabled(system.isAudioEnabled());
                system.onAudioEnabledChange(setAudioEnabled);
            }
        } catch (error) {
            console.error(error);
        }
    }

    function build(name, create) {
        try {
            return create() || null;
        } catch (error) {
            console.error("[Dreams template] The YouTube " + name + " gate failed:", error);
            return null;
        }
    }

    input = build("input", createInputGate);
    audio = build("audio", () => createAudioGate(() => isAudioEnabled));
    mainLoop = build("main loop", createMainLoopGate);
    build("network", () => createNetworkGate(isHeld, waitForResume));
    if (isPaused) holdGates();

    // Unity's Module.preMainLoop hook, called with the module as "this" at the start of every frame. A frame that starts
    // while paused is skipped and the main loop is suspended right there, also during engine startup.
    function preMainLoop() {
        if (mainLoop) mainLoop.frameStarted(this);
        if (!isPaused) return true;
        drive(mainLoop, "hold");
        return false;
    }

    window.playablesLifecycle = Object.freeze({
        contractVersion: 2,
        preMainLoop: preMainLoop,
        // Hands over the Unity instance, for loaders that were not given preMainLoop in their config.
        attachUnity: function (unityInstance) {
            const unityModule = unityInstance && unityInstance.Module;
            if (mainLoop) mainLoop.attach(unityModule);
            if (unityModule && typeof unityModule.preMainLoop !== "function") unityModule.preMainLoop = preMainLoop;
        },
        isPaused: () => isPaused,
        isAudioEnabled: () => isAudioEnabled,
        // Calls the listener with the current state at once, then on every change. Returns the function that removes it.
        addPauseListener: function (listener) {
            if (typeof listener !== "function") return function () { };
            pauseListeners.push(listener);
            try {
                listener(isPaused);
            } catch (error) {
                console.error(error);
            }
            return function () {
                const index = pauseListeners.indexOf(listener);
                if (index >= 0) pauseListeners.splice(index, 1);
            };
        },
        history: () => history.map((entry) => Object.assign({}, entry))
    });

    // Keeps pointer, touch and keyboard events away from the engine during pause, so nothing is queued and replayed on
    // resume. A release of a press the engine already saw still passes, or the engine would keep a phantom touch or
    // a held button after resume.
    function createInputGate() {
        const trackingLimit = 64;
        const pressedButtons = new Set();
        const pressedPointers = new Set();
        const pressedTouches = new Set();
        const pressedKeys = new Set();
        let isBlocking = false;

        const track = (pressed, key) => {
            if (pressed.size >= trackingLimit) pressed.clear();
            pressed.add(key);
        };

        const block = (event) => {
            event.stopImmediatePropagation();
            // Keyboard defaults stay: browser shortcuts and Esc must keep working.
            if (event.cancelable && event.type.indexOf("key") !== 0) event.preventDefault();
        };

        const onPress = (pressed, keyOf) => (event) => {
            if (isBlocking) block(event);
            else track(pressed, keyOf(event));
        };

        const onRelease = (pressed, keyOf) => (event) => {
            if (!pressed.delete(keyOf(event)) && isBlocking) block(event);
        };

        const onTouchPress = (event) => {
            if (isBlocking) {
                block(event);
                return;
            }
            for (let index = 0; index < event.changedTouches.length; index++) track(pressedTouches, event.changedTouches[index].identifier);
        };

        const onTouchRelease = (event) => {
            let isTracked = false;
            for (let index = 0; index < event.changedTouches.length; index++) {
                if (pressedTouches.delete(event.changedTouches[index].identifier)) isTracked = true;
            }
            if (!isTracked && isBlocking) block(event);
        };

        const onOther = (event) => {
            if (isBlocking) block(event);
        };

        const listeners = {
            mousedown: onPress(pressedButtons, (event) => event.button),
            mouseup: onRelease(pressedButtons, (event) => event.button),
            pointerdown: onPress(pressedPointers, (event) => event.pointerId),
            pointerup: onRelease(pressedPointers, (event) => event.pointerId),
            pointercancel: onRelease(pressedPointers, (event) => event.pointerId),
            keydown: onPress(pressedKeys, (event) => event.code),
            keyup: onRelease(pressedKeys, (event) => event.code),
            touchstart: onTouchPress,
            touchend: onTouchRelease,
            touchcancel: onTouchRelease
        };
        for (const type of ["mousemove", "pointermove", "touchmove", "wheel", "click", "dblclick", "auxclick", "contextmenu", "keypress"]) {
            listeners[type] = onOther;
        }

        // Window capture listeners added before the engine run ahead of every engine listener.
        for (const type in listeners) {
            window.addEventListener(type, listeners[type], { capture: true, passive: false });
        }

        return {
            hold: () => { isBlocking = true; },
            release: () => { isBlocking = false; }
        };
    }

    // Records every audio context the engine creates. Each one plays through a master gain for the YouTube mute, and
    // is suspended during pause. While paused its resume() is deferred, because Unity resumes the context on any
    // click and from a timer. isEnabled reads the YouTube audio state, which the page tracks outside this gate.
    function createAudioGate(isEnabled) {
        const entries = [];
        const routes = new WeakMap();
        const recorded = new WeakSet();
        let isHolding = false;
        let isConstructorWrapped = false;

        const gate = {
            hold: () => { },
            release: () => { },
            setEnabled: () => { }
        };

        const AudioNodeType = window.AudioNode;
        if (typeof AudioNodeType !== "function") return gate;

        const nativeConnect = AudioNodeType.prototype.connect;
        const nativeDisconnect = AudioNodeType.prototype.disconnect;
        const DestinationType = window.AudioDestinationNode;

        // Connections to a recorded context's output go to its master gain instead. When no constructor could be
        // wrapped, a context is recorded on its first connection to its own output, before any sound reaches it.
        AudioNodeType.prototype.connect = function () {
            const target = arguments.length > 0 ? arguments[0] : undefined;
            if (!isConstructorWrapped && target && typeof DestinationType === "function" && target instanceof DestinationType && !routes.has(target)) {
                record(target.context);
            }
            const master = target !== undefined ? routes.get(target) : undefined;
            if (!master) return nativeConnect.apply(this, arguments);
            const args = Array.prototype.slice.call(arguments);
            args[0] = master;
            return nativeConnect.apply(this, args);
        };

        AudioNodeType.prototype.disconnect = function () {
            const master = arguments.length > 0 ? routes.get(arguments[0]) : undefined;
            if (!master) return nativeDisconnect.apply(this, arguments);
            const args = Array.prototype.slice.call(arguments);
            args[0] = master;
            return nativeDisconnect.apply(this, args);
        };

        const liveEntries = () => {
            for (let index = entries.length - 1; index >= 0; index--) {
                if (entries[index].context.state === "closed") entries.splice(index, 1);
            }
            return entries;
        };

        const suspend = (entry) => {
            if (entry.context.state !== "running") return;
            entry.isSuspendedByGate = true;
            entry.context.suspend().catch(() => { });
        };

        function record(context) {
            if (!context || recorded.has(context)) return;
            recorded.add(context);
            try {
                const master = context.createGain();
                master.gain.value = isEnabled() ? 1 : 0;
                nativeConnect.call(master, context.destination);
                routes.set(context.destination, master);

                const entry = { context: context, master: master, nativeResume: context.resume, isSuspendedByGate: false, isResumeWanted: false };
                context.resume = function () {
                    if (!isHolding) return entry.nativeResume.call(context);
                    entry.isResumeWanted = true;
                    return Promise.resolve();
                };
                entries.push(entry);
                // A new context starts on its own once the browser allows it, without a resume() call. One that starts
                // during a pause is suspended right away and resumed on release.
                if (typeof context.addEventListener === "function") {
                    context.addEventListener("statechange", () => {
                        if (isHolding) suspend(entry);
                    });
                }
                if (isHolding) suspend(entry);
            } catch (error) {
                console.error(error);
            }
        }

        // Records each context as it is created. Returns false when the page refuses the replacement, for example a
        // constructor redefined as read-only; contexts are then recorded on their first connection instead.
        const wrapConstructor = (name) => {
            const NativeContext = window[name];
            if (typeof NativeContext !== "function") return true;
            const RecordedContext = function () {
                const context = new NativeContext(...arguments);
                record(context);
                return context;
            };
            RecordedContext.prototype = NativeContext.prototype;
            try {
                window[name] = RecordedContext;
            } catch (error) {
                console.warn(error);
            }
            return window[name] === RecordedContext;
        };
        const isStandardWrapped = wrapConstructor("AudioContext");
        const isPrefixedWrapped = wrapConstructor("webkitAudioContext");
        isConstructorWrapped = isStandardWrapped && isPrefixedWrapped;

        gate.hold = () => {
            isHolding = true;
            for (const entry of liveEntries()) suspend(entry);
        };

        gate.release = () => {
            isHolding = false;
            for (const entry of liveEntries()) {
                if (!entry.isSuspendedByGate && !entry.isResumeWanted) continue;
                entry.isSuspendedByGate = false;
                entry.isResumeWanted = false;
                entry.nativeResume.call(entry.context).catch(() => { });
            }
        };

        gate.setEnabled = (value) => {
            for (const entry of liveEntries()) entry.master.gain.value = value !== false ? 1 : 0;
        };

        return gate;
    }

    // Holds the Unity main loop, so there is no game loop and no rendering while paused. The loop counts as present only
    // once a frame has started: the loader can resolve before Unity creates it, and resuming a loop that does not exist
    // yet would break the engine.
    function createMainLoopGate() {
        let unityModule = null;
        let attachedModule = null;
        let isHolding = false;

        const canPause = (module) => !!module && typeof module.pauseMainLoop === "function";

        const call = (name) => {
            try {
                unityModule[name]();
                return true;
            } catch (error) {
                console.error(error);
                return false;
            }
        };

        return {
            // The module the loader handed over, for engine versions that call preMainLoop without the module as "this".
            attach: (module) => {
                if (canPause(module)) attachedModule = module;
            },
            frameStarted: (module) => {
                if (canPause(module)) unityModule = module;
                else if (attachedModule) unityModule = attachedModule;
            },
            hold: () => {
                if (isHolding || !unityModule) return;
                isHolding = call("pauseMainLoop");
            },
            release: () => {
                if (!isHolding) return;
                isHolding = false;
                call("resumeMainLoop");
            }
        };
    }

    // New requests and reads of response bodies wait while paused. A paused body read lets the browser stop the
    // transfer, so downloads that were already running stop too.
    function createNetworkGate(isHeld, waitForResume) {
        const nativeFetch = window.fetch;
        if (typeof nativeFetch !== "function") return;

        const holdBodyReads = (response) => {
            const body = response && response.body;
            if (!body || typeof body.getReader !== "function") return response;

            const nativeGetReader = body.getReader;
            body.getReader = function () {
                const reader = nativeGetReader.apply(this, arguments);
                const nativeRead = reader.read;
                reader.read = function () {
                    if (!isHeld()) return nativeRead.call(reader);
                    return waitForResume().then(() => nativeRead.call(reader));
                };
                return reader;
            };
            return response;
        };

        window.fetch = function () {
            const args = arguments;
            const send = () => nativeFetch.apply(window, args).then(holdBodyReads);
            return isHeld() ? waitForResume().then(send) : send();
        };
    }
})();

// Build files and platform calls of YouTube mode, used by template.js: zipped .data and .wasm, the script nonce,
// firstFrameReady, gameReady and error reports. Nothing is fetched from another domain: YouTube Playables forbids it.
(function () {
    "use strict";

    const game = window.ytgame && window.ytgame.game;

    // YouTube's content security policy runs only scripts that carry the page nonce. YouTube adds it to the tags of
    // index.html; scripts created from code, like the engine scripts the Unity loader adds, get it here.
    (function applyScriptNonce() {
        const current = document.currentScript || document.querySelector("script[nonce]");
        const nonce = current && (current.nonce || current.getAttribute("nonce"));
        if (!nonce) return;
        const nativeCreateElement = document.createElement;
        document.createElement = function (tagName) {
            const element = nativeCreateElement.apply(this, arguments);
            if (typeof tagName === "string" && tagName.toLowerCase() === "script" && !element.nonce) element.nonce = nonce;
            return element;
        };
    })();

    // Exactly once, whoever calls it first: this page, the game or the SDK. MirraSDK5 skips its own call when the flag
    // is set.
    (function wrapFirstFrameReady() {
        if (!game || typeof game.firstFrameReady !== "function") return;
        const nativeFirstFrameReady = game.firstFrameReady;
        try {
            game.firstFrameReady = function () {
                if (window.mirraYouTubeFirstFrameSent) return undefined;
                window.mirraYouTubeFirstFrameSent = true;
                return nativeFirstFrameReady.apply(game, arguments);
            };
        } catch (error) {
            console.warn(error);
        }
    })();

    function notifyFirstFrameReady() {
        if (!game || typeof game.firstFrameReady !== "function" || window.mirraYouTubeFirstFrameSent) return;
        try {
            game.firstFrameReady();
        } catch (error) {
            console.error(error);
        }
    }

    // YouTube keeps its own spinner until gameReady, and no loading screen may stay up past that call, so the page
    // loader leaves with it. firstFrameReady always comes first.
    function hideLoaderOnGameReady(pageLoader) {
        if (!game || typeof game.gameReady !== "function") return;
        const nativeGameReady = game.gameReady;
        try {
            game.gameReady = function () {
                notifyFirstFrameReady();
                pageLoader.hide();
                return nativeGameReady.apply(game, arguments);
            };
        } catch (error) {
            console.warn(error);
        }
    }

    // Best effort; YouTube rate limits it on its side.
    function logError() {
        const health = window.ytgame && window.ytgame.health;
        try {
            if (health && typeof health.logError === "function") health.logError();
        } catch (error) {
            console.error(error);
        }
    }

    function loadScript(url) {
        return new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = url;
            script.onload = () => resolve();
            script.onerror = () => reject(new Error("Failed to load " + url));
            document.head.appendChild(script);
        });
    }

    // A retry skips the browser cache, which may hold the damaged response. A missing zip resolves to null.
    async function fetchWithProgress(url, onProgress, isRetry) {
        const response = await fetch(url, isRetry ? { cache: "reload" } : undefined);
        if (response.status === 404) return null;
        if (!response.ok) throw new Error("Download failed " + url + ": " + response.status + " " + response.statusText);

        const declaredSize = Number(response.headers.get("Content-Length")) || 0;
        if (!response.body) {
            const whole = new Uint8Array(await response.arrayBuffer());
            onProgress(whole.length, whole.length);
            return whole;
        }

        const reader = response.body.getReader();
        const chunks = [];
        let received = 0;
        for (;;) {
            const step = await reader.read();
            if (step.done) break;
            chunks.push(step.value);
            received += step.value.length;
            onProgress(received, Math.max(declaredSize, received));
        }

        const bytes = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.length;
        }
        onProgress(received, received);
        return bytes;
    }

    // Reads the zip central directory to find the entry, its compression method and where its data starts.
    function findZipEntry(bytes, fileName) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let end = -1;
        for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65557); index--) {
            if (view.getUint32(index, true) === 0x06054b50) {
                end = index;
                break;
            }
        }
        if (end < 0) throw new Error("Not a zip archive: " + fileName);

        const decoder = new TextDecoder();
        const count = view.getUint16(end + 10, true);
        let offset = view.getUint32(end + 16, true);
        let fallback = null;

        for (let index = 0; index < count; index++) {
            if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) break;
            const nameLength = view.getUint16(offset + 28, true);
            const extraLength = view.getUint16(offset + 30, true);
            const commentLength = view.getUint16(offset + 32, true);
            const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
            const localOffset = view.getUint32(offset + 42, true);
            if (localOffset + 30 > bytes.length) throw new Error("Truncated zip archive: " + fileName);
            const entry = {
                method: view.getUint16(offset + 10, true),
                compressedSize: view.getUint32(offset + 20, true),
                uncompressedSize: view.getUint32(offset + 24, true),
                dataOffset: localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true)
            };
            if (name === fileName) return entry;
            if (!fallback && name.slice(-1) !== "/") fallback = entry;
            offset += 46 + nameLength + extraLength + commentLength;
        }

        if (fallback) return fallback;
        throw new Error("File not found in zip: " + fileName);
    }

    // Chrome 80 to 102 has DecompressionStream but throws on the "deflate-raw" format.
    function supportsRawDeflateStream() {
        if (typeof DecompressionStream !== "function") return false;
        try {
            new DecompressionStream("deflate-raw");
            return true;
        } catch (error) {
            return false;
        }
    }

    // Inflates with the native DecompressionStream, or with TemplateData/inflate.js where "deflate-raw" is missing or
    // fails. The engine never gets a partly inflated file: the size is checked.
    async function unzipToBlob(bytes, fileName, mimeType) {
        const entry = findZipEntry(bytes, fileName);
        const data = bytes.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
        if (data.length !== entry.compressedSize) throw new Error("Truncated zip archive: " + fileName);

        if (entry.method === 0) return new Blob([data], { type: mimeType });
        if (entry.method !== 8) throw new Error("Unsupported zip compression method " + entry.method + ": " + fileName);

        let blob = null;
        if (supportsRawDeflateStream()) {
            try {
                const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
                blob = await new Response(stream).blob();
                if (blob.size !== entry.uncompressedSize) blob = null;
            } catch (error) {
                console.warn(error);
                blob = null;
            }
        }
        if (!blob) {
            if (typeof window.rawInflate !== "function") await loadScript("TemplateData/inflate.js");
            const inflated = window.rawInflate(data, entry.uncompressedSize);
            if (inflated.length !== entry.uncompressedSize) throw new Error("Damaged zip entry: " + fileName);
            blob = new Blob([inflated]);
        }
        return blob.slice(0, blob.size, mimeType);
    }

    // A dropped connection or a damaged response is tried 3 times before the load fails. A build without the zip
    // (HTTP 404) uses the plain file, which the Unity loader downloads itself.
    async function downloadFile(file, onProgress) {
        const attempts = 3;
        for (let attempt = 1; ; attempt++) {
            try {
                const bytes = await fetchWithProgress(file.url + ".zip", onProgress, attempt > 1);
                if (!bytes) {
                    onProgress(1, 1);
                    return null;
                }
                return await unzipToBlob(bytes, file.url.split("/").pop(), file.type);
            } catch (error) {
                if (attempt >= attempts) throw error;
                console.warn("Attempt " + attempt + " of " + attempts + " failed for " + file.url + ".zip:", error);
                await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
            }
        }
    }

    async function canFetchBlobUrls() {
        const url = URL.createObjectURL(new Blob(["blob"]));
        try {
            return (await fetch(url)).ok;
        } catch (error) {
            return false;
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    // Blob URLs work with every version of the Unity loader. Where the page policy refuses to fetch them, the same files
    // are answered from memory under their build paths instead. Progressive loading always takes the second way:
    // Unity 6.6 names each data file in its virtual file system after its URL, so the URLs must stay the file paths.
    // Requests are matched by absolute URL, however the loader resolves the path.
    async function publish(files, keepUrls) {
        const unzipped = files.filter((file) => file.blob);
        if (!unzipped.length) return files.map((file) => file.url);
        if (!keepUrls && await canFetchBlobUrls()) return files.map((file) => file.blob ? URL.createObjectURL(file.blob) : file.url);

        const absolute = (url) => new URL(url, document.baseURI).href;
        const blobs = new Map(unzipped.map((file) => [absolute(file.url), file.blob]));
        const nativeFetch = window.fetch;
        window.fetch = function (resource) {
            const url = typeof resource === "string" ? resource : resource && resource.url;
            const blob = url ? blobs.get(absolute(url)) : undefined;
            if (!blob) return nativeFetch.apply(window, arguments);
            return Promise.resolve(new Response(blob, { headers: { "Content-Type": blob.type, "Content-Length": String(blob.size) } }));
        };
        return files.map((file) => file.url);
    }

    // Downloads the zipped .data files (every listed one with progressive loading) and the .wasm with one combined
    // progress from 0 to 1, and returns the Unity config entries that point at the unzipped files.
    async function prepareBuild(unity, onProgress) {
        const files = [];
        const dataLists = unity.primaryDataUrls ? ["primaryDataUrls", "secondaryDataUrls"] : [];
        for (const list of dataLists) {
            for (const url of unity[list] || []) files.push({ key: list, url: url, type: "application/octet-stream" });
        }
        if (!dataLists.length && unity.dataUrl) files.push({ key: "dataUrl", url: unity.dataUrl, type: "application/octet-stream" });
        if (unity.codeUrl) files.push({ key: "codeUrl", url: unity.codeUrl, type: "application/wasm" });

        const loaded = files.map(() => 0);
        const sizes = files.map(() => 0);
        const report = () => {
            const total = sizes.reduce((sum, size) => sum + size, 0);
            onProgress(total > 0 ? loaded.reduce((sum, size) => sum + size, 0) / total : 0);
        };
        const blobs = await Promise.all(files.map((file, index) => downloadFile(file, (done, size) => {
            loaded[index] = done;
            sizes[index] = size;
            report();
        })));
        files.forEach((file, index) => { file.blob = blobs[index]; });

        const urls = await publish(files, dataLists.length > 0);
        const entries = {};
        files.forEach((file, index) => {
            if (file.key === "dataUrl" || file.key === "codeUrl") entries[file.key] = urls[index];
            else (entries[file.key] = entries[file.key] || []).push(urls[index]);
        });
        return entries;
    }

    window.dreamsYouTube = Object.freeze({
        notifyFirstFrameReady: notifyFirstFrameReady,
        hideLoaderOnGameReady: hideLoaderOnGameReady,
        logError: logError,
        prepareBuild: prepareBuild
    });
})();
