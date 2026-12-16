// Local stand-in for the GameDistribution SDK (main.min.js), with the behavior of SDK 1.43.63 that the preroll relies
// on: it keeps the GD_OPTIONS it starts with, sends SDK_READY once, opens an ad with SDK_GAME_PAUSE and ends it with
// SDK_GAME_START before showAd settles (some ads send no SDK_GAME_PAUSE), and refuses a second interstitial within the midroll interval.
// Page query options: gdReady (ms until SDK_READY, default 200, -1 never), gdError (SDK_ERROR instead of SDK_READY),
// gdAd (show, refuse, hang: showAd never settles, stuck: the ad opens and never reports its end), gdNoPause (an ad sends
// no SDK_GAME_PAUSE), gdLoad (ms from showAd to the ad, default 0), gdDuration (ms an ad plays, default 1500).
(function () {
    "use strict";

    const query = new URLSearchParams(location.search);
    const number = (name, fallback) => query.has(name) ? Number(query.get(name)) : fallback;
    const ready = number("gdReady", 200);
    const duration = number("gdDuration", 1500);
    const load = number("gdLoad", 0);
    const mode = query.get("gdAd") || "show";
    const options = Object.assign({}, window.GD_OPTIONS);
    const send = (name, message) => options.onEvent({ name: name, message: message || name, status: "success" });
    const log = [];
    // The real SDK has no guard against a second copy on the page, which would play its own ads.
    window.gdsdkLoads = (window.gdsdkLoads || 0) + 1;
    let lastAd = -Infinity;

    function play(type) {
        return new Promise((resolve) => {
            const ad = document.createElement("div");
            ad.id = "gdsdk__advertisement";
            ad.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;z-index:1000;background:#204020";
            document.body.appendChild(ad);
            log.push("open " + type);
            send("AD_SDK_MANAGER_READY");
            if (!query.has("gdNoPause")) send("SDK_GAME_PAUSE");
            send("STARTED");
            if (mode === "stuck") return;
            setTimeout(() => {
                ad.remove();
                log.push("close " + type);
                if (type === "rewarded") send("SDK_REWARDED_WATCH_COMPLETE");
                send("SDK_GAME_START");
                resolve();
            }, duration);
        });
    }

    window.gdsdkMock = { options: options, log: log, loadedAt: performance.now() };
    window.gdsdk = {
        AdType: { Interstitial: "interstitial", Rewarded: "rewarded" },
        preloadAd: () => Promise.resolve(),
        cancelAd: () => {
            log.push("cancel");
            send("SDK_GAME_START");
            return Promise.reject();
        },
        showAd: (type) => {
            log.push("show " + type);
            if (mode === "hang") return new Promise(() => { });
            if (mode === "refuse" || (type === "interstitial" && performance.now() - lastAd < 120000)) {
                send("SDK_GAME_START", "The advertisement was requested too soon.");
                return Promise.reject("The advertisement was requested too soon.");
            }
            if (type === "interstitial") lastAd = performance.now();
            return new Promise((resolve) => setTimeout(resolve, load)).then(() => play(type));
        }
    };
    if (ready >= 0) setTimeout(() => send(query.has("gdError") ? "SDK_ERROR" : "SDK_READY"), ready);
})();
