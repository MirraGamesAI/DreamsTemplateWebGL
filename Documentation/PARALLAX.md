### Parallax backdrop

A game can give the loading screen a moving scene of its own: a background image and a foreground image behind the dark veil, the dots and the logo. As the build loads, the background pushes in slowly and the foreground faster, which gives depth, like a dimmed trailer behind the loader. Both images are optional and independent; without them the template requests nothing and shows its plain dark theme.

### How it behaves

1. The images load after the loader is on screen, with low priority, so they never delay the game download. Each one is fully decoded before it fades in over 0.6 s, so it never draws from top to bottom.
2. Each image covers the whole view at any size and orientation. Its ratio never changes: it is cropped from the center, never squeezed or stretched.
3. The veil keeps them at about a quarter of their brightness, which also hides compression and upscaling on large screens.
4. Progress moves them: the background scales from 1.05 to 1.1 and rises 1%, the foreground scales from 1.08 to 1.18 and rises 3%. With reduced motion they stay still.
5. When the game shows, they fade out with the loader and are removed from memory.
6. A missing or broken file is skipped with one console warning; the page still loads.

### Image spec

| Property | Background | Foreground |
| --- | --- | --- |
| Content | The world of the game: a wide environment shot | The action: hero, ball, vehicle or effect close to the camera |
| Transparency | Opaque | Transparent around the subject |
| Size | 1280x720 for a landscape game, 720x1280 for a portrait one | Same as the background |
| File | WebP recommended, at most 50 KiB | WebP with alpha recommended, at most 50 KiB |
| Composition | Key content in the central square, nothing that needs reading | Subject toward the lower third and the edges; the center stays clear for the logo and bar |

Any format the browsers show works, but a 1280x720 picture in PNG usually weighs 0.5 to 1.5 MB, and in WebP 20 to 50 KiB. No text, logos or interface in either image: the loading screen has none. Bright, high-contrast art reads best through the veil; fine detail is lost anyway.

### Install

1. Put the files next to the template, for example `Assets/WebGLTemplates/DreamsTemplate/TemplateData/Background.webp` and `Foreground.webp`. Unity copies them into every build with the template.
2. In Player Settings > Resolution and Presentation, set `PARALLAX_BACKGROUND` to `TemplateData/Background.webp` and `PARALLAX_FOREGROUND` to `TemplateData/Foreground.webp`. A path is relative to `index.html` of the build.
3. Build and open the game: the scene fades in behind the loader within a fraction of a second.

Encoding with ffmpeg, lowering `-quality` until the file is under 50 KiB:

```bash
ffmpeg -i background.png -c:v libwebp -quality 70 -compression_level 6 Background.webp
ffmpeg -i foreground.png -c:v libwebp -quality 75 -pix_fmt yuva420p -compression_level 6 Foreground.webp
```

### Agent prompt

Start an agent session in the game's Unity project folder and give it this prompt. It makes both images from the game's own art, installs them and checks the build.

```text
Create the parallax backdrop for this game's DreamsTemplate loading screen: a background image and a foreground
image that sit behind a dark veil (they show at about a quarter of their brightness) and push in toward the viewer
while the game loads. The foreground moves more than the background, so together they must read as one dramatic,
moving moment of this game, like the key frame of a trailer.

1. Study the game first: its scenes, environments, characters, key moments, store or promo art, and its main
   orientation (landscape or portrait). Pick the single most exciting moment the game offers.
2. Background: a wide shot of the game's world for that moment, opaque, with no characters in front, no interface,
   no text and no logos. Render it from the game's own scene: an Editor script that, in batch mode, opens the scene,
   places a temporary camera, renders to a RenderTexture at 1280x720 (720x1280 for a portrait game) and saves a PNG.
   Composing it from the project's existing art is fine when that looks better. Never save changes to the game's
   scenes, prefabs or settings: use temporary objects and discard them.
3. Foreground: the action subject of that moment close to the camera (the hero in motion, the ball, a vehicle, an
   effect) on a transparent background at the same size. Render it with a camera that clears to transparent black
   and sees only the subject, or cut it from the project's art. Place it toward the lower third and the edges so the
   center stays clear for the logo and the loading bar; it may run off the frame for depth.
4. Keep everything that matters inside the central square: portrait and landscape screens crop the sides or the top
   and bottom. Prefer bright, high-contrast pictures; fine detail does not survive the veil.
5. Encode both as WebP at most 50 KiB each (ffmpeg -c:v libwebp, -pix_fmt yuva420p for the foreground); lower the
   quality, never the size, until each fits. Save them as Background.webp and Foreground.webp in the template's
   TemplateData folder (Assets/WebGLTemplates/<template folder>/TemplateData/).
6. Set the template variables PARALLAX_BACKGROUND to TemplateData/Background.webp and PARALLAX_FOREGROUND to
   TemplateData/Foreground.webp in Player Settings. In batch mode, first add both names to the internal static
   string array property PlayerSettings.templateCustomKeys (by reflection, keeping the names already there), then
   call PlayerSettings.SetTemplateCustomValue.
7. Show both images and a mock-up of them under a 75% dark veil to the user before building. Then build for WebGL,
   serve the build over HTTP and open it: both images fade in behind the loader, the console has no error, and the
   game starts as before.

Use only art that ships with this game. Do not add packages, change game code or commit anything unless asked.
```

### Without images

Leave both variables empty. The template then makes no image request, logs nothing and shows the dark theme with its faint dots.
