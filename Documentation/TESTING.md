### Testing

Every check runs in Chromium (the installed Chrome), WebKit (the Playwright build) and Firefox (the installed Firefox), through `playwright-core` from `Tests/package.json`. Install once with `npm ci` in `Tests/`. `BROWSERS=chromium` limits a run to some engines.

### Harness without Unity

`Tests/Harness/serve.mjs` preprocesses `UnityTemplate/index.html` the way Unity does, failing on an undefined variable like Unity, and serves a scripted fake engine, so the loading screen can be checked in seconds. Upper-case query keys set template variables (`?SHOW_LOGO=false`), lower-case keys drive the fake engine (`stall`, `fail`, `hideAfter`, `revalidate`, `speed`, `nozip`, `nonce`) and the GameDistribution mock (`gdAd`, `gdReady` and the others listed in `gdsdk-mock.js`).

```bash
node Tests/Harness/serve.mjs --port 8123
node Tests/Harness/checks.mjs shell background logo cutout progress liveness boot guards layout youtube resilience parallax preroll
```

| Check | Covers |
| --- | --- |
| `shell`, `background`, `logo`, `cutout` | Page structure, the still dot grid, logo and the comet intro landing exactly on the brand icon; the template version matches the newest one in `CHANGELOG.md` and shows only on the loading screen |
| `progress`, `liveness` | Monotonic bar, stall creep, waits, failures, a 304 cache revalidation, safety timeout, the glow beat during stalls |
| `boot` | Template variables in Unity's config, engine notices as warnings, error handling, the alert guard |
| `guards` | No scroll, zoom, selection, drag or context menu; text fields and Escape keep their defaults |
| `layout` | Ratio boxes in the frame of every resize, the rotate icon and the portals that forbid it |
| `youtube` | Pause, audio and input gates, zipped files under a script nonce, call order, progressive files |
| `resilience` | No long tasks, blocked portal SDKs, offline failure and retry |
| `parallax` | Images only with their variables, decoded before they fade in, covering every ratio, moving with progress, removed after the loader |
| `preroll` | The GameDistribution ad over the download, the engine held until it ends, every way an ad can fail, later ads of a game SDK, one SDK copy with another GameDistribution snippet in the page, no SDK on other pages, a YouTube page unchanged by the field and with the YouTube SDK first |

### Unity builds

`Tests/UnityProject/` holds the sources of a small test project. `Tests/Tools/build-matrix.mjs` creates a project copy per installed editor under `Tests/Builds/`, copies the template in, builds the scenarios in batch mode and zips YouTube files the way the YouTube build step does.

```bash
node Tests/Tools/build-matrix.mjs --version 2022.3.62f3,6000.6.7f1 --scenario universal,youtube
node Tests/Tools/smoke-build.mjs Tests/Builds/6000.6.7f1/universal Tests/Builds/6000.6.7f1/youtube
node Tests/Tools/browser-checks.mjs layout youtube stress preroll
node Tests/Tools/size-budget.mjs
```

Scenarios: `universal`, `uncompressed`, `logo-off`, `wait`, `portrait`, `gamedistribution`, `youtube`, `progressive`, `youtube-progressive` and `unregistered` (a project that never registered the variables). `smoke-build.mjs` loads builds and drives real input; `browser-checks.mjs` checks the layout against Unity's render size, the YouTube lifecycle and the GameDistribution preroll on the real engine, and hard conditions such as pixel ratio 3, a 0x0 frame, blocked storage and an offline engine download.

### Media

`node Tests/Tools/render-thumbnail.mjs` renders `UnityTemplate/thumbnail.png`. `node Tests/Tools/render-fixtures.mjs --ffmpeg <path>` draws the parallax test images in `Tests/Harness/fixtures/`. `node Tests/Tools/record-preview.mjs --ffmpeg <path>` records `Documentation/Media/preview.mp4` and `preview.gif` from a real build.
