### Переменные шаблона

Пользовательские переменные появляются полями в Player Settings > Resolution and Presentation, когда там выбран этот шаблон. Все поля необязательны: пустое поле оставляет значение по умолчанию. Unity передает значения текстом, поэтому включенный флаг записывается как `true` или `1` в любом регистре, а соотношение сторон как число (`1.7778`) или дробь (`16/9`, `16:9`).

| Переменная | По умолчанию | Что делает |
| --- | --- | --- |
| `YOUTUBE_PLAYABLES` | выключено | Режим YouTube Playables: YouTube SDK загружается первым скриптом, `.data` и `.wasm` загружаются из `<file>.zip`, действуют правила YouTube о паузе, звуке и жизненном цикле, а экран загрузки ждет `gameReady` |
| `CRAZYGAMES_SDK` | выключено | Загружает CrazyGames SDK v3 первым скриптом. Игнорируется, если включен `YOUTUBE_PLAYABLES` |
| `GAMEDISTRIBUTION_GAME_ID` | нет, а с MirraSDK 5.2.11 и новее `Game Id` из Toolkit | ID игры из панели разработчика GameDistribution. На страницах GameDistribution межстраничная реклама идет, пока скачивается сборка, подробнее в [USAGE-russian.md](USAGE-russian.md). Другие страницы его не используют. Игнорируется, если включен `YOUTUBE_PLAYABLES` |
| `SHOW_LOGO` | показан | `false` скрывает логотип Dreams, а полоса прогресса переходит в центр экрана |
| `LOADER_WAITS_FOR_GAME` | выключено | Экран загрузки остается, пока игра не вызовет `window.pageLoader.hide()`, а прогресс контента берется из `setContentProgress` |
| `PAGE_TITLE` | Product Name | Заголовок страницы |
| `PORTRAIT_ONLY` | выключено | Телефон в альбомной ориентации показывает значок поворота |
| `LANDSCAPE_ONLY` | выключено | Телефон в портретной ориентации показывает значок поворота. Если задать оба ограничения, отключаются оба |
| `MOBILE_PORTRAIT_ASPECT_RATIO` | весь экран | Соотношение сторон игровой области на телефоне или планшете в портретной ориентации |
| `MOBILE_LANDSCAPE_ASPECT_RATIO` | весь экран | Соотношение сторон игровой области на телефоне или планшете в альбомной ориентации |
| `DESKTOP_ASPECT_RATIO` | весь экран | Фиксированное соотношение сторон игровой области на компьютере |
| `DESKTOP_MAX_ASPECT_RATIO` | 2 | Самая широкая игровая область на компьютере, когда `DESKTOP_ASPECT_RATIO` пуст. `0` снимает ограничение |
| `MATCH_WEBGL_TO_CANVAS_SIZE` | как в Unity (включено) | `false` не дает Unity подгонять размер буфера рендеринга под канвас |
| `AUTO_SYNC_PERSISTENT_DATA_PATH` | включено | Любое значение, кроме `true` или `1`, отключает автоматическое сохранение `Application.persistentDataPath` |
| `DEVICE_PIXEL_RATIO` | как у устройства | Положительное число задает коэффициент пикселей для рендеринга, например `1` на медленных телефонах. Любое другое значение оставляет коэффициент устройства |
| `PARALLAX_BACKGROUND` | нет | Путь к картинке фона для параллакса относительно `index.html`, например `TemplateData/Background.webp`, подробнее в [PARALLAX-russian.md](PARALLAX-russian.md) |
| `PARALLAX_FOREGROUND` | нет | Путь к картинке переднего плана для параллакса с прозрачностью, например `TemplateData/Foreground.webp` |

Значок поворота никогда не показывается на компьютере, в режиме YouTube и на страницах `gamepix.`, `crazygames.`, `yandex.` или с `app-id=` в адресе: эти площадки его запрещают или показывают свой.

### Переменные Unity, которые читает шаблон

Это собственные переменные сборки Unity. Шаблон читает каждую из них, только если запущенный редактор ее определяет, поэтому один шаблон подходит для версий от 2022.3 до 6.x.

| Переменная | Для чего |
| --- | --- |
| `PRODUCT_NAME` | Запасной заголовок страницы и конфигурация загрузчика |
| `COMPANY_NAME` | Конфигурация загрузчика |
| `PRODUCT_VERSION` | Конфигурация загрузчика |
| `LOADER_FILENAME` | Скрипт загрузчика Unity |
| `DATA_FILENAME` | Файл данных, когда progressive asset loading выключен |
| `FRAMEWORK_FILENAME` | Скрипт фреймворка |
| `CODE_FILENAME` | Файл WebAssembly |
| `USE_WASM` | Добавляет файл WebAssembly |
| `USE_THREADS` | Добавляет скрипт воркера (от 2022.3 до 6.4) |
| `WORKER_FILENAME` | Скрипт воркера при включенных потоках |
| `SYMBOLS_FILENAME` | Файл отладочных символов, если он есть |
| `PROGRESSIVE_ASSET_LOADING` | Режим progressive asset loading в Unity 6.6 |
| `PRIMARY_DATA_FILES` | Файлы данных, нужные до запуска (6.6) |
| `SECONDARY_DATA_FILES` | Файлы данных, которые загружаются после запуска (6.6) |
| `DEVELOPMENT_PLAYER` | Оставляет `console.log` в отладочных сборках для YouTube |

В Player Settings также могут быть пустые поля `PROGRESSIVE_ASSET_LOADING` (от 2022.3 до 6.5), `PRIMARY_DATA_FILES` и `SECONDARY_DATA_FILES`. Оставьте их пустыми: при сборке Unity все равно подставит свои значения, а во встроенных шаблонах Unity есть те же поля.

### Пакетная сборка

Unity передает пользовательскую переменную в шаблон, только если ее имя зарегистрировано в проекте. Это делает окно Player Settings, когда в нем выбран шаблон. Проект, в котором это окно ни разу не открывали, собирается со всеми значениями по умолчанию. Поэтому скрипт сборки, который задает значения, сначала регистрирует имена:

```csharp
var keys = typeof(PlayerSettings).GetProperty("templateCustomKeys", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static);
var registered = (string[])keys.GetValue(null) ?? new string[0];
keys.SetValue(null, registered.Union(new[] { "YOUTUBE_PLAYABLES", "SHOW_LOGO" }).ToArray());
PlayerSettings.SetTemplateCustomValue("YOUTUBE_PLAYABLES", "true");
PlayerSettings.SetTemplateCustomValue("SHOW_LOGO", "false");
```

`PlayerSettings.SetTemplateCustomValue` игнорирует незарегистрированное имя, а регистрация сохраняет уже заданные значения.
