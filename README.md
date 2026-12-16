### About DreamsTemplateWebGL

One Dreams-branded Unity WebGL template for every portal, from Unity 2022.3 LTS to Unity 6.

![The plain loading screen: the Dreams logo assembles over the dots, the bar fills and the game starts](Documentation/Media/preview.gif)

A calm, wordless loading screen: the Dreams logo assembles as its star flies in, a faint halftone of dots grows toward the bottom of the dark theme, and a bar in the logo colors shows the progress and stays visibly alive during long engine starts. The page adapts to every resize and rotation in the same frame and passes the template-owned items of the WebGL publishing checklist. YouTube Playables, CrazyGames and a GameDistribution preroll are one setting each.

![The same loader over a scene from Soccer Dash: the goal slides one way while the ball grows and slides the other](Documentation/Media/preview-soccer-dash.gif)

A game can add its own moving scene: a background and a foreground image behind a dark veil. As the build loads, the camera pushes in and arcs around the scene, like a dimmed trailer. The first recording shows the plain template, the second Soccer Dash with its scene. Both as video: [preview.mp4](Documentation/Media/preview.mp4) and [preview-soccer-dash.mp4](Documentation/Media/preview-soccer-dash.mp4).

### Features

1. One template for Unity 2022.3 to 6.x
2. YouTube Playables mode in one setting
3. GameDistribution preroll while the game loads
4. Same-frame layout on resize and rotation
5. Calm progress that never looks frozen
6. Optional parallax scene from two images
7. No scroll, zoom, selection or popups
8. Survives blocked storage and failed SDKs
9. 20 KB gzip, no animation after load
10. Template version readable in every build

Detailed about variables - see [VARIABLES.md](Documentation/VARIABLES.md), in Russian [VARIABLES-russian.md](Documentation/VARIABLES-russian.md). Detailed about the parallax scene - see [PARALLAX.md](Documentation/PARALLAX.md), in Russian [PARALLAX-russian.md](Documentation/PARALLAX-russian.md).

### Performance

The page a universal build requests from the template is 67 KB, or 20 KB with gzip: `index.html` with inline icons, one stylesheet, one script and the favicon. YouTube mode adds 8 KB gzip, and a 3 KB decoder only on browsers without `deflate-raw`; a GameDistribution game ID adds 3 KB. Animations use only `transform` and `opacity`, with no per-frame script; the first paint takes about 0.35 s, no long task comes from the template, and no animation runs after the loader leaves.

Measured on Windows 11 with local builds: 1.7 to 3.5 s from opening the page to a running scene, in Chrome, Firefox and WebKit, on Unity 2022.3 to 6.6.

### Requirements

1. Unity 2022.3 LTS or newer, WebGL build support
2. Chrome or Edge 80+, Firefox 78+, Safari 15+, Samsung Internet 13+
3. For YouTube Playables: a build step that zips `.data` and `.wasm`

### Limitations

1. Unity 6.6 progressive asset loading starts only without Decompression Fallback, a Unity issue with any template
2. Builds with threads are not covered by the tests; they need cross-origin isolation headers
3. Unity 6.7 is not yet verified; 2022.3.62f3, 6000.0.85f1, 6000.3.27f1, 6000.5.11f1 and 6000.6.7f1 are
4. The Dreams logo shows by default; portals that allow no studio logo need `SHOW_LOGO` set to `false`

### How to install

1. Copy the contents of `UnityTemplate/` to `Assets/WebGLTemplates/DreamsTemplate/` in the Unity project.
2. Select DreamsTemplate in Player Settings > Resolution and Presentation > WebGL Template.

### How to use

Build as usual. Every setting is an optional field under the template in Player Settings: `YOUTUBE_PLAYABLES`, `CRAZYGAMES_SDK` or `GAMEDISTRIBUTION_GAME_ID` for a portal, the aspect ratio and orientation fields for the play area, `SHOW_LOGO` for the logo. Empty fields keep the defaults, and a project moving from MirraGamesTemplate keeps its values, since the names are the same.

A game that loads content after the engine starts sets `LOADER_WAITS_FOR_GAME` to `true`, reports its progress and hides the loader when it is playable:

```javascript
window.pageLoader.setContentProgress(0.5);
window.pageLoader.hide();
```

Detailed about usage - see [USAGE.md](Documentation/USAGE.md), in Russian [USAGE-russian.md](Documentation/USAGE-russian.md). Detailed about testing - see [TESTING.md](Documentation/TESTING.md).
