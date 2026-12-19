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
- **Автооновлення** через GitHub Releases: timestamp-версії `YYMMDDHHMM` (напр. `2612161856`), архіви `LogikaOffline-<version>-<win|linux>-x64.zip`. Перевірка при старті, завантаження, заміна файлів і перезапуск.

## Розробка

    npm install
    npm run fetch-python        # вбудований CPython 3.12 (+pygame) під вашу ОС
    npm test
    npm start

Збірка:

    node scripts/set-version.mjs   # проставити timestamp-версію
    npm run build:renderer
    npm run dist                   # dist/LogikaOffline-*.zip (portable)

У `resources/python` має лежати бандл лише цільової ОС.

## Формат ZIP-курсу

    index.json        {"format":"logika-offline-course","courseId":1508,"courseName":"...","version":"...","lessons":40,"tasks":561}
    course.json       {"format":"logika-offline-content","courseId":1508,"lessons":[...]}
    assets/...        картинки задач
    materials/...     локальні PDF/файли матеріалів (посилання в полях localPath)

Старий формат (окремий `course.json` без ZIP/index.json) не підтримується.

## Ліцензія

Код застосунку — без контенту курсів. Матеріали курсів розповсюджує школа окремо.
