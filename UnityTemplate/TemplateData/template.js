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

    function noop() { }

    // Small seeded generator: the background looks random and is identical on every load.
    function seededRandom(seed) {
        return function () {
            seed = (seed + 0x6D2B79F5) | 0;
            var value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
            value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
            return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
        };
    }

    // Two depth layers of Material icons on a 45 degree grid. Each layer is one SVG pattern tile, so it covers any
    // viewport without being rebuilt, and its element is exactly viewport-sized. Progress moves the layers toward the
    // viewer: scale and brightness grow through CSS transitions, never per-frame script.
    function createBackground(host) {
        var icons = ["code", "gamepad", "joystick", "language", "public", "controller"];
        var random = seededRandom(0x0D12EA35);
        var layers = [
            { name: "far", cells: 12, cell: 52, icon: 18, empty: 0.25, shift: "0 0", opacity: [0.055, 0.075], scale: [1, 1.08] },
            { name: "near", cells: 8, cell: 92, icon: 30, empty: 0.6, shift: "31 17", opacity: [0.06, 0.1], scale: [1, 1.2] }
        ];
        var namespace = "http://www.w3.org/2000/svg";

        layers.forEach(function (layer) {
            var size = layer.cells * layer.cell;
            var jitter = layer.cell * 0.16;
            var uses = "";
            for (var row = 0; row < layer.cells; row++) {
                for (var column = 0; column < layer.cells; column++) {
                    if (random() < layer.empty) continue;
                    var icon = icons[Math.floor(random() * icons.length)];
                    var x = column * layer.cell + (layer.cell - layer.icon) / 2 + (random() * 2 - 1) * jitter;
                    var y = row * layer.cell + (layer.cell - layer.icon) / 2 + (random() * 2 - 1) * jitter;
                    var angle = (random() * 2 - 1) * 18;
                    var alpha = 0.55 + random() * 0.45;
                    var center = (x + layer.icon / 2).toFixed(1) + " " + (y + layer.icon / 2).toFixed(1);
                    uses += '<use href="#dreams-icon-' + icon + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + layer.icon + '" height="' + layer.icon +
                        '" opacity="' + alpha.toFixed(2) + '" transform="rotate(' + angle.toFixed(1) + " " + center + ')"/>';
                }
            }
            var svg = document.createElementNS(namespace, "svg");
            svg.setAttribute("class", "dreams-layer dreams-layer-" + layer.name);
            svg.setAttribute("aria-hidden", "true");
            svg.setAttribute("focusable", "false");
            svg.innerHTML = '<defs><pattern id="dreams-pattern-' + layer.name + '" width="' + size + '" height="' + size +
                '" patternUnits="userSpaceOnUse" patternTransform="rotate(45) translate(' + layer.shift + ')"><g fill="#FFFFFF">' + uses +
                '</g></pattern></defs><rect width="100%" height="100%" fill="url(#dreams-pattern-' + layer.name + ')"/>';
            host.appendChild(svg);
            layer.element = svg;
        });

        function apply(progress) {
            layers.forEach(function (layer) {
                if (!layer.element) return;
                var opacity = layer.opacity[0] + (layer.opacity[1] - layer.opacity[0]) * progress;
                layer.element.style.opacity = opacity.toFixed(4);
                if (!settings.reducedMotion) layer.element.style.transform = "scale(" + (layer.scale[0] + (layer.scale[1] - layer.scale[0]) * progress).toFixed(4) + ")";
            });
        }

        // The layers fade in from zero on the next frame, so the first paint is calm.
        requestAnimationFrame(function () { apply(0); });

        return {
            setProgress: function (progress) { apply(Math.max(0, Math.min(1, progress))); },
            // Once the game shows, the near layer goes and the far one stays as a static backdrop.
            dispose: function () {
                layers.forEach(function (layer) {
                    if (!layer.element) return;
                    if (layer.name === "near") {
                        layer.element.parentNode.removeChild(layer.element);
                        layer.element = null;
                    } else {
                        layer.element.style.willChange = "auto";
                    }
                });
            }
        };
    }

    var background = safely("background", function () {
        return createBackground(document.getElementById("dreams-background"));
    }) || { setProgress: noop, dispose: noop };

    window.dreamsTemplate = { settings: settings, toNumber: toNumber, isTrue: isTrue, background: background };
})();
