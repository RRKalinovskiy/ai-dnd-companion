# Phase 8 — Demo plan review

Дата: 2026-11-21. Ревьюер: Phase 8 demo reviewer. Режим: один проход, код и входные docs не менялись; создан только этот отчёт.

## Вердикт

**BLOCK.**

План хорошо декомпозирован и внутренне арифметически сходится, но запускать D1 по нему нельзя. Блокируют три вещи:

1. Контракт v3 не заморожен: `companion.add`, `chat_messages.hero_id`, `world_recaps` и unique-fix для `combat_results` добавляются без freeze-amendment и G0, хотя Phase 7 прямо требует и то, и другое до реализации.
2. 69 pd посчитаны от baseline, которого нет: Phase 7 не начата, а V0/V1-функции (чат, ledger, result DB, memory, notifications, hardcore) в репозитории находятся в состоянии stub/partial.
3. Localization gate обещает «319/269 + UI parity», но не покрывает 1 277 захардкоженных UI-вхождений, 0/691 переведённых описаний и 233 смешанных SRD-текста; 4 pd на E7.1 физически не хватает.

После исправлений F1–F6 и закрытия F7–F12 (ниже) план может стать **PASS WITH FIXES**. Сейчас — **BLOCK** для старта D1.

## Что проверено

- Лимиты: **12 эпиков / 32 задачи / 69 pd** — сходится.
- Волны: D1 = 27 pd, D2 = 16 pd, D3 = 26 pd — сходится.
- Внутренние зависимости: циклов нет. Но три dep — не задачи, а внешние ссылки: `Phase 7 W0`, `freeze`, `active lead`.
- D1 critical path: `2.1 → 1.1 → 1.2 → 2.4` = 5+3+2+4 = **14 pd**. При 3 разработчиках это минимум ~14 рабочих дней, а не 27/3 = 9.
- Сумма волн по critical path: D1 14 + D2 7 + D3 8 = **≥29 рабочих дней** (~6 недель) без ревью, QA, buffer и локализации. 69/3 = 23 — это только суммарная ёмкость, не срок.
- Репозиторий: `worldService`, `chatService`, `successorService`, `memoryService`, `notificationService` отсутствуют; UI миров/героев/наследника отсутствует; `chat_messages`, `trade_ledger`, `combat_results` есть как таблицы, но repository/write path для них нет; `world_recaps` нет; все `src/i18n/content/*.json` — пустые `{}`; `tests/e2e` содержит только README.
- Код не запускался: Phase 7/8 ещё не реализованы; проверка — docs + inventory репозитория.

## Findings (12)

### F1 — P0. Нет freeze-amendment и G0, а контракт уже меняется

**Где:** `docs/phase-7-worlds.md:3` — «Перед реализацией — freeze-amendment и G0». `docs/phase-8-demo-plan.md:3` — Phase 7 остаётся источником, второй контракт не вводится; `:64` добавляет `hero_id` в чат; `:67` фиксирует `world_recaps` (в Phase 7 таблица есть, Phase 8 добавляет `created_at` и repository-семантику); `:98` вводит `companion.add`; `:120` добавляет unique-fix `combat_results`; `:126` ставит dep `freeze`.

**Проблема:** freeze §0.3 (`docs/phase-6-contract-freeze.md:11`) требует сначала менять freeze, затем контракты. В `AiDirective` (`:79-98`) `companion.add` отсутствует. Phase 7 §2 (`:56`) прямо говорит «чат без `hero_id`», а Phase 8 делает `hero_id` nullable-атрибуцией. `combat_results` в freeze (`:749`) имеет `result_id UNIQUE`, но не `(campaign_id, combat_id)`. Ни amendment, ни G0, ни задача на обновление `shared/world.ts`/`shared/contracts.ts` в 32 задачах нет; dep `freeze` — это не задача и не owner.

**Почему P0:** v3-миграция и тесты зафиксируют контракт, которого нет во freeze. `companion.add` не пройдёт strict validator; `hero_id` создаст вторую семантику чата; `combat_results` unique-fix может конфликтовать с уже существующей таблицей. Это ровно тот contract drift, который план сам называет stop condition (`:192`).

