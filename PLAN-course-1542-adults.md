# Завдання: підтримати курс «Комп'ютерна грамотність для дорослих» (courseId 1542) у Logika Offline

> Цей файл — самодостатнє ТЗ для агента-розробника. Увесь контекст дослідження вже зібраний нижче.

## 0. Коротко

Потрібно додати в офлайн-застосунок Logika Offline повноцінну підтримку курсу
**«Комп'ютерна грамотність для дорослих»** (ID **1542**, 12 уроків, 95 завдань).
Курс уже експортований у ZIP-формат застосунку. Залишилось дописати рендеринг відсутніх
механік і дрібно розширити наявні.

- Курс: **12 уроків**, 1 модуль, **95 завдань**: 81 `BASIC` + 14 `BONUS`.
- 10 значень `mechanicType`: `KEYBOARD` 24, `ESSAY` 19, `ACHIEVEMENT` 16, `FRAME` 11,
  `DND` 9, `CHOICE` 8, `MATCH` 5, `GAP_TEXT` 1, `CHOOSE_SELECTED_WORD` 1, `SEQUENCE` 1.
- Уже працюють: `CHOICE`, `MATCH`, `DND`, `GAP_TEXT`, `SEQUENCE`, частково `ESSAY` і `ACHIEVEMENT`.
- Треба додати: `KEYBOARD` (24), `FRAME` (11), `CHOOSE_SELECTED_WORD` (1).
- Треба розширити: `ESSAY` (19) — прикріплення файлів і `contentExtra.question`;
  `ACHIEVEMENT` (16) — клікабельні посилання на картинках і `backgroundImage`.
- Оцінка: базово **1–2 робочі дні**; найбільша окрема частина — `KEYBOARD` (2–4 години),
  але в цьому курсі всі 24 `KEYBOARD`-завдання мають `type: "default"` — це просте
  друкування заданого тексту, **без гри з бульбашками**.

## 1. Джерела даних курсу

Курс уже експортований (нічого не треба тягнути з платформи, якщо не хочеться оновлювати):

- ZIP-курс: `/home/anton/work/logika/offline-platform/out/content-1542-v1.zip` (~98.3 МБ)
- Розпаковано: `/home/anton/work/logika/offline-platform/out/content-1542-v1/`
  - `index.json` — `{"format":"logika-offline-course","courseId":1542,"courseName":"Комп'ютерна грамотність для дорослих","lessons":12,"tasks":95}`
  - `course.json` — усі 12 уроків і 95 завдань із `mechanicType`, `contentExtra`, `questionList`,
    локальними шляхами до медіа (`assets/media/...`, `assets/extracted/...`)
  - `assets/` — 160 файлів; усі 68 посилань на медіа в `course.json` мають існуючі локальні файли
  - `materials/` — 2 локальні учнівські матеріали; ще 13 зовнішніх посилань залишились посиланнями

Якщо потрібно переекспортувати з платформи (тільки читання!):

```bash
cd /home/anton/work/logika/offline-platform
timeout 1800 python3 tools/export_platform.py content --course 1542 \
  --out out/content-1542-v1 --zip out/content-1542-v1.zip --fresh
```

> ⛔ **Критично:** нічого не змінювати на `logikaschool.com.ua` (backoffice/student).
> Платформа — лише read-only. Розробка йде тільки в локальному репозиторії застосунку.

Попередній (не той) курс «Комп'ютерна грамотність» (ID 1516, 40 уроків) уже збережений
на майбутнє в `/home/anton/work/logika/Комп'ютерна грамотність (1516).zip` та поруч
матеріали вчителя і скріншоти типів. **Він не входить у це завдання**; його механіки
(`PUZZLE`, `DIALOG_CARDS`, `FLASH_CARDS`, `CHOOSE_WORD`, `KEYBOARD bubbles`) зараз
не чіпати.

