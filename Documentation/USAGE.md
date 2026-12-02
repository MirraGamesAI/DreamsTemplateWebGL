### Install

1. Copy the contents of `UnityTemplate/` to `Assets/WebGLTemplates/DreamsTemplate/` in the Unity project. The `.meta` files keep fixed GUIDs, so the copy imports without changes.
2. In Player Settings > Resolution and Presentation, select the DreamsTemplate WebGL template. Its variables appear below the template list, see [VARIABLES.md](VARIABLES.md).
3. Build for WebGL. Any compression setting works, including Decompression Fallback for hosts that send no compression headers.

### Loading screen and the game

The loader shows at once: the Dreams logo assembles over a faint, still halftone of dots, and the bar under the logo follows the download (85%) and the engine start (15%). While nothing moves for more than a second, the bar glows and a light glides along it, so a slow phone never looks frozen. By default the loader leaves when the engine runs. Two optional images, set by `PARALLAX_BACKGROUND` and `PARALLAX_FOREGROUND`, add a moving scene of the game behind the loader, see [PARALLAX.md](PARALLAX.md).

A game that needs time after the engine starts sets `LOADER_WAITS_FOR_GAME` to `true` and reports its own progress; the bar then splits 60% download, 10% engine and 30% game content. If the game never calls `hide()`, the loader leaves 180 seconds after the engine started. A `.jslib` plugin in the project:

```javascript
mergeInto(LibraryManager.library, {
    LoaderProgress: function (value) {
        if (window.pageLoader) window.pageLoader.setContentProgress(value);
    },
    LoaderHide: function () {
        if (window.pageLoader) window.pageLoader.hide();
    }
});
```

The C# side declares them with `[DllImport("__Internal")]`, reports values from 0 to 1 while the first scene loads, and calls `LoaderHide()` once the game is playable. `window.pageLoader` also has `setStage(stage, value)` for `download`, `engine` and `content`, `fail()` and `state()`. A load failure shows a reload icon; a runtime error after the start is logged and never covers the running game.

### YouTube Playables

Set `YOUTUBE_PLAYABLES` to `true`. The template then:

1. Loads `https://www.youtube.com/game_api/v1` as the first script, and nothing else from another domain.
2. Downloads `Build/<name>.data.zip` and `Build/<name>.wasm.zip` with retries and unpacks them in the browser, with a bundled decoder where `DecompressionStream` lacks `deflate-raw`. A build without the zips uses the plain files.
3. Sends `firstFrameReady` once the loader is on screen, and hides the loader when the game calls `ytgame.game.gameReady()`.
4. Follows the YouTube pause and audio state from the first frame: input, the main loop, audio and new requests wait during a pause, and every sound plays through a master volume that YouTube mutes.
5. Adds the page nonce to every script it creates, reports load and runtime errors through `ytgame.health.logError()`, and silences `console.log`, `info` and `debug` in release builds.

The zips come from a build step that replaces `Build/<name>.data` and `Build/<name>.wasm` with single-file zip archives named `<file>.zip`, such as the MirraSDK YouTube Playables build processor. With Unity 6.6 progressive asset loading, every listed data file is zipped the same way.

SDKs and games read the pause state from `window.playablesLifecycle` instead of subscribing to `ytgame.system` themselves, so one owner holds the state from the first byte, including a preroll that starts before the game code loads. Contract version 2:

| Member | Behavior |
| --- | --- |
| `contractVersion` | `2`. Older templates have no field; treat them as version 1. |
| `isPaused()` | Current YouTube pause state. |
| `isAudioEnabled()` | Current YouTube audio state. |
| `addPauseListener(listener)` | Calls `listener(isPaused)` at once with the current state and again on every change; returns a function that removes it. A throwing listener never stops the others. |
| `history()` | The last 50 host events (`pause`, `resume`, `audio`) with `performance.now()` times and whether each one changed the state, for QA logs. |

Resume the game only when `addPauseListener` reports `false`, never from page visibility or focus.

### CrazyGames

Set `CRAZYGAMES_SDK` to `true` to load the CrazyGames SDK v3 as the first script. The game starts even when an ad blocker stops the SDK.

### Logo

The Dreams logo is shown by default. Set `SHOW_LOGO` to `false` where a portal allows no studio logo on the loading screen; the bar then sits in the center.

### Moving from the earlier templates

1. MirraGamesTemplate: select DreamsTemplate instead. Every variable keeps its name and meaning; `SHOW_DIAGNOSTICS` is ignored, and the diagnostics overlay, PWA manifest and PNG images are gone.
2. YouTube Playables template: select DreamsTemplate and set `YOUTUBE_PLAYABLES` to `true`. The zip build step stays as it is.

The template works without any SDK and keeps the names games and SDKs rely on: the canvas id `unity-canvas`, `window.unityGameInstance`, `window.pageLoader`, `window.playablesLifecycle` and `window.mirraYouTubeFirstFrameSent`.

### Page rules

The page never scrolls, zooms, selects text, drags images or opens a context menu, inside the game frame or on the portal around it; text fields keep their keys and selection, and Escape is never blocked. When browser storage is blocked, saves live in memory for the session. The play area keeps its ratio, avoids the notch and follows resizes and rotation in the same frame.