**Fix:** отдельный freeze-amendment 2 с явными delta: chat `hero_id` (только attribution), `world_recaps`, `companion.add` + `companionPolicy`, `combat_results` uniqueness, recap semantics. Затем G0 sign-off. Задачу `W0.1` (contract v3) включить в план с owner/pd. До этого D1 не начинать.

### F2 — P0. 69 pd посчитаны от несуществующего baseline; оценки Phase 7 занижены в 2–4 раза

**Где:** `docs/phase-8-demo-plan.md:15` — «оценки — demo-интеграция сверх уже запланированных задач Phase 7»; `:112` — 12/32/69. `docs/phase-7-worlds.md:3` — «план, код не начат»; `:163` — Phase 7 = 86 pd. `docs/phase-6-contract-freeze.md:837` — V1 = 110–135 pd, 10–12 недель на 3 разработчиках; `:820` — полный P0 = 4,5–5 месяцев. `docs/phase-6-v0-plan.md:6` — V0 = 100 pd + 20 buffer, 8 недель.

**Проблема:** 69 pd выглядят как сумма задач, но не как сумма работы. Если Phase 7 W0–W3 не сделаны, demo обязан их сделать; если сделаны — §2 inventory не должен показывать chat/ledger/result DB/memory/notifications как stub/partial. В репозитории нет ни `worldService`, ни `chatService`, ни `successorService`, ни `memoryService`, ни `notificationService`, ни UI миров/героев. При этом 69 pd включают V1-уровень: auto-memory, notifications, hardcore delete, ledger, result DB, companion.add, worlds/heroes/chat.

Сравнение оценок:

| Phase 7 | pd | Phase 8 | pd | Разница |
|---|---:|---|---:|---:|
| W0.2 + W0.3 + W0.4 + W1.1 | 5+4+4+3 = 16 | E2.1 | 5 | 3,2× |
| W2.1 + W2.2 + W3.1 | 5+3+6 = 14 | E2.2 | 4 | 3,5× |
| W1.3 + W3.2 | 6+4 = 10 | E2.4 | 4 | 2,5× |
| W5.1 + W5.2 | 4+3 = 7 | E3.3+3.4 | 3 | 2,3× |
| W6.1 + W6.2 | 6+5 = 11 | E8.1+8.2 | 5 | 2,2× |

**Почему P0:** 69 pd на 3 разработчиках — это ~23 рабочих дня, то есть меньше 5 недель. Freeze уже запретил называть 4-недельный план P0 (`:957`). С critical path D1 14 pd и суммой волн ≥29 дней план не влезает даже в 6 недель без ревью/QA/buffer; с локализацией и лицензиями — 8–10 недель.

**Fix:** объявить baseline одной строкой: «V0/V1/Phase 7 W0–W3 сделаны / не сделаны». Если не сделаны — добавить их pd (минимум W0–W3 среза) и пересчитать. Если сделаны — убрать stub/partial из inventory и подтвердить это тестами/файлами. Добавить 20% buffer, длительности волн и critical path. 69 pd оставить только как «demo delta», не как весь план.

### F3 — P0. Localization: 4 pd не покрывают 319/269/1 277; gate может закрыться с русским UI

**Где:** `docs/phase-8-localization.md:5` — описания не переводились, батчи пустые; `:106` — 924 Cyrillic strings + 353 JSX = 1 277; `:112-116` — только 6 компонентов используют `useI18n`, остальное захардкожено; `:123-135` — 0/319 spells, 0/269 features, 0/691 bilingual; `:137-140` — 233 смешанных SRD-текста; `:142-145` — item names English в RU, NPC/world names Russian в EN; `:149-161` — C-00 P0, C-01…14 P1, UI-01…05. `docs/phase-8-demo-plan.md:108` — E7.1 P0 4 pd; `:136` — файлы E7.1 только `i18n/contentRu.ts`, `content/*.json`, `ru.ts`, `en.ts`; `:137` — E7.2; `:31` — G4 «319/269 + UI parity»; `:189` — audit.

