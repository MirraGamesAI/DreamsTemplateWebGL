### Dreams Template 1.0.0 Plan

- Status: In progress (7/21 tasks complete | Next: B5)
- Total Estimate: 18h 55m (Remaining: 12h 20m)
- Goal: Replace MirraGamesTemplate and MirraYoutubePlayablesTemplate with one Dreams-branded Unity WebGL template in `UnityTemplate/` that builds unchanged on Unity 2022.3 LTS through 6.7+, boots on every portal of the publishing checklist, adapts to resize and rotation within the same frame, and shows a calm, text-free, progress-driven loading screen. Universal mode ships at most 40 KB of uncompressed template files, makes no request outside the build except the portal SDK script, and leaves zero running animations once the game is shown.

### Stack

- Runtime: browser page processed by the Unity WebGL template preprocessor (`{{{ VAR }}}`, `#if`, `#else`, `#endif`); ES2017 JavaScript, CSS, inline SVG; no dependencies, no build step, no minification.
- Browser baseline: Chrome and Edge 80+, Firefox 78+, Safari and iOS 15+, Samsung Internet 13+, Yandex Browser; desktop and mobile.
- Unity editors on this machine: 2022.3.62f3, 6000.0.85f1, 6000.3.27f1, 6000.5.11f1, 6000.6.7f1 under `C:/Program Files/Unity/Hub/Editor/<version>/Editor/Unity.exe`; 6.7 is verified when installed.
- Verification: Node with `playwright-core` 1.65.1 from `Tests/package.json`, through `Tests/Tools/browsers.mjs`: Chromium as the installed Chrome (`channel: "chrome"`), the playwright-core WebKit build, and the installed Firefox through WebDriver BiDi (`channel: "moz-firefox"`, because the playwright-core Firefox build fails on this Windows 11 machine with a side-by-side error for `mozglue`). Also the tools of `D:/github-mirragames-ai/AgentSkillsWebGL/Plugin/tools/` (`static-checks.mjs`, `verify-build.mjs`, `serve-build.mjs`, usage in its `README.md`), Unity batch-mode builds, the desktop app browser pane for visual review.
- Reference sources outside this repository, read-only: `D:/github-mirrasdk/MirraGamesTemplate` (commit `dec5194`), `D:/github-mirrasdk/YouTubePlayablesTemplate` (commit `7370051`), `D:/github-mirragames-ai/PublishingChecklistWebGL/Markdown/publishing-checklist.md` (2.0.2), `D:/github-mirragames-ai/AgentSkillsWebGL/Plugin/` (skills and `shared/sdk-gaps.md`), `D:/github-mirrasdk/SDK5-Workflow` (MirraSDK5: `UnityPackage/Editor/Common/YouTubePlayablesBuildProcessor.cs`, `WebFramework/runtime/providers/youtubePlayables.ts`).

### Locked Decisions and Invariants

