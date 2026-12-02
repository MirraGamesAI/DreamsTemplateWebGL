### Dreams Template 1.1.0 Plan

- Status: Complete (11/11 tasks complete)
- Total Estimate: 9h 30m (Remaining: 0m)
- Goal: A calmer, more immersive loading screen. The Material icon field gives way to a static, barely visible dot grid, and a project can add an optional parallax pair of images, a background and a foreground, that sit behind the dark overlay and drift with progress. Without images the template stays the quick, simple page of 1.0.0, with no extra request and no console line. Verified on the real game soccer-dash, built with and without Decompression Fallback.

### Stack

- Same as `dreams-template-1.0.0.md`: static ES2017 and CSS in `UnityTemplate/`, the harness in `Tests/Harness/`, the Unity rig and browser tools in `Tests/Tools/`, Chromium, WebKit and Firefox through `playwright-core` 1.65.1, Unity editors 2022.3.62f3 to 6000.6.7f1.
- Images for tests are drawn by script; ffmpeg 9.1 at `D:/ffmpeg-9.1-full_build/bin/ffmpeg.exe` encodes WebP fixtures and the preview media.
- soccer-dash (`D:/github-mirragames/soccer-dash/UnityProject`, Unity 2022.3.62f3, MirraSDK5 from git) is copied to `Tests/Builds/soccer-dash/` and built there by a subagent.

### Locked Decisions and Invariants

1. Background without images: the dark theme and its soft glows stay; the Material icon layers and their symbols are removed; a static dot grid replaces them. Dots are small and faint, light on dark, drawn by CSS alone (one `radial-gradient` tile), and fade in toward the bottom like a halftone. Nothing in the background moves (owner 2026-12-02: the dots may stay still, like the logo layer). Final dot size, spacing and opacity are tuned in a review with the owner.
2. Parallax is opt-in through two template variables, `PARALLAX_BACKGROUND` and `PARALLAX_FOREGROUND`, each a path relative to `index.html`, for example `TemplateData/Background.webp`. Empty means no image and no request, so a build without images has no 404 and no console line. Either variable works alone.
3. Template variable values arrive intact, whatever their characters: A1 built `16:9`, `Soccer-Dash!` and `TemplateData/Back-ground.webp` on 2022.3.62f3 and 6000.6.7f1, and the pages hold them unchanged. The `argumentPattern` check of Unity's `Preprocess.js` covers Unity's own arguments, not custom values. Image file names are free; the 1.0.0 docs stand.
4. Images: any format the browsers show; recommended WebP (alpha for the foreground), at most 50 KiB each, 1280x720 for a landscape game or 720x1280 for a portrait one. They cover the view like `object-fit: cover`: the ratio never changes, nothing is squeezed, the screen is always covered; key content sits in the central square so portrait and landscape crops keep it.
5. Layer order, back to front: background image, foreground image, the theme veil (the theme color at about 55% opacity plus the glows, so the images show at 45% or less), the dot grid, the loader. The veil hides low image quality on large screens.
6. Loading: images start after the first loader paint with low fetch priority, so they never delay the loader or the engine download; each is decoded (`HTMLImageElement.decode`) before it fades in over about 600 ms, so it never draws top to bottom. A missing or broken image is skipped with one `console.warn`.
7. Motion: transform only, through CSS transitions on progress updates like the 1.0.0 layers, no per-frame script. The background pushes in slowly and the foreground faster, which gives the depth; both keep at least 4% overscan, so an edge never shows. Final scales are tuned in a review. With reduced motion the images fade in and do not move.
8. When the loader leaves, the images fade out with it and are removed, freeing their memory; the theme and the dots stay behind letterbox areas. After hide `document.getAnimations().length` stays 0.
9. YouTube mode: the images are same-origin files and load as in universal mode; they are not zipped.
10. Size budget of 1.0.0 holds: universal template files at most 72 KB and 24 KB with `gzip -9`.
11. soccer-dash is never built in the owner's checkout (it holds uncommitted work); the subagent copies `UnityProject` with its `Library` to `Tests/Builds/soccer-dash/Project`.
12. Rejected: a canvas-drawn halftone (per-resize cost for a static texture); fixed image file names plus one switch (variables keep names free and requests explicit); PNG as the recommended format (a 1280x720 picture in PNG is usually 0.5 to 1.5 MB).

### Scoped File Map