**Проблема:** «319/269» — это только spells/features; в gate нет 95 items, 2 NPC, 6 world notes, 27 companion descriptions, 2 journal entries, 21 Latin literals и 1 277 UI-вхождений. E7.1 не трогает 21 компонент, где эти 1 277 и находятся. E7.2 проверяет i18n-ключи, а захардкоженные строки не являются ключами — тест их не увидит. «UI parity» и «100% audit» не определены: audit — это отчёт, а не перевод; «0 missing» может означать 0 missing keys при 1 277 русских литералах. В §6 сказано «audit стартует параллельно D1», но в таблице E7.1 стоит в D3 и не имеет D1-аллокации.

**Почему P0:** G4 можно закрыть, не переведя ни одного описания и оставив русский UI в EN-режиме. Это ложное «готово», которое план сам запрещает (`:16` — заглушка, скрывающая потерю, считается провалом). 4 pd на 588 описаний + 1 277 UI-строк — нереалистично даже с LLM: нужна нормализация C-00, перевод, вычитка и UI-батчи.

**Fix:** разбить E7 на:
- E7.1a audit + C-00: измерить 1 277, нормализовать 233 mixed labels, зафиксировать 319/269/95/2/6/27/2 — 3–4 pd, старт D1.
- E7.1b content: 319 spells + 269 features + 95 items + homebrew EN + NPC/world — 8–10 pd.
- E7.1c UI-01…05: 21 компонент + 3 model-файла + mock/data — 5–6 pd.
- E7.2 gate: AST-audit «0 Cyrillic literals in EN UI» + no missing keys + spot-check 319/269; отдельно «audit complete» и «translated complete».
Итого ~16–20 pd, а не 5. G4 должен требовать `localizationAudit` + `localizationGate`, а не только `319/269`.

### F4 — P0. Recap не имеет producer-задачи, хотя G1/successor/AI context на него опираются

**Где:** `docs/phase-8-demo-plan.md:67` — таблица `world_recaps`; `:69` — unique `(world_id, through_seq)`; `:71` — repository `getRecap/saveRecap`; `:75` — load; `:77` — «Recap строится детерминированно из public events/сообщений при switch/ending»; `:79` — successor видит full chat + recap; `:28` — G1; `:119` — 1.4 читает recap; `:123` — 2.4 successor.

**Проблема:** нет задачи, которая строит recap, выбирает `through_seq`, сохраняет его при switch/ending и ограничивает размер. 1.1 — repository; 1.4 — чтение; 2.4 — successor. `world_recaps` в текущей БД отсутствует, `chatService`/`worldService` отсутствуют. Если recap не создаётся, successor видит full chat без recap, AI context не получает recap-блок, G1 не закрывается. Empty recap — не ошибка по §3 («нет recap — блока нет»), поэтому тест может пройти, а требование «full chat + recap» — нет.

**Почему P0:** это часть chat persistence P0 и G1. Без producer это мёртвая таблица.

**Fix:** добавить задачу (например, 1.5) `RecapBuilder`: deterministic из public events/сообщений, `through_seq`, max 400 токенов, save on switch/ending, idempotent, fallback empty. Добавить dep к 1.4/2.4 и acceptance: «successor sees full chat and non-empty recap for world with ≥N messages; recap.through_seq = last chat seq at switch».

### F5 — P0. Death path для G3/G5 не обеспечен: V0 даёт только 4 playable outcome, а character-death/tpk — fixtures

**Где:** `docs/phase-6-v0-plan.md:16` — V0 производит 4 playable outcome, `character-death`/`tpk` только contract fixtures. `docs/phase-8-demo-plan.md:102` — result card показывает 4 playable outcome, `character-death`/`tpk` ведут в E8; `:130` — 4.3 loot/XP и death handoff; `:138` — 8.1 death; `:30` — G3 death; `:167` — G5 death. `docs/phase-6-contract-freeze.md:659` — death saves те же, 0 HP → unconscious и т.д.

**Проблема:** ни одна задача не делает так, чтобы `character-death`/`tpk` реально возникал в обычном бое. E8.1 «death only engine» — это lifecycle, а не триггер. Если движок по-прежнему даёт только victory/defeat/retreat/enemies-fled, death screen можно показать только fixture/testTools, а testTools в release выключен. G3/G5 требуют death → ending → successor/hardcore delete в demo-прогоне.