## 2. Архітектура застосунку (що важливо знати агенту)

Репозиторій: `/home/anton/work/logika/logika-offline`
(Electron + Svelte 5 runes + TypeScript + Vite; тести — `node --test`).

### 2.1 Як працює вибір механіки

У `src/renderer/components/TaskView.svelte` є ланцюжок `if/else if` по `task.mechanicType`:

| `mechanicType` | Компонент |
|---|---|
| `CHOICE` | `ChoiceTask.svelte` |
| `GAP_TEXT` | `GapTask.svelte` |
| `MATCH`, `DND` | `PairTask.svelte` (один компонент, два режими) |
| `SEQUENCE` | `SequenceTask.svelte` |
| `ESSAY` | `EssayTask.svelte` |
| `ACHIEVEMENT` | `AchievementTask.svelte` |
| `PYTHON` | `PythonTask.svelte` |
| будь-що інше | загальний fallback: просто текст `description/title` |

Компоненти лежать у `src/renderer/components/mechanics/`.

### 2.2 Контракт компонента механіки

Компонент отримує пропси `{ task, saved, courseId }` (для `AchievementTask` — `{ task, courseId }`)
і на `onMount` реєструє механіку:

```ts
registerMech(collect, missing);
onDestroy(unregisterMech);
```

- `collect()` повертає `{ answers, grade? }`:
  - з `grade` (`{ allCorrect, correct?, total? }`) — автоматична перевірка: правильна відповідь
    зберігається зі статусом `done`, неправильна — `in_progress` + модалка «Відповідь неправильна»;
  - без `grade` — зберігається `done` («Готово»), а для `ESSAY` — `on_review`;
- `missing()` повертає масив повідомлень, чому ще не можна відповісти;
- `saved?.answers` — збережена відповідь із прогресу (відновлюється при повторному відкритті).

Логіка натискання «Відповісти» — у `src/renderer/lib/flow.ts` (`answerCurrent`, `missingMessages`).
Прогрес зберігається у `profiles/<login>/progress-<courseId>.json`, збереження — `window.api.saveTask`
(`src/main.js`, `src/core/progress.js`). Синхронізація з платформою — **лише читання** прогресу,
відповіді з офлайн-застосунку назад на платформу не відправляються.

### 2.3 Спільні хелпери й тести

- Чисті функції оцінювання: `src/core/mechanics.js` (CommonJS, для Node-тестів) і
  `src/renderer/lib/mechanics.ts` (імпорт у Svelte). Дублюються навмисно — **оновлювати обидва файли**.
- Тести: `tests/*.test.js`, запуск `npm test`. Є `tests/mechanics.test.js` — туди додавати перевірки
  нових grade-функцій або створити `tests/mechanics-1542.test.js`.
- Типи завдань: `src/renderer/lib/types.ts` (`contentExtra: any` уже є).
- Налаштування розмірів картинок за механікою: `src/renderer/lib/mediaView.ts`.
- HTML-безпека: `src/renderer/lib/sanitizeHtml.ts`, рендер HTML з локальними картинками — `RichHtml.svelte`.
- Запуск/перевірка: `npm test`, `npm run check`, `npm run build:renderer` (для ручного тесту — `npm start`).

## 3. Інвентаризація механік курсу 1542

