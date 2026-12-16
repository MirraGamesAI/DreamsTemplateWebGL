// Stand-in for Unity's loader. createUnityInstance downloads the files named in the config with real progress, waits
// like the engine compiling, then runs a 2D "game" on the canvas. Page query options:
// stall (ms after downloads, default 1500), fail (download | engine), hideAfter (ms after start, default 2000; the game
// reports content progress and calls pageLoader.hide(), like PageLoader.jslib, or ytgame.game.gameReady() on YouTube),
// The config's preRun and monitorRunDependencies hooks run like in Emscripten: the engine starts when no run dependency
// is left, and the data file holds one of them while it downloads.
// revalidate (every build file is requested with If-None-Match like Unity's data cache on a repeat launch; a 304 counts
// as the cached copy).
(function () {
    "use strict";

    var options = new URLSearchParams(location.search);
    function number(name, fallback) {
        var value = Number(options.get(name));
        return options.has(name) && isFinite(value) ? value : fallback;
    }
    var stall = number("stall", 1500);
    var fail = options.get("fail") || "none";
    var hideAfter = number("hideAfter", 2000);
    var revalidate = options.has("revalidate");

    window.fakeUnity = { progress: [], calls: [] };

    function wait(ms) {
        return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    function download(url, onBytes) {
        var init = revalidate ? { headers: { "If-None-Match": "\"fake\"" } } : undefined;
        return fetch(url, init).then(function (response) {
            // Unity's data cache serves its IndexedDB copy on a 304; the fake engine only needs the size.
            if (revalidate && response.status === 304) return onBytes(1, 1);
            if (!response.ok) throw new Error("Failed to download file " + url);
            var total = Number(response.headers.get("Content-Length")) || 0;
            if (!response.body) return response.arrayBuffer().then(function (buffer) { onBytes(buffer.byteLength, buffer.byteLength); });
            var reader = response.body.getReader();
            var done = 0;
            function pump() {
                return reader.read().then(function (chunk) {
                    if (chunk.done) {
                        onBytes(done, Math.max(total, done));
                        return;
                    }
                    done += chunk.value.length;
                    onBytes(done, Math.max(total, done));
                    return pump();
                });
            }
            return pump();
        });
    }

    function startGame(canvas, module) {
        var context = canvas.getContext("2d");
        var frame = 0;
        var running = true;
        var handle = 0;
        function draw() {
            handle = 0;
            if (!running) return;
            if (typeof module.preMainLoop === "function" && module.preMainLoop.call(module) === false) return;
            var ratio = module.devicePixelRatio || window.devicePixelRatio || 1;
            var width = Math.max(1, Math.round(canvas.clientWidth * ratio));
            var height = Math.max(1, Math.round(canvas.clientHeight * ratio));
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width;
                canvas.height = height;
                window.fakeUnity.screen = { width: width, height: height };
            }
            frame++;
            var gradient = context.createLinearGradient(0, 0, width, height);
            gradient.addColorStop(0, "#1b2a4a");
            gradient.addColorStop(1, "#3b1b4a");
            context.fillStyle = gradient;
            context.fillRect(0, 0, width, height);
            context.strokeStyle = "#ffffff";
            context.lineWidth = 4 * ratio;
            context.strokeRect(2 * ratio, 2 * ratio, width - 4 * ratio, height - 4 * ratio);
            var radius = Math.min(width, height) * 0.08;
            var x = width / 2 + Math.cos(frame / 40) * width * 0.3;
            var y = height / 2 + Math.sin(frame / 40) * height * 0.3;
            context.fillStyle = "#42A5FB";
            context.beginPath();
            context.arc(x, y, radius, 0, Math.PI * 2);
            context.fill();
            module.frames = frame;
            handle = requestAnimationFrame(draw);
        }
        module.pauseMainLoop = function () { running = false; if (handle) cancelAnimationFrame(handle); handle = 0; };
        module.resumeMainLoop = function () { if (running) return; running = true; handle = requestAnimationFrame(draw); };
        handle = requestAnimationFrame(draw);
    }

    function reportGameReady() {
        if (hideAfter < 0) return;
        var steps = 5;
        for (var step = 1; step <= steps; step++) {
            (function (value) {
                setTimeout(function () {
                    if (window.pageLoader) window.pageLoader.setContentProgress(value);
                    if (value < 1) return;
                    var game = window.ytgame && window.ytgame.game;
                    if (game && typeof game.gameReady === "function") game.gameReady();
                    else if (window.pageLoader) window.pageLoader.hide();
                }, hideAfter * value);
            })(step / steps);
        }
    }

    window.createUnityInstance = function (canvas, config, onProgress) {
        onProgress = onProgress || function () { };
        window.fakeUnity.config = config;
        function progress(value) {
            window.fakeUnity.progress.push(value);
            onProgress(value);
        }

        var urls = [config.frameworkUrl, config.codeUrl].concat(config.primaryDataUrls || [config.dataUrl]).filter(Boolean);
        if (fail === "download") urls[urls.length - 1] += "-missing";
        var loaded = urls.map(function () { return 0; });
        var totals = urls.map(function () { return 0; });
        progress(0);

        var module = { canvas: canvas, devicePixelRatio: config.devicePixelRatio, preMainLoop: config.preMainLoop };
        var dependencies = 0;
        var onDependenciesMet = null;
        function dependenciesChanged(change) {
            dependencies += change;
            if (config.monitorRunDependencies) config.monitorRunDependencies(dependencies);
            if (dependencies === 0 && onDependenciesMet) onDependenciesMet();
        }
        module.addRunDependency = function () { dependenciesChanged(1); };
        module.removeRunDependency = function () { dependenciesChanged(-1); };
        (config.preRun || []).forEach(function (hook) { hook(module); });
        module.addRunDependency("dataUrl");
        var instance = {
            Module: module,
            SendMessage: function () { window.fakeUnity.calls.push(Array.prototype.slice.call(arguments)); },
            SetFullscreen: function () { },
            Quit: function () { return Promise.resolve(); },
        };

        return Promise.all(urls.map(function (url, index) {
            return download(url, function (done, total) {
                loaded[index] = done;
                totals[index] = total;
                var sumTotal = totals.reduce(function (sum, value) { return sum + value; }, 0);
                var sumLoaded = loaded.reduce(function (sum, value) { return sum + value; }, 0);
                progress(sumTotal > 0 ? 0.9 * sumLoaded / sumTotal : 0);
            });
        })).then(function () {
            window.fakeUnity.downloadedAt = performance.now();
            return new Promise(function (resolve) {
                onDependenciesMet = resolve;
                module.removeRunDependency("dataUrl");
            });
        }).then(function () {
            window.fakeUnity.startedAt = performance.now();
            return wait(stall);
        }).then(function () {
            if (fail === "engine") throw new Error("Engine failed to start");
            progress(1);
            startGame(canvas, module);
            reportGameReady();
            return instance;
        });
    };
})();