**Почему P0:** без триггера G3 и шаг 7/8 сценария §9 не воспроизводятся.

**Fix:** добавить задачу на death saves/PC death (или явно разрешённый main-only scripted death event для demo) с acceptance «character-death produced by combat engine; tpk produced by all-PC-dead; both map to ending». Включить в dep E8.1 и G3/G5. Если death saves сознательно вне demo — убрать death из G3/G5 или добавить fixture-режим, но не выдавать его за playable demo.

### F6 — P0. Финальные gates не связаны с большинством P0-задач; 11.1 зависит от P1

**Где:** `docs/phase-8-demo-plan.md:145` — 11.1 Release harness, dep `10.3`; `:144` — 10.3 P1; `:146` — 11.2 Demo E2E, dep только `8.2, 9.2, 7.2`; `:147` — 12.1 Acceptance, dep `11.2`; `:152` — L1; `:154` — DoD demo `L2 + G5`.

**Проблема:** 11.2 не зависит от 1.x (chat), 2.x (worlds/heroes), 3.1/3.2 (memory), 3.3/3.4 (companion), 4.x (combat), 5.x (trade), 6.x (icons), 9.1 (notifications), 10.1 (routing). 12.1 не зависит от 11.1. Значит, E2E и acceptance могут быть запущены до готовности половины P0-задач и дать зелёный G5 на подмножестве. 11.1 (P0 release) зависит от 10.3 (P1 polish): либо release harness блокируется P1, либо P1 получает ненужный приоритет. `tests/e2e` сейчас содержит только README — E2E-каркаса нет.

**Почему P0:** G5 «полный demo-сценарий» не доказывает полноту, если его граф зависимостей не включает проверяемые фичи. Это классический false green.

**Fix:** 11.2 dep = все P0 feature tasks (1.1–1.4, 2.1–2.4, 3.1–3.4, 4.1–4.3, 5.1/5.3, 6.1/6.2, 7.1/7.2, 8.1/8.2, 9.1/9.2, 10.1/10.2). 12.1 dep = 11.1 + 11.2. 11.1 dep = 10.1, не 10.3. Добавить V0 exit gate как precondition; L2 запускать после 11.2.

### F7 — P1. Бюджет AI-контекста арифметически не сходится: 1800 + 400 + 1200 > 3000

**Где:** `docs/phase-8-demo-plan.md:77` — recent ≤1800, recap ≤400, user ≤3k, total ≤6.5k; `:119` — то же в 1.4. `docs/phase-6-contract-freeze.md:298-303` — user ≤3k, memory ≤1200, total ≤6.5k; cut order не содержит chat/memory. `docs/phase-7-worlds.md:102-105` — chat в user ≤3k, memory ≤1200.

**Проблема:** 1800 + 400 + 1200 = 3400 токенов до hero/company. Даже если memory — отдельный блок, freeze называет memory подбюджетом user. План не говорит, что режется первым: chat? recap? memory? «Переполнение режет старые сообщения, затем recap» — это новая cut-политика, которой нет в freeze, и она не трогает memory. Итог: либо фактический prompt >3k, либо скрытое урезание memory без acceptance.

**Почему P1:** это риск stale/overflow и контрактного расхождения; метрика G5 «≤6.5k» может быть выполнена только за счёт молчаливого выброса памяти.

**Fix:** зафиксировать раскладку user-бюджета: например, chat 1400 + recap 300 + memory 900 + hero/company 400 = 3000. Добавить memory в cut order после recap. Acceptance: exact token fixture, memory не теряется молча, при переполнении — явный `budget` или детерминированный trim с логом. Если нужен больший user-бюджет — amendment freeze, а не тихое превышение.

### F8 — P1. Freeze-alignment: имена сервисов, notifications, memory и companion acceptance расходятся с freeze

**Где/что:**