| `mechanicType` | Усього | BASIC | BONUS | Статус у застосунку | Що робити |
|---|---:|---:|---:|---|---|
| `KEYBOARD` | 24 | 23 | 1 | ❌ fallback | новий `KeyboardTask.svelte` |
| `ESSAY` | 19 | 18 | 1 | ⚠️ лише текст | розширити `EssayTask.svelte` |
| `ACHIEVEMENT` | 16 | 15 | 1 | ⚠️ картинки без лінків | розширити `AchievementTask.svelte` |
| `FRAME` | 11 | 0 | 11 | ❌ fallback (порожньо) | новий `FrameTask.svelte` |
| `DND` | 9 | 9 | 0 | ✅ `PairTask` | перевірити рендер/оцінку |
| `CHOICE` | 8 | 8 | 0 | ✅ `ChoiceTask` | перевірити множинний вибір |
| `MATCH` | 5 | 5 | 0 | ✅ `PairTask` | перевірити |
| `GAP_TEXT` | 1 | 1 | 0 | ✅ `GapTask` | перевірити `gapType: dnd` |
| `CHOOSE_SELECTED_WORD` | 1 | 1 | 0 | ❌ fallback | новий `ChooseSelectedWordTask.svelte` |
| `SEQUENCE` | 1 | 1 | 0 | ✅ `SequenceTask` | перевірити |

У курсі **немає** `PYTHON`, тому Python-рантайм для цього завдання не чіпаємо.

## 4. Детально по кожній механіці

### 4.1 `KEYBOARD` — новий `KeyboardTask.svelte` (пріоритет №1)

**Дані (усі 24 завдання):**

- `contentExtra.taskText` — цільовий текст (рядок). Приклади:
  - `20173`: `"клавіатура"`, title: *Напиши слово за допомогою клавіатури. Щоб почати натисни "Стартувати"*
  - `20616`: `"Сьогодні я пробую писати великі літери. "` (зверни увагу на пробіл у кінці, `isHighlightSpaces: true`)
  - `24818`: `"Canva. Google forms."`, `language: "en"` (єдине англійське)
  - `23483` / `23491`: додатково `countdownDate` (старі поля, можна ігнорувати)
  - `20604`: `hint`; `20614`: `hint` + `isHighlightSpaces`
- `contentExtra.language`: `ua` (23) / `en` (1).
- `contentExtra.type`: у всіх 24 — `"default"` (у дитячому курсі були `bubbles`, тут їх немає).
- `result`: `{"resultCheck":"auto","resultScore":"passedAndFailed"}`.
- `description` порожній; текст інструкції зазвичай у `title` (інколи `title` порожній — тоді показуй
  загальну підказку на кшталт «Надрукуй текст із поля нижче»).
- Форматування: `task.id`, `task.name` часто дорівнює «Клавіатурний тренажер».

**Що має вміти компонент:**

1. Показати заголовок/інструкцію (`task.title`) і `hint` (якщо є).
2. Показати цільовий текст великим/моноширинним шрифтом; бажано підсвічувати:
   - набрану частину (зеленим/нейтрально),
   - поточний символ,
   - помилкові символи (червоним);
   якщо `isHighlightSpaces` — візуалізувати пробіли (наприклад, `·` або підкресленням).
3. Поле введення: `textarea` (тексти бувають довгі, до кількох речень) або `input`;
   кнопка «Стартувати» фокусує поле, можливо, скидає попередній ввід.
4. Перевірка на «Відповісти»:
   - додати `keyboardGrade(task, typed)` у `src/core/mechanics.js` і `src/renderer/lib/mechanics.ts`;
   - порівняння тексту: нормалізувати `\r\n` → `\n`, `trimEnd()` з обох боків (у даних є хвіст-пробіл);
     **не** згортати внутрішні пробіли, враховувати регістр, апострофи (`комп'ютера`), пунктуацію;
   - повертати `{ allCorrect, correct, total }` (можна `correct` = кількість збіглих символів);
   - якщо не збігається — `allCorrect: false` (застосунок сам покаже модалку «Відповідь неправильна»
     і збереже `in_progress`), якщо збігається — `done`.
5. `collect()` повертає `{ answers: { text: typed }, grade: keyboardGrade(task, typed) }`.
6. `missing()`: якщо поле порожнє — `['Спочатку надрукуй текст.']`; якщо почато й не закінчено —
   можна повертати `[]`, щоб користувач отримав нормальну модалку «неправильно» (або підказку).
