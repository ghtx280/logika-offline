# Logika Offline

Портативний переглядач офлайн-курсів школи Logika (Linux + Windows).

## Що вміє

- **Курси — окремі ZIP-архіви.** У корені архіву `index.json` (опис курсу) + `course.json` + `assets/**` (картинки) + `materials/**` (презентації, методички, довідники у PDF). Імпорт — кнопкою «Імпортувати курс (ZIP)» з прогресбаром і списком кроків.
- **Дані в AppData** (userData): `courses/<courseId>/`, `profiles/<login>/progress-<courseId>.json`, `profiles/<login>/project-files/`, `logs/app.log`. Сама програма портативна (zip/exe) і не зберігає нічого поруч із собою.
- **Профіль один на логін**, прогрес окремо на кожен курс.
- **Автосинхронізація після входу** з блокуючим лоадером: кроки + відсоток; при помилці — «Спробувати ще» або «Залишитись на неактуальній версії». Індикатор синку біля лого.
- **Збереження** з дебаунсом ~5 с, анімована дискета під час запису, збереження одразу перед відповіддю/перемиканням/виходом, помилки запису показуються.
- **Кнопка «Відповісти» завжди активна**: якщо відповісти ще не можна, відкривається модалка з поясненням, чого бракує.
- **Механіки**: CHOICE, GAP_TEXT (input та dnd-пропуски, у т.ч. `strong[data-gap]`), MATCH, DND, SEQUENCE (кілька колонок, `enableDndBetweenColumns`, `disableOrderCheckingInsideColumn`), ESSAY (картинки, `question`/`hint`, вкладення файлів у профілі), ACHIEVEMENT (клікабельні картинки-лінки, `backgroundImage`, `position`, локальні матеріали), KEYBOARD (друк заданого тексту), CHOOSE_SELECTED_WORD (вибір слова в реченні), FRAME (вбудований довідник Canva + кнопка відкриття в браузері), PYTHON (запуск коду, інтерактивний ввід, автоперевірка, підказки `hint`).
- **Автооновлення** через GitHub Releases: timestamp-версії `YYMMDDHHMM` (напр. `2612161856`), архіви `LogikaOffline-<version>-<win|linux>-x64.zip`. Перевірка стартує одразу при запуску (без setTimeout) і блокує вхід повноекранним сплешем з анімацією, поки триває перевірка/завантаження (загальний бюджет ~11 с; без інтернету сплеш сам зникає, застосунок працює офлайн, помилка — в `logs/app.log`). Далі завантаження, заміна файлів і перезапуск. Якщо в релізі є дельта-патч саме від поточної версії (`LogikaOffline-patch-<from>-<to>-<win|linux>-x64.zip`), качається лише він (типово ~13 МБ — тільки `app.asar`); інакше — повний архів. `LOGIKA_NO_UPDATE=1` миттєво пропускає сплеш і перевірку (для дев-розробки). Під час сплешу паралельно рахуються цілісність курсів/профілів (битий курс переноситься в courses/.broken, профіль — у profiles/.broken) і завантаження списків; застосування оновлення «невідмовне»: backup → apply → перевірка, що нова версія стартувала, інакше автоматичний restore старої з логом update-apply.log. Дельта-патч — основний шлях; якщо він не вдався (немає патчу від твоєї версії, збій хешу, обрив), апдейтер сам переходить на повний архів (з повторною спробою) — жодних дій користувача.

## Розробка

    npm install
    npm run fetch-python        # вбудований CPython 3.12 (+pygame) під вашу ОС
    npm test
    npm start

Збірка:

    node scripts/set-version.mjs   # проставити timestamp-версію
    npm run build:renderer
    npm run dist                   # dist/LogikaOffline-*.zip (portable)

Python у збірку потрапляє per-platform (`win.extraResources` / `linux.extraResources` у `package.json`): у Windows-zip лежить лише `resources/python/win32-x64`, у Linux-zip — лише `linux-x64`, чужа ОС не їде.

### Дельта-патчі оновлення

Після `npm run dist` для кожної платформи:

    node scripts/make-patch.mjs --platform win --prev-manifest dist/manifest-<PREV>-win.json --new-dir dist/win-unpacked --to <NEW> --out dist/patches/LogikaOffline-patch-<PREV>-<NEW>-win-x64.zip --out-manifest dist/manifest-<NEW>-win.json
    node scripts/make-patch.mjs --platform linux --prev-manifest dist/manifest-<PREV>-linux.json --new-dir dist/linux-unpacked --to <NEW> --out dist/patches/LogikaOffline-patch-<PREV>-<NEW>-linux-x64.zip --out-manifest dist/manifest-<NEW>-linux.json

У реліз тим самим тегом ідуть: повні zip (перейменовані у `LogikaOffline-<NEW>-<plat>-x64.zip`, як зараз), патчі та маніфести (`LogikaOffline-manifest-<NEW>-<plat>-x64.json`). Маніфест попередньої версії — файл від попередньої збірки або `gh release download v<PREV> --pattern "LogikaOffline-manifest-<PREV>-*.json"`. Патч дійсний лише від безпосередньо попередньої версії; користувачам старших версій апдейтер сам завантажить повний архів.

## Формат ZIP-курсу

    index.json        {"format":"logika-offline-course","courseId":1508,"courseName":"...","version":"...","lessons":40,"tasks":561}
    course.json       {"format":"logika-offline-content","courseId":1508,"lessons":[...]}
    assets/...        картинки задач
    materials/...     локальні PDF/файли матеріалів (посилання в полях localPath)

Старий формат (окремий `course.json` без ZIP/index.json) не підтримується.

## Ліцензія

Код застосунку — без контенту курсів. Матеріали курсів розповсюджує школа окремо.
