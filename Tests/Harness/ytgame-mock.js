// Local stand-in for https://www.youtube.com/game_api/v1 with the parts the template and the SDK use. Tests drive it
// through window.ytgameMock: pause(), resume(), setAudio(enabled), and read its calls.
(function () {
    "use strict";

    var pauseHandlers = [];
    var resumeHandlers = [];
    var audioHandlers = [];
    var audioEnabled = true;
    var calls = [];

    function record(name) {
        calls.push({ name: name, time: performance.now() });
    }

    window.ytgame = {
        IN_PLAYABLES_ENV: true,
        SDK_VERSION: "mock",
        game: {
            firstFrameReady: function () { record("firstFrameReady"); },
            gameReady: function () { record("gameReady"); },
            loadData: function () { return Promise.resolve(""); },
            saveData: function () { return Promise.resolve(); },
        },
        system: {
            onPause: function (handler) { pauseHandlers.push(handler); return function () { }; },
            onResume: function (handler) { resumeHandlers.push(handler); return function () { }; },
            isAudioEnabled: function () { return audioEnabled; },
            onAudioEnabledChange: function (handler) { audioHandlers.push(handler); return function () { }; },
            getLanguage: function () { return Promise.resolve("en"); },
        },
        health: {
            logError: function () { record("logError"); },
            logWarning: function () { record("logWarning"); },
        },
        engagement: {
            sendScore: function () { record("sendScore"); return Promise.resolve(); },
        },
        ads: {
            requestInterstitialAd: function () { return Promise.resolve(); },
        },
    };

    window.ytgameMock = {
        calls: calls,
        pause: function () { pauseHandlers.forEach(function (handler) { handler(); }); },
        resume: function () { resumeHandlers.forEach(function (handler) { handler(); }); },
        setAudio: function (enabled) {
            audioEnabled = enabled;
            audioHandlers.forEach(function (handler) { handler(enabled); });
        },
    };
})();
