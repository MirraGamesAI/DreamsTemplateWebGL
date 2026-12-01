// Dreams WebGL template runtime: settings, guards, layout, background, loader and engine boot.
// Static file: every template variable arrives through window.dreamsTemplateConfig, written by index.html.
// ES2017 without optional chaining, nullish coalescing or class fields, for the oldest supported browsers.
(function () {
    "use strict";

    var config = window.dreamsTemplateConfig || {};
    var variables = config.variables || {};
    var overrides = window.dreamsTemplateOverrides || {};
    var root = document.documentElement;

    // A failing step logs and returns, so it never keeps the game from loading.
    function safely(name, step) {
        try {
            return step();
        } catch (error) {
            console.error("[Dreams template] " + name + " failed:", error);
            return undefined;
        }
    }

    function isTrue(value) {
        return value === true || value === 1 || value === "true" || value === "True" || value === "1";
    }

    function isFalse(value) {
        return value === false || String(value).toLowerCase() === "false";
    }

    // A number, or a ratio written as "16/9" or "16:9". Anything else is 0.
    function toNumber(value) {
        if (typeof value === "number") return isFinite(value) ? value : 0;
        var text = String(value === undefined || value === null ? "" : value).trim();
        if (!text) return 0;
        var ratio = text.match(/^(\d*\.?\d+)\s*[\/:]\s*(\d*\.?\d+)$/);
        if (ratio) {
            var denominator = parseFloat(ratio[2]);
            return denominator > 0 ? parseFloat(ratio[1]) / denominator : 0;
        }
        var number = parseFloat(text);
        return isFinite(number) ? number : 0;
    }

    var settings = {
        youtube: isTrue(variables.youtubePlayables),
        showLogo: !isFalse(variables.showLogo),
        waitsForGame: isTrue(variables.loaderWaitsForGame),
        safetyTimeoutMs: overrides.safetyTimeoutMs > 0 ? overrides.safetyTimeoutMs : 180000,
        reducedMotion: !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    };

    safely("settings", function () {
        if (!settings.showLogo) root.classList.add("dreams-no-logo");
        if (settings.youtube) root.classList.add("dreams-youtube");
        if (settings.reducedMotion) root.classList.add("dreams-reduced-motion");
    });

    window.dreamsTemplate = { settings: settings, toNumber: toNumber, isTrue: isTrue };
})();