- Template: `UnityTemplate/index.html` (variables, sprite), `UnityTemplate/TemplateData/template.css` (dots, veil, parallax layers), `UnityTemplate/TemplateData/template.js` (`createBackground` becomes the parallax controller).
- Harness: `Tests/Harness/checks.mjs` (`background` rewritten, `parallax` new), `Tests/Harness/serve.mjs` (fixture images), `Tests/Harness/fixtures/` (new).
- Docs: `Documentation/PARALLAX.md` (new: image spec and the agent prompt), `Documentation/VARIABLES.md`, `Documentation/USAGE.md`, `README.md`, `CHANGELOG.md`, `Documentation/Changelogs/DreamsTemplateWebGL-1.1.0.md`.

### A. Background (Independent | Est: 2h)

- [x] A1. Confirm Unity's value rule with a real build (Independent | Est: 30m)
  - Context: Invariant 3; the 1.0.0 docs may promise values Unity rejects.
  - Scope & Entry: `Scope: Tests/UnityProject/`, `Entry: Assets/Editor/TemplateBuild.cs`
  - Action: Build once with `DESKTOP_ASPECT_RATIO` `16:9`, once with `PAGE_TITLE` `Soccer-Dash!` and once with `TemplateData/Back-ground.webp` in a variable, then with `TemplateData/Background.webp`.
  - Verify: the log shows which values fail with `Invalid preprocessor argument`; the docs follow the result.
  - Note: No value fails. All 6 builds succeed on both editors and keep the values unchanged in `index.html`; Invariant 3 is rewritten. The probe ran in the ignored test project copies and was removed.

- [x] A2. Replace the icon field with the dot grid (Depends on: A1 | Est: 1h)
  - Context: Invariant 1.
  - Scope & Entry: `Scope: UnityTemplate/`, `Entry: index.html` (sprite), `TemplateData/template.css`, `TemplateData/template.js`
  - Action: Remove the five icon symbols, the pattern layers and their progress scaling; add the dot layer.
  - Verify: `checks.mjs background` (rewritten): the dot layer covers the viewport at 6 sizes, runs no animation or transition, sits under the loader; the template asks for no icon; size budget passes.
  - Note: Done. Three CSS layers on `.dreams-dots` (dot radius 0.8, 1.3 and 1.8 px on a 14 px grid, white at 7 to 7.5% alpha, masks fading each larger step in further down) over `.dreams-veil` (glows plus obsidian at 55%) over a plain obsidian base. Sprite down to the refresh and rotate icons. `checks.mjs background` rewritten and passing in 3 engines: veil and dots cover 6 sizes, no animation or transition, dots measurably visible in both lower corners, no icon symbol, no image request. Universal files 64.3 KB, 19.0 KB gzip.

- [x] A3. Review the dots with the owner (Depends on: A2 | Est: 30m)
  - Context: Invariant 1, final values.
  - Scope & Entry: `Scope: UnityTemplate/TemplateData/template.css`
  - Action: Show the harness in the browser pane at desktop and phone sizes; tune size, spacing, opacity and fade.
  - Verify: the owner approves.
  - Note: Approved 2026-12-02 after two rounds: dots halved twice (now 2.5 to 2.4% white), so the logo and bar lead.

### B. Parallax (Depends on: A | Est: 3h)

- [x] B1. Add the parallax layers (Depends on: A3 | Est: 1h 30m)
  - Context: Invariants 2, 4 to 9.
  - Scope & Entry: `Scope: UnityTemplate/`, `Entry: index.html`, `TemplateData/template.js`, `TemplateData/template.css`
  - Action: Two variables in the inline config; image layers under the veil; lazy decode and fade-in; progress transforms; removal after hide.
  - Verify: B2.
  - Note: Done ahead of the review so dots and motion are reviewed together. `createBackground` loads each configured image after two animation frames or 300 ms with `fetchPriority` low, waits for `decode()` (falls back to `onload`), inserts the background first and the foreground right under the veil, then fades in. Transform per progress: background `translateY(1% to 0) scale(1.05 to 1.1)`, foreground `translateY(3% to 0) scale(1.08 to 1.18)`; reduced motion keeps the start values. `.dreams-loader-leaving` fades the images in 0.4 s; `dispose()` removes them.

- [x] B2. Check parallax in the harness (Depends on: B1 | Est: 1h)
  - Context: Proves the invariants in 3 engines without Unity.
  - Scope & Entry: `Scope: Tests/Harness/`, `Entry: checks.mjs` (`parallax`), `fixtures/` (new)
  - Action: Scripted WebP fixtures (a landscape background, a transparent foreground, a portrait pair); cases: no variables, both images, one image, a missing file, reduced motion.
  - Verify: without variables no image request; with images each covers the viewport at 6 aspect ratios with its natural ratio kept; scales follow progress and never leave the overscan; fade-in starts only after decode; images are gone after hide with 0 animations; a missing file gives one warning and the page still loads; 0 console errors in the other cases.
  - Note: Done. Fixtures from `node Tests/Tools/render-fixtures.mjs --ffmpeg <path>` (flat test art, 2 to 5 KiB each). `checks.mjs parallax` passes in 3 engines: order under the veil, fade-in only after decode, cover with `object-fit: cover` and the transformed box covering the viewport at 1280x720, 390x844, 2560x1080, 800x800 and 844x390 at progress 0 and 1, scales growing with the foreground moving more, at least 4% overscan, images gone and 0 animations after hide, one warning for a missing file, no image request without variables. Reduced motion is checked where emulated (not in Playwright Firefox). A mutation without overscan or removal fails it.

