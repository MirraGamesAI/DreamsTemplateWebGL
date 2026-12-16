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

    // Unity passes every template variable as a string. Empty means "not set", so Unity's own default applies.
    function isSet(value) {
        return value !== undefined && value !== null && String(value).trim() !== "";
    }

    // The same test as the #if blocks of index.html: true or 1, in any letter case.
    function isTrue(value) {
        return /^(true|1)$/i.test(String(value).trim());
    }

    function isFalse(value) {
        return /^false$/i.test(String(value).trim());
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

    function isTextField(target) {
        return !!target && (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
    }

    // Only a cancelable event is cancelled: Chrome warns about every other one, such as wheel events mid-scroll.
    function prevent(event) {
        if (event.cancelable) event.preventDefault();
    }

    // Nothing around the game scrolls, zooms, selects, drags or opens a context menu, neither this page nor the portal
    // page around its frame. Text fields keep their keys and selection. Escape is never touched: browsers and portals use
    // it to leave fullscreen and pointer lock. The game still receives every event; only the browser default is cancelled.
    function installGuards() {
        var scrollKeys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"];
        window.addEventListener("contextmenu", prevent, true);
        window.addEventListener("dragstart", prevent, true);
        window.addEventListener("selectstart", function (event) {
            if (!isTextField(event.target)) prevent(event);
        }, true);
        window.addEventListener("wheel", prevent, { passive: false });
        window.addEventListener("keydown", function (event) {
            if (scrollKeys.indexOf(event.key) !== -1 && !isTextField(event.target)) prevent(event);
        });
        // Space is cancelled on keypress, not keydown: a cancelled keydown also drops the keypress where Unity reads typed
        // characters, so a game text field could no longer take a space.
        window.addEventListener("keypress", function (event) {
            if ((event.key === " " || event.key === "Spacebar") && !isTextField(event.target)) prevent(event);
        });
        // Safari zooms on pinch despite user-scalable=no and touch-action: none.
        document.addEventListener("gesturestart", prevent);
        document.addEventListener("gesturechange", prevent);
    }

    // A browser refuses a cursor lock right after Escape, without a user gesture or in a frame without the permission.
    // The refusal is a rejected promise that Unity does not catch, and its loader reports that as a fatal error.
    function guardPointerLock() {
        var prototype = window.HTMLCanvasElement && window.HTMLCanvasElement.prototype;
        if (!prototype || typeof prototype.requestPointerLock !== "function") return;
        var requestPointerLock = prototype.requestPointerLock;
        prototype.requestPointerLock = function () {
            try {
                var result = requestPointerLock.apply(this, arguments);
                if (result && typeof result.catch === "function") {
                    return result.catch(function (error) { console.warn("[Dreams template] Pointer lock refused:", error); });
                }
                return result;
            } catch (error) {
                console.warn("[Dreams template] Pointer lock refused:", error);
                return undefined;
            }
        };
    }

    safely("guards", installGuards);
    safely("pointer lock guard", guardPointerLock);

    // iPadOS reports a desktop Safari user agent; its touch points give it away.
    var isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

    // Sizes the canvas to the play area: the container (the viewport minus the safe area) or the largest box of the
    // configured ratio inside it, centered. A desktop without a fixed ratio is capped at DESKTOP_MAX_ASPECT_RATIO (2 by
    // default, 0 turns the cap off). Runs in a ResizeObserver callback, after layout and before paint, so a dragged
    // window or a rotated phone never shows a frame of the old size.
    function createLayout() {
        var container = document.getElementById("unity-container");
        var canvas = document.getElementById("unity-canvas");
        var rotate = document.getElementById("dreams-rotate");
        var ratios = {
            mobilePortrait: toNumber(variables.mobilePortraitAspectRatio),
            mobileLandscape: toNumber(variables.mobileLandscapeAspectRatio),
            desktop: toNumber(variables.desktopAspectRatio),
            desktopMax: isSet(variables.desktopMaxAspectRatio) ? toNumber(variables.desktopMaxAspectRatio) : 2
        };
        var portraitOnly = isTrue(variables.portraitOnly);
        var landscapeOnly = isTrue(variables.landscapeOnly);
        if (portraitOnly && landscapeOnly) {
            console.warn("[Dreams template] PORTRAIT_ONLY and LANDSCAPE_ONLY are both set; neither applies.");
            portraitOnly = landscapeOnly = false;
        }
        // Portals that forbid the overlay or show their own (checklist G18, G19). YouTube never shows one.
        var portalPage = /gamepix\.|crazygames\.|yandex\.|app-id=/i.test(document.referrer + " " + location.href);
        var hasOverlay = isMobile && !settings.youtube && !portalPage && (portraitOnly || landscapeOnly);
        var applied = "";

        function ratioFor(width, height) {
            if (isMobile) return height > width ? ratios.mobilePortrait : ratios.mobileLandscape;
            if (ratios.desktop > 0) return ratios.desktop;
            return ratios.desktopMax > 0 && width / height > ratios.desktopMax ? ratios.desktopMax : 0;
        }

        function update() {
            var width = container.clientWidth;
            var height = container.clientHeight;
            // A frame without a size yet (YouTube's first frame) keeps the canvas at 100% until a real size arrives.
            var size = "100%|100%";
            if (width > 0 && height > 0) {
                var ratio = ratioFor(width, height);
                if (ratio > 0 && width / height > ratio) size = Math.max(1, Math.round(height * ratio)) + "px|100%";
                else if (ratio > 0) size = "100%|" + Math.max(1, Math.round(width / ratio)) + "px";
                if (hasOverlay) {
                    var wrong = portraitOnly ? width > height : height > width;
                    if (rotate.hidden === wrong) rotate.hidden = !wrong;
                    root.classList.toggle("dreams-rotate-to-portrait", portraitOnly);
                }
            }
            if (size === applied) return;
            applied = size;
            var parts = size.split("|");
            canvas.style.width = parts[0];
            canvas.style.height = parts[1];
        }

        if (window.ResizeObserver) new ResizeObserver(function () { safely("layout", update); }).observe(container);
        else window.addEventListener("resize", function () { safely("layout", update); });
        if (window.visualViewport) window.visualViewport.addEventListener("resize", function () { safely("layout", update); });
        // Some phones report the new size only after the orientation event: check again on the next frame.
        window.addEventListener("orientationchange", function () {
            safely("layout", update);
            requestAnimationFrame(function () { safely("layout", update); });
        });
        update();
        return { update: update, isMobile: isMobile };
    }

    var layout = safely("layout", createLayout);

    // Optional parallax: PARALLAX_BACKGROUND and PARALLAX_FOREGROUND name two images that lie under the veil and push in
    // with progress, the foreground faster, which gives the depth. Without them nothing is requested. Each image loads
    // after the first loader paint with low priority, is decoded before it fades in, so it never draws top to bottom,
    // and is removed when the loader leaves. Progress moves them through CSS transitions, never per-frame script.
    function createBackground(host) {
        var veil = host.querySelector(".dreams-veil");
        // A camera that pushes in while it arcs around the scene: the background slides one way, the foreground grows
        // and slides twice as far the other way, which is what reads as depth. Shifts are percent of the view.
        var layers = [
            { url: variables.parallaxBackground, name: "background", scale: [1.14, 1.2], x: [2, -2], y: [1, -1] },
            { url: variables.parallaxForeground, name: "foreground", scale: [1.16, 1.4], x: [-4, 4], y: [4, 0] }
        ].filter(function (layer) { return isSet(layer.url); });
        var progress = 0;
        var isDisposed = false;

        function between(range, at) {
            return range[0] + (range[1] - range[0]) * at;
        }

        // The scale overscans every side by at least 4% beyond the shift, so no edge ever shows.
        function apply(layer) {
            if (!layer.element) return;
            var at = settings.reducedMotion ? 0 : progress;
            layer.element.style.transform = "translate(" + between(layer.x, at).toFixed(3) + "%, " + between(layer.y, at).toFixed(3) + "%) scale(" + between(layer.scale, at).toFixed(4) + ")";
        }

        function show(layer, image) {
            if (isDisposed) return;
            layer.element = image;
            apply(layer);
            // The background sits under everything, the foreground right under the veil, in any loading order.
            host.insertBefore(image, layer.name === "background" ? host.firstChild : veil);
            requestAnimationFrame(function () {
                requestAnimationFrame(function () { image.classList.add("dreams-parallax-shown"); });
            });
        }

        function load(layer) {
            var image = new Image();
            image.className = "dreams-parallax dreams-parallax-" + layer.name;
            image.alt = "";
            image.decoding = "async";
            image.draggable = false;
            if ("fetchPriority" in image) image.fetchPriority = "low";
            var skip = function () { console.warn("[Dreams template] Parallax image skipped: " + layer.url); };
            if (typeof image.decode === "function") {
                image.src = layer.url;
                image.decode().then(function () { show(layer, image); }, skip);
            } else {
                image.onload = function () { show(layer, image); };
                image.onerror = skip;
                image.src = layer.url;
            }
        }

        // Starts after the loader has painted; a frame that paints nothing yet still starts within 300 ms.
        if (layers.length) {
            var started = false;
            var start = function () {
                if (started || isDisposed) return;
                started = true;
                layers.forEach(function (layer) { safely("parallax image", function () { load(layer); }); });
            };
            requestAnimationFrame(function () { requestAnimationFrame(start); });
            setTimeout(start, 300);
        }

        return {
            setProgress: function (value) {
                progress = Math.max(0, Math.min(1, value));
                layers.forEach(apply);
            },
            // The loader faded the images out while it left; now they go, with their memory.
            dispose: function () {
                isDisposed = true;
                layers.forEach(function (layer) {
                    if (layer.element && layer.element.parentNode) layer.element.parentNode.removeChild(layer.element);
                    layer.element = null;
                });
            }
        };
    }

    var background = safely("background", function () {
        return createBackground(document.getElementById("dreams-background"));
    }) || { setProgress: noop, dispose: noop };

    function delay(ms) {
        return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    // The visible loader: bar position, the closing sequence and the failure state. It holds no progress logic.
    function createLoaderView() {
        var loader = document.getElementById("dreams-loader");
        var bar = document.getElementById("dreams-bar");
        var fill = loader.querySelector(".dreams-bar-fill");
        var color = loader.querySelector(".dreams-bar-color");
        var glow = loader.querySelector(".dreams-bar-glow");
        var retry = document.getElementById("dreams-retry");
        var cutouts = Array.prototype.slice.call(loader.querySelectorAll(".dreams-logo-cutout"));
        var startedAt = performance.now();
        // The comet lands 1.75 s after the first style pass; the closing twinkle waits for it.
        var landingMs = settings.reducedMotion || !settings.showLogo ? 0 : 1750;
        var closing = null;
        // Liveness: after this long without a progress report the bar glows and shines until progress moves again.
        var idleAfterMs = 1000;
        var calmingMs = 400;
        var idleTimer = 0;
        var calmTimer = 0;

        // Resolves when the comet has landed: on the flight animations themselves where the browser exposes them, else
        // on time.
        function landed() {
            var remaining = Math.max(0, landingMs - (performance.now() - startedAt));
            var animations = [];
            if (landingMs && cutouts.length && cutouts[0].getAnimations) {
                cutouts.forEach(function (cutout) { animations = animations.concat(cutout.getAnimations()); });
            }
            if (!animations.length) return delay(remaining);
            return Promise.race([delay(remaining + 500), Promise.all(animations.map(function (animation) {
                return animation.finished.catch(noop);
            }))]);
        }

        function stopLiveness() {
            clearTimeout(idleTimer);
            clearTimeout(calmTimer);
            if (bar) bar.classList.remove("dreams-bar-live", "dreams-bar-calming");
        }

        // A real progress report: a live bar fades its glow and shine out, and the idle countdown starts over.
        function noteProgress() {
            if (!bar) return;
            clearTimeout(idleTimer);
            if (bar.classList.contains("dreams-bar-live")) {
                bar.classList.remove("dreams-bar-live");
                bar.classList.add("dreams-bar-calming");
                clearTimeout(calmTimer);
                calmTimer = setTimeout(function () { bar.classList.remove("dreams-bar-calming"); }, calmingMs);
            }
            idleTimer = setTimeout(function () {
                clearTimeout(calmTimer);
                bar.classList.remove("dreams-bar-calming");
                bar.classList.add("dreams-bar-live");
            }, idleAfterMs);
        }

        // Bar position as drawn right now, read from the running transition, from 0 to 1.
        function visible() {
            var match = /matrix\(([^)]+)\)/.exec(getComputedStyle(fill).transform || "");
            var width = fill.offsetWidth;
            if (!match || !width) return 0;
            var shift = parseFloat(match[1].split(",")[4]);
            return isFinite(shift) ? Math.max(0, Math.min(1, 1 + shift / width)) : 0;
        }

        return {
            visible: visible,
            noteProgress: noteProgress,
            // Moves the bar to a value from 0 to 1. A long duration makes a slow creep; a new value retargets smoothly.
            // The glow scales to the filled length, so it always hugs the filled part.
            setProgress: function (value, durationMs) {
                var clamped = Math.max(0, Math.min(1, value));
                var duration = (durationMs > 0 ? durationMs : 600) + "ms";
                fill.style.transitionDuration = duration;
                color.style.transitionDuration = duration;
                fill.style.transform = "translateX(" + ((clamped - 1) * 100).toFixed(3) + "%)";
                color.style.transform = "translateX(" + ((1 - clamped) * 100).toFixed(3) + "%)";
                if (glow) {
                    glow.style.transitionDuration = duration;
                    glow.style.transform = "scaleX(" + clamped.toFixed(4) + ")";
                }
                loader.setAttribute("aria-valuenow", String(Math.round(clamped * 100)));
            },
            // Twinkle, reveal the game, fade the loader out, then remove it. Resolves once the loader is gone.
            close: function () {
                if (closing) return closing;
                stopLiveness();
                closing = landed().then(function () {
                    root.classList.add("dreams-finishing");
                    return delay(settings.reducedMotion ? 200 : 450);
                }).then(function () {
                    root.classList.add("dreams-game-visible", "dreams-loader-leaving");
                    return delay(450);
                }).then(function () {
                    if (loader.parentNode) loader.parentNode.removeChild(loader);
                    root.classList.remove("dreams-finishing", "dreams-loader-leaving");
                    background.dispose();
                });
                return closing;
            },
            // Nothing playable is behind a failed load: the bar gives way to a reload button.
            fail: function () {
                stopLiveness();
                root.classList.add("dreams-failed");
                retry.hidden = false;
                retry.addEventListener("click", function () { location.reload(); });
            }
        };
    }

    var view = safely("loader view", createLoaderView) || { visible: function () { return 0; }, noteProgress: noop, setProgress: noop, close: function () { return Promise.resolve(); }, fail: noop };

    // One loader from the first paint until the game is playable. Stages: download (Unity progress 0 to 0.9, or the
    // YouTube zip download), engine (0.9 to 1) and, when the loader waits for the game, content (reported by the game).
    // The bar only moves forward: a report below what the bar already shows is held, and between reports the bar creeps
    // toward 95% of the current stage through one long CSS transition.
    function createPageLoader() {
        var waiting = settings.waitsForGame || settings.youtube;
        var stages = ["download", "engine", "content"];
        var weights = waiting ? { download: 0.6, engine: 0.1, content: 0.3 } : { download: 0.85, engine: 0.15, content: 0 };
        var progress = { download: 0, engine: 0, content: 0 };
        var state = "loading";
        var isEngineReady = false;
        var isHideRequested = false;
        var lastAppliedAt = 0;
        var applied = 0;
        var trailingTimer = 0;
        var creepTimer = 0;
        var safetyTimer = 0;
        var creepDelayMs = 700;
        var creepDurationMs = 20000;

        function total() {
            return weights.download * progress.download + weights.engine * progress.engine + weights.content * progress.content;
        }

        // Highest value the creep may reach: everything finished so far plus 95% of the stage in progress.
        function ceiling() {
            var value = 0;
            for (var index = 0; index < stages.length; index++) {
                var stage = stages[index];
                if (progress[stage] >= 1) {
                    value += weights[stage];
                    continue;
                }
                if (weights[stage] > 0) value += weights[stage] * Math.max(progress[stage], 0.95);
                break;
            }
            return Math.min(value, 0.995);
        }

        function scheduleCreep() {
            clearTimeout(creepTimer);
            creepTimer = setTimeout(function () {
                if (state !== "loading" && state !== "waiting") return;
                var target = ceiling();
                if (target > view.visible() + 0.002) {
                    applied = target;
                    view.setProgress(target, creepDurationMs);
                }
            }, creepDelayMs);
        }

        // Applies the current total when it moved at least 0.5% or 100 ms passed, and never below the drawn bar.
        function render() {
            if (state !== "loading" && state !== "waiting") return;
            var value = Math.min(1, total());
            background.setProgress(value);
            var now = performance.now();
            clearTimeout(trailingTimer);
            if (value - applied < 0.005 && now - lastAppliedAt < 100) {
                trailingTimer = setTimeout(render, 100 - (now - lastAppliedAt));
                return;
            }
            lastAppliedAt = now;
            if (value > view.visible() + 0.001) {
                applied = value;
                view.setProgress(value, 600);
                view.noteProgress();
            }
            scheduleCreep();
        }

        function stopTimers() {
            clearTimeout(trailingTimer);
            clearTimeout(creepTimer);
            clearTimeout(safetyTimer);
        }

        function close() {
            if (state === "closing" || state === "hidden" || state === "failed") return;
            state = "closing";
            stopTimers();
            background.setProgress(1);
            view.setProgress(1, 350);
            if (window.performance && performance.mark) safely("performance mark", function () { performance.mark("game-ready"); });
            delay(350).then(function () {
                return view.close();
            }).then(function () {
                state = "hidden";
            });
        }

        var api = {
            show: noop,
            setStage: function (stage, value) {
                if (!(stage in progress) || state === "closing" || state === "hidden" || state === "failed") return;
                var number = Number(value);
                if (!isFinite(number)) number = 0;
                // Unity reports the end of the download as 0.8999999999999999 of 0.9: a stage that close counts as done,
                // or the creep would aim at the bar's own position and never move.
                if (number > 0.999) number = 1;
                progress[stage] = Math.max(progress[stage], Math.min(1, number));
                render();
            },
            setContentProgress: function (value) {
                api.setStage("content", value);
            },
            // Called by the boot once the engine runs. Without a wait the loader closes now; otherwise the game, YouTube's
            // gameReady or the safety timeout closes it.
            engineReady: function () {
                if (isEngineReady) return;
                isEngineReady = true;
                api.setStage("download", 1);
                api.setStage("engine", 1);
                if (!waiting || isHideRequested) return close();
                state = "waiting";
                safetyTimer = setTimeout(function () {
                    console.warn("[Dreams template] The game did not hide the loader within " + settings.safetyTimeoutMs + " ms; hiding it now.");
                    close();
                }, settings.safetyTimeoutMs);
            },
            hide: function () {
                if (!isEngineReady) {
                    isHideRequested = true;
                    return;
                }
                close();
            },
            fail: function () {
                if (state === "closing" || state === "hidden" || state === "failed") return;
                state = "failed";
                stopTimers();
                view.fail();
            },
            state: function () { return state; }
        };
        return api;
    }

    var pageLoader = safely("page loader", createPageLoader);
    if (pageLoader) {
        window.pageLoader = pageLoader;
        pageLoader.setStage("download", 0);
        // The idle countdown starts with the page, so a download that never reports still gets a live bar.
        view.noteProgress();
    }

    // YouTube mode helpers from TemplateData/youtube.js. The loader leaves with gameReady, and firstFrameReady follows
    // the first paint of the loader; a frame that paints nothing yet (zero size, throttled) still sends it within 100 ms.
    var youtube = settings.youtube ? window.dreamsYouTube || null : null;
    if (youtube && pageLoader) {
        safely("YouTube gameReady", function () { youtube.hideLoaderOnGameReady(pageLoader); });
        safely("YouTube firstFrameReady", function () {
            var sent = false;
            var send = function () {
                if (sent) return;
                sent = true;
                safely("YouTube firstFrameReady", youtube.notifyFirstFrameReady);
            };
            requestAnimationFrame(function () { requestAnimationFrame(send); });
            setTimeout(send, 100);
        });
    }

    function reportError() {
        if (youtube) youtube.logError();
    }

    function loadScript(url) {
        return new Promise(function (resolve, reject) {
            var script = document.createElement("script");
            script.src = url;
            script.onload = function () { resolve(); };
            script.onerror = function () { reject(new Error("Failed to load " + url)); };
            document.body.appendChild(script);
        });
    }

    // Engine messages that are not errors, although the engine prints them as errors. A console error fails portal review.
    var harmlessNotices = [/^Applying workaround to Firefox bug/];

    // Unity's createUnityInstance config: the build files from index.html plus the mapped template variables. Empty
    // variables leave Unity's default in place, except autoSyncPersistentDataPath, which is on unless set otherwise.
    function createUnityConfig(unity, isStarted, loader) {
        var unityConfig = {};
        Object.keys(unity).forEach(function (key) {
            if (key !== "loaderUrl") unityConfig[key] = unity[key];
        });
        unityConfig.arguments = [];
        if (isSet(variables.matchWebGLToCanvasSize)) unityConfig.matchWebGLToCanvasSize = isTrue(variables.matchWebGLToCanvasSize);
        unityConfig.autoSyncPersistentDataPath = !isSet(variables.autoSyncPersistentDataPath) || isTrue(variables.autoSyncPersistentDataPath);
        var pixelRatio = toNumber(variables.devicePixelRatio);
        if (pixelRatio > 0) unityConfig.devicePixelRatio = pixelRatio;

        // Unity shows an error banner only while loading, and then stops; the game cannot start after it.
        unityConfig.showBanner = function (message, type) {
            if (type !== "error") return console.warn(message);
            console.error(message);
            if (isStarted()) return;
            loader.fail();
            reportError();
        };
        // Without this handler Unity reports a runtime error with alert(), which portals forbid. A runtime error never
        // covers a running game.
        unityConfig.errorHandler = function (message, filename, lineno) {
            console.error(message, filename, lineno);
            reportError();
            return true;
        };
        // YouTube keeps the YouTube template rule: build files arrive as blob URLs and are never cached again, hashed
        // bundles come from the cache without revalidation, everything else (like the catalog) is fetched fresh.
        if (settings.youtube) {
            unityConfig.cacheControl = function (url) {
                return /\.bundle$/.test(url) && !/catalog\.bundle$/.test(url) ? "immutable" : "no-store";
            };
        }
        // Replaces Unity's own printErr, which prints every engine message as an error, and keeps its hint for a
        // server that breaks WebAssembly streaming.
        unityConfig.printErr = function (message) {
            var text = String(message);
            for (var index = 0; index < harmlessNotices.length; index++) {
                if (harmlessNotices[index].test(text)) return console.warn(message);
            }
            console.error(message);
            if (text.indexOf("wasm streaming compile failed") === -1) return;
            unityConfig.showBanner(text.toLowerCase().indexOf("mime") !== -1
                ? "The server sends " + unity.codeUrl + " without the Content-Type application/wasm, which slows the startup."
                : "WebAssembly streaming compilation failed: the Content-Encoding header of " + unity.codeUrl + " does not match the file on the server.", "warning");
        };
        return unityConfig;
    }

    // A failed build file download never reaches the engine's error handling in Unity 2022.3 on Firefox and Safari: the
    // loader prints "Failed to download file" and waits forever. The page watches the downloads itself: a build file
    // that fails before the engine runs shows the retry icon. Unity loaders do not retry, so a failure is final.
    // A 304 is no failure: with data caching on, Unity revalidates its IndexedDB copy with its own If-None-Match or
    // If-Modified-Since request, and the server answers 304 Not Modified on every launch after the first.
    function watchBuildDownloads(unityConfig, isStarted, onFailure) {
        var nativeFetch = window.fetch;
        if (typeof nativeFetch !== "function") return;
        var absolute = function (url) { return new URL(String(url), document.baseURI).href; };
        var files = {};
        [unityConfig.dataUrl, unityConfig.codeUrl, unityConfig.frameworkUrl].concat(unityConfig.primaryDataUrls || []).forEach(function (url) {
            if (url) files[absolute(url)] = true;
        });
        window.fetch = function (resource) {
            var promise = nativeFetch.apply(window, arguments);
            var url = typeof resource === "string" ? resource : resource && resource.url;
            if (!url || !files[absolute(url)] || isStarted()) return promise;
            promise.then(function (response) {
                if (!response.ok && response.status !== 304 && !isStarted()) {
                    console.error("[Dreams template] Download failed with HTTP " + response.status + ": " + url);
                    onFailure();
                }
            }, function () {
                if (isStarted()) return;
                console.error("[Dreams template] Download failed: " + url);
                onFailure();
            });
            return promise;
        };
    }

    // Starts the engine and drives the loader. Every failure on the way ends in the loader's failure state.
    function boot() {
        var unity = config.unity || {};
        var canvas = document.getElementById("unity-canvas");
        var loader = pageLoader || { setStage: noop, engineReady: noop, fail: noop };
        var started = false;
        var unityConfig = createUnityConfig(unity, function () { return started; }, loader);
        // The engine itself calls alert(), for example when the browser offers no Web Audio. A dialog blocks the game and
        // portals forbid it, so the message goes to the console and the game runs on without sound.
        safely("alert guard", function () {
            window.alert = function (message) { console.warn("[Dreams template] Blocked alert: " + message); };
        });
        // YouTube: every frame checks the platform pause, from the first frame Unity runs.
        var lifecycle = settings.youtube ? window.playablesLifecycle : null;
        if (lifecycle) unityConfig.preMainLoop = lifecycle.preMainLoop;
        // GameDistribution: the build downloads behind the preroll, and the engine starts once the ad is over.
        var preroll = window.dreamsPreroll;
        if (preroll) {
            unityConfig.preRun = [preroll.holdEngine];
            unityConfig.monitorRunDependencies = preroll.watchDependencies;
        }

        // YouTube: the zipped .data and .wasm download first, with the page's own progress, while the loader script loads.
        var prepared = youtube ? youtube.prepareBuild(unity, function (value) { loader.setStage("download", value); }).then(function (entries) {
            Object.keys(entries).forEach(function (key) { unityConfig[key] = entries[key]; });
        }) : Promise.resolve();

        return Promise.all([prepared, loadScript(unity.loaderUrl)]).then(function () {
            if (typeof window.createUnityInstance !== "function") throw new Error("The Unity loader did not define createUnityInstance: " + unity.loaderUrl);
            safely("download watch", function () {
                watchBuildDownloads(unityConfig, function () { return started; }, function () {
                    loader.fail();
                    reportError();
                });
            });
            return window.createUnityInstance(canvas, unityConfig, function (value) {
                // Unpacked YouTube files load from memory, so Unity's whole progress is the engine stage.
                if (youtube) return loader.setStage("engine", value);
                // Unity reports 0 to 0.9 for the download and 1 once the engine runs.
                loader.setStage("download", value / 0.9);
                if (value >= 1) loader.setStage("engine", 1);
            });
        }).then(function (instance) {
            started = true;
            window.unityGameInstance = instance;
            if (lifecycle) safely("YouTube lifecycle", function () { lifecycle.attachUnity(instance); });
            loader.engineReady();
            return instance;
        }).catch(function (error) {
            console.error("[Dreams template] The game failed to load:", error);
            loader.fail();
            reportError();
        });
    }

    window.dreamsTemplate = { settings: settings, toNumber: toNumber, isTrue: isTrue, background: background, view: view, layout: layout };

    boot();
})();
