### Template variables

Custom variables appear as fields in Player Settings > Resolution and Presentation once the template is selected there. Every field is optional: an empty field keeps the default. Unity passes values as text, so booleans are `true` or `1` in any letter case, and ratios are a number (`1.7778`) or a fraction (`16/9`, `16:9`).

| Variable | Default | Effect |
| --- | --- | --- |
| `YOUTUBE_PLAYABLES` | off | YouTube Playables mode: the YouTube SDK is the first script, `.data` and `.wasm` load from `<file>.zip`, the YouTube pause, audio and lifecycle rules apply, and the loader waits for `gameReady` |
| `CRAZYGAMES_SDK` | off | Loads the CrazyGames SDK v3 as the first script. Ignored when `YOUTUBE_PLAYABLES` is on |
| `GAMEDISTRIBUTION_GAME_ID` | none, or the `Game Id` of the Toolkit with MirraSDK 5.2.11 or newer | Game ID from the GameDistribution developer panel. On GameDistribution pages an interstitial plays while the build downloads, see [USAGE.md](USAGE.md); other pages ignore it. Ignored when `YOUTUBE_PLAYABLES` is on |
| `SHOW_LOGO` | shown | `false` hides the Dreams logo; the progress bar moves to the screen center |
| `LOADER_WAITS_FOR_GAME` | off | The loader stays until the game calls `window.pageLoader.hide()`, with content progress from `setContentProgress` |
| `PAGE_TITLE` | Product Name | Page title |
| `PORTRAIT_ONLY` | off | Phones held in landscape show the rotate icon |
| `LANDSCAPE_ONLY` | off | Phones held in portrait show the rotate icon. Setting both locks disables both |
| `MOBILE_PORTRAIT_ASPECT_RATIO` | full screen | Play area ratio on a phone or tablet in portrait |
| `MOBILE_LANDSCAPE_ASPECT_RATIO` | full screen | Play area ratio on a phone or tablet in landscape |
| `DESKTOP_ASPECT_RATIO` | full screen | Fixed play area ratio on desktop |
| `DESKTOP_MAX_ASPECT_RATIO` | 2 | Widest desktop play area when `DESKTOP_ASPECT_RATIO` is empty; `0` removes the cap |
| `MATCH_WEBGL_TO_CANVAS_SIZE` | Unity default (on) | `false` stops Unity from sizing the render target to the canvas |
| `AUTO_SYNC_PERSISTENT_DATA_PATH` | on | Any value other than `true` or `1` turns off the automatic save of `Application.persistentDataPath` |
| `DEVICE_PIXEL_RATIO` | device ratio | A positive number sets the render pixel ratio, for example `1` on slow phones; anything else keeps the device ratio |
| `PARALLAX_BACKGROUND` | none | Path of the parallax background image, relative to `index.html`, for example `TemplateData/Background.webp`, see [PARALLAX.md](PARALLAX.md) |
| `PARALLAX_FOREGROUND` | none | Path of the parallax foreground image with transparency, for example `TemplateData/Foreground.webp` |

The rotate icon never shows on desktop, in YouTube mode, or on pages of `gamepix.`, `crazygames.`, `yandex.` or an `app-id=` address, which forbid it or show their own.

### Unity variables the template reads

These are Unity's own build variables. The template reads each one only when the running editor defines it, so one template serves 2022.3 to 6.x.

| Variable | Use |
| --- | --- |
| `PRODUCT_NAME` | Page title fallback and loader config |
| `COMPANY_NAME` | Loader config |
| `PRODUCT_VERSION` | Loader config |
| `LOADER_FILENAME` | Unity loader script |
| `DATA_FILENAME` | Data file when progressive asset loading is off |
| `FRAMEWORK_FILENAME` | Framework script |
| `CODE_FILENAME` | WebAssembly file |
| `USE_WASM` | Adds the WebAssembly file |
| `USE_THREADS` | Adds the worker script (2022.3 to 6.4) |
| `WORKER_FILENAME` | Worker script with threads |
| `SYMBOLS_FILENAME` | Debug symbols file when present |
| `PROGRESSIVE_ASSET_LOADING` | Unity 6.6 progressive asset loading |
| `PRIMARY_DATA_FILES` | Data files needed before start (6.6) |
| `SECONDARY_DATA_FILES` | Data files loaded after start (6.6) |
| `DEVELOPMENT_PLAYER` | Keeps `console.log` in YouTube development builds |

Player Settings may also list `PROGRESSIVE_ASSET_LOADING` (2022.3 to 6.5), `PRIMARY_DATA_FILES` and `SECONDARY_DATA_FILES` as empty fields. Leave them empty: Unity's own values win at build time, and its built-in templates show the same fields.

### Batch builds

Unity passes a custom variable to the template only after its name is registered for the project, which the Player Settings window does when the template is selected there. A project that never opened that window builds with every default. A build script that sets values registers the names first:

```csharp
var keys = typeof(PlayerSettings).GetProperty("templateCustomKeys", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static);
var registered = (string[])keys.GetValue(null) ?? new string[0];
keys.SetValue(null, registered.Union(new[] { "YOUTUBE_PLAYABLES", "SHOW_LOGO" }).ToArray());
PlayerSettings.SetTemplateCustomValue("YOUTUBE_PLAYABLES", "true");
PlayerSettings.SetTemplateCustomValue("SHOW_LOGO", "false");
```

`PlayerSettings.SetTemplateCustomValue` ignores a name that is not registered, and registration keeps values set earlier.