- **Сервисы.** `docs/phase-6-contract-freeze.md:984-993`: канон — `GameService`/`CampaignService`, `SchedulerService`; `worldService` — «не использовать», `notificationService` — не использовать как владельца таблицы. `docs/phase-8-demo-plan.md:120` — `worldService.ts`; `:140-141` — `notificationService.ts`. Phase 7 W1.1 тоже вводит `WorldService`, но freeze его retiring; нужно решение, а не два имени.
- **Notifications.** Freeze `:691-714` требует combat deferral, ≤1 push/response, ≤5 pending/≤10 в игровой день, anti-spam 20 c, обязательный `dedupeKey`, `delayMinutes` 0…43200, `relatedEntity.kind`, `quest.timer` authored, no push с encounter. E9.1 `:140` — только game clock/toast/inbox/dedupe/expiry; E9.2 `:141` — только ≤high/no critical/real/one per turn. Combat deferral и лимиты не в acceptance.
- **Memory.** Freeze `:377-384` — player edits win, `lockedFields`, tombstone, `expectedRevision`, `conflict`/`duplicate`; E3.1 `:124` — только auto/heroId/no secrets/idempotent; E3.2 `:125` — close/fail/decline/apply once. Нет acceptance на «AI не перезаписывает player-owned», «удалённое не воссоздаётся», «stale revision → conflict».
- **Companion.** Phase 7 `:109-120` — solo, без mixed batch, в бою/смерти `policy-denied`, `npcId` из известных, decline no-op, повтор идемпотентен. E3.3 `:126` — template-only/no stats/capacity/duplicate/combat; E3.4 `:127` — confirm once/decline/no DB. Нет acceptance на solo/mixed/policy/combat/death.

**Почему P1:** это не косметика: при текущих acceptance AI может пушить в бою, перезаписывать память игрока или принимать companion в mixed batch; имена сервисов размывают ownership.

**Fix:** либо привести имена к freeze (`CampaignService`/`SchedulerService`), либо добавить amendment. Добавить в acceptance/тесты freeze-инварианты notifications/memory/companion; взять `notificationContract`, `memoryContract`, `companionDirective` из freeze/Phase 7.

### F9 — P1. Hardcore delete не проверяет purge чата и recap; G5 шаг 8 может оставить данные

**Где:** `docs/phase-8-demo-plan.md:75` — чат живёт до удаления мира; `:139` — 8.2 hardcore final/delete/undo; `:168` — G5 «чат удаляется вместе с миром»; `docs/phase-7-worlds.md:133` — удаляются герои, компании, память, чат, snapshots/events; `docs/phase-6-contract-freeze.md:630-643` — chat_messages скрываются/purge. E8.2 dep только 8.1; acceptance нет chat purge. `world_recaps` (`:67`) не имеет FK/cascade.

**Проблема:** chat repository имеет `purge(worldId)`, но 8.2 его не требует; `world_recaps` может остаться orphan. Freeze §7.4 прямо называет чат частью delete. G5 шаг 8 проверяет «чат удаляется вместе с миром», но ни одна задача не отвечает за это в acceptance.

**Почему P1:** data-retention/privacy breach при hardcore delete; G5 может пройти по UI, оставив строки.

**Fix:** E8.2 dep 1.1/1.2; acceptance: purge `chat_messages`, `world_recaps`, snapshots/events, hero/company/memory; `world_recaps.world_id` FK `campaigns(id) ON DELETE CASCADE`; test `hardcoreDelete` + `chatCountAfterPurge=0`.

### F10 — P1. Map art не имеет источника/лицензии; spell icons gate не задаёт semantic threshold

**Где:** `docs/phase-8-demo-plan.md:49` — map/tokens partial, authored map art/интеграция нет; `:102` — два authored encounter с map backdrop; `:106` — assets/incoming/spell-icons единственный источник, «других новых ассетов demo не требует»; `:128` — 4.1 files assets; `:134` — 6.1 319 assignable/V0 13/fallback; `:29` — G2 spell icons. `assets/incoming/spell-icons/README.md:25-30` — 259/319 exact+strong, 57 gap, 3 weak; `:81-83` — PNG не публикуются паком.

**Проблема:** E4.1 требует два authored map backdrop, но E6 говорит, что новых ассетов нет; лицензионный манифест E6.2 покрывает только spell icons. Либо карты уже есть (тогда нужно указать источник/лицензию и dep), либо G2 блокируется. По иконкам: 81,2% semantic, 60 weak/gap; G2 не говорит, какой процент acceptable, поэтому «spell icons» может пройти с 60 fallback-иконками, включая семантически неверные.