1. One template, folder `UnityTemplate/`, whose contents are copied to `Assets/WebGLTemplates/DreamsTemplate/` and selected as `PROJECT:DreamsTemplate`. It replaces both existing templates; there is no second variant folder (rejected: two generated folders, since the goal is one template).
2. SDK independence: the template works with no platform layer and never calls MirraSDK. Kept compatibility contracts, by name: element id `unity-canvas`, `window.unityGameInstance`, `window.pageLoader`, `window.mirraYouTubeFirstFrameSent` (MirraSDK5 skips its own `firstFrameReady` when set), `window.playablesLifecycle`.
3. Branding: the Dreams D icon without wordmark is shown by default. Template variable `SHOW_LOGO` hides it only when its value is `false` (case-insensitive); then the bar moves to the screen center. Owner override recorded 2026-12-01: checklist M15 and the AgentSkillsWebGL content rule allow a studio logo only on the Poki loading screen; the default logo is an accepted risk on other portals.
4. Zero visible text: no font ships. The page title is the only text. Load failure shows an icon button; a tap calls `location.reload()`. Accessibility attributes (`role="progressbar"`, `aria-valuenow`, `aria-label`) are allowed because they render nothing.
5. Theme: dark base `#14141D` (brand obsidian) with soft radial glows from the brand gradient tokens of `Sources/Dreams Brand Assets/dreams-colors.css`. D icon fill gradient starts at `#42A5FB` and ends at `#DA5FE7`, as in `dreams_icon_app.svg`; final colors are tuned in B5.
6. Background: icons from `Sources/Google Material Icons/` except `play_arrow` (looks like a platform control on YouTube, G17, and like a dead button, G11): `code_xml`, `gamepad`, `joystick`, `language`, `public`, `stadia_controller`. Cells of a square grid take a random icon, an empty slot, a small offset and a small rotation from a seeded PRNG with a fixed seed, so the pattern looks random and is identical on every load. The grid is an SVG `<pattern>` rotated 45 degrees through `patternTransform`, drawn in two depth layers (far: smaller and dimmer; near: larger and brighter). Layer scale grows with displayed progress (start values: far 1.00 to 1.08, near 1.00 to 1.20; tuned in B5).
7. Logo motion (owner request 2026-12-01: the star silhouette itself moves, not an extra star): the logo is the D with its star area filled, drawn as one path, masked by a cut-out of the A2 star outline. A CSS animation on the cut-out (`dreams-cutout-flight`, SVG user units, `transform-box: view-box`) holds 0.25 s outside the lower left, then carries the star-shaped hole once along the swoosh into its slot in 1.5 s with ease-out, turning from -40 degrees and growing from 0.28; it never follows progress. The landed state is the brand icon (at most 0.2% of logo pixels differ from the plain D, antialiasing only). While loading the logo has a slow glow behind it only. At 100% a white star-shaped light twinkles once in the slot, then the loader fades out in about 400 ms. The progress bar sits under the logo, rounded, filled with the logo gradient, its width tied to the logo width.
8. Animation cost: only `transform` and `opacity` animate. No per-frame JavaScript and no `requestAnimationFrame` loop; progress updates set CSS transitions. The stall around 90% while the engine compiles shows a slow CSS creep, so the bar never looks frozen. With `prefers-reduced-motion: reduce` nothing moves; only opacity changes. Layers are viewport-sized (no oversized rotated element), at most 2 composited full-viewport layers during load. On hide the loader element is removed, the near layer is removed, `will-change` is dropped, and `document.getAnimations().length` is 0.
9. Progress model: stages `download` (Unity progress 0 to 0.9, or the YouTube zip download), `engine` (Unity progress 0.9 to 1), `content` (reported by the game). Weights: download 0.85 and engine 0.15 without waiting; download 0.6, engine 0.1 and content 0.3 when waiting for the game. The displayed value is clamped to 0..1 and never decreases. Updates apply only when they change by at least 0.5% or 100 ms have passed.
10. Loader exit: by default the loader hides when `createUnityInstance` resolves. `LOADER_WAITS_FOR_GAME: true` holds it until the game calls `window.pageLoader.hide()`. YouTube mode always holds it until `ytgame.game.gameReady()` or `window.pageLoader.hide()`. A safety timeout of 180 s after engine start hides it in both waiting modes. API kept from the YouTube template: `show()`, `setStage(stage, value)`, `setContentProgress(value)`, `fail()`, `hide()`. `hide()` adds `performance.mark("game-ready")`.
11. Errors: Unity `errorHandler` logs to the console, calls `ytgame.health.logError()` in YouTube mode and returns `true`, so Unity never calls `alert`. A runtime error after start never covers a running game. The error icon shows only for load failures: a failed download, a rejected `createUnityInstance` or a missing `createUnityInstance` after the loader script loads. No `alert`, `confirm` or `prompt` anywhere.
12. Template variables, names compatible with MirraGamesTemplate so an existing project switches by changing only the template name: `PAGE_TITLE` (title as written; else `PRODUCT_NAME`), `CRAZYGAMES_SDK`, `PORTRAIT_ONLY`, `LANDSCAPE_ONLY`, `MOBILE_PORTRAIT_ASPECT_RATIO`, `MOBILE_LANDSCAPE_ASPECT_RATIO`, `DESKTOP_ASPECT_RATIO`, `DESKTOP_MAX_ASPECT_RATIO`, `MATCH_WEBGL_TO_CANVAS_SIZE`, `AUTO_SYNC_PERSISTENT_DATA_PATH`, `DEVICE_PIXEL_RATIO`. New: `YOUTUBE_PLAYABLES`, `SHOW_LOGO`, `LOADER_WAITS_FOR_GAME`. Booleans are true for `true`, `True` or `1`. Ratios accept a number or `a/b`. `AUTO_SYNC_PERSISTENT_DATA_PATH` defaults to true unless `false` (YouTube template behavior, Unity's recommendation). `DEVICE_PIXEL_RATIO` is passed only when it is a positive number. `SHOW_DIAGNOSTICS` is ignored.
13. YouTube mode (`YOUTUBE_PLAYABLES: true`), behavior ported from the YouTube template commit `7370051` with unchanged semantics: `https://www.youtube.com/game_api/v1` is the first script in `<head>`; `TemplateData/youtube.js` installs the pause, audio, input, network and main-loop gates before any engine script; scripts created at run time get the page CSP nonce; `.data` and `.wasm` load from `<file>.zip` (produced by MirraSDK5 `YouTubePlayablesBuildProcessor` or any equivalent step) with 3 attempts and a fallback to the plain file on HTTP 404; `TemplateData/inflate.js` loads only where `DecompressionStream("deflate-raw")` is missing; `firstFrameReady` fires after the first loader paint and sets `window.mirraYouTubeFirstFrameSent`; `console.log`, `console.info` and `console.debug` are silenced in non-development builds; the rotate overlay never shows (G18); Esc is never blocked (F22); there is no visibility or focus handling (J7); `cacheControl` keeps the YouTube template rule.
14. `CRAZYGAMES_SDK: true` puts `https://sdk.crazygames.com/crazygames-sdk-v3.js` first in `<head>`. When both portal variables are set, YouTube wins and the CrazyGames tag is omitted.
15. `<head>` order: `meta charset`, `meta viewport`, the portal SDK script if any, the in-memory storage fallback (inline, GAP-15), `youtube.js` in YouTube mode, then title, stylesheet and favicon. No other script runs before the portal SDK (A12).
16. Preprocessor isolation: every `{{{ }}}` and `#if` lives in `index.html` (an inline config object plus head scripts). `TemplateData/*.js` and `TemplateData/*.css` are static, so the harness serves them unchanged and their behavior does not depend on which files a Unity version preprocesses.
17. Unity version branches in `index.html`: `#if USE_THREADS` adds `workerUrl` (2022.3 to 6.4); `#if USE_WASM` adds `codeUrl`; `#if SYMBOLS_FILENAME` adds `symbolsUrl`; `#if PROGRESSIVE_ASSET_LOADING` passes `primaryDataUrls` and `secondaryDataUrls` (6.6+), else `dataUrl`. Accepted cosmetic cost: a version lists the variables it does not know (for example `PROGRESSIVE_ASSET_LOADING` on 2022.3, `USE_THREADS` on 6.5+) as empty custom fields in Player Settings, and empty is safe. In YouTube mode with progressive loading every listed data file goes through the zip path, and secondary files may download before start.
18. Layout: a fixed full-bleed root; `viewport-fit=cover`; the background covers the notch area and the game area is inset by `env(safe-area-inset-*)`. Each device type keeps its ratio, centered. On desktop with no `DESKTOP_ASPECT_RATIO`, the play area is capped by `DESKTOP_MAX_ASPECT_RATIO`, default 2 (G2). Sizes are recomputed in a `ResizeObserver` callback (fallback: `resize`), on `visualViewport` resize and on `orientationchange`, and applied before the next paint. A zero-size container (YouTube first frame) keeps the canvas at 100% until a real size arrives. Mobile means a user agent matching `iPhone|iPad|iPod|Android`, or `Macintosh` with `navigator.maxTouchPoints > 1` (iPadOS).
19. Rotate overlay: icon only; shown on mobile in the wrong orientation when exactly one of `PORTRAIT_ONLY` and `LANDSCAPE_ONLY` is set. Skipped when `document.referrer` or `location.href` contains `gamepix.`, `crazygames.`, `yandex.` or `app-id=` (GAP-10), and in YouTube mode. Both set: neither applies, with one `console.warn`.
20. Guards: `contextmenu`, `selectstart` and `dragstart` are prevented page-wide; `wheel` default is prevented; `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `PageUp`, `PageDown`, `Home` and `End` are prevented on `keydown`, and Space on `keypress`, outside text fields; Escape is never touched; iOS `gesturestart` is prevented; CSS sets `user-select: none`, `-webkit-touch-callout: none`, `touch-action: none`, `overflow: hidden`, `overscroll-behavior: none` and a transparent tap highlight; rejected `requestPointerLock` promises are caught.
21. Payload: inline SVG `<symbol>` sprite in `index.html` (D body, star, 6 icons, error, rotate); no PNG except `thumbnail.png` for Unity's template picker; `TemplateData/favicon.svg`. Universal mode requests only `index.html`, `TemplateData/template.css`, `TemplateData/template.js` and `TemplateData/favicon.svg` from the template, at most 40 KB uncompressed in total. YouTube mode adds `TemplateData/youtube.js`, and `TemplateData/inflate.js` only on demand. Removed relative to MirraGamesTemplate: Unity diagnostics overlay, PWA manifest, PNG progress bars, `gameBackground.png`, `gameIcon.png`.
22. Code rules: no optional chaining, nullish coalescing or class fields; no CSS container queries or `:has`. Each boot step is isolated in `try`/`catch` and a failing step never blocks the game. New element ids start with `dreams-`.
23. Unity `.meta` files with fixed random GUIDs are committed for every template file and folder.
24. Rejected alternatives: per-portal runtime logo switch (unneeded after the override in 3); generic `PLATFORM_SDK_URL` plus zip flag (two settings that must agree); always waiting for the game (games without a `hide()` call sit behind the loader); star flight tied to progress (stalls in mid-air); `requestAnimationFrame` progress smoothing (main-thread cost during engine compile); CSS-rotated oversized pattern element (GPU memory on phones).
25. Follow-ups outside this repository, not tasks here: MirraSDK5 `YouTubePlayablesBuildProcessor` and Toolkit template import (`YT_TEMPLATE_NAME`); AgentSkillsWebGL `tools/unity/WebGLPortBuild.cs` (set `YOUTUBE_PLAYABLES` instead of switching the template), `tools/unity/WebGLPortSettings.cs` (recommended template), `tools/static-checks.mjs` URL allowlist, and skill texts that name MirraGamesTemplate or `unityApp.js`; checklist hints of A18 and G2.

### Scoped File Map

- Template scope: `UnityTemplate/`. Entry points: `UnityTemplate/index.html` (head order, inline config, SVG sprite, DOM), `UnityTemplate/TemplateData/template.js` (guards, layout, background, loader, boot), `UnityTemplate/TemplateData/template.css`, `UnityTemplate/TemplateData/youtube.js`, `UnityTemplate/TemplateData/inflate.js`, `UnityTemplate/thumbnail.png`.
- Harness scope: `Tests/Harness/`. Entry points: `Tests/Harness/serve.mjs` (preprocessor plus static server), `Tests/Harness/fake-loader.js` (scripted `createUnityInstance`).
- Unity rig scope: `Tests/UnityProject/` (Unity 2022.3 project) and `Tests/Tools/`. Entry points: `Tests/UnityProject/Assets/Editor/TemplateBuild.cs`, `Tests/Tools/build-matrix.mjs`, `Tests/Tools/browser-checks.mjs`. Output: `Tests/Builds/` (ignored).
- Brand input, gitignored and read-only: `Sources/Dreams Brand Assets/`, `Sources/Google Material Icons/`. Geometry is copied into `index.html`, never linked.
- Documentation: `README.md`, `Documentation/VARIABLES.md`, `CHANGELOG.md`, `Documentation/Changelogs/DreamsTemplateWebGL-1.0.0.md`, this plan.

### A. Foundation (Independent | Est: 1h 50m)

- [x] A1. Scaffold repository hygiene (Independent | Est: 20m)
  - Context: The repository holds a stub `README.md`, an empty `.gitattributes` and a gitignored `Sources/`; LF and UTF-8 rules and ignore rules must exist before Unity and build output appear.
  - Scope & Entry: `Scope: repository root`, `Entry: .gitattributes`, `.gitignore`, `.editorconfig` (new)
  - Action: `.gitattributes` with `* text=auto eol=lf` and binary rules for `png`, `ttf` and `ico`; `.editorconfig` with UTF-8, LF, final newline and 4-space indent for HTML, CSS and JS; `.gitignore` adds `Tests/Builds/`, `Tests/UnityProject/Library/`, `Temp/`, `Logs/`, `obj/`, `UserSettings/` and `node_modules/`, keeping `.claude/` and `Sources/` ignored.
  - Verify: `git check-ignore Tests/Builds/a Tests/UnityProject/Library/a` prints both paths; `git ls-files --eol` shows `i/lf` for every tracked text file.

- [x] A2. Extract brand geometry and icon symbols (Depends on: A1 | Est: 45m)
  - Context: The star flight (Invariant 7) needs the star as its own path, the swoosh start point and a flight curve; the background (Invariant 6) needs the 6 allowed icons as symbols. `Sources/` is gitignored, so geometry is copied.
  - Scope & Entry: `Scope: Tests/Harness/`, `Entry: Sources/Dreams Brand Assets/dreams_icon.svg`, `Sources/Google Material Icons/*.svg`, output `Tests/Harness/brand-geometry.html` (new)
  - Action: Keep the D path of `dreams_icon.svg` unchanged as the D body; trace the star path from the four star tips and inner curves of the same contour; take the swoosh start near (2.6, 81.1) and build the flight keyframes along the swoosh curve; copy the 6 icon paths into `<symbol viewBox="0 0 24 24">` elements; add error (refresh arrow) and rotate (phone with rotation arrow) symbols in the same 24-unit Material style.
  - Verify: the sheet overlays the star path on the unchanged D body at 8x; a Playwright screenshot compare against a solid reference shows no gap or overlap wider than 1 px at 8x, and the source icon and the D body render pixel-identical.
  - Note: Geometry source of truth is `Tests/Harness/brand-geometry.html` (`dPath`, `starPath`, star center (48.8, 49.6), flight cubic (-6, 108) (10, 84) (26, 62) (48.8, 49.6) in icon units, icon paths). The star path is the D contour from (40.92, 58.34) to (36.41, 53.34) closed by `C37.6 54.45 39.5 56.6 40.9246 58.339Z`. `node Tests/Harness/check-geometry.mjs` passes in Chromium, WebKit and Firefox with 0 wide gap, overlap and spill pixels.

- [x] A3. Build the fake-Unity harness (Depends on: A1 | Est: 45m)
  - Context: Visual and loader work must iterate in seconds in 3 browser engines without Unity builds; Invariant 16 lets the harness serve `TemplateData/` unchanged.
  - Scope & Entry: `Scope: Tests/Harness/`, `Entry: Tests/Harness/serve.mjs`, `Tests/Harness/fake-loader.js` (new)
  - Action: Dependency-free Node HTTP server that preprocesses `UnityTemplate/index.html` (`{{{ expression }}}` and nested `#if`/`#else`/`#endif` evaluated as JavaScript over a variable set, the same way as Unity) with variables from the query string, serves `TemplateData/` as is and serves `Build/fake.loader.js`, whose `createUnityInstance` plays a scripted timeline: progress steps, stall length, failure point (`download`, `engine`, `none`), resolve delay and a delayed `pageLoader.hide()` call. Scenario query keys: `logo`, `wait`, `youtube`, `stall`, `fail`, `hideAfter`, `safety`.
  - Verify: `node Tests/Harness/serve.mjs --selftest` preprocesses a fixture with nested `#if`/`#else` blocks and `JSON.stringify` expressions and prints `selftest: pass`.
  - Note: Harness contract: UPPER_CASE query keys are template variables; lower-case keys `stall`, `fail`, `hideAfter`, `speed`, `size` drive `fake-loader.js`, which build-file requests read from the `Referer`. `safety` injects `window.dreamsTemplateOverrides = { safetyTimeoutMs }` before `</head>`, the only test hook `template.js` reads. The YouTube and CrazyGames SDK URLs are rewritten to `Harness/ytgame-mock.js` (driven through `window.ytgameMock`) and `Harness/crazygames-mock.js`. `Build/<file>.zip` is a valid single-entry deflate zip. `startServer(port)` is exported for test scripts.

### B. Loading Experience (Depends on: A | Est: 5h 15m)

- [x] B1. Build the page shell and base styles (Depends on: A3 | Est: 1h)
  - Context: Sets the DOM, z-order, head order and the no-scroll, no-select, no-drag, zero-text base (Invariants 4, 15, 20 CSS part, 21, 22).
  - Scope & Entry: `Scope: UnityTemplate/`, `Entry: UnityTemplate/index.html`, `UnityTemplate/TemplateData/template.css`, `UnityTemplate/TemplateData/favicon.svg` (new)
  - Action: `<head>` in the order of Invariant 15 with `#if` blocks; inline config object; SVG sprite from A2; body layers: `#dreams-background` (far and near layers), `#unity-container` holding `#unity-canvas` (`tabindex="-1"`), `#dreams-loader` (logo, bar, error button), `#dreams-rotate`. CSS: brand tokens, resets, full-bleed fixed root, base guards.
  - Verify: harness default scenario in Chromium, WebKit and Firefox at 1280x720 and 375x812: `document.body.innerText.trim() === ""`, `document.scrollingElement.scrollHeight === innerHeight`, no console error.
  - Note: `node Tests/Harness/checks.mjs shell` passes in all 3 engines. `SHOW_LOGO` false is applied in markup through `#if` on the `<html>` line (class `dreams-no-logo`), so no frame ever shows the logo; `template.js` repeats it for the harness. Portal conditions use only `==`, `||`, `&&` and `!` with no nested `#if`, for the Unity evaluator. HTML carries no `style` attributes (YouTube CSP). `window.dreamsTemplate` exposes parsed `settings` for tests.

- [x] B2. Build the background icon grid with depth approach (Depends on: B1 | Est: 1h)
  - Context: The owner's design: random icons in a grid moving toward the viewer as loading progresses (Invariants 6, 8).
  - Scope & Entry: `Scope: UnityTemplate/TemplateData/`, `Entry: template.js` (background module), `template.css`
  - Action: `mulberry32` PRNG with a fixed seed; one pattern tile of N x N cells; SVG `<pattern>` with `patternTransform="rotate(45)"` per layer; brand radial glows in CSS; `setProgress(value)` sets each layer's scale through a CSS transition; reduced-motion branch changes opacity only; `dispose()` removes the near layer and `will-change`.
  - Verify: Playwright resizes 1280x720, 360x640, 2560x1080 and 640x360 and swaps width and height: pattern pixels appear in all 4 corner regions of every screenshot, each layer's bounding box equals the viewport, and `document.getAnimations().length <= 2` during load.
  - Note: `node Tests/Harness/checks.mjs background` passes in all 3 engines: one page walks 1280x720, 360x640, 2560x1080, 640x360, 720x1280 and 360x640; every 100 px corner differs from a layers-hidden screenshot; both layers cover the viewport; the animation bound is counted per layer (at most one transform and one opacity transition each, 4 in total, none on other elements). Layer constants: far 12x12 cells of 52 px, icon 18 px, 25% empty, opacity 0.055 to 0.075, scale 1 to 1.08; near 8x8 cells of 92 px, icon 30 px, 60% empty, opacity 0.06 to 0.1, scale 1 to 1.2; jitter 16% of a cell, rotation up to 18 degrees on top of the 45 degree grid, seed `0x0D12EA35`.

- [x] B3. Build logo, star intro, bar and finish (Depends on: B2 | Est: 1h 30m)
  - Context: Invariants 3, 7, 8: the star flies in once, the bar fills under the logo, a twinkle and fade end the load; with the logo off the bar is centered.
  - Scope & Entry: `Scope: UnityTemplate/`, `Entry: index.html` (loader markup), `TemplateData/template.css`, `TemplateData/template.js` (loader view)
  - Action: Logo size `clamp(72px, 18vmin, 160px)`; bar width tied to logo width; star keyframes along the A2 curve with ease-out; glow; bar fill through `transform: scaleX()` with transition; CSS stall creep; finish sequence (twinkle, fade, removal); `SHOW_LOGO` false layout; reduced-motion branch.
  - Verify: screenshots at 640x360 with pixel ratio 1, 375x812 with pixel ratio 3, 1920x1080, and a 0x0 frame resized to 400x700: logo and bar lie fully inside the viewport and are centered within 1 px; with the logo off, the bar center equals the viewport center within 1 px.
  - Note: `node Tests/Harness/checks.mjs logo` passes in all 3 engines (Playwright cannot open a 0x0 viewport, so the grow case starts at 1x1). The flight is a static CSS `@keyframes dreams-star-flight` (2.3 s, 0.25 s delay, linear between 10 ease-out samples of the A2 cubic; flight ends at 65%, light fades into the hole by 100%), so it starts at first paint with no script. The view (`createLoaderView`) holds no progress logic: `setProgress(value, durationMs)` moves the bar halves with equal transition durations (long durations give the creep), `close()` waits for the landing (1.75 s after start), twinkles, reveals the game, fades and removes the loader, then disposes the background; `fail()` shows the reload button. Reduced motion: no flight (opacity glimmer), no glow breathing, no layer scaling.

- [x] B4. Build the progress model, pageLoader API and error state (Depends on: B3 | Est: 1h 15m)
  - Context: Invariants 9, 10, 11: monotonic weighted progress, opt-in wait for the game, safety timeout, icon-only error with tap to reload.
  - Scope & Entry: `Scope: UnityTemplate/TemplateData/`, `Entry: template.js` (progress and `window.pageLoader`)
  - Action: Stage weights per mode; update threshold; `show`, `setStage`, `setContentProgress`, `fail`, `hide`; safety timeout 180 s (shortened by the harness `safety` key only); `fail()` swaps the bar for the error button; `hide()` runs the B3 finish sequence, then disposes the background near layer and removes the loader.
  - Verify: harness scenarios default, `stall=8000`, `wait=true&hideAfter=3000`, `fail=download`, `fail=engine` and `wait=true&safety=2000` each reach their expected end state in Chromium, WebKit and Firefox; the displayed progress, sampled every 50 ms, never decreases; after hide `document.getAnimations().length === 0` and `#dreams-loader` is absent.
  - Note: `node Tests/Harness/checks.mjs progress` passes in all 3 engines (the wait key is the variable `LOADER_WAITS_FOR_GAME=true`). Creep: 700 ms after the last report the bar heads for everything finished plus 95% of the current stage over a 20 s ease-out transition; a report applies only above the drawn bar (`view.visible()`), which keeps the bar monotonic. `hide()` before the engine is ready is remembered. `pageLoader.state()` returns `loading`, `waiting`, `closing`, `hidden` or `failed`. A minimal `boot()` (loader script, `createUnityInstance`, `showBanner`, `errorHandler`, `window.unityGameInstance`) landed here because the scenarios need it; D1 completes the variable mapping. YouTube waits like `LOADER_WAITS_FOR_GAME` until E2 adds the `gameReady` hook.

- [ ] B5. Review the visuals with the owner (Depends on: B4 | Est: 30m plus owner review)
  - Context: The design was specified in words; tuning before engine work avoids rework.
  - Scope & Entry: `Scope: UnityTemplate/`, `Entry: Tests/Harness/serve.mjs` scenarios
  - Action: Open the harness in the browser pane, show logo on and off, a long stall, the error state, a small 640x360 view, a phone view and reduced motion; apply the requested tuning (colors, scales, timings, sizes).
  - Verify: the owner approves in chat; the tuned constants are recorded as a `Note:` line under this task.
  - Note: Review round 1 (2026-12-01): owner approved the look and asked that the star silhouette itself travel instead of a separate white star. Done per Invariant 7: `node Tests/Harness/checks.mjs cutout` pauses the flight at 100 ms and 1750 ms in all 3 engines (slot brightness 171 to 43, landed logo differs from the plain D in 5 to 25 of 15500 pixels); `close()` now waits on the cut-out animation's `finished` promise (bounded by 2.25 s, 0 with no logo or reduced motion). Fixed alongside: `checks.mjs` dropped the first check name when `--shots` was absent and exits 2 when no check is named.

### C. Unity Test Rig (Depends on: B | Est: 2h)

- [ ] C1. Create the Unity test project and the build script (Depends on: B5 | Est: 1h 30m)
  - Context: Every later task is verified on real Unity output; one committed 2022.3 project is opened by newer editors only through per-version copies, so the committed project never upgrades.
  - Scope & Entry: `Scope: Tests/UnityProject/`, `Tests/Tools/`, `Entry: Tests/UnityProject/Assets/Editor/TemplateBuild.cs`, `Tests/Tools/build-matrix.mjs` (new)
  - Action: Create the project with `Unity.exe -batchmode -quit -createProject` on 2022.3.62f3; one scene with a moving colored object, a script that logs `Screen.width` and `Screen.height` on change, and a `.jslib` that calls `window.pageLoader.setContentProgress` and `hide()` when `LOADER_WAITS_FOR_GAME` is on; `TemplateBuild.Run` reads `-scenario` and `-output`, copies nothing itself, sets template variables and compression, and builds; `build-matrix.mjs` copies `UnityTemplate/` to `Assets/WebGLTemplates/DreamsTemplate/` of a per-version project copy under `Tests/Builds/<version>/Project`, runs the editor in batch mode and, for the `youtube` scenario, zips `.data` and `.wasm` the way `YouTubePlayablesBuildProcessor` does. Scenarios: `universal` (Brotli with Decompression Fallback, `DESKTOP_ASPECT_RATIO: 16/9`), `uncompressed`, `logo-off`, `wait`, `portrait` (`PORTRAIT_ONLY` with ratios), `youtube` (compression disabled, zipped files), `progressive` (6.6+ only, when the setting is exposed to scripts). Threads are not built: they need cross-origin isolation headers, and the `#if USE_THREADS` branch is checked statically.
  - Verify: `node Tests/Tools/build-matrix.mjs --version 2022.3.62f3 --scenario universal` exits 0 and the output `index.html` contains no `{{{` and no `#if`.

- [ ] C2. Commit the rig and smoke the 2022.3 output (Depends on: C1 | Est: 30m)
  - Context: Confirms the preprocessor contract (Invariants 16, 17) before boot code exists.
  - Scope & Entry: `Scope: Tests/`, `Entry: Tests/Builds/2022.3.62f3/universal/index.html`
  - Action: Build `universal` and `youtube` on 2022.3.62f3 and 6000.6.7f1; diff the processed `index.html` files against the expected inline config.
  - Verify: both editors produce `index.html` with the expected `dataUrl` or `primaryDataUrls`, the YouTube script first in `<head>` only for `youtube`, and no unresolved directive.

### D. Engine Integration (Depends on: C | Est: 2h 45m)

- [ ] D1. Build the boot sequence and variable mapping (Depends on: C2 | Est: 1h)
  - Context: Invariants 2, 11, 12, 16, 17: the template starts Unity on every version with the variables mapped once.
  - Scope & Entry: `Scope: UnityTemplate/`, `Entry: index.html` (inline config), `TemplateData/template.js` (boot)
  - Action: Inline config from every variable and version branch; boot injects the loader script, calls `createUnityInstance(canvas, config, onProgress)` with `showBanner` to the console, `errorHandler` per Invariant 11, `matchWebGLToCanvasSize`, `devicePixelRatio`, `autoSyncPersistentDataPath`; sets `window.unityGameInstance`; drives the progress model; load failures call `fail()`.
  - Verify: `universal`, `uncompressed`, `logo-off` and `wait` builds on 2022.3.62f3 and 6000.6.7f1 served by `serve-build.mjs` reach a running scene in Chromium with 0 console errors; `wait` keeps the loader until the scene's `hide()` call.

- [ ] D2. Port the guards (Depends on: D1 | Est: 30m)
  - Context: Requirement 6 and Invariant 20: no context menu, selection, drag, page scroll or zoom; storage fallback; pointer-lock guard.
  - Scope & Entry: `Scope: UnityTemplate/`, `Entry: TemplateData/template.js` (guards), `index.html` (storage fallback)
  - Action: Port the MirraGamesTemplate guards (`dec5194`) plus `selectstart`, `dragstart` and `gesturestart`; the inline storage fallback stays second after the portal SDK.
  - Verify: Playwright on the `universal` build: right click, long press, drag, Ctrl+A, wheel, arrows, PageDown and Space leave `scrollY === 0`, an empty selection and no context menu event default; Escape keydown is not default-prevented; the blocked-storage run of `verify-build.mjs` becomes ready.

- [ ] D3. Build the realtime layout engine (Depends on: D2 | Est: 1h 15m)
  - Context: Invariants 18, 19: same-frame adaptation on drag, rotation and safe areas; ratio locks; rotate overlay with the portal guard.
  - Scope & Entry: `Scope: UnityTemplate/`, `Entry: TemplateData/template.js` (layout), `TemplateData/template.css`
  - Action: Device detection; ratio box computation with the desktop cap; safe-area insets through CSS variables; `ResizeObserver`, `visualViewport` and `orientationchange` hooks; zero-size guard; rotate overlay with the GAP-10 guard and YouTube skip.
  - Verify: Playwright resizes the `universal` and `portrait` builds through 30 sizes in 1 s and swaps orientation: after each step's next frame the canvas rectangle matches the expected ratio box within 1 px and lies inside the container; Unity's logged `Screen.width` equals the canvas client width times the device pixel ratio after it settles; the overlay shows only for a mobile user agent in the wrong orientation and never with a `crazygames.` referrer.

### E. YouTube Mode (Depends on: D | Est: 2h)

- [ ] E1. Port the YouTube lifecycle gate (Depends on: D3 | Est: 45m)
  - Context: Invariant 13: J8 (everything stops on pause), I5 (platform mute wins), from the YouTube template `playablesLifecycle.js` with unchanged semantics.
  - Scope & Entry: `Scope: UnityTemplate/TemplateData/`, `Entry: youtube.js` (new)
  - Action: Port the input, audio, main-loop and network gates and `window.playablesLifecycle`; wire `preMainLoop` and `attachUnity` from the boot when YouTube mode is on.
  - Verify: Playwright on the `youtube` build with `https://www.youtube.com/game_api/v1` routed to a local mock that sets `IN_PLAYABLES_ENV` and exposes pause, resume and audio switches: after pause no `requestAnimationFrame` frame advances Unity, every audio context is suspended and new `fetch` calls wait; after resume all continue; audio off sets master gain 0.

- [ ] E2. Port zipped build files and YouTube hooks (Depends on: E1 | Est: 1h 15m)
  - Context: Invariants 13, 17: zipped `.data` and `.wasm`, inflate fallback, progressive files, CSP nonce, `firstFrameReady` and `gameReady`, error reporting.
  - Scope & Entry: `Scope: UnityTemplate/`, `Entry: TemplateData/youtube.js`, `TemplateData/inflate.js` (new, from `TemplateData/rawInflate.js` of the YouTube template)
  - Action: Port download with progress and retries, zip central-directory reader, native and fallback inflate, blob URL or fetch-shim publishing, HTTP 404 fallback to the plain file, nonce patch, `firstFrameReady` after first loader paint, `gameReady` wrapper that hides the loader, `health.logError`, console silencing outside development builds.
  - Verify: the mocked `youtube` build on 2022.3.62f3 and 6000.6.7f1 starts in Chromium, WebKit and Firefox; with `DecompressionStream` deleted by an init script it still starts through `inflate.js`; the mock records `firstFrameReady` before `gameReady`, exactly once each; network log shows no request outside the build except the routed SDK URL.

### F. Packaging and Verification (Depends on: E | Est: 4h)

- [ ] F1. Add Unity meta files and the thumbnail (Depends on: E2 | Est: 30m)
  - Context: Invariant 23 and the Unity template picker; file set is final after E2.
  - Scope & Entry: `Scope: UnityTemplate/`, `Entry: UnityTemplate/thumbnail.png` (new), `*.meta` (new)
  - Action: Render a 128x128 `thumbnail.png` from the D icon on the dark theme with Playwright; write `.meta` files with random fixed GUIDs for every file and folder (`folderAsset: yes` for folders, `DefaultImporter` for files, `TextureImporter` for the PNG).
  - Verify: a fresh copy into the 2022.3 test project imports with no warning in `Editor.log`, and `git status` inside that copy shows no `.meta` change after import.

- [ ] F2. Run the cross-version build matrix (Depends on: F1 | Est: 1h)
  - Context: The 2022.3 to 6.7+ promise holds only when every installed editor builds and boots the template.
  - Scope & Entry: `Scope: Tests/`, `Entry: Tests/Tools/build-matrix.mjs`
  - Action: Every scenario on 2022.3.62f3 and 6000.6.7f1; `universal` and `youtube` on 6000.0.85f1, 6000.3.27f1 and 6000.5.11f1; `progressive` on 6000.6.7f1 when available.
  - Verify: every build exits 0 and reaches a running scene in Chromium with 0 console errors; results table recorded as a `Note:` line.

- [ ] F3. Run the publishing checklist tools (Depends on: F2 | Est: 45m)
  - Context: The template must pass every template-owned automated item: A1, A9, A11, A12, A13, A15, A16, A18, D18, E5, E8, F10, F22, G10, G22.
  - Scope & Entry: `Scope: Tests/Builds/`, `Entry: D:/github-mirragames-ai/AgentSkillsWebGL/Plugin/tools/static-checks.mjs`, `verify-build.mjs`
  - Action: Run the static checks and the browser harness on the 6000.6.7f1 `universal` and `youtube` builds and on the 2022.3.62f3 `universal` build; fix template findings; list tool findings caused only by follow-ups of Invariant 25 as known.
  - Verify: every listed item reports `pass`, or is listed in this plan with the Invariant 25 follow-up that clears it.

- [ ] F4. Run the browser stress matrix and size budget (Depends on: F3 | Est: 1h 45m)
  - Context: The rock-solid claim: Invariants 8, 18 and 21 under real engines, pixel ratios and failure modes.
  - Scope & Entry: `Scope: Tests/Tools/`, `Entry: Tests/Tools/browser-checks.mjs` (new)
  - Action: In Chromium, WebKit and Firefox: drag-resize sweep, orientation flips, pixel ratios 1, 2 and 3, 640x360, a 0x0 start, reduced motion, blocked storage, SDK script blocked (A13), offline download failure, long-task capture during load, animation count after hide, template byte total.
  - Verify: 0 console errors; no long task over 50 ms attributable to template code; `document.getAnimations().length === 0` after hide; universal template files total at most 40 KB uncompressed; the error icon appears for the offline failure and a tap reloads.

### G. Documentation and Release (Depends on: F | Est: 1h 5m)

- [ ] G1. Write README, variables reference and migration guide (Depends on: F4 | Est: 45m)
  - Context: Teams switch from MirraGamesTemplate and the YouTube template by changing only the template name and setting `YOUTUBE_PLAYABLES`.
  - Scope & Entry: `Scope: repository root`, `Entry: README.md`, `Documentation/VARIABLES.md` (new)
  - Action: README with install (copy `UnityTemplate/` to `Assets/WebGLTemplates/DreamsTemplate/`), supported versions and browsers, portal modes, logo override note, loader API for games; variables reference with defaults; migration steps and the Invariant 25 follow-up list.
  - Verify: every variable used in `UnityTemplate/index.html` appears in `Documentation/VARIABLES.md` and the reverse (scripted grep diff is empty); the Markdown check passes.

- [ ] G2. Write the changelog and open the pull request (Depends on: G1 | Est: 20m)
  - Context: Release notes and review entry point.
  - Scope & Entry: `Scope: repository root`, `Entry: CHANGELOG.md`, `Documentation/Changelogs/DreamsTemplateWebGL-1.0.0.md` (new)
  - Action: Changelog index and release file with `What's new` and `Known issues` (including the logo override and the Invariant 25 follow-ups); push `feature/dreams-template` and open the pull request when the owner asks.
  - Verify: the changelog file passes the Markdown check; the pull request shows the full diff with no ignored artifact committed.