7. Відновлення з `saved?.answers?.text`.
8. Не обов'язково робити таймер/бали: у даних немає обов'язкового таймера; можна показати локальний
   лічильник часу/прогрес як приємний бонус.
9. Підказка про розкладку: показувати «Увімкни українську розкладку» для `language: ua`
   (і англійську для `en`).

**Тестові ID:** `20173`, `20604`, `20616`, `20617`, `20619`, `24818`, `23483`, `23491`.

---

### 4.2 `FRAME` — новий `FrameTask.svelte`

**Дані (11 завдань):**

- Усі 11 — `BONUS`, `name: "Довідник"`, `title` порожній, `description` порожній, `result: {}`.
- `contentExtra.src` — 11 URL Canva-презентацій вигляду
  `https://www.canva.com/design/DAG.../.../view?embed`.
- ID: `25234`, `25235`, `25236`, `25238`, `25239`, `25240`, `25241`, `25242`,
  `25243`, `25244`, `25245`.
- Зараз fallback показує порожню картку — треба це виправити.

**Що має вміти компонент:**

1. Показувати вбудований `<iframe src={contentExtra.src} ...>` (онлайн), з `allowfullscreen`
   та адекватною висотою (наприклад, ~70vh або фіксована з прокруткою всередині).
2. Кнопка «Відкрити в браузері» → `window.api.openExternal(url)` (на випадок, якщо iframe
   не завантажується / офлайн).
3. Якщо `contentExtra.src` порожній — показати зрозуміле повідомлення «Довідник недоступний».
4. Зареєструвати механіку через `registerMech(() => ({}), () => [])`, як `AchievementTask`
   (без `grade` — після «Відповісти» буде `done` / «Матеріал переглянуто»).
5. **Обмеження офлайну:** Canva iframe працює лише з інтернетом. Для справді офлайн-режиму
   потрібно додатково витягнути 11 довідників у PDF/PNG, покласти в `materials/` (або `assets/`)
   і в компоненті показувати локальний файл/картинку, якщо він є, з fallback на iframe/посилання.
   Це можна зробити окремим етапом (див. §5, крок 6); для MVP достатньо iframe + кнопки.
   Якщо робити локальні файли — оновити `export_platform.py` або покласти файли в ZIP і
   прописати `contentExtra.localPath`/підтримати його в `FrameTask`.

**Тестовий ID:** `25234` (і перевірити, що всі 11 не порожні).

---

### 4.3 `CHOOSE_SELECTED_WORD` — новий `ChooseSelectedWordTask.svelte`

**Дані (1 завдання):**

- ID `23117`, `name: "Контент"`, `title: "Типи контенту"`, `type: "BASIC"`,
  `result: {"resultCheck":"auto","resultScore":"passedAndFailed"}`.
- `contentExtra.html` — HTML із placeholder-ами:
  ```html
  <p>Фото,опубліковане на сторінку соціальної мережі, яке має текстове доповнення називається </p>
  <p>
    <span data-variant="новина  " id="8c416d65-...">новина  </span>
    <span data-variant="пост" id="0f94d983-..." data-right-variant="пост">пост</span>
    <span data-variant=" сторіс" id="79c71f69-..."> сторіс</span>
  </p>
  <p>Хороший пост має містити заголовок, емодзі та</p>
  <p>
    <span data-variant="ціну" id="6f927d28-...">ціну</span>
    <span data-right-variant=" фото" id="c69371b5-..."> фото</span>
  </p>
  ```
- Коректні варіанти позначені атрибутом `data-right-variant` (значення може мати пробіли спереду/ззаду).
  Звичайні варіанти мають `data-variant`, `id` — див. HTML вище.

**Що має вміти компонент:**

1. Відрендерити `contentExtra.html` безпечно (prop `sanitizeHtml`; важливо не зламати `span[data-variant]`).
2. Зробити spans варіантів клікабельними (кнопки/role=button або span з обробником):
   клік вибирає один варіант у межах групи (найближчий батьківський `<p>`/блок із варіантами);
   повторний клік — знімає вибір; візуально підсвічувати вибране.