**Почему P1:** G2 может быть заблокирован отсутствующим art или закрыт некачественными иконками; лицензионный риск на карты не покрыт.

**Fix:** указать существующие V0 maps `forest-road`/`crown-hall` как источник или добавить задачу на 2 authored backdrop + license. Для иконок: acceptance V0 13/13 exact/strong; demo ≥259/319 exact+strong, 60 gap listed with fallback; no layout shift; `assetLicenses` covers all used icons and maps. Добавить dep 4.1 → asset task.

### F11 — P1. Gates не имеют owner/evidence/fail; нет длительности волн, buffer и stop-триггеров по baseline

**Где:** `docs/phase-8-demo-plan.md:26-32` — G1–G5 только критерии; `:112` — 69 pd; `:171-181` — метрики; `:183-194` — риски/stop. Для сравнения `docs/phase-6-v0-plan.md:120-127` — gate table с owner/провалом; `docs/phase-6-verification-policy.md:11-13` — L0/L1/L2.

**Проблема:** у G1–G5 нет owner, команды/evidence, fail action и даты. G4 смешивает «audit 319/269», «UI parity», «asset licenses», «testTools off» и «L2» — это разные типы критериев; «L2» — уровень верификации, а не gate. G5 «0 P0 blocker» самореферентно. Нет stop для «Phase 7 W0–W3 не готовы», «V0/V1 baseline не подтверждён», «D1 вышел за 14 pd», «localization audit не измерил 1 277». Существующие stop conditions хороши качественно, но не управляют сроком/ёмкостью.

**Почему P1:** gates можно закрыть мнением, а не evidence; при срыве не будет автоматического стопа.

**Fix:** для каждого gate — owner, команда/артефакт, fail/stop, дата. Добавить wave durations и 20% buffer. Определить «audit complete» ≠ «translated complete». Добавить stop: Phase 7/V0 baseline не подтверждён; D1 critical path >14 рабочих дней; localization audit не покрыл 1 277; любой P0 без owner.

### F12 — P2. Мелкие schema/ops-разрывы: FK recap, cross-world hero_id, chat export, L2 order, combat lock

**Где/что:**

- `world_recaps.world_id` (`docs/phase-8-demo-plan.md:67`) не имеет FK/cascade; возможны orphan recap после purge.
- `chat_messages.hero_id` (`:64`) FK только `heroes(id)`, без composite `(world_id, hero_id)`; при ошибке repository можно атрибутировать сообщение герою чужого мира (метаданные, не текст, но cross-world identity leak).
- `:75` «full — export» — экспорт чата есть в freeze §9.4, но задачи/acceptance на export нет; non-goal `:9` говорит world import/export вне demo — нужно разделить chat export и world export.
- `:153` L2: `npm test` переключает native ABI на Node; `verify:native` требует `rebuild:electron` до запуска, а не «перед Electron» вообще (`docs/phase-6-verification-policy.md:27`).
- `:92` «в бою switch/active-hero disabled» есть только в acceptance-абзаце, ни у 2.2, ни у 10.1 нет теста/acceptance на combat lock.

**Почему P2:** по отдельности не блокируют demo, но дают orphan-данные, flaky L2 и непроверенный UX-инвариант.

**Fix:** FK/cascade для recap; composite-check или service validation для `hero_id`; задача/acceptance chat export или убрать «export»; L2 order `npm test → build → check:secrets → rebuild:electron → verify:native → smoke`; acceptance `combatSwitchDisabled` в 2.2/10.1.

## 5 demo gates: реальность и условия

