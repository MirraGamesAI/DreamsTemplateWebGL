// GameDistribution (GD) preroll, loaded in the head when GAMEDISTRIBUTION_GAME_ID is set. Static file, like template.js:
// the game ID arrives in the data-game-id attribute of its own script tag.
//
// On a GD page it loads the GD SDK at once and requests an interstitial on SDK_READY, while the build downloads. The
// engine starts after the ad: an Emscripten run dependency holds it, so downloads and compilation go on, but no game
// code runs and no sound plays behind the ad. On any other page nothing happens, so one build serves every portal.
//
// The game always starts: a blocked SDK, a refused ad, an ad that never comes and an ad that never reports its end all
// release the engine.
//
// Later ads belong to the game. GD keeps the callback it started with, so every event is passed on to the GD_OPTIONS
// that a game SDK sets later (MirraSDK, GD's Unity plugin), and that SDK finds GD already loaded.
//
// GD has no guard against a second copy, which would play its own ads, so the page has one: whoever loads GD first
// loads it for everyone. A copy that is still loading gets the preroll and the event forwarding like the template's own.
// A copy that already runs reports only to the options it started with, so its owner keeps the ads and no preroll plays.
(function () {
    "use strict";

    const gameId = (document.currentScript.getAttribute("data-game-id") || "").trim();
    if (!gameId || !isPortalPage()) return;

    const loadedScript = document.getElementById("gamedistribution-jssdk")
        || Array.from(document.scripts).find((script) => /\/\/html5\.api\.gamedistribution\.com\/main/i.test(script.src));
    const ownerOptions = Object.getOwnPropertyDescriptor(window, "GD_OPTIONS");
    if (window.gdsdk || (ownerOptions && !ownerOptions.configurable)) {
        console.warn("[Dreams template] GameDistribution preroll: skipped, the page set GameDistribution up before the template");
        return;
    }

    const overrides = window.dreamsTemplateOverrides || {};
    // How long a loaded game waits for SDK_READY, and then again for the ad. The download time before that costs the
    // player nothing. SDK 1.43.63 takes up to 7 s from showAd to the loaded ad, 5 s of it waiting for its parent frame.
    const startLimitMs = overrides.prerollStartLimitMs > 0 ? overrides.prerollStartLimitMs : 15000;
    const playLimitMs = overrides.prerollPlayLimitMs > 0 ? overrides.prerollPlayLimitMs : 180000;
    const dependency = "dreams-preroll";

    // loading: no SDK_READY yet; requested: showAd is called; playing: an ad is loaded or on screen; over: the engine
    // may start.
    let state = "loading";
    let isSdkReady = false;
    let isEngineHeld = false;
    let openDependencies = 0;
    let limitTimer = 0;
    let release = null;
    const whenOver = new Promise((resolve) => { release = resolve; });

    // The host rule and the local test switch of MirraSDK, so the page and the SDK always agree on the platform.
    function isPortalPage() {
        const host = location.hostname.toLowerCase();
        if (/^(localhost|127\.0\.0\.1|\[::1\])$|\.localhost$/.test(host)) {
            return /^gamedistribution$/i.test(new URLSearchParams(location.search).get("mirraPlatform") || "");
        }
        const referrer = /^https?:\/\/([^\/:?#]+)/i.exec(document.referrer);
        return (host + " " + (referrer ? referrer[1].toLowerCase() : "")).indexOf("gamedistribution.") !== -1;
    }

    function finish(problem) {
        if (state === "over") return;
        state = "over";
        clearTimeout(limitTimer);
        if (problem) console.warn("[Dreams template] GameDistribution preroll: " + problem);
        release();
    }

    // The start limit counts only while the preroll is the last thing the engine waits for, so a slow data file never
    // uses it up.
    function updateLimit() {
        clearTimeout(limitTimer);
        if (state === "playing") limitTimer = setTimeout(() => finish("the ad did not report its end within " + playLimitMs + " ms"), playLimitMs);
        else if (state !== "over" && isEngineHeld && openDependencies === 1) limitTimer = setTimeout(giveUp, startLimitMs);
    }

    // The late ad is cancelled, or it would open over the running game.
    function giveUp() {
        const isRequested = state === "requested";
        finish("no ad within " + startLimitMs + " ms, the game starts without it");
        if (!isRequested) return;
        try {
            Promise.resolve(window.gdsdk.cancelAd()).catch(() => { });
        } catch (error) {
            console.warn(error);
        }
    }

    function requestAd() {
        if (state !== "loading") return;
        state = "requested";
        updateLimit();
        try {
            // A refusal rejects, and a skipped ad resolves without ever playing.
            window.gdsdk.showAd(window.gdsdk.AdType.Interstitial).then(
                () => finish(state === "playing" ? "" : "GameDistribution had no ad to show"),
                (error) => finish(error && error.message || String(error)));
        } catch (error) {
            finish(String(error));
        }
    }

    function onEvent(event) {
        switch (event && event.name) {
            case "SDK_READY":
                isSdkReady = true;
                requestAd();
                break;
            case "SDK_ERROR":
                // Once the SDK is ready an error belongs to one request, and showAd reports it.
                if (state === "loading") finish("the GameDistribution SDK failed: " + event.message);
                break;
            // GD does not send SDK_GAME_PAUSE for every ad, so the events of a loaded and a started ad count as well.
            case "SDK_GAME_PAUSE":
            case "AD_SDK_MANAGER_READY":
            case "STARTED":
                if (state === "over" || state === "playing") break;
                state = "playing";
                updateLimit();
                break;
            case "SDK_GAME_START":
                if (state === "playing") finish("");
                break;
        }
        passOn(event);
    }

    let options = { gameId: gameId, advertisementSettings: { debug: false, autoplay: false }, onEvent: onEvent };
    // The callback of whoever set GD_OPTIONS last, and the event it is hearing now.
    let listener = null;
    let passedEvent = null;

    // A callback that calls the previous one ends up here again with the same event.
    function passOn(event) {
        if (typeof listener !== "function" || event === passedEvent) return;
        const outerEvent = passedEvent;
        passedEvent = event;
        try {
            listener(event);
        } catch (error) {
            console.error(error);
        } finally {
            passedEvent = outerEvent;
        }
    }

    // GD reads the options when its script runs, which may be after others set theirs. It always gets the callback of the
    // template, and the callback in the options hears every event from there.
    function adoptOptions(value) {
        if (value === options) return;
        options = value;
        listener = null;
        if (!value || typeof value !== "object") return;
        if (value.onEvent !== onEvent) listener = value.onEvent;
        if (!value.gameId) value.gameId = gameId;
        Object.defineProperty(value, "onEvent", {
            configurable: true,
            enumerable: true,
            get: () => onEvent,
            set: (callback) => { listener = callback === onEvent ? null : callback; }
        });
    }

    if (ownerOptions && window.GD_OPTIONS) adoptOptions(window.GD_OPTIONS);

    // A game SDK sets its own options long after SDK_READY and would wait for that event forever, so it gets it again.
    Object.defineProperty(window, "GD_OPTIONS", {
        configurable: true,
        enumerable: true,
        get: () => options,
        set: (value) => {
            adoptOptions(value);
            if (isSdkReady) setTimeout(() => passOn({ name: "SDK_READY", message: "Everything is ready.", status: "success" }), 0);
        }
    });

    // Unity's Module.preRun hook, called with the module once the WebAssembly is compiled and before the engine starts.
    function holdEngine(module) {
        if (state === "over" || !module || typeof module.addRunDependency !== "function") return;
        isEngineHeld = true;
        openDependencies = 1;
        updateLimit();
        whenOver.then(() => module.removeRunDependency(dependency));
        module.addRunDependency(dependency);
    }

    // Unity's Module.monitorRunDependencies hook, called with the number of open dependencies on every change.
    function watchDependencies(count) {
        openDependencies = count;
        if (state === "loading" || state === "requested") updateLimit();
    }

    window.dreamsPreroll = Object.freeze({
        holdEngine: holdEngine,
        watchDependencies: watchDependencies,
        state: () => state
    });

    // The id of GD's own snippet: a game SDK that finds it does not load GD twice. After a failed load it goes, so the
    // game SDK can try again or use its own fallback.
    const script = loadedScript || document.createElement("script");
    script.addEventListener("error", () => {
        script.remove();
        finish("the GameDistribution SDK did not load, an ad blocker may have stopped it");
    });
    if (!loadedScript) {
        script.id = "gamedistribution-jssdk";
        script.src = "https://html5.api.gamedistribution.com/main.min.js";
        document.head.appendChild(script);
    }
})();