3. `chooseSelectedWordGrade(task, selectedIds)` у `mechanics.js` + `mechanics.ts`:
   - зібрати групи span-ів із `data-variant` за найближчим блоком;
   - у кожній групі правильний варіант — той, у кого є `data-right-variant`;
   - `allCorrect` тільки якщо в кожній групі вибрано правильний і не вибрано жодного зайвого.
   - збереження стану — `answers: { selectedIds: [...] }` (або мапа груп); відновлення з `saved.answers`.
4. `missing()`: якщо не вибрано варіант у кожній групі — повідомлення «Обери варіант у кожному реченні»
   (або конкретніше).
5. Перевірити візуальну поведінку на платформі за потреби через `logika_demo_task_url`
   (student preview) — там видно, як саме має виглядати вибір.

**Тестовий ID:** `23117`.

---

### 4.4 `ESSAY` — розширити `EssayTask.svelte`

**Дані (19 завдань: 18 BASIC + 1 BONUS):**

- Зараз `EssayTask` показує `MediaBlock` + `descriptionHtml/description` + `textarea`, зберігає текст
  як `on_review`.
- У 1542 більшість завдань просять **прикріпити скріншот/картинку/файл або посилання**:
  - `20609` — «Зроби скріншот та прикріпи його в полі нижче» (є `hint` з поясненням про скріпку)
  - `20610` — «Зроби скріншот свого робочого столу...»
  - `20611` — «Прикріпи картинку, яку тобі вдалося завантажити»
  - `19854`, `20615` — є `media.image`
  - `20692`, `20686`, `22448`, `22455`, `31395`, `31396` — «Прикріпи посилання...»
  - `21249`, `21481`, `21599`, `26258` — «Прикріпи файл/презентацію...»
  - `23123`, `23121` — переписати текст поста (текст у `contentExtra.question`)
  - `20618` — «Створити дошку Trello»: картинка+текст у `contentExtra.question`
  - `22137` — «Працюємо із формулами»: `media.image` + підказка.
- **Важливо:** у 3 завдань (`20618`, `23123`, `23121`) текст/картинка умови лежать у
  `contentExtra.question` (HTML). Картинка `20618`: `<img src="assets/extracted/ac37dd3fc9a731ec.png">`
  — файл уже є в експорті. Зараз `EssayTask` `contentExtra.question` не показує — додати
  `RichHtml html={task.contentExtra?.question} {courseId} ...`.
- `hint` із `contentExtra.hint` теж варто показувати (як підказку/жовтий блок).

**Що треба додати:**