| Gate | Реален? | Что проверяет | Чего не хватает |
|---|---|---|---|
| **G1** | Да, но условно | 2 мира/2 героя; restart; switch; successor full chat + recap | Recap producer (F4); D1 critical path 14 pd (F2); contract v3 (F1) |
| **G2** | Да, но условно | AI-only encounter → map/tokens → result DB + loot/XP; trade offer/commit/ledger; spell icons | V0 AI-only/quote/commit assumed; map art source/license (F10); ledger/result write path сейчас stub; icons 81,2% semantic без threshold |
| **G3** | Да, но условно | auto memory + quest confirm; companion.add; in-app notification; death/successor/hardcore delete | Death trigger (F5); notification freeze acceptance (F8); hardcore chat purge (F9) |
| **G4** | **Нет в текущем виде** | RU/EN audit 319/269 + UI parity; asset licenses; testTools off; L2 | 1 277 UI не покрыты; 0/691; C-00; E7.1 4 pd; «UI parity»/«audit» не определены (F3); L2 — не критерий gate |
| **G5** | Да, но неверно связан | Полный сценарий §9; метрики; 0 P0 | 11.2 dep только 8.2/9.2/7.2; 12.1 не зависит 11.1; E2E-каркаса нет (F6); «0 P0» самореферентно |

Итог: **G1–G3 — реальные функциональные gates**, но с неоплаченными prerequisites. **G4 не готов**: он может закрыться без перевода. **G5 реален по сценарию, но его dependency graph не доказывает полноту.**

## Что можно запускать в D1

**D1 в текущем виде (1.1–1.4, 2.1–2.4, 10.1) запускать нельзя** до F1/F2: нет freeze-amendment/G0, нет Phase 7 W0–W3, нет v3-контракта. Это не «осторожность» — это прямое требование вводной части Phase 7 и freeze §0.3.

Что можно запускать **параллельно/до D1**, не нарушая freeze и не выдавая заглушки за готовое:

1. **Freeze-amendment 2 + G0** — docs/owners, без кода. Включить chat `hero_id`, `world_recaps`, `companion.add`, `combat_results` unique, recap semantics.
2. **Baseline-аудит** — отметить, что Phase 7 W0–W3 и V0/V1 реально сделано; сверить §2 inventory с репозиторием; пересчитать 69 pd и D1 critical path.
3. **Localization audit, только измерение** — 319/269/1 277, C-00 inventory, карта 21 компонента; без перевода и без закрытия G4. E7.1a можно начинать в D1.
4. **Asset licenses / E6.2** — манифест Colorless Lab + game-icons, attribution, no PNG pack; отдельно решить map art (F10). Это не требует контракта.
5. **Spell icons integration / E6.1** — mapping 319 уже есть; можно делать параллельно, если UI-компоненты не конфликтуют с D1.
6. **Trade offer UI + ledger / E5.1, E5.3** — таблицы v2 уже есть, контракт trade заморожен; можно начинать после 5.1, не дожидаясь world/hero. Но это D2-работа, не D1-gate.
7. **1366/a11y baseline / E10.2** — аудит существующих компонентов; без новых контрактов.

**Не запускать до amendment/G0:** v3-миграцию и chat repository (1.1), world registry/wizard/switcher (2.x), recap, companion.add, death/hardcore, notifications, `worldService`/`notificationService` в текущих именах.

## Условия снятия BLOCK

Минимальный набор для повторного ревью:

1. Freeze-amendment 2 + G0; задача `W0.1` contract v3 с owner/pd; `companion.add` и chat delta явно в контракте.
2. Подтверждённый baseline: V0/V1/Phase 7 W0–W3 — что сделано, что нет; 69 pd пересчитаны с Phase 7-срезом, локализацией и 20% buffer; опубликованы длительности волн и critical path.
3. E7 разделён на audit/C-00/content/UI-батчи; 1 277 в плане; G4 требует AST-audit и «translated», а не только «audit 319/269».
4. Добавлены задачи recap producer и death trigger; E8.2 проверяет chat/recap purge.
5. 11.1/11.2/12.1 перепаяны: 11.2 зависит от всех P0-фич, 12.1 — от 11.1+11.2; V0 exit gate; L2 после E2E.
6. Исправлен user-бюджет 1800+400+1200>3000; добавлены freeze-инварианты notifications/memory/companion; канонические имена сервисов.

После этого план можно перевести в **PASS WITH FIXES** и запускать D1. До этого — **BLOCK**.

---

Секреты, ключи и канареечные значения в отчёте не раскрываются. Код и входные документы не изменялись; создан только `docs/phase-8-review.md`.
