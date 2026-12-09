### Фон с параллаксом

Игра может добавить на экран загрузки свою движущуюся сцену: картинку фона и картинку переднего плана за темной вуалью, точками и логотипом. Пока сборка загружается, камера наезжает на сцену и облетает ее по дуге. Фон сдвигается в одну сторону, а передний план растет и сдвигается вдвое дальше в другую. Так появляется глубина, словно за экраном загрузки идет приглушенный трейлер. Обе картинки необязательны и не зависят друг от друга. Без них шаблон ничего не запрашивает и показывает обычную темную тему.

### Как это работает

1. Картинки загружаются с низким приоритетом уже после появления экрана загрузки, поэтому никогда не задерживают скачивание игры. Каждая картинка полностью декодируется, прежде чем проявиться за 0,6 с, поэтому она не прорисовывается сверху вниз.
2. Каждая картинка закрывает всю область просмотра при любом размере и ориентации. Ее пропорции не меняются: картинка обрезается от центра и никогда не сжимается и не растягивается.
3. Вуаль оставляет картинкам примерно четверть яркости. Заодно она скрывает следы сжатия и масштабирования на больших экранах.
4. Картинки движутся вместе с прогрессом. Фон масштабируется с 1,14 до 1,2, сдвигается на 4% влево и поднимается на 2%. Передний план масштабируется с 1,16 до 1,4, сдвигается на 8% вправо и поднимается на 4%. Каждый край остается хотя бы на 4% за пределами области просмотра. Если включено уменьшение движения, картинки неподвижно стоят в начальном положении.
5. Когда появляется игра, картинки исчезают вместе с экраном загрузки и удаляются из памяти.
6. Отсутствующий или поврежденный файл пропускается с одним предупреждением в консоли, а страница все равно загружается.

### Требования к картинкам

| Свойство | Фон | Передний план |
| --- | --- | --- |
| Содержание | Мир игры: широкий общий план окружения | Действие: герой, мяч, транспорт или эффект близко к камере |
| Прозрачность | Непрозрачный | Прозрачный вокруг объекта |
| Размер | 1280x720 для игры в альбомной ориентации, 720x1280 для портретной | Как у фона |
| Файл | Рекомендуется WebP, не больше 50 КиБ | Рекомендуется WebP с альфа-каналом, не больше 50 КиБ |
| Композиция | Главное в центральном квадрате, ничего такого, что нужно читать. Во время движения всегда видна область от 10% до 92% картинки по горизонтали и вертикали | Объект ближе к нижней трети и к одному краю, внутри области, которая всегда видна во время движения: от 12% до 82% по горизонтали, от 15% до 85% по вертикали. Центр остается свободным для логотипа и полосы |

Подойдет любой формат, который показывают браузеры, но картинка 1280x720 в PNG обычно весит от 0,5 до 1,5 МБ, а в WebP от 20 до 50 КиБ. Ни на одной картинке не должно быть текста, логотипов и интерфейса: на экране загрузки их нет. Сквозь вуаль лучше всего читаются яркие контрастные картинки, а мелкие детали все равно теряются.

### Установка

1. Положите файлы рядом с шаблоном, например в `Assets/WebGLTemplates/DreamsTemplate/TemplateData/Background.webp` и `Foreground.webp`. Unity копирует их в каждую сборку вместе с шаблоном.
2. В Player Settings > Resolution and Presentation задайте `PARALLAX_BACKGROUND` значение `TemplateData/Background.webp`, а `PARALLAX_FOREGROUND` значение `TemplateData/Foreground.webp`. Путь указывается относительно `index.html` сборки.
3. Соберите и откройте игру: сцена проявится за экраном загрузки за доли секунды.

Кодирование через ffmpeg: начинайте с высокого качества и снижайте `-quality`, только пока файл больше 50 КиБ:

```bash
ffmpeg -i background.png -c:v libwebp -quality 88 -compression_level 6 Background.webp
ffmpeg -i foreground.png -c:v libwebp -quality 90 -pix_fmt yuva420p -compression_level 6 Foreground.webp
```

### Промпт для агента

Запустите сессию агента в папке Unity-проекта игры и дайте ему этот промпт. Агент сделает обе картинки из графики самой игры, установит их и проверит сборку.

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

### Без картинок

Оставьте обе переменные пустыми. Тогда шаблон не запрашивает картинки, ничего не пишет в консоль и показывает темную тему с бледными точками.