1. Рендер `contentExtra.question` (RichHtml) і `contentExtra.hint`.
2. **Прикріплення файлу/зображення** до відповіді:
   - `<input type="file">` (картинки/PDF/будь-які файли; бажано accept або без обмежень),
     прев'ю вибраного зображення, кнопка «Прибрати файл», показ імені файлу;
   - зберігати локально, щоб не роздувати `progress-<courseId>.json`. Рекомендований варіант:
     новий IPC у `preload.js`/`main.js`, наприклад `essayFile:save({login, courseId, taskId, name, base64})`
     → файл у `userData/profiles/<login>/essay-files/<courseId>/<taskId>/<safeName>`;
     в `answers` писати метадані `{ text, attachment: { name, path|rel, size } }`;
     повернення/видалення — окремі IPC або через той самий.
   - простіший MVP, якщо не хочеться нових IPC: зберігати невеликий файл як data URL/base64
     в `answers.attachment` з обмеженням розміру (~2–3 МБ) — але попередити про розмір JSON.
   - у будь-якому разі: після перезавантаження сторінки показувати прикріплене (для картинки — прев'ю,
     для інших — ім'я файлу), `missing()` не ламати: достатньо або тексту, або файлу/посилання.
3. Збереження статусу `on_review` залишити як є (`flow.ts` спеціально обробляє `ESSAY`).

**Тестові ID:** `20609`, `20610`, `20611`, `20618`, `23123`, `23121`, `21481`, `20615`.

---

### 4.5 `ACHIEVEMENT` — дрібне розширення `AchievementTask.svelte`

**Дані (16 завдань: 15 BASIC + 1 BONUS):**

- У багатьох `contentExtra.media.image[i].link` містить зовнішнє посилання:
  Trello, Google Docs, Google Presentation, Canva, Google Forms, Google Sheets, ChatGPT, Unsplash, Kahoot.
- Зараз `AchievementTask` рендерить картинки через `MediaImg`, але **не робить їх клікабельними**
  за `link`, і не показує кнопку переходу; у результаті студент бачить картинку без переходу.
- Окремо: `20680` має `contentExtra.backgroundImage` (без `media.image`), `20688` — `contentExtra.position`
  (текст у `description`, без картинки); `21243`, `21250`, `21471`, `21594`, `21595`, `22134`,
  `22456`, `23124`, `23480`, `23481`, `23485`, `23496`, `26124` тощо — з `media.image[].link`.
- Текст/опис зазвичай у `title`/`description`; інколи порожній, але картинка з лінком є.

**Що зробити:**

1. Для кожного `media.image`: якщо є `link` — обгорнути картинку в кнопку/клікабельний елемент,
   який викликає `window.api.openExternal(link)`; додати підпис/кнопку «Відкрити в браузері»
   (іконка `ti-external-link`). Візуально позначити, що картинка клікабельна.
2. Обробити `backgroundImage` (показувати як тло/картинку) і `position` (якщо є — не губити
   текст/посилання; перевірити сирі дані завдань `20680`, `20688`).
3. Якщо після цього немає ні тексту, ні картинок, ні матеріалів — показувати адекватне
   повідомлення замість «Матеріал переглянуто» (або залишити, якщо так і задумано).
4. Реєстрація механіки вже є: `registerMech(() => ({}), () => [])` — не змінювати контракт.

**Тестові ID:** `30959` (Trello), `21243` (Google Docs), `21250` (ChatGPT), `20680`, `20688`, `26124` (Kahoot).

---

### 4.6 Уже підтримані механіки — перевірити

- `CHOICE` (8): `ChoiceTask` уже підтримує текст і картинки, мультивибір визначає за кількістю
  правильних (`isCorrect`). У 1542 5 завдань із множинним вибором (`choiceType: MANUAL`), 3 — `SINGLE`.
  Перевірити `20612`, `20613`, `20679` (мультивибір із 3 правильних).
- `MATCH` (5): `PairTask` з `matchGroupList`, `firstPart/secondPart`; перевірити `20601`, `21246`, `21247`.
- `DND` (9): `PairTask` з `dndGroupList`, `droppableItem/draggableItem`; перевірити `20602`, `20607`,
  `20685` (картинка → назва). Див. `src/core/mechanics.js` `pairGrade`.
- `GAP_TEXT` (1): `gapType: dnd`, `html` зі `span[data-gap]`, `wrongAnswerList`; `GapTask` уже вміє dnd
  і input; перевірити `32187`.
- `SEQUENCE` (1): `23484` — `columns`, `enableDndBetweenColumns`, `enableNumeration`,
  `disableOrderCheckingInsideColumn`; перевірити `SequenceTask.svelte` і `sequenceGrade`.

## 5. План виконання (для агента)

1. **Підготовка (15 хв):** прочитати цей файл, відкрити `TaskView.svelte`, `flow.ts`, наявні
   компоненти механік, `tests/mechanics.test.js`, `course.json` із 1542. Запустити `npm test` і
   зафіксувати базовий стан. Імпортувати ZIP у dev-застосунок (або перевірити через `getCourse`)
   і переконатися, що 12 уроків / 95 завдань видно.
2. **Хелпери + тести:** додати `keyboardGrade` і `chooseSelectedWordGrade` в обидва файли механік
   (`src/core/mechanics.js`, `src/renderer/lib/mechanics.ts`), написати unit-тести для:
   - точного збігу, пробілів у кінці, регістру, апострофа, пунктуації, порожнього вводу;
   - CHOOSE_SELECTED_WORD на фікстурі HTML із `23117` (правильні/неправильні/часткові вибори).
3. **`KeyboardTask.svelte`** + гілка в `TaskView.svelte`: реалізувати UI, `collect/missing`, збереження
   і відновлення `answers.text`. Ручна перевірка ID `20173`, `24818`, `20616`, `23483`.
4. **`ChooseSelectedWordTask.svelte`** + гілка в `TaskView`: реалізувати клікабельні `span[data-variant]`,
   групування, оцінку і відновлення стану. Перевірка `23117`.
5. **`FrameTask.svelte`** + гілка в `TaskView`: `iframe` + кнопка `openExternal` + порожній стан.
   Перевірка `25234`; для всіх 11 переконатися, що є `contentExtra.src`.
6. **(Опційно, але бажано для справжнього офлайну) FRAME-контент:** витягнути Canva-довідники
   в локальні PDF/PNG, покласти в ZIP (`materials/` або `assets/`), оновити `FrameTask` для
   показу локального файлу; якщо робити — перевірити вагу ZIP і що всі 11 відкриваються без інтернету.
7. **`EssayTask.svelte`:** додати `contentExtra.question`, `hint`, прикріплення файлу/картинки
   (IPC або base64 — обрати за §4.4), прев'ю/видалення/відновлення; перевірити `20609`, `20618`, `23123`,
   `21481`, `20615`.
8. **`AchievementTask.svelte`:** клікабельні `media.image[].link`, `backgroundImage`, `position`;
   перевірити `30959`, `21243`, `20680`, `20688`, `26124`.
9. **Загальний QA:** пройти курс у dev-режимі (або скриптово перевірити кожен `mechanicType` у 1542),
   переконатися, що **жодне завдання курсу не потрапляє в generic fallback** (крім свідомо
   непотрібних випадків). Перевірити збереження і повторне відкриття кожного нового типу,
   «Відповісти»/«неправильно»/«правильно», перехід «Далі», синхронізацію (вона не має ламатися),
   що ZIP-імпорт працює з новим кодом. Запустити `npm test`, `npm run check`, `npm run build:renderer`.
10. **Документація:** оновити `README.md` (список підтриманих механік) і за потреби `mediaView.ts`,
    якщо додавались нові типи зображень.

## 6. Файли, які треба створити/змінити

**Створити:**
- `src/renderer/components/mechanics/KeyboardTask.svelte`
- `src/renderer/components/mechanics/ChooseSelectedWordTask.svelte`
- `src/renderer/components/mechanics/FrameTask.svelte`
- `tests/mechanics-1542.test.js` (або доповнити `tests/mechanics.test.js`)

**Змінити:**
- `src/renderer/components/TaskView.svelte` — гілки `KEYBOARD`, `CHOOSE_SELECTED_WORD`, `FRAME`
- `src/renderer/components/mechanics/EssayTask.svelte` — `question`, `hint`, файли
- `src/renderer/components/mechanics/AchievementTask.svelte` — лінки/фон/позиція
- `src/core/mechanics.js` і `src/renderer/lib/mechanics.ts` — нові оцінки
- `src/main.js` + `src/preload.js` + `src/renderer/lib/types.ts` — тільки якщо для вкладень ESSAY
  додається новий IPC (або обмежитись base64-в-answers)
- `README.md` — підтримка нових механік
- за потреби `src/renderer/lib/mediaView.ts`

## 7. Критерії приймання (Definition of Done)

- [ ] У dev-застосунку імпортований ZIP 1542 показує 12 уроків і 95 завдань.
- [ ] Усі 95 завдань мають нормальне UI; для 1542 немає завдань, що відкриваються як порожній
      generic fallback.
- [ ] `KEYBOARD`: 24 завдання — показ тексту, введення, перевірка; правильний текст → `done`,
      неправильний → `in_progress` і модалка; збережений текст відновлюється після повторного відкриття;
      англійське `24818` працює; пробіли/апострофи/регістр коректні.
- [ ] `CHOOSE_SELECTED_WORD`: завдання `23117` має клікабельні варіанти, правильний вибір → `done`,
      неправильний → модалка; стан відновлюється.
- [ ] `FRAME`: 11 довідників показують iframe/посилання (або локальні PDF/PNG, якщо робиться
      офлайн-етап); порожніх карток немає.
- [ ] `ESSAY`: 19 завдань показують `question`/`hint`/`media`; можна написати текст і прикріпити
      файл/картинку (або хоча б текст/посилання), після перезавантаження все на місці, статус `on_review`.
- [ ] `ACHIEVEMENT`: 16 завдань показують зміст; картинки з `link` клікабельні й відкривають
      зовнішній браузер; `20680`/`20688` не порожні.
- [ ] `DND`, `CHOICE`, `MATCH`, `GAP_TEXT`, `SEQUENCE` проходять ручну перевірку на прикладах із §4.6.
- [ ] `npm test`, `npm run check`, `npm run build:renderer` — зелені.
- [ ] Нічого не записано на `logikaschool.com.ua`.

## 8. Ризики та відомі обмеження

- **Курс про онлайн-сервіси:** Google Docs/Slides/Sheets/Forms, Canva, Trello, ChatGPT, Unsplash,
  Kahoot. Повністю офлайн виконати ці практичні завдання неможливо — застосунок може показати
  інструкцію, картинки й кнопку переходу (вона працює лише з інтернетом). Це очікувано, не баг;
  варто не обіцяти «офлайн-виконання» таких уроків без інтернету.
- **Canva `FRAME`:** iframe/посилання потребує інтернету; справжній офлайн — окремий етап
  витягування 11 PDF/PNG.
- **Вкладення ESSAY:** якщо зберігати base64 в JSON прогресу, файли великі; краще окремий IPC
  у профіль. Також `progress:exportDialog` експортує лише JSON — файли в іншій папці не потраплять
  в експорт, якщо не додати їх у zip/оновлення exportProgress.
- **Синхронізація:** офлайн-застосунок лише тягне прогрес із платформи (`parser.py`), не відправляє
  відповіді назад. Нові типи не повинні ламати імпорт/злиття `progress-<courseId>.json`.
- **Клавіатурні тексти:** у даних трапляються пробіли в кінці, апострофи, великі літери, українська
  й англійська. У задачах із `countdownDate` поле старе — не будувати на ньому логіку.
- **`CHOOSE_SELECTED_WORD`:** атрибут `data-right-variant` може містити пробіли; групування
  варіантів робити за найближчим блоком-параграфом. Якщо поведінка платформи неочевидна —
  відкрити preview задачі `23117` через `logika_demo_task_url` і звірити.
- **Не чіпати** механіки курсу 1516 (`PUZZLE`, `DIALOG_CARDS`, `FLASH_CARDS`, `CHOOSE_WORD`,
  `KEYBOARD` з `bubbles`) у межах цього завдання.

## 9. Команди для перевірки

```bash
cd /home/anton/work/logika/logika-offline
npm test
npm run check
npm run build:renderer
# ручний запуск:
npm start
```

Дані для ручної перевірки: імпортувати ZIP
`/home/anton/work/logika/offline-platform/out/content-1542-v1.zip`.
