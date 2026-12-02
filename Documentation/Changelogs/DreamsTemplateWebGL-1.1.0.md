### What's new

1. An optional parallax scene from two images, set by PARALLAX_BACKGROUND and PARALLAX_FOREGROUND: a background and a foreground behind the dark veil. As the build loads, the camera pushes in and arcs around the scene, the foreground growing and sliding twice as far as the background, like a dimmed trailer behind the loader.
2. The images never slow the game: they load after the loader is on screen with low priority, fade in only once decoded, cover any screen and orientation without stretching, and fade out with the loader before they leave memory. A missing file is skipped with one console warning. Without the variables the template requests nothing extra.
3. A static halftone of dots replaces the field of game icons: specks at the top grow into bold dots at the bottom, barely visible and never moving. A darker veil keeps the logo and the bar in front.
4. A parallax guide with the image spec, ffmpeg commands for WebP files of at most 50 KiB, and a prompt that has an agent render both images from the game's own scenes, install them and check the build.
5. Verified on a real game, Soccer Dash, built with and without Decompression Fallback, in Chrome, Firefox and Safari's engine.
6. Two README recordings: the plain template and Soccer Dash with its scene.

### Known issues

1. Unity 6.6 progressive asset loading starts only without Decompression Fallback. Unity names the progressive data files after their URLs and strips only .gz and .br, so this affects every template, Unity's own included.
2. The Dreams logo shows by default. Portals that allow no studio logo on the loading screen need SHOW_LOGO set to false.
3. Builds with threads are not covered by the tests, since they need cross-origin isolation headers.
4. Unity 6.7 is not verified yet.
5. Player Settings can list PRIMARY_DATA_FILES and SECONDARY_DATA_FILES, and PROGRESSIVE_ASSET_LOADING before Unity 6.6, as empty fields. Leave them empty: Unity's own values win, and its built-in templates show the same fields.
6. YouTube builds need a build step that zips the .data and .wasm files. With Unity 6.6 progressive loading every listed data file needs its zip too; a missing zip falls back to the plain file and the browser logs one 404 for it.
7. Inside a cross-origin frame without the fullscreen permission, Safari reports fullscreen errors from Unity's engine. Portals grant it with allow="fullscreen".
8. The WebKit build for Windows used by the tests has no Web Audio, so a game with sound logs a Unity audio error there. Safari on macOS and iOS plays it normally.
