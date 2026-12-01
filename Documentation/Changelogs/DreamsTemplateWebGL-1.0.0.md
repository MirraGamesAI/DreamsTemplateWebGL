### What's new

1. One Dreams-branded WebGL template for Unity 2022.3 LTS to Unity 6, verified on 2022.3.62f3, 6000.0.85f1, 6000.3.27f1, 6000.5.11f1 and 6000.6.7f1 in Chrome, Firefox and Safari's engine.
2. A calm, text-free loading screen: the Dreams logo assembles as its star flies in, a dark field of game icons drifts closer with the download, and the progress bar glows and creeps so a long engine start never looks frozen.
3. YouTube Playables mode in one setting: the YouTube SDK loads first, zipped build files download with retries and a bundled decoder, the YouTube pause and mute rules apply from the first frame, and firstFrameReady and gameReady are sent once each, in order.
4. CrazyGames mode in one setting: the CrazyGames SDK loads first, and the game still starts when an ad blocker stops it.
5. Same-frame layout on every resize and rotation: aspect ratio locks per device, a desktop width cap, notch-safe insets, and a rotate hint only where the portal allows one.
6. No scrolling, zooming, text selection, image dragging, context menus or popups, inside the game or on the portal page around it; Escape and text fields keep working.
7. A resilient start: blocked browser storage, blocked portal SDKs, failed downloads with a reload icon, and runtime errors that never cover a running game.
8. Light on the device: 19 KB gzip for the whole page, animations on the compositor only, and nothing animating once the game shows.
9. Variable names compatible with MirraGamesTemplate, and the window names of the YouTube Playables template kept, so existing projects switch by selecting the new template.

### Known issues

1. Unity 6.6 progressive asset loading starts only without Decompression Fallback. Unity names the progressive data files after their URLs and strips only .gz and .br, so this affects every template, Unity's own included.
2. The Dreams logo shows by default. Portals that allow no studio logo on the loading screen need SHOW_LOGO set to false.
3. Builds with threads are not covered by the tests, since they need cross-origin isolation headers.
4. Unity 6.7 is not verified yet.
5. Player Settings can list PRIMARY_DATA_FILES and SECONDARY_DATA_FILES, and PROGRESSIVE_ASSET_LOADING before Unity 6.6, as empty fields. Leave them empty: Unity's own values win, and its built-in templates show the same fields.
6. YouTube builds need a build step that zips the .data and .wasm files. With Unity 6.6 progressive loading every listed data file needs its zip too; a missing zip falls back to the plain file and the browser logs one 404 for it.
7. Inside a cross-origin frame without the fullscreen permission, Safari reports fullscreen errors from Unity's engine. Portals grant it with allow="fullscreen".