- [x] B3. Review the motion with the owner (Depends on: B2 | Est: 30m)
  - Context: Invariant 7, final values.
  - Action: Show a slowed load with the fixtures; tune scales and veil opacity.
  - Verify: the owner approves.
  - Note: Approved 2026-12-02 after two rounds: the veil went from 55% to 66% to 75%, so the images show at about a quarter of their brightness, like a dimmed trailer behind the loader.

### C. Docs (Depends on: B | Est: 1h)

- [x] C1. Write the parallax guide and the agent prompt (Depends on: B3 | Est: 1h)
  - Context: Owner request: a prompt that makes an agent create the two images for a selected project.
  - Scope & Entry: `Entry: Documentation/PARALLAX.md` (new), `Documentation/VARIABLES.md`, `Documentation/USAGE.md`, `README.md`
  - Action: Image spec, file placement, variables, the agent prompt, the corrected value rule.
  - Verify: Markdown and text checks pass; every variable of `index.html` appears in `VARIABLES.md`.
  - Note: Done. `Documentation/PARALLAX.md` holds the behavior, the image spec, install, ffmpeg commands and the agent prompt (render from the game's own scenes in batch mode, transparent foreground, WebP at most 50 KiB, variables set through `templateCustomKeys`). 31 variables match both ways. `serve-folder.mjs` now sends `Content-Encoding` for `.br` and `.gz`, and `smoke-build.mjs` accepts a real game without the test probe (at least 20 animation frames in 1 s after the loader).

### D. Real Game (Depends on: C | Est: 2h)

- [x] D1. Build soccer-dash with and without images (Depends on: C1 | Est: 2h)
  - Context: Owner request; Invariant 11.
  - Scope & Entry: `Scope: Tests/Builds/soccer-dash/` (ignored)
  - Action: A subagent copies the project, follows the agent prompt to create the images, installs the current template, and builds four variants: Decompression Fallback on and off, each with and without images.
  - Verify: all four start in Chromium, WebKit and Firefox with 0 console errors; the image variants show the images; the plain variants make no image request.
  - Note: Unity built the two image variants (`fallback`, `brotli`); the plain variants are copies with both variables empty in `index.html`, the exact output of empty fields. Chromium and Firefox: 0 console errors in all four, 2 image requests with images and 0 without, the images removed after load. WebKit for Windows has no Web Audio, so it logs Unity's `Loading FSB failed` for the game's music in every variant; the template part passes there too.
  - Note: The owner saw no motion at first: progress moved the layers about 40 px. Now the camera pushes in and arcs (background 1.14 to 1.2, 4% left, 2% up; foreground 1.16 to 1.4, 8% right, 4% up), every edge at least 4% outside the view. The parallax check holds the loader's own progress, which had re-applied 70% over the test's 0%.
  - Note: Owner approved dots that grow from specks to bold dots at the bottom. A mask on `.dreams-dots` also masks its pseudo-element layers, so it stays opaque wherever they show.

### E. Release (Depends on: D | Est: 1h 30m)

- [x] E1. Run the matrix and the checks (Depends on: D1 | Est: 45m)
  - Verify: every harness check in 3 engines; `build-matrix.mjs` and `smoke-build.mjs` on 2022.3.62f3 and 6000.6.7f1; `size-budget.mjs`.
  - Note: 16 builds succeeded (progressive scenarios exist only on 6000.6); smoke 48 of 48; harness 36 of 36; `browser-checks.mjs layout youtube stress` 18 of 18; universal 64.9 KB, 19.2 KB gzip.

- [x] E2. Re-record the preview and write the changelog (Depends on: E1 | Est: 30m)
  - Verify: the preview shows the dots; `CHANGELOG.md` and `DreamsTemplateWebGL-1.1.0.md` pass the Markdown check.

- [x] E3. Pull request and release v1.1.0, when the owner asks (Depends on: E2 | Est: 15m)
  - Verify: release `v1.1.0` on tag `1.1.0` is Latest.
  - Note: The owner asked on 2026-12-02 ("wrap it up into a 1.1.0"), which authorizes the pull request, squash merge, tag and release end to end. The README shows two recordings: the plain template and Soccer Dash with its scene.
