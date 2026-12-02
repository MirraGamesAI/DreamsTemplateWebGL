### Parallax backdrop

A game can give the loading screen a moving scene of its own: a background image and a foreground image behind the dark veil, the dots and the logo. As the build loads, the camera pushes in and arcs around the scene: the background slides one way, the foreground grows and slides twice as far the other way, which gives depth, like a dimmed trailer behind the loader. Both images are optional and independent; without them the template requests nothing and shows its plain dark theme.

### How it behaves

1. The images load after the loader is on screen, with low priority, so they never delay the game download. Each one is fully decoded before it fades in over 0.6 s, so it never draws from top to bottom.
2. Each image covers the whole view at any size and orientation. Its ratio never changes: it is cropped from the center, never squeezed or stretched.
3. The veil keeps them at about a quarter of their brightness, which also hides compression and upscaling on large screens.
4. Progress moves them: the background scales from 1.14 to 1.2, slides 4% to the left and rises 2%; the foreground scales from 1.16 to 1.4, slides 8% to the right and rises 4%. Every edge stays at least 4% outside the view. With reduced motion they stay still at their start.
5. When the game shows, they fade out with the loader and are removed from memory.
6. A missing or broken file is skipped with one console warning; the page still loads.

### Image spec

| Property | Background | Foreground |
| --- | --- | --- |
| Content | The world of the game: a wide environment shot | The action: hero, ball, vehicle or effect close to the camera |
| Transparency | Opaque | Transparent around the subject |
| Size | 1280x720 for a landscape game, 720x1280 for a portrait one | Same as the background |
| File | WebP recommended, at most 50 KiB | WebP with alpha recommended, at most 50 KiB |
| Composition | Key content in the central square, nothing that needs reading; the move always shows 10% to 92% of the picture across and down | Subject toward the lower third and a side, inside the part the move always shows: 12% to 82% across, 15% to 85% down; the center stays clear for the logo and bar |

Any format the browsers show works, but a 1280x720 picture in PNG usually weighs 0.5 to 1.5 MB, and in WebP 20 to 50 KiB. No text, logos or interface in either image: the loading screen has none. Bright, high-contrast art reads best through the veil; fine detail is lost anyway.

### Install

1. Put the files next to the template, for example `Assets/WebGLTemplates/DreamsTemplate/TemplateData/Background.webp` and `Foreground.webp`. Unity copies them into every build with the template.
2. In Player Settings > Resolution and Presentation, set `PARALLAX_BACKGROUND` to `TemplateData/Background.webp` and `PARALLAX_FOREGROUND` to `TemplateData/Foreground.webp`. A path is relative to `index.html` of the build.
3. Build and open the game: the scene fades in behind the loader within a fraction of a second.

Encoding with ffmpeg, starting high and lowering `-quality` only while a file is over 50 KiB:

```bash
ffmpeg -i background.png -c:v libwebp -quality 88 -compression_level 6 Background.webp
ffmpeg -i foreground.png -c:v libwebp -quality 90 -pix_fmt yuva420p -compression_level 6 Foreground.webp
```

### Agent prompt

Start an agent session in the game's Unity project folder and give it this prompt. It makes both images from the game's own art, installs them and checks the build.

```text
Create the parallax backdrop for this game's DreamsTemplate loading screen: a background image and a foreground
image that sit behind a dark veil (they show at about a quarter of their brightness). While the game loads, the
camera pushes in and arcs around the scene: the background slides left, the foreground grows and slides twice as far
to the right, so together they must read as one dramatic, moving moment of this game, like the key frame of a trailer.

1. Study the game first: its scenes, environments, characters, key moments, store or promo art, and its main
   orientation (landscape or portrait). Pick the single most exciting moment the game offers, from what the game
   really has: if a set piece someone asks for does not exist in it (a stadium, a city), use the game's own world.
2. Background: a wide shot of the game's world for that moment, opaque, with no characters in front, no interface,
   no text and no logos. Render it from the game's own scene: an Editor script that, in batch mode, opens the scene,
   places a temporary camera, renders to a RenderTexture at 1280x720 (720x1280 for a portrait game) and saves a PNG.
   Composing it from the project's existing art is fine when that looks better. Never save changes to the game's
   scenes, prefabs or settings: use temporary objects and discard them. Practical notes:
   - Run Unity with -batchmode but without -nographics, so lighting and shadows render; Camera.Render into a
     RenderTexture works in the built-in pipeline and in URP. Rendering larger (3840x2160) and scaling down helps.
   - A level may be built at runtime, so its scene can look empty: build it in the temporary scene the way the
     game's own code does (its level data and prefabs).
   - Animated characters may stay in a T-pose in edit mode: sample a pose with AnimationMode.StartAnimationMode
     and AnimationMode.SampleAnimationClip.
   - Fully qualify Unity type names in temporary scripts (UnityEngine.Rendering.GraphicsSettings): a game may
     define classes with the same names, and one compile error ends the batch run.
3. Foreground: the action subject of that moment close to the camera (the hero in motion, the ball, a vehicle, an
   effect) on a transparent background at the same size. Render it with a camera that clears to transparent black
   and sees only the subject, or cut it from the project's art. That camera needs HDR and post-processing off, and
   the edge colors must be un-premultiplied before saving, or the outline comes out dark. Look at the subject from
   several angles first and keep cut or hollow geometry off-screen. Place it toward the lower third and a side,
   inside the part the move always shows (12% to 82% across, 15% to 85% down: the foreground grows up to 1.4 times
   and slides 8% to the right), so the center stays clear for the logo and the loading bar; a limb or a trail may
   run off the frame for depth.
4. Keep everything that matters inside the central square: portrait and landscape screens crop the sides or the top
   and bottom. Prefer bright, high-contrast pictures; fine detail does not survive the veil.
5. Encode both as WebP at most 50 KiB each (ffmpeg -c:v libwebp, -pix_fmt yuva420p for the foreground): start at
   quality 85 to 90 and lower the quality, never the size, only while a file is over 50 KiB. Save them as Background.webp and Foreground.webp in the template's
   TemplateData folder (Assets/WebGLTemplates/<template folder>/TemplateData/).
6. Set the template variables PARALLAX_BACKGROUND to TemplateData/Background.webp and PARALLAX_FOREGROUND to
   TemplateData/Foreground.webp in Player Settings. In batch mode, first add both names to the internal static
   string array property PlayerSettings.templateCustomKeys (by reflection, keeping the names already there), then
   call PlayerSettings.SetTemplateCustomValue.
7. Show both images and a mock-up of them under a 75% dark veil to the user before building. Then build for WebGL,
   serve the build over HTTP and open it: both images fade in behind the loader, the console has no error, and the
   game starts as before. On a local server the loader leaves within 1 to 3 s: hold back the main data file for a
   few seconds to see and screenshot the images.

Use only art that ships with this game. Do not add packages, change game code or commit anything unless asked.
```

### Without images

Leave both variables empty. The template then makes no image request, logs nothing and shows the dark theme with its faint dots.
