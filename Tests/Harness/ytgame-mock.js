// Local stand-in for https://www.youtube.com/game_api/v1 with the parts the template and the SDK use. Tests drive it
// through window.ytgameMock: pause(), resume(), setAudio(enabled), and read its calls.
//
// Behaves like SDK 1.20261116.0100 where the template depends on it: the pause and audio channels keep their last
// value, and every new subscription dispatches that value again to all listeners of the channel, not only the new one.
// Page query options (lower case, like the fake engine):
// ytAudioCapture=1 redefines window.AudioContext as a single-context Proxy, the same way the host audio capture does.
// ytLockAudio=1 makes the audio constructors read-only, to test the template's recording without its constructor wrap.
// ytPausedAtStart=1 holds the pause before any other page script runs, like a preroll that starts first.
// ytAd=resolve|reject|hang sets how both ad requests answer (hang: never, like a blocked ad); ytAdPause=1 pauses
// around each answered ad.
(function () {
    "use strict";

    var options = new URLSearchParams(location.search);
    var calls = [];

    function record(name) {
        calls.push({ name: name, time: performance.now() });
    }

    // One value per channel, kept and dispatched again to every listener on each subscription.
    function createChannel(initial) {
        var listeners = [];
        var channel = {
            value: initial,
            dispatch: function (value) {
                channel.value = value;
                listeners.slice().forEach(function (listener) { listener(value); });
            },
            subscribe: function (listener) {
                listeners.push(listener);
                if (channel.value !== undefined) channel.dispatch(channel.value);
                return function () {
                    var index = listeners.indexOf(listener);
                    if (index >= 0) listeners.splice(index, 1);
                };
            }
        };
        return channel;
    }

    // 1 paused, 0 resumed, undefined before the host sent anything.
    var lifecycle = createChannel(options.get("ytPausedAtStart") === "1" ? 1 : undefined);
    var audioEnabled = true;
    var audio = createChannel(audioEnabled);

    if (options.get("ytAudioCapture") === "1" && typeof window.AudioContext === "function") {
        var shared = null;
        Object.defineProperty(window, "AudioContext", {
            value: new Proxy(window.AudioContext, {
                construct: function (Target, args) {
                    if (shared === null || shared.state === "closed") shared = new Target(...args);
                    return shared;
                }
            })
        });
    }

    // Not a host behavior: makes the audio constructors read-only, so the template has to record contexts without them.
    if (options.get("ytLockAudio") === "1") {
        ["AudioContext", "webkitAudioContext"].forEach(function (name) {
            if (typeof window[name] === "function") Object.defineProperty(window, name, { value: window[name], writable: false, configurable: false });
        });
    }

    var adMode = options.get("ytAd") || "resolve";
    var adPause = options.get("ytAdPause") === "1";

    function requestAd(name, value) {
        record(name);
        if (adMode === "hang") return new Promise(function () { });
        if (adPause) lifecycle.dispatch(1);
        return new Promise(function (resolve, reject) {
            setTimeout(function () {
                if (adPause) lifecycle.dispatch(0);
                if (adMode === "reject") reject(new Error("The requested Ad failed to load."));
                else resolve(value);
            }, 200);
        });
    }

    window.ytgame = {
        IN_PLAYABLES_ENV: true,
        SDK_VERSION: "mock",
        game: {
            firstFrameReady: function () { record("firstFrameReady"); },
            gameReady: function () { record("gameReady"); },
            loadData: function () { return Promise.resolve(""); },
            saveData: function () { return Promise.resolve(); }
        },
        system: {
            onPause: function (handler) {
                record("onPause");
                return lifecycle.subscribe(function (value) { if (value === 1) handler(); });
            },
            onResume: function (handler) {
                record("onResume");
                return lifecycle.subscribe(function (value) { if (value === 0) handler(); });
            },
            isAudioEnabled: function () { return audioEnabled; },
            onAudioEnabledChange: function (handler) { return audio.subscribe(handler); },
            getLanguage: function () { return Promise.resolve("en"); }
        },
        health: {
            logError: function () { record("logError"); },
            logWarning: function () { record("logWarning"); }
        },
        engagement: {
            sendScore: function () { record("sendScore"); return Promise.resolve(); }
        },
        ads: {
            requestInterstitialAd: function () { return requestAd("requestInterstitialAd", undefined); },
            requestRewardedAd: function () { return requestAd("requestRewardedAd", true); }
        }
    };

    window.ytgameMock = {
        calls: calls,
        pause: function () { lifecycle.dispatch(1); },
        resume: function () { lifecycle.dispatch(0); },
        setAudio: function (enabled) {
            audioEnabled = enabled;
            audio.dispatch(enabled);
        }
    };
})();
