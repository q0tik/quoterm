# Границы: основа приложения и моды

Состояние на master `002106e` (2026-12-02, PR #43 «bots без Office look» уже в нём).
Документ — карта и предложение. Рефакторинг по нему начинается после решения владельца.

**Статус (2026-12-03): план раздела 3 выполнен стеком PR** (порядок мержа):
1 `fix(tabs)` → 4 `fix(accounts)` → 6 `fix(splash)` → 2 `fix(settings)` →
3b `fix(app)` → 5 `fix(icons)`. 3a не делался (его заменил 3b), 3c не делается
(владелец не хочет кнопку на карточке). Таблицы ниже — состояние **до** развязки.
Что держит результат:
- `tests/no_mod_names.rs`: в строках кода `src/` (без тестов) и `defaults/frame/`
  нет имён модов поверх (`office`, `bots`, `limits`, `win98`, `mail`, `items`, …).
- `tests/mods_own_files.rs`: мод и окна приложения не берут файлы чужого мода
  (общие иконки — `icons/ui/`).
- Канон `registry.js` — `defaults/accounts/registry.js`; копии в модах сверяет
  `src/mods/render_tests/accounts.rs` и `tests/mods/accounts/registry.test.js`.
- Решение по ядру (PR 2, 3b) принял CTO, не Can (`AGENTS.md`, «ask the CTO»).
- `defaults/keys.json` и `defaults/keys.macos.json` (`mod.open:office`,
  `mod.open:mail`, `mod.open:items`, `office.legend`) — содержимое поставки, как
  `defaults/layouts/*.json`, а не код приложения. Это сочетания по умолчанию,
  которые человек переназначает в своём `keys.json`. Приложение кладёт файл, если его
  нет, и обновляет только неизменённый (`src/keys/shipped/`). Сочетание лишь называет
  команду: если мода нет, команда `mod.open`/`<мод>.<команда>` отвечает ошибкой, и
  приложение от мода не зависит. `src/keys.rs` берёт эти файлы через `include_str!`,
  поэтому `no_mod_names` их не видит. Он и не сканирует их намеренно, как раскладки:
  он проверяет строки кода в `src/` и `defaults/frame/`, а не то, что в коробке
  предлагается человеку.

## Принцип

- **Основа**: модель (пространства, вкладки, терминалы, агенты), команды приложения,
  окна приложения (`defaults/frame/`: Настройки, палитра, Welcome, What's New,
  отзыв), системные моды UI (`toast`, `menu`, `prompt`, `confirm`, `help`, `peek`,
  `pane`, `tabs`, `spaces`, `agents`, `workspace-chrome`), а по решению владельца
  ещё **боты, items, почта**.
- **Моды поверх**: `office`, `limits`, `win98`, кофеин (`herdr-caffeinate`, только
  у владельца), всё пользовательское.
- Основа не знает имён модов поверх: ни их команд, ни окон, ни shared-ключей, ни
  блоков раскладки. Мод расширяет основу только через общие точки: документированные
  команды, документированный shared-state, слоты раскладки, общий примитив окна.
- Мод не лезет во внутренности другого мода: не импортирует его файлы, не читает
  его недокументированные ключи, не открывает его окна по внутреннему `key`, не
  ищет его блоки в раскладке по id.

«Нормальная» связь ниже — через документированный в `defaults/AGENTS.md` API
(команда, ключ, `openOverlay` с описанным `key`). «Жёсткая» — всё остальное, а
также правильная по форме связь, если она направлена **из основы в мод поверх**.

## 1. Таблица связей

### 1.1. Rust (`src/`) → конкретные моды

| Кто → кого | Как | Где | Оценка |
|---|---|---|---|
| приложение → `toast` | имя мода по умолчанию, слот `"toast"` на корне раскладки | `src/window.rs:4021-4029`, `4074` | нормальная: системный мод основы, раскладка может подменить |
| приложение → `menu` | имя мода по умолчанию, слот `terminal_menu` | `src/window.rs:4005-4019` | нормальная (то же) |
| приложение → `prompt` | окно переименования по имени | `src/window.rs:3210` | нормальная: системный мод основы |
| приложение → `confirm` | окно подтверждения по имени | `src/window.rs:3999` | нормальная (то же) |
| приложение → `help` | окно справки по имени и фиксированному id | `src/window.rs:3802-3806` | нормальная (то же) |
| приложение → `peek` | блок peek-окна терминала | `src/window.rs:4171` | нормальная (то же) |
| приложение → `frame-*` (welcome, whatsnew, palette, feedback, settings) | окна приложения по имени | `src/window.rs:920`, `927`, `3764`, `3775`, `3788` | нормальная: это и есть окна основы |
| приложение → `frame-feedback`, `frame-palette` | привилегии по имени (скриншоты отзыва, возможности палитры) | `src/mods.rs:1196-1323`, `1552` | нормальная: привилегии только окнам основы |
| приложение → `win98` | заставка запуска гасится, если раскладка или мод зовётся `win98` | `src/window.rs:863` | **жёсткая**: основа знает имя мода поверх |
| приложение → `win98` | встроенная тема и раскладка | `src/settings.rs:99-101`, `133`; `src/window.rs:154` | нормальная: поставка содержимого, логики нет |
| приложение → «офис» | примитив `in: "<block>"` окна поверх блока (cover) | `src/window.rs:4045`; `src/window/cover.rs` | нормальная: примитив общий, любой мод пишет `in` в `mod.json` |
| приложение → `limits`, `accounts` | только тесты (`shipped("limits")`, копии `registry.js`) | `src/mods.rs:2321`; `src/mods/render_tests/accounts.rs:529-533` | тестовая связь; см. 1.4 |
| приложение → офис, боты | только комментарии и тесты cover | `src/window.rs:7147-7412`, `src/window/cover.rs:42` | нормальная |

Итог по Rust: спецкода под офис или ботов нет. `in: "tab"` — общий примитив.
Единственная логика под конкретный мод поверх — заставка и `win98`.

### 1.2. Окна приложения (`defaults/frame/`) → моды

| Кто → кого | Как | Где | Оценка |
|---|---|---|---|
| Настройки → office | страница «Office» вшита в список страниц | `defaults/frame/settings/main.js:11`, `24`, `1027-1028` | **жёсткая**: основа знает мод поверх |
| Настройки → office | пишет его ключ `"quoterm.office"`, двигает его блоки `office`/`office-panel` | `defaults/frame/settings/office.js:1-12`; `defaults/frame/settings/office/place.js:7-11` | **жёсткая** (то же) |
| Настройки → office | побайтовая копия `mods/office/lib/place.js` + тест на равенство | `defaults/frame/settings/office/place.js`; `tests/mods/office/settings.test.js:28` | **жёсткая**: код мода живёт в основе |
| Настройки → limits | страница «Accounts» читает ключи limits (`quoterm.limits.state/prefs/refresh`) и имя мода `LIMITS_MOD = "limits"` | `defaults/frame/settings/accounts/model.js:14-18`; `defaults/frame/settings/accounts.js:5-6` | **жёсткая**: основа знает мод поверх |
| Настройки → limits | копия кода мода limits (`io/`, `lib/`, `providers/`) | `defaults/frame/settings/accounts/limits/*` (побайтово равны `defaults/mods/limits/*`) | **жёсткая**: код мода в основе |
| Настройки → bots | страница «Bots», ключ `"quoterm.bots"`, `run("bots.import")`, копия `place.js` + тест | `defaults/frame/settings/main.js:9`, `23`, `1025-1026`; `defaults/frame/settings/bots.js:3-6`, `99`; `defaults/frame/settings/bots/place.js`; `tests/mods/bots/model.test.js:148` | основа → основа (если боты — основа); копия кода остаётся долгом |
| welcome, whatsnew, palette, settings → workspace-chrome | иконки `mods/workspace-chrome/*.svg` | `defaults/frame/welcome/main.js:8`; `defaults/frame/whatsnew/main.js:50`; `defaults/frame/palette/main.js:408`; `defaults/frame/settings/main.js:703`, `764`; `defaults/frame/settings/accounts.js:44` | мягкая: общий набор иконок лежит внутри мода |
| palette → prompt | `openOverlay({ mod: "prompt" })` | `defaults/frame/palette/main.js:267` | нормальная |

### 1.3. Мод → мод

| Кто → кого | Как | Где | Оценка |
|---|---|---|---|
| ~~bots → office~~ | ~~кнопка «Office look»: `openOverlay({ mod: "office", key: "office-look" })`~~ | ~~`defaults/mods/bots/card/card.js:180` (до PR #43)~~ | **убрано в PR #43**; тест-grep `tests/mods/bots/card.test.js` |
| office → bots | читает ключ настроек ботов `"quoterm.bots"` и ищет **блоки раскладки ботов** `bots`, `bots-panel`, `panel-body`, чтобы угадать, дойдёт ли команда | `defaults/mods/office/main.js:64-73` | **жёсткая**: внутренности чужого мода |
| office → bots | `run("bots.card-<id>")`, иначе `openOverlay({ mod: "bots", key: "bot-card" })` | `defaults/mods/office/main.js:501-511` | нормальная по форме (оба пути в `defaults/AGENTS.md:1297`, `1340`), но держится на угадывании выше |
| office → bots (данные) | `qc bots --json`; без него — папки ботов по именам терминалов и `<bot>/avatar.png` | `defaults/mods/office/lib/core.js:31-33`; `defaults/mods/office/main.js:338-348` | нормальная: публичные данные ядра; фолбэк по папкам — мягкая |
| office → mail | читает `"quoterm.mail.letters"` | `defaults/mods/office/lib/people.js:12-14` | нормальная: ключ описан (`defaults/AGENTS.md:1088`) |
| mail → office | бар читает все ящики (`--all`) ради сводки писем для офиса | `defaults/mods/mail/main.js:31`, `134-140`; `defaults/mods/mail/lib/core.js:66` | мягкая: основа делает работу для мода поверх, но через общий ключ без имени офиса в логике |
| tabs → office | читает `"quoterm.office"`, ищет блок `office-panel`, рисует кнопку «Office» с иконкой `mods/office/office.svg` | `defaults/mods/tabs/main.js:135-138`, `160` | **жёсткая**: основа знает мод поверх |
| tabs → bots | читает `"quoterm.bots"`, блок `bots-panel`, иконка `mods/bots/bot.svg` | `defaults/mods/tabs/main.js:132-134`, `159` | жёсткая по форме (основа → основа, но вшитый список) |
| tabs → files, changes | кнопки панелей, иконки `mods/files/`, `mods/changes/` | `defaults/mods/tabs/main.js:157-158` | то же: вшитый список панелей, частично через `"workspace.panels"` |
| bots → mail | `run("mail.open-<id>")`, `run("mail.open")`; ключ `"quoterm.mail.peers"` | `defaults/mods/bots/main.js:59`, `307`; `defaults/mods/bots/lib/model.js:3-7` | нормальная: описано (`defaults/AGENTS.md:1085`, `1207`) |
| bots → items | `items.open-<id>` | `defaults/mods/bots/tasks/tab.js:3`, `133` | нормальная: описано |
| bots, new-menu, limits, Настройки → `registry.js` | 5 побайтовых копий файла учётных записей; канон — в моде **limits** | `defaults/mods/limits/lib/registry.js` (канон); копии `defaults/mods/bots/lib/registry.js`, `defaults/mods/bots/avatar/registry.js`, `defaults/mods/new-menu/registry.js`, `defaults/frame/settings/accounts/limits/lib/registry.js`; сверка `src/mods/render_tests/accounts.rs:529-533` | **жёсткая**: основа (боты, New) зависит от файла мода поверх |
| menu, new-menu → worktree | `openOverlay({ mod: "worktree" })` | `defaults/mods/menu/main.js:116`; `defaults/mods/new-menu/main.js:82-83` | нормальная (основа → основа) |
| spaces → menu, machine-add | `openOverlay` по имени | `defaults/mods/spaces/main.js:312`, `402` | нормальная (основа → основа) |
| tabs → menu, new-menu; terminals-bar → menu, picker | `openOverlay` по имени | `defaults/mods/tabs/main.js:119`, `156`; `defaults/mods/terminals-bar/main.js:123`, `157` | нормальная (основа → основа) |
| 20 файлов → workspace-chrome | иконки `mods/workspace-chrome/*.svg` (agents, bots, spaces, picker, pane, machine-add, menu, new-menu, workspace-status, frame) | например `defaults/mods/bots/main.js:179`, `defaults/mods/agents/main.js:164`, `defaults/mods/menu/main.js:85` | мягкая: общий набор иконок живёт внутри мода |
| tabs → pane | иконка `mods/pane/close.svg` | `defaults/mods/tabs/main.js:163` | мягкая (то же) |
| limits → «patchbay» | читает `"patchbay.chat.bindings"`, `"patchbay.sessions"` | `defaults/mods/limits/io/helpers.js:29` | мягкая: ключи внешнего мода, не описаны |

Межмодовых `import` нет ни одного (проверено скриптом по всем `from "../…"` и `import(…)`).
Раскладки (`defaults/layouts/*.json`) называют моды в блоках — это нормальная
связь: раскладка и есть документ сборки.

### 1.4. Сводка жёстких связей

1. Настройки (основа) содержат страницы, ключи и **копии кода** модов поверх: office, limits.
2. `tabs` (основа) вшито знает про office (и bots, files, changes) — кнопки панелей справа.
3. office читает внутренние блоки раскладки и ключ ботов, чтобы решить, как открыть карточку.
4. `registry.js` (учётные записи — основа) канонически лежит в моде limits; боты и New берут копии.
5. Rust гасит заставку по имени `win98`.

## 2. Боты остаются модом: какой публичный API им нужен

Решение владельца (2026-12-02): боты — мод `defaults/mods/bots`, основа приложения по
смыслу, но не по коду. Значит, их граница — **публичный API мода**, и другие моды
(офис, почта, кто угодно) пользуются только им.

### Что нужно другим модам от ботов сегодня

| Кому | Что | Как берут сейчас | Где |
|---|---|---|---|
| офис | список ботов: id, имя, назначение, папка, аватар, live, чаты | `qc bots --json` (ядро) | `defaults/mods/office/lib/core.js:31-33` |
| офис | то же на ядре без `qc bots` | **сам читает папки ботов** и `<id>/avatar.png` | `defaults/mods/office/main.js:338-348` |
| офис | какой терминал чей: бот, прямой чат или работа | метки терминала `bot`, `kind` (ядро) | `defaults/mods/office/lib/people.js` |
| офис | открыть карточку бота | **угадывает** по ключу `"quoterm.bots"` и блокам `bots`/`bots-panel`/`panel-body`, слушает ли панель ботов; да → `bots.card-<id>`, нет → `openOverlay({ mod: "bots", key: "bot-card" })` сам | `defaults/mods/office/main.js:64-73`, `501-511` |
| почта | кто стоит за адресом | терминалы и агенты (ядро); ботов как ботов не знает: ни имени из `bot.md`, ни аватара | `defaults/mods/mail/lib/model.js:114-137`, `defaults/mods/mail/ui/kit.js:46` |
| tabs (вкладка справа) | есть ли вкладка ботов и включена ли | **ключ настроек ботов** `"quoterm.bots"` и блок `bots-panel` | `defaults/mods/tabs/main.js:132-134` |
| Настройки → Bots | где панель ботов | пишет `"quoterm.bots"`, **копия** `place.js` | `defaults/frame/settings/bots.js`, `defaults/frame/settings/bots/place.js` |

В обратную сторону боты берут только публичное: `mail.open-<id>`, `"quoterm.mail.peers"`,
`items.open-<id>`. Это нормальные связи, их не трогаем.

### Предлагаемый API мода ботов

Три слоя. Документируются в `defaults/AGENTS.md`, раздел Bots, как контракт:
поле, которое там названо, не меняет смысла без миграции.

**1. Данные о ботах принадлежат ядру, не моду.**
- Источник один: `qc bots --json` / `qc bots show <id> --json` (поля `id`, `name`,
  `description`, `dir`, `avatar`, `live`, `paused`, `conversations[]` и т. д.) и метки
  терминалов `bot=<id>`, `kind=direct|…`.
- Ни один мод не читает папки ботов (`~/.config/quoterm-core/bots/*`) и ключи
  мода ботов, чтобы узнать что-то о ботах. Фолбэк офиса по папкам (`office/main.js:338-348`)
  удаляется, когда минимальное поддерживаемое ядро умеет `qc bots` (оно уже умеет в 0.1.22).
- Почта, если захочет показывать бота как бота (имя из `bot.md`, аватар), берёт это так же:
  `qc bots --json` + метка `bot` у терминала адреса. Мод ботов ей не нужен.

**2. Действия: команды мода ботов, работающие всегда.**
- Контракт: `bots.card-<id>[.<tab>]`, `bots.open-<id>`, `bots.new`, `bots.import[-<folder>]`
  (уже описаны в `defaults/AGENTS.md:1338-1346`).
- Гарантия, которой сейчас нет: команда срабатывает **где бы ни была панель ботов** —
  слева, во вкладке справа, выключена, отсутствует в раскладке. Сегодня `<mod>.<command>`
  доходит только до копий мода на экране, иначе `unknown command` (`src/window.rs:3126-3134`),
  поэтому офис и гадает.
- Как дать гарантию. Нужен общий примитив приложения, а не код под ботов:
  `mod.json` объявляет команды, которые нельзя терять:
  `"commands": { "card-*": { "open": "overlay" }, "open-*": …, "new": …, "import*": … }`.
  Если ни одна копия мода команду не взяла, приложение открывает объявленный `overlay`
  мода с `props: { command: "card-cto" }`, и копия выполняет её при старте. Это
  расширение ядра приложения → по `AGENTS.md` через Can. Польза любому моду: почте
  (`mail.open-<id>`), items (`items.open-<id>`), офису (`office.look-<id>` без открытого офиса).
- После этого офис зовёт только `run("bots.card-<id>")`. `botsListening` и
  `openOverlay({ mod: "bots", key: "bot-card" })` из офиса удаляются. Окно
  `key: "bot-card"` перестаёт быть публичным API (в `defaults/AGENTS.md:1297` остаётся
  как деталь мода или убирается): одна точка входа вместо двух.
- Пока примитива нет, промежуточный вариант без расширения ядра: мод ботов кладёт в
  общий ключ `"quoterm.bots.listening": true|false` (его копия на экране и слушает команды),
  офис читает только его вместо блоков раскладки. Это убирает знание раскладки ботов,
  но остаётся договорённостью «смотри перед вызовом».

**3. Точки расширения UI ботов для других модов (по желанию владельца).**
- Сейчас другой мод не может добавить что-то в карточку бота, не трогая код ботов.
  `registerTab` (`defaults/mods/bots/card/tabs.js`, `defaults/AGENTS.md:1346-1360`) работает
  только из своей копии мода ботов (`mod.clone`): мод не импортирует чужие файлы.
  Поэтому кнопка «Office look» и оказалась в коде ботов.
- Общий ключ-реестр `"quoterm.bots.actions"`: мод кладёт туда свою запись
  `{ "mod": "office", "id": "look", "title": "Внешность в офисе", "command": "office.look-{bot}" }`,
  карточка рисует такие записи в шапке как кнопки и подставляет `{bot}`. Карточка не знает,
  чьи они; мод, который выключен или удалён, убирает свою запись (или карточка не рисует
  записи модов, которых нет в `mods()`).
- Так владелец, если захочет, получит кнопку внешности на карточке обратно, но её
  принесёт сам офис. Объём S, только мод ботов + офис, без ядра приложения.

**4. Настройки ботов.** Ключ `"quoterm.bots"` (`{ enabled, place }`) — частный ключ мода
и его страницы Настроек. Другие моды его не читают: `tabs` берёт вкладки из раскладки
(план, PR 1), офис — из `quoterm.bots.listening` или примитива команд (PR 3). Копия
`place.js` в Настройках остаётся, пока Настройки не умеют показывать страницу мода (PR 2).

### Что это не трогает
- Rust-ядро приложения про ботов ничего не знает и знать не будет: все пункты, кроме
  примитива команд (общий для всех модов), — внутри модов.
- Данные и жизнь ботов (терминалы, чаты, рутины) остаются у ядра `qc`.

## 3. План развязки

Порядок — от дешёвых и безопасных к структурным. Каждый пункт — один PR.

| № | PR | Что | Объём | Риск |
|---|---|---|---|---|
| 0 | **этот PR** | бот-карточка без «Office look», тест-grep: код ботов не называет office | XS | нет |
| 1 | `fix(tabs): panels from layout, not a list` | `tabs` перестаёт знать office/bots/files/changes: кнопки панелей строятся из детей стека `panel-body` в раскладке (иконка и название — из `mod.json` мода блока: `title`, новое поле `icon`). Ключи `quoterm.office`/`quoterm.bots` tabs больше не читает: сейчас блоки `bots-panel`/`office-panel` остаются в стеке и при выключенном моде, а кнопку прячет tabs по ключу; вместо этого `place.js` мода прячет свой ребёнок стека (`layout.hide`), а tabs показывает кнопки только видимых детей | S | низкий: `tabs` и два `place.js` (+ копии в Настройках); проверить личные раскладки и что `layout.hide` на ребёнке стека работает |
| 2 | `fix(settings): mod settings pages` | Настройки перестают знать office и limits: общий слот «страница настроек мода» — `mod.json` объявляет `"settings": { "title", "icon", "view": "settings.js" }`, Настройки рисуют её как вид мода (`openOverlay`-подобно, внутри страницы). Страницы Office и (позже) Accounts/limits переезжают в свои моды, копии `office/place.js` и `accounts/limits/*` из `frame/` удаляются | M | средний: это расширение API приложения → по правилу `AGENTS.md` обсудить с Can (отвечает «да» на вопросы 1-3: моды не могут встроиться в Настройки сами) |
| 3a | `fix(office): no bots internals` | без расширения ядра: боты пишут `"quoterm.bots.listening"`, офис читает только его вместо блоков раскладки; фолбэк офиса по папкам ботов удаляется (`qc bots` есть у поддерживаемого ядра). API ботов (раздел 2) записывается в `defaults/AGENTS.md` | S | низкий: офис и одна строка в ботах |
| 3b | `fix(app): a mod command reaches a mod not on screen` | общий примитив (раздел 2, п. 2): `mod.json` `"commands"` → приложение открывает `overlay` мода с `props.command`, если копии нет. Боты, почта, items объявляют свои команды. После него `quoterm.bots.listening` и `openOverlay({ key: "bot-card" })` из офиса удаляются | M | средний: ядро приложения (Rust), обсудить с Can |
| 3c | (по желанию) `feat(bots): actions from other mods on the card` | реестр `"quoterm.bots.actions"` (раздел 2, п. 3); офис кладёт «Внешность в офисе» | S | низкий; только если владелец хочет кнопку на карточке обратно |
| 4 | `fix(accounts): the registry belongs to the app` | канон `registry.js` переезжает из мода limits в основу (`frame/` или общий shipped-модуль), limits/bots/new-menu берут его как публичный; если общий импорт невозможен — канон хотя бы в `bots`/основе, а limits держит копию | S | низкий; учесть, что тест в `accounts.rs` проверяет копии |
| 5 | `fix(icons): shared icon set` | `mods/workspace-chrome/*.svg` и `mods/pane/close.svg` → `icons/ui/` (рядом с уже существующим `defaults/icons/`), 20 файлов меняют путь | S | низкий, механика |
| 6 | `fix(splash): no layout names in the app` | заставка гасится по флагу раскладки (`"splash": false` в корне), а не по имени `win98` (`src/window.rs:863`); раскладка `win98` ставит флаг | XS | низкий |

**Что делать первым:** PR 1 (tabs) и PR 3a (офис без внутренностей ботов) — дешёвые,
убирают обе жёсткие связи вокруг ботов и офиса, не трогая API приложения. Затем PR 4 и 5
(механика, без обсуждений). PR 2 и 3b расширяют API приложения: сначала согласовать с Can,
потом делать.

### Пересечение с воркером чатов ботов (item 159, ветка `q0tik/bot-chats`)
На момент записи ветка стоит на `306041e` (до PR #43), работа не закоммичена: меняет
`defaults/mods/bots/main.js`, `defaults/AGENTS.md`, `tests/mods/bots/stubs/host.mjs`,
добавляет `defaults/mods/bots/chats/`.
- PR #43 трогал `card/card.js` и `card.test.js`, которых ветка чатов не касается:
  ребейз на `002106e` чистый, кроме возможного соседства в `defaults/AGENTS.md`
  (раздел офиса у PR #43, раздел ботов у чатов).
- Тест-grep `tests/mods/bots/card.test.js` проверяет, что код ботов не называет офис.
  В новом коде чатов таких ссылок нет. Если появятся, тест упадёт намеренно.
- PR 1, 2, 4, 6 ботов не касаются. PR 3a меняет в ботах одну строку (ключ
  `quoterm.bots.listening` в `main.js`): делать после мержа чатов, `main.js` у них
  меняется. PR 5 меняет пути иконок в 6 файлах ботов (в том числе `main.js`): тоже после
  чатов. PR 3c — карточка ботов, с чатами не пересекается, если чаты не трогают её шапку.
