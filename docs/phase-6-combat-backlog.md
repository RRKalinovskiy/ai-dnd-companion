# Phase 6 — Combat: implementation backlog

> **Канонический контракт:** `docs/phase-6-contract-freeze.md` (v1). При конфликте побеждает freeze; этот документ обязан быть приведён к нему.

Статус: рабочий backlog, код не начат.
Версия: 4 (базовый backlog + hardcore + удаление ручного старта боя + Settings test hook).
Дата: 2026-11-20.

Источники: `docs/phase-6-combat-plan.md`, `docs/ui-reference.md`, `src/shared/contracts.ts`, `src/core/combat.ts`, `src/core/engine.ts`, `src/main/services/gameService.ts`, `src/renderer/App.tsx`, `src/renderer/components/CombatPanel.tsx`, `src/renderer/components/Layout.tsx`.

## 0. Рамки и соглашения

### 0.1 Что уже есть

- `CombatState`: инициатива, `round`, `turnIndex`, `status` (`setup | active | ended`), `combatants`, строковый `log`.
- `Combatant`: HP, AC, инициатива, условия, экономика действий, концентрация. Нет позиции, размера, скорости, спасбросков от смерти.
- Интенты: `combat.start`, `combat.attack`, `combat.next-turn`, `combat.end`, `spell.cast`.
- Encounter и профили атак врагов захардкожены в `src/core/engine.ts` (`ENCOUNTERS`, `ENEMY_ATTACK_PROFILES`), доступен только `goblin-ambush`.
- `CombatPanel` — боковая карточка; полноэкранного окна, карты и токенов нет.
- Ручной старт боя существует в трёх местах: topbar `Начать бой` в `Layout.tsx`, `handleStartCombat`/`GOBLIN_AMBUSH_ENCOUNTER_ID` в `App.tsx`, кнопка `Начать засаду гоблинов` и prop `onStart` в `CombatPanel.tsx`. Всё это будет удалено в `C-cleanup-01`.
- AI умеет только нарратив (`ai.narrate`); структурированных директив, валидатора и подтверждения нет.
- `WorldConfig`, спасбросков от смерти, `CampaignState`, `CombatResult` и потока удаления мира нет.
- Сеть выключена флагом `FEATURE_FLAGS.network = false`; не трогаем.

### 0.2 Приоритеты и оценки

- **P0** — без этого нельзя выпускать боевое окно и hardcore-путь.
- **P1** — тактическое расширение после P0.
- **P2** — явно вне первой версии, не обещаем.
- Оценка: **S** = 0.5–1 день, **M** = 1–2 дня, **L** = 3–5 дней, **XL** = 6+ дней. Оценки — инженерные дни, не календарь.
- ID задачи стабилен; зависимости указаны по ID. Если зависимость не закрыта, задача не берётся.

### 0.3 P0 scope

P0 включает:

- контракты и версии: `EncounterDefinition`, `MonsterDefinition`, `MapDefinition`, `Token`, `BossPhase`, `CombatResult`, `WorldConfig`, `CampaignState`, `schemaVersion`;
- вынос encounter/enemy profiles из `engine.ts` в контент;
- сетку 5 ft, Chebyshev, movement, difficult terrain, occupied, doors;
- токены, карту, инициативу, полноэкранное окно;
- три архетипа врагов: brute, skirmisher, artillery; seeded RNG;
- одного босса с двумя фазами;
- AI-директиву `encounter.start`, валидатор, confirmation card;
- результат боя в AI-чат;
- hardcore: спасброски от смерти, `character-death`, `campaign.end`, блокировку воскрешения/продолжения, отдельное подтверждение удаления мира;
- сохранение/загрузку, совместимость старых снимков, event log;
- удаление всех ручных кнопок старта боя после готовности окна;
- Settings-only test hook за `FEATURE_FLAGS.testTools` для проверки боя без AI.

### 0.4 P0 non-goals

Не обещаем в P0 и не считаем блокером:

- редактор карт и encounter-редактор (P2);
- туман войны, свет, LOS-рендер (P2);
- LOS/стены и укрытия (P1);
- AoE-шаблоны и выбор целей по площади (P1);
- полноценный pathfinding монстров (P1);
- мораль, 8–10 архетипов, legendary/lair (P1);
- высоту, полёт, 3D-кубики, opportunity attacks, катсцены;
- торговлю и пуши (отдельные подсистемы);
- сеть и мультиплеер;
- ручной запуск боя из UI — его не будет после `C-cleanup-01`.

### 0.5 Definition of Done для P0

- На 1366×768: AI-оффер → подтверждение → setup → бой → результат → карточка в чате, без скролла страницы.
- На 1280×720 всё помещается; ниже 900 — ToM-фолбэк без карты.
- Бой запускается только AI-директивой. В продуктовом DOM нет manual start.
- Settings test hook работает без AI при `FEATURE_FLAGS.testTools = true`; при `false` кнопки нет, продуктовый UI не меняется.
- Hardcore: смерть персонажа завершает кампанию, блокирует воскрешение/продолжение, deletion — только после отдельного подтверждения.
- 0 AI-записей в state; 0 AI-удалений данных.
- 60 fps при 20 токенах; p95 AI < 6 с; до старта боя ≤ 2 клика после оффера.
- `npm run typecheck`, `npm test`, `npm run build` зелёные; golden/simulation/contract/E2E зелёные.

## 1. Целевой поток

### 1.1 Основной поток

1. Игрок пишет действие в AI-чат или сцена меняется по сюжету.
2. Main собирает запрос: сцена, партия, `WorldConfig` (hardcore, длина сессии, цель, сложность), allowlist доступных encounter'ов (id, название, уровень, сложность, одна строка описания).
3. AI возвращает нарратив и, если фикция располагает, `encounterOffer` с `encounterId` и причиной. AI не передаёт HP, позиции, статы, золото и не удаляет данные.
4. Main обогащает оффер в `AiDirective`: `directiveId`, `baseCombatId`, `expiresAt`, `createdAt`; валидирует схему, allowlist, состояние мира, hardcore-совместимость, отсутствие активного боя, stale/duplicate.
5. Если политика `confirm` (P0 default), в чате появляется confirmation card: название, цель, сложность, босс, причина, «Начать подготовку» / «Отклонить». Если `forbidden` — оффер не показывается. `auto` — P1.
6. Игрок подтверждает. Renderer отправляет `combat.start` с `encounterId`, `sourceDirectiveId`, `baseCombatId`. Main проверяет ещё раз и в одной транзакции создаёт `CombatState` в `setup`, расставляет токены по spawn-зонам, пишет событие.
7. Открывается `CombatWindow` в режиме setup: карта, состав, сложность, `WorldConfig`, босс-тег, расстановка. Игрок двигает токены в пределах spawn-зон. «Начать бой» → `combat.begin`.
8. `combat.begin` бросает инициативу (seeded RNG), статус `active`, раунд 1. Бой идёт: move, attack, spell, next-turn. Враги и компаньоны действуют скриптами; UI проигрывает уже рассчитанные структурированные события.
9. Бой заканчивается: победа, поражение, отступление, `enemies-fled` или `character-death`. Движок один раз строит `CombatResult`, пишет `combat.result`.
10. В hardcore смерть персонажа дополнительно пишет `campaign.end`, статус кампании `ended`. Result screen показывает финал. «Смотреть финал» → AI-нарратив по `CombatResult`; AI только описывает, не удаляет.
11. Удаление мира и чата — отдельная кнопка «Удалить мир…», отдельный диалог с подтверждением, отдельный IPC. Автоматически в бою данные не удаляются.

Схема:

`AI encounterOffer → validation → confirmation card → combat.start (setup) → placement → combat.begin → battle → combat.result → [campaign.end] → AI finale → optional separate world deletion`

### 1.2 Hardcore-ветка

- `WorldConfig.hardcore` по умолчанию `false`; включается только до старта мира, с предупреждением и явным подтверждением. После старта конфиг заблокирован.
- При HP 0 персонаж получает `unconscious` и спасброски от смерти. 3 успеха — `stable`; 3 провала — `dead`; natural 1 — два провала; natural 20 — 1 HP и `alive`; урон по 0 HP — провал; massive damage — мгновенная смерть.
- В hardcore смерть **player character** (не компаньона) немедленно завершает бой с `outcome: 'character-death'`, затем `campaign.end`.
- Блокируются: `revivify`, `raise dead`, любые resurrection-эффекты, `character.create`, новый `combat.start`, продолжение ходов, загрузка в активный бой. Разрешены только read-only просмотр, AI-финал и `campaign.*`.
- AI не удаляет данные. Единственный путь удаления — UI → confirmation modal → `world.delete`.
- Автоматического удаления нет ни в `combat.end`, ни в `campaign.end`, ни в AI-ответе.
- Non-hardcore: смерть player character не завершает кампанию; бой может продолжаться, если живы компаньоны; воскрешение разрешено.

### 1.3 Ошибочные ветки

| Ситуация | Поведение |
|---|---|
| AI недоступен / нет ключа / timeout / 429 | Продуктовый бой не начинается. В чате системное сообщение «AI-мастер недоступен» и кнопка «Настроить AI». Ручного продуктового обхода нет. Исключение — Settings → «Тестирование» при `FEATURE_FLAGS.testTools = true`; это тестовый путь, не AI-оффер. |
| AI вернул битый JSON | Нарратив не показывается или показывается безопасная заглушка; директива отбрасывается; state не меняется; лог без секретов. |
| Неизвестный `encounterId` | Оффер отклонён в main; в чате «Сцена недоступна»; allowlist не раскрывается полностью. |
| Уже идёт бой / setup | Оффер отклонён как stale; предложение закрыть текущий бой. |
| `baseCombatId` не совпадает | Оффер stale; карточка помечается «Сцена изменилась», повторный запрос. |
| Двойной клик по подтверждению | Второй `combat.start` отклонён; идемпотентность по `sourceDirectiveId`; UI блокирует кнопку. |
| Hardcore: encounter не hardcore-eligible | Оффер отклонён; AI получает причину; предлагается другой encounter. |
| Смерть персонажа в hardcore | `character-death` → `campaign.end`; бой остановлен; дальнейшие интенты отклонены. |
| Попытка воскрешения после `campaign.end` | Typed rejection; UI показывает «Кампания окончена»; AI не предлагает воскрешение. |
| Удаление мира без подтверждения | IPC отклонён; данные не тронуты; в лог пишется отказ без секретов. |
| AI пытается удалить мир | Нет такой директивы; поле отбрасывается валидатором; state не меняется; тест обязателен. |

### 1.4 Инварианты

1. AI не меняет HP, позиции, статы, золото, инвентарь и не удаляет данные.
2. AI передаёт только `encounterId` и причину; механику считает движок.
3. В production `combat.start` невозможен без валидированной директивы и `sourceDirectiveId`.
4. `campaign.end` не удаляет данные; удаление — только отдельный UI-flow.
5. Renderer не пишет state; только интенты.
6. Любое боевое изменение имеет структурированное событие; анимация вторична.
7. Старые снимки читаются; будущая версия схемы fail-closed.

## 2. Epics и задачи

### C0 — Контракты, версии, сохранение, event log

Цель: один стабильный контракт боя и мира, совместимый со старыми снимками, с версиями контента и детерминированным event log.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C0-01 | P0 | Версионирование: `schemaVersion` у `GameSnapshot`/`CombatState`, политика additive-only, дефолты для старых снимков, fail-closed на будущую версию. | `src/shared/contracts.ts`, `src/storage/repositories.ts`, `docs/decisions.md` | — | S (1) | AC: старый снимок без версии читается и получает дефолты; новый round-trip; будущая версия даёт typed error, а не silent drop. Tests: snapshot compatibility, schema defaults, corrupt/unknown version. |
| C0-02 | P0 | Контракты контента и боя: `EncounterDefinition`, `MonsterDefinition`, `MapDefinition`, `Token`, `BossPhase`, `CombatResult`, `CombatLogEntry`, резерв `lifeState/deathSaves` и `campaign`. Строгие лимиты массивов и id. | `src/shared/contracts.ts`, возможно `src/shared/combat.ts` | C0-01 | L (4) | AC: все схемы Zod + TS; токен имеет `position: grid cell | theater zone`; id/размеры/ссылки валидируются; невалидные фикстуры падают; нет `any`. Tests: contract fixtures, content refs, bounds. |
| C0-03 | P0 | `CombatState` v2 и единый вход: `combat.start` создаёт `setup`, `combat.place-token`, `combat.begin` бросает инициативу; `combat.move`, `combat.interact`; старые `attack/next-turn/end` сохраняются. В production `combat.start` требует `sourceDirectiveId`. | `src/shared/contracts.ts`, `src/core/combat.ts`, `src/core/engine.ts` | C0-02 | L (4) | AC: setup без инициативы; begin → active; повторный start отклонён; start без директивы в production отклонён; seed/test harness вызывает core `startCombat` напрямую; старые интенты работают. Tests: engine combat flow, setup/begin, idempotency. |
| C0-04 | P0 | `CombatResult` и before-state: исход, раунды, партия до/после, враги, лут, XP, цель, ключевые события, digest, `resultId`. | `src/core/combat/result.ts`, `src/shared/contracts.ts` | C0-02, C0-03 | M (2) | AC: результат строится один раз при завершении; `character-death` поддержан; before/after берутся из стартового снимка; digest стабилен; повторный вызов идемпотентен. Tests: victory/defeat/retreat/character-death, idempotency. |
| C0-05 | P0 | Структурированный combat log и event payload v2: типы событий, `seq`, round, actor/target, bounded data; event log не хранит весь snapshot на каждую атаку. | `src/core/combat/log.ts`, `src/core/engine.ts`, `src/main/services/gameService.ts` | C0-02, C0-03 | M (2) | AC: каждое механическое изменение даёт entry; порядок детерминирован; `log` совместим; payload содержит ids/rolls/resultId, а не whole state; старые события читаются. Tests: log order, payload size, backward read. |
| C0-06 | P0 | Ревизия и stale-поля: `revision` снимка, `baseCombatId`, `sourceDirectiveId`; инкремент в GameService; audit в событии. | `src/main/services/gameService.ts`, `src/shared/contracts.ts` | C0-03 | S (1) | AC: revision растёт на каждый dispatch; `baseCombatId` меняется на start/end; повторный `sourceDirectiveId` не создаёт второй бой; stale-тест. |
| C0-07 | P0 | Совместимость снимков и event log: загрузка legacy, backfill, запрет записи при неизвестной версии; тесты storage. | `src/storage/repositories.ts`, `src/storage/migrations.ts`, `tests/storage` | C0-01…C0-06 | M (2) | AC: legacy snapshot с `goblin-ambush` загружается; новый снимок round-trip; corrupt JSON — typed error; event log backward-compatible; P0 не требует новой DB-таблицы. Tests: migrations, snapshots, events. |
| C0-08 | P1 | Таблица `combat_results` + запрос истории; миграция v2; один результат на combatId. | `src/storage/migrations.ts`, `src/storage/repositories.ts` | C0-04, C0-07 | M (2) | AC: результат пишется один раз; список по session; duplicate отклонён; миграция идемпотентна. Tests: migration, repository. |
| C0-09 | P1 | Детерминированный replay из event log: seed + entries, state hash, 100 боёв. | `src/core/combat/replay.ts`, `tests/core` | C0-05, C0-06, C5-02 | M (2) | AC: replay даёт тот же hash; RNG не дрейфует; расхождение указывает на первое событие. Tests: replay 100 seeded combats. |

### C1 — Контент: монстры, encounter'ы, карты, босс

Цель: убрать хардкод из движка, получить каталог с версиями и allowlist для AI.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C1-01 | P0 | Каталог монстров: goblin, hobgoblin, crown guard, crown guard captain. AC/HP/скорости/атаки/поведение/XP/портрет. | `src/content/monsters.ts` | C0-02 | M (2) | AC: схемы валидны; goblin/hobgoblin совпадают с текущими числами; у каждого есть behavior profile и portrait id. Tests: content schema, goblin parity. |
| C1-02 | P0 | Каталог encounter'ов и registry: `goblin-ambush`, `crown-guard`; группы, spawn-зоны, objective, loot, XP, difficulty, `hardcoreEligible`, `enabled`. Allowlist API. | `src/content/encounters.ts`, `src/content/combatCatalog.ts` | C1-01, C0-02 | M (2) | AC: все ссылки на map/monster существуют; encounter можно получить по id/version; неизвестный id даёт список доступных; disabled не попадает в allowlist. Tests: refs, allowlist, disabled. |
| C1-03 | P0 | Каталог карт: `forest-road` 20×12 и `crown-hall` 24×14; layout rows/legend, difficult terrain, doors, spawn-зоны, background asset. | `src/content/maps.ts`, `src/renderer/assets` | C0-02 | L (4) | AC: карты прямоугольные; все символы в legend; spawn/doors в границах; 40 px cell на 1366; background — placeholder без финальной графики. Tests: map validation, bounds. |
| C1-04 | P0 | Вынос `ENCOUNTERS`/`ENEMY_ATTACK_PROFILES` из `engine.ts`; lookup по id/version; сохранить поведение `goblin-ambush` как golden. | `src/core/engine.ts`, `src/content/combatCatalog.ts` | C1-01…C1-03 | M (2) | AC: в `engine.ts` нет таблиц врагов; unknown id — ошибка с allowlist; goblin parity golden зелёный; engine не импортирует renderer/storage. Tests: engine parity, unknown encounter. |
| C1-05 | P0 | Контент босса «Страж короны»: 180 HP, AC 18, speed 30, 2 фазы на 50%, 2 стража, phase actions, XP/loot, portrait. | `src/content/monsters.ts`, `src/content/encounters.ts`, `src/content/maps.ts` | C1-01…C1-03 | M (2) | AC: boss id стабилен; phase 2 меняет атаки/скорость, не AC без причины; guards в spawn; golden fixture. Tests: content, boss refs. |
| C1-06 | P0 | `WorldConfig`-масштабирование encounter'а: `scaleEncounter(def, worldConfig, party)`; difficulty bands, session length variants, party size, max adds; без изменения AC; deterministic; `hardcoreEligible`. | `src/core/combat/scaling.ts`, `src/content/encounters.ts` | C1-02, C9-01 | M (2) | AC: story/balanced/tactical дают предсказуемые группы; one-shot/short/campaign выбирают вариант; hardcore не меняет статы, но требует eligibility; результат в bounds; setup показывает прогноз. Tests: scaling bands, determinism, hardcore rejection. |
| C1-07 | P1 | 8–10 архетипов и варианты: support, leader, boss, elite; content tests и simulation bands. | `src/content/monsters.ts`, `src/core/combat/ai` | C5-01 | L (4) | AC: каждый архетип имеет профиль и контрпример; симуляции без зависаний. Tests: content, sim. |
| C1-08 | P1 | Дополнительные карты/арены, варианты boss arena; без LOS/тумана. | `src/content/maps.ts` | C1-03 | M (2) | AC: 2+ карты; spawn/doors валидны; никакой редактор. Tests: map validation. |

### C2 — Сетка, движение, двери, дистанции

Цель: карта влияет на механику, а не является декором.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C2-01 | P0 | Геометрия: `Cell`, bounds, Chebyshev, footprint 1×1/2×2, adjacency, range bands (5/10/30/60/120 ft), детерминированные соседи. | `src/core/combat/geometry.ts` | C0-02 | M (2) | AC: диагональ = 5 ft; footprint занимает все клетки; adjacency для 2×2 корректна; вне границ отклонено; property tests. |
| C2-02 | P0 | A*: blocked, difficult terrain ×2, occupied, closed doors, max cost; детерминированный tie-break. | `src/core/combat/pathfinding.ts` | C2-01 | L (4) | AC: shortest cost; difficult cell = 10 ft; occupied нельзя; closed door блокирует; budget не превышен; одинаковый путь при одинаковом входе. Tests: maze, door, occupied, budget. |
| C2-03 | P0 | `combat.move`: только активный, path validation, `movementUsed` 5/10, нельзя закончить на occupied, path preview, отмена. | `src/core/combat/movement.ts`, `src/core/engine.ts` | C2-02, C0-03 | M (2) | AC: move на 30 ft списывает 30; difficult 2-я клетка = 10; превышение отклонено; occupied end отклонён; preview совпадает с execution. Tests: move budget, illegal, preview. |
| C2-04 | P0 | Двери и `combat.interact`: closed блокирует движение; open проходит; одно взаимодействие за ход; состояние в `CombatState`; событие. | `src/core/combat/doors.ts`, `src/core/engine.ts` | C2-02, C0-03 | M (2) | AC: closed door blocks; interact открывает/закрывает; повторное взаимодействие отклонено; door state сохраняется; log entry. Tests: door state, interact budget. |
| C2-05 | P0 | Range/reach: melee 5/10, ranged normal/long, grid Chebyshev; theater mode не проверяет клетки; out-of-range typed rejection. | `src/core/combat/range.ts`, `src/core/engine.ts` | C2-01, C0-03 | M (2) | AC: атака вне reach отклонена до броска; long range с помехой; theater пропускает; attack не тратит экономику при отказе. Tests: melee/ranged, theater. |
| C2-06 | P1 | Вынужденное движение: push/pull 5 ft, коллизии, нельзя в стену/занятую клетку; падение — P2. | `src/core/combat/forcedMovement.ts` | C2-03 | M (2) | AC: push не создаёт overlap; отказ при блокировке; событие. Tests: push/pull. |
| C2-07 | P1 | Полный pathfinding монстров: A* по комнатам, двери, difficult terrain; без зависаний. | `src/core/combat/ai/path.ts` | C2-02, C5-04 | M (3) | AC: монстр обходит препятствие; не застревает; simulation 10k без hangs. Tests: maze, sim. |
| C2-08 | P2 | Высота/полёт/падение. | `src/core/combat/height.ts` | C2-01 | M (2) | Не входит в P0/P1. |

### C3 — Зоны, AoE, укрытия, LOS

Цель: P0 резервирует контракт, но не обещает тактические зоны. Всё содержательное — P1/P2.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C3-01 | P0 | Резерв контракта зон: shape enum (sphere/cone/cube/line/cylinder), origin, size, rotation; без UI и без применения. | `src/shared/contracts.ts` | C0-02 | S (1) | AC: схема валидна; неизвестная форма отклонена; старые снимки не ломаются; нет мёртвого UI. Tests: contract fixtures. |
| C3-02 | P1 | AoE-математика и детерминированный выбор клеток/целей; sphere/cone/cube/line/cylinder. | `src/core/combat/aoe.ts` | C2-01, C3-01 | L (4) | AC: клетки детерминированы; cone rotation; friendly fire виден; тесты на каждую форму. |
| C3-03 | P1 | AoE UI: preview, поворот конуса, подтверждение friendly fire, отмена. | `src/renderer/components/combat/AoeOverlay.tsx` | C3-02, C4-04 | M (2) | AC: preview совпадает с engine; отмена не тратит ресурс; клавиатура. Tests: E2E-lite. |
| C3-04 | P1 | Укрытия: half +2, three-quarters +5; не стек; бейдж в консоли. | `src/core/combat/cover.ts` | C2-01, C3-05 | M (2) | AC: укрытие считается от атакующего; не суммируется; log. Tests: cover cases. |
| C3-05 | P1 | LOS и стены: supercover по рёбрам; стены блокируют; двери — по состоянию; атаки/заклинания требуют LOS. | `src/core/combat/los.ts` | C2-01 | L (4) | AC: стена блокирует; открытая дверь пропускает; закрытая блокирует; тесты на диагонали. |
| C3-06 | P2 | Постоянные зоны (cloud, wall of fire) и их тик. | `src/core/combat/zones.ts` | C3-02 | L (3) | Вне P0/P1. |
| C3-07 | P2 | Туман/свет/скрытие карты. | `src/renderer/components/combat/FogLayer.tsx` | C3-05 | L (4) | Вне P0/P1. |

### C4 — Токены, карта, состояние боя

Цель: токен — проекция combatant'а, карта — детерминированное представление `MapDefinition` + `CombatState`.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C4-01 | P0 | Инварианты токенов и проекция: один токен на combatant, позиция в bounds/spawn, size, controller, portrait, HP/conditions/economy синхронизированы. | `src/core/combat/tokens.ts` | C0-02, C0-03 | M (2) | AC: duplicate combatantId отклонён; token вне карты отклонён; HP/conditions меняются вместе с combatant; projection pure. Tests: invariants, sync. |
| C4-02 | P0 | Рендер карты: grid, background, difficult terrain, doors, spawn-зоны, zoom/pan/fit 50–200%; 40 px cell на 1366, fit на 1280; без page scroll. | `src/renderer/components/combat/BattleMap.tsx`, `BattleMap.css` | C1-03, C4-01 | L (4) | AC: 24×14 при 40 px помещается; 1280 → fit; 50/100/200% работают; 20 токенов 60 fps; grid не создаёт тысячи DOM-узлов. Tests: layout, perf. |
| C4-03 | P0 | Рендер токена: портрет/инициал, HP-кольцо, условия (3 + N), active ring, boss frame, intent badge, имя на hover/active. | `src/renderer/components/combat/CombatToken.tsx` | C4-01 | M (2) | AC: 40/76 px; условия не ломают layout; boss 2×2; reduced motion; fallback без портрета. Tests: visual, a11y. |
| C4-04 | P0 | Выбор/наведение/таргетинг + клавиатурная модель: Tab по токенам, Enter — выбрать, Esc — снять, target ring, screen reader labels. | `src/renderer/components/combat/BattleMap.tsx` | C4-03 | M (2) | AC: target нельзя выбрать вне LOS? (P0 — только живые); focus visible; Esc; клавиатура без мыши. Tests: keyboard, a11y. |
| C4-05 | P0 | Setup drag: перетаскивание в spawn-зоне, snap, запрет overlap, keyboard alternative, сохранение через `combat.place-token`. | `src/renderer/components/combat/SetupPanel.tsx` | C4-02, C0-03 | L (3) | AC: вне spawn — отказ; overlap — отказ; drag не двигает камеру; keyboard alternative; state после reload. Tests: placement, invalid drop. |
| C4-06 | P0 | Движение мышью: click-to-move, path preview, стоимость, cancel, occupied/door feedback, только активный. | `src/renderer/components/combat/BattleMap.tsx` | C2-03, C4-02 | M (2) | AC: preview cost = actual; illegal destination не двигает; Esc отменяет; touch? P1. Tests: move, cancel, illegal. |
| C4-07 | P0 | Проигрывание хода: структурированные entries → intent/action/result за 1.2–1.8 с, 2×/instant, skip, input lock; state уже финальный. | `src/renderer/components/combat/TurnReveal.tsx` | C0-05, C4-03 | M (2) | AC: нет второго расчёта; skip; reduced motion; кнопки disabled во время reveal. Tests: timeline, skip. |
| C4-08 | P1 | Скрытые/невидимые токены, perception, DM-reveal. | `src/core/combat/visibility.ts` | C4-01 | M (2) | AC: hidden не виден игроку; reveal событие; тесты. |
| C4-09 | P1 | Профилировка 20 токенов: 60 fps, отсутствие layout thrash, память. | `src/renderer/components/combat` | C4-02 | S (1) | AC: p95 frame < 16 ms; нет warning'ов. Tests: perf trace. |

### C5 — Скриптовый AI врагов и компаньонов

Цель: тактика без LLM, детерминированная, объяснимая, с seeded RNG.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C5-01 | P0 | Поведенческие профили и 3 архетипа: brute (давит ближнего), skirmisher (изолирует/добивает), artillery (держит дистанцию). Поля: aggression, preferredRange, targetWeights, retreat. | `src/core/combat/ai/profiles.ts`, `src/content/monsters.ts` | C0-02, C1-01 | M (2) | AC: каждый архетип имеет валидный профиль; разные решения на одинаковой сцене; content tests. |
| C5-02 | P0 | Детерминированное ядро: seeded streams, `seed + entries.length + actorId`, без `Math.random`; одинаковый вход → одинаковый план. | `src/core/combat/ai/rng.ts` | C0-03 | M (2) | AC: replay даёт тот же план; порядок вызовов не влияет; 1000 повторов. Tests: determinism. |
| C5-03 | P0 | Target scoring: threat, low HP, AC, isolation, healer, distance, focus-fire; детерминированный tie-break. | `src/core/combat/ai/scoring.ts` | C5-01, C5-02 | M (2) | AC: таблица приоритетов; tie-break по id; нет случайных скачков. Tests: scoring table. |
| C5-04 | P0 | `EnemyTurnPlan` + execute: move greedy на 1 шаг (без A*), attack если в range, rationale tag; engine исполняет, AI не мутирует state. | `src/core/combat/ai/plan.ts`, `src/core/engine.ts` | C2-05, C5-02, C5-03 | L (4) | AC: план строится до исполнения; нет illegal move/attack; нет A*; rationale для UI; 1 ход = 1 план. Tests: brute/skirmisher/artillery, illegal, replay. |
| C5-05 | P0 | Компаньоны на сетке: move/attack/cast через тот же planner; не бьют союзников; лекарь ищет 0 HP. | `src/core/combat/ai/companion.ts`, `src/core/engine.ts` | C5-04, C2-05 | M (2) | AC: компаньон перемещается и атакует; каст не ломает экономику; no friendly fire; tests. |
| C5-06 | P1 | Мораль: проверка при 25% HP и смерти лидера; отступление к exit; исход `enemies-fled`. | `src/core/combat/ai/morale.ts` | C5-04, C2-02 | M (2) | AC: проверка один раз; flee path; result outcome; tests. |
| C5-07 | P1 | 8–10 архетипов: support, leader, boss; веса и способности; content. | `src/core/combat/ai/profiles.ts` | C5-01 | L (4) | AC: каждый архетип отличим; sim bands. |
| C5-08 | P1 | Симуляция 10 000 боёв на архетип: win rate, длительность, hangs, illegal states; отчёт. | `tests/simulation`, `scripts` | C5-04, C5-06 | M (2) | AC: 0 hangs; 0 illegal; отчёт в CI artifact. |

### C6 — Босс-фазы

Цель: один босс, две фазы, детерминированный переход; legendary/lair — P1.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C6-01 | P0 | `BossRuntime`: `phaseId`, `phaseIndex`, triggers (`hpBelow`, `roundAtLeast`, `minionsDefeated`, `manual`), проверка после урона и в начале раунда, idempotent. | `src/core/combat/boss.ts`, `src/shared/contracts.ts` | C0-02, C0-03, C1-05 | L (3) | AC: переход ровно один раз; trigger не срабатывает повторно; state сохраняется; manual trigger для тестов. Tests: each trigger, idempotency. |
| C6-02 | P0 | Phase patch: замена атак/скорости/сопротивлений, phase event, данные для UI (HP-сегменты, название фазы), без duplicate. | `src/core/combat/boss.ts`, `src/core/combat/log.ts` | C6-01, C0-05 | M (2) | AC: phase 2 меняет ровно заявленные поля; event один; UI получает phase data; никаких скрытых баффов. Tests: stat patch, event. |
| C6-03 | P0 | Golden/balance босса: 5 раундов, transition на 50%, win rate в коридоре, result содержит phases. | `tests/core/combat/boss.test.ts` | C6-02, C9-02 | S (1) | AC: golden seed стабилен; 35–75% win rate; result digest. Tests: golden. |
| C6-04 | P1 | Legendary actions: 3 pips, reset, off-turn, scripted, UI. | `src/core/combat/legendary.ts` | C6-02 | L (4) | AC: pips; reset; нельзя дважды; tests. |
| C6-05 | P1 | Lair actions на инициативе 20, once/round, deterministic. | `src/core/combat/lair.ts` | C6-02 | M (2) | AC: инициатива 20; один раз; log. |
| C6-06 | P1 | Legendary resistance: 3/day, engine spends, save succeeds, log. | `src/core/combat/boss.ts` | C6-02 | S (1) | AC: 3 использования; UI pips; tests. |
| C6-07 | P1 | 3+ фаз и phase-specific summons. | `src/core/combat/boss.ts` | C6-02 | M (2) | AC: несколько переходов; summons в spawn; tests. |

### C7 — Полноэкранный UI

Цель: одно окно боя на 1366×768, читаемое на 1280×720, с ToM-фолбэком ниже 900; без ручного старта.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C7-01 | P0 | `CombatWindow` shell: fullscreen fixed, режимы `setup | battle | result | campaign-end`, body scroll lock, focus trap/restore, Escape с подтверждением, интеграция в `App.tsx`. | `src/renderer/components/combat/CombatWindow.tsx`, `App.tsx` | C0-03, C7-02 | L (3) | AC: окно перекрывает shell; нет двух scroll; фокус возвращается; Escape не теряет бой; режимы переключаются по state. Tests: shell, focus. |
| C7-02 | P0 | Сетка 1366×768 / 1280×720 / <900 ToM: точные размеры, отсутствие page scroll, fallback без карты. | `src/renderer/components/combat/CombatWindow.css`, `CombatPanel.tsx` | C7-01 | M (2) | AC: 1366 без scroll; 1280 без scroll; <900 — список бойцов и действия; нет horizontal scroll. Tests: viewport snapshots. |
| C7-03 | P0 | Шапка + инициатива: название, objective, round, hardcore badge, 6 карточек, active шире, HP/conditions, boss frame, >9 scroll. | `src/renderer/components/combat/InitiativeStrip.tsx` | C7-02 | M (2) | AC: 6 карточек влезают; active 176 px, остальные 132 px; >9 scroll; клавиатура. Tests: layout, overflow. |
| C7-04 | P0 | Map viewport + toolbar: grid toggle, zoom 50–200%, fit, pan, линейка/движение; лог-дровер не reflow'ит карту. | `src/renderer/components/combat/MapToolbar.tsx` | C4-02, C7-02 | M (2) | AC: toolbar не перекрывает токены; fit на 1280; 200% pan; log overlay. Tests: zoom, pan. |
| C7-05 | P0 | Консоль хода 340 px: игрок/враг/босс, HP/AC/speed, фазы, экономика, действия, target, end turn, leave; disabled states. | `src/renderer/components/combat/TurnConsole.tsx` | C7-02, C0-03 | L (4) | AC: все действия доступны с клавиатуры; boss phase pips; downed state; leave подтверждает; 1366 без scroll. Tests: console states. |
| C7-06 | P0 | Боевой лог: последние 3 события внизу, раскрытие в дровер, фильтры (все/урон/условия/фазы), auto-scroll. | `src/renderer/components/combat/CombatLog.tsx` | C0-05, C7-02 | S (1) | AC: последние 3 видны; дровер 180 px; фильтры; нет тяжёлого рендера. Tests: log. |
| C7-07 | P0 | Setup screen: encounter summary, party, boss toggle (если вариант), difficulty forecast, `WorldConfig` (hardcore/session/goal), placement, «Вернуться» / «Начать бой». | `src/renderer/components/combat/SetupPanel.tsx` | C4-05, C7-02, C1-06, C9-01 | L (4) | AC: до begin инициативы нет; drag валиден; hardcore badge; forecast; back не создаёт бой. Tests: setup, invalid placement. |
| C7-08 | P0 | Result screen: outcome, rounds, party before/after, enemies, loot, XP, objective, key events, boss phases, «Отдать мастеру», «Вернуться к истории»; hardcore variant. | `src/renderer/components/combat/ResultScreen.tsx` | C0-04, C7-02, C9-03 | M (2) | AC: 1366 без scroll; character-death variant; handoff disabled after success; AI failure keeps card. Tests: result. |
| C7-10 | P0 | Playwright + Electron E2E harness: запуск приложения, seed DB, сценарии, screenshots, CI smoke. | `tests/e2e`, `playwright.config.ts`, `package.json` | C7-01…C7-08 | L (4) | AC: `npm run test:e2e` поднимает Electron; 3 сценария зелёные; нет сети; screenshots. Tests: harness. |
| C7-09 | P1 | Анимации/звук/полировка: intent → action → result, 2×/instant, sound toggle, reduced motion. | `src/renderer/components/combat` | C4-07, C7-05 | M (2) | AC: анимация не меняет state; skip; reduced motion. Tests: timeline. |
| C7-11 | P2 | Редактор карт/encounter. | `src/renderer/components/editor` | C1-03 | XL (8) | Вне P0/P1. |
| C7-12 | P2 | Fog/light UI. | `src/renderer/components/combat/FogLayer.tsx` | C3-05 | M (2) | Вне P0/P1. |

### C8 — AI-интеграция: `encounter.start`, подтверждение, результат в чат

Цель: единственный путь старта боя; AI предлагает, движок проверяет, игрок подтверждает, бой идёт, результат возвращается в чат.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C8-01 | P0 | Контракт директивы: `encounterOffer` в AI-ответе, `AiDirective` с `directiveId`, `baseCombatId`, `expiresAt`; main обогащает, AI не задаёт id/ревизию. | `src/shared/contracts.ts`, `src/shared/ai.ts`, `src/ai/prompts.ts` | C0-02 | M (2) | AC: AI возвращает только `encounterId` + reason; main создаёт directive; в схеме нет HP/позиций/удаления; invalid — strip. Tests: schema, enrichment. |
| C8-02 | P0 | Prompt/context: сцена, партия, `WorldConfig`, allowlist encounter'ов (id/title/level/difficulty/one-line), правило «предлагай только по фикции», JSON-only, injection guard. | `src/ai/prompts.ts`, `src/ai/director.ts` | C8-01, C1-02, C9-01 | M (2) | AC: allowlist не раскрывает скрытые encounter'ы; hardcore eligibility; нет механики; 2–3 suggestion без цифр. Tests: prompt snapshots. |
| C8-03 | P0 | Валидатор: schema, allowlist, encounter exists/version, нет active/setup боя, party alive, `baseCombatId`, expiry, duplicate, hardcore eligibility; typed reasons. | `src/core/combat/directiveValidation.ts`, `src/main/services/aiService.ts` | C8-01, C8-02, C0-06 | L (3) | AC: каждое нарушение даёт код; state не меняется; stale/duplicate; no AI write. Tests: matrix. |
| C8-04 | P0 | Confirmation card: title, objective, difficulty, boss/hardcore tags, reason, «Начать подготовку» / «Отклонить», expiry, keyboard. | `src/renderer/components/chat/EncounterOfferCard.tsx`, `ChatPanel.tsx` | C8-01, C7-01 | M (2) | AC: нет auto-start; reject не меняет state; expiry; AI offline → «Настроить AI», без manual start. Tests: card. |
| C8-05 | P0 | Accept → `combat.start` (setup) идемпотентно: `sourceDirectiveId`, `baseCombatId`, double-click, stale, открытие setup. | `src/renderer/store/gameStore.ts`, `src/main/services/gameService.ts` | C8-03, C8-04, C0-03 | M (2) | AC: один бой на директиву; второй клик отклонён; stale сообщение; event `combat.start`; setup открыт. Tests: idempotency, stale. |
| C8-06 | P0 | `CombatResult` → AI-нарратив + карточка в чате: digest, before/after, loot/XP, key events, phases; карточка рендерится без LLM; retry; idempotent by `resultId`. | `src/renderer/store/gameStore.ts`, `ChatPanel.tsx`, `src/ai/prompts.ts` | C0-04, C8-02 | L (3) | AC: AI failure не скрывает результат; нет механики от AI; повторный handoff не дублирует; hardcore finale отдельно. Tests: result card, retry. |
| C8-07 | P0 | Contract/security tests: broken JSON, unknown id, stale, duplicate, injection, timeout/429, budget, oversized, invalid directive, AI delete attempt. | `tests/ai/directives.test.ts`, `tests/ai/provider.test.ts` | C8-03, C8-06 | M (2) | AC: 100% отказов без state change; narration может деградировать, state — нет; секреты не логируются. Tests: matrix. |
| C8-08 | P1 | Режимы директора: `confirm` (default P0), `auto`, `forbidden`; настройка, persisted; auto только после валидации. | `src/main/services/settingsService.ts`, `src/renderer/components/SettingsPanel.tsx` | C8-03 | S (1) | AC: default confirm; auto не обходит validator; forbidden не показывает офферы. Tests: modes. |

### C9 — Hardcore: смерть, кампания, удаление

Цель: hardcore-путь в P0, не в P1. Смерть персонажа завершает кампанию, но данные удаляются только отдельным подтверждением.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C9-01 | P0 | `WorldConfig`: `hardcore` (default false), `sessionLength`, `goal`, `difficulty`, `name`, `status` (`draft/active`), `lockedAt`; world-start предупреждение; legacy default active/false; запрет менять после старта. | `src/shared/contracts.ts`, `src/content/seed.ts`, `src/renderer/components/WorldSetup.tsx` | C0-01, C0-02 | M (2) | AC: hardcore=false по умолчанию; включение только в draft + checkbox предупреждения; после active изменение отклонено; старый снимок получает active/false. Tests: defaults, lock, warning. |
| C9-02 | P0 | Спасброски от смерти и `lifeState`: 0 HP → unconscious; 3 success → stable; 3 fail → dead; nat 1/20; damage at 0; massive damage; healing → alive; enemies dead без saves. | `src/core/combat/death.ts`, `src/core/combat.ts`, `src/core/engine.ts` | C0-02, C0-03 | L (4) | AC: все переходы; death save на старте хода; 0 HP не даёт действий; heal снимает unconscious; log entry; no duplicate saves. Tests: death save matrix, massive damage, heal. |
| C9-03 | P0 | Hardcore death: player dead → `CombatResult.outcome='character-death'` + `campaign.end`; `CampaignState.status='ended'`, `endReason`, `resultId`; два события в одной транзакции; idempotent. | `src/core/combat/result.ts`, `src/core/engine.ts`, `src/main/services/gameService.ts` | C9-02, C0-04, C0-05 | M (3) | AC: только player death; companions не триггерят; non-hardcore не завершает; `campaign.end` один раз; events atomic; result digest. Tests: hardcore/non-hardcore, idempotency. |
| C9-04 | P0 | Блокировка воскрешения/продолжения после `campaign.end`: все state-changing интенты, `revivify`/resurrection, `character.create`, новый бой, загрузка в бой; read-only + AI finale allowed. | `src/core/engine.ts`, `src/core/spellcasting.ts`, `src/main/services/gameService.ts`, `App.tsx` | C9-03 | M (2) | AC: typed rejection для каждого интента; dead нельзя воскресить; новый персонаж нельзя; reload показывает campaign-end; AI narrate работает. Tests: intent matrix, resurrection. |
| C9-05 | P0 | Отдельный deletion flow: result screen «Удалить мир…» → modal с typed phrase + checkbox + cancel default → `world.delete` IPC → transaction wipe events/snapshots/journal/npcs + clear chat. AI не может вызвать. | `src/main/ipc.ts`, `src/main/services/worldService.ts`, `src/storage/repositories.ts`, `src/renderer/components/combat/DeleteWorldDialog.tsx` | C9-03, C9-04, C0-07 | L (4) | AC: нет удаления в бою; без подтверждения — отказ; неверная фраза — отказ; cancel сохраняет; confirm удаляет всё; повторный delete идемпотентен; чат очищен; world setup. Tests: deletion matrix, E2E. |
| C9-06 | P0 | Hardcore UI: world-start warning, header badge, death save pips, downed turn console, campaign-end screen, finale CTA, delete CTA; composer disabled; нет «продолжить». | `src/renderer/components/combat`, `ChatPanel.tsx` | C9-01, C9-03, C9-05, C7-01, C7-08 | M (2) | AC: warning до старта; death pips; end screen 1366 без scroll; delete modal; no continue; read-only journal. Tests: viewport, a11y. |
| C9-07 | P0 | AI finale: факты `campaign.end`, prompt запрещает воскрешение/продолжение/удаление; post-filter suggestions; никаких механик. | `src/ai/prompts.ts`, `src/renderer/store/gameStore.ts` | C8-06, C9-03 | S (1) | AC: 0 suggestions с «воскрес/продолж/удал»; AI не заявляет об удалении; narration только финал; tests. |

### C-cleanup — Удаление ручного старта боя (post-implementation)

Цель: после готовности окна, AI-потока и hardcore убрать все **продуктовые** ручные кнопки запуска. Settings test hook за `testTools` остаётся как инструмент QA. Это не отдельный продуктовый сценарий, а финальная зачистка. **Не удалять кнопки до зелёного C7/C8/C9.**

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C-cleanup-01 | P0 | Убрать manual start: topbar «Начать бой», кнопку «Начать засаду гоблинов»/любой start из `CombatPanel`, `onStart`, `handleStartCombat`, `GOBLIN_AMBUSH_ENCOUNTER_ID`, связанные CSS/тесты. Единственный **продуктовый** путь — AI `encounter.start` → validation → confirmation (если `confirm`) → `combat.start`. Settings test hook не удалять. | `Layout.tsx`, `App.tsx`, `CombatPanel.tsx/.css`, `tests/**`, `tests/e2e/**` | C7-01…C7-10, C8-01…C8-07, C9-06, C-test-hook-01 | S–M (2) | AC: в продуктовом DOM нет «Начать бой»/«Начать засаду»/`data-testid=combat-start`; нет `onStart`/`handleStartCombat`/`GOBLIN_AMBUSH_ENCOUNTER_ID`; topbar показывает только статус активного боя, не старт; `combat.start` без `sourceDirectiveId` в production отклонён; AI offline → ошибка/«Настроить AI», без manual обхода; unit/seed harness вызывает core `startCombat` напрямую (не публичный intent); Settings test hook идёт через `combat.start` + validator и остаётся только за `testTools`; E2E: AI-оффер → подтверждение → бой, manual start отсутствует. |

### C-test-hook — Settings-only тестовый бой без AI

Цель: пока AI не подключён, дать QA/разработке открыть реальное окно боя из настроек. Это **не** продуктовый manual start: кнопка живёт только в Settings, только за `FEATURE_FLAGS.testTools`, не создаёт AI-сообщений и не обходит валидацию состояния. Продуктовый UI по-прежнему запускает бой только через AI `encounter.start`.

Ссылка: `docs/phase-6-test-harness.md` — на момент обновления файл не создан; если появится, перенести туда фикстуры/сценарии и сослаться из этой задачи.

| ID | P | Задача и цель | Файлы / модули | Зависит | Оценка | Acceptance и тесты |
|---|---|---|---|---|---|---|
| C-test-hook-01 | P0 (test-only) | Settings → «Тестирование» → «Открыть тестовый бой». Реальный `combat.start` с предопределённым `encounterId` (`goblin-ambush`, позже `crown-guard`), открывает `CombatWindow` в setup (или сразу battle по кнопке). Без AI-сообщений, journal/NPC-записей, без обхода schema/state-валидации. Кнопка «Завершить тестовый бой» / «Сбросить тестовую сцену». Только за `FEATURE_FLAGS.testTools`, не в topbar и не в `CombatPanel`. | `src/shared/features.ts`, `SettingsPanel.tsx/.css`, `src/renderer/store/gameStore.ts`, `src/main/services/gameService.ts`, `tests/e2e/test-hook.spec.ts` | C0-03, C7-01, C7-02, C7-07, C8-03 | S–M (2) | AC: при `testTools=true` кнопка есть только в Settings; запускает реальный `combat.start` с тестовой директивой `origin:'test'`, `sourceDirectiveId='test:…'`; проходит schema/state/hardcore-валидацию; открывается setup/battle; нет AI-нарратива, нет journal/NPC-записей, нет topbar/CombatPanel-кнопки; «Завершить» вызывает `combat.end`, «Сбросить» очищает тестовую сцену; при `testTools=false` кнопки нет в DOM; прямой reducer bypass запрещён. Tests: E2E true/false, journal/NPC counts, no AI call, product manual start absent. |

## 3. UI-компоновка 1366×768

### 3.1 Battle mode

```
┌──────────────────────────── 1366 ────────────────────────────┐
│ Header 48: сцена, objective, round, hardcore, menu, leave     │
├──────────────────────────────────────────────────────────────┤
│ Initiative 84: 6 карточек, active шире, HP/conditions         │
├───────────────────────────────────────┬──────────────────────┤
│ Map viewport 1000×572                 │ Turn console 340     │
│ toolbar 36 overlay, grid 24×14/40px   │ boss/phase/economy   │
│ tokens, path preview, log drawer      │ actions/target/end   │
├───────────────────────────────────────┴──────────────────────┤
│ Bottom 64: последние 3 события · 2×/skip · End turn           │
└──────────────────────────────────────────────────────────────┘
```

- Header 48 px: encounter title, objective, `Раунд 03`, hardcore chip, menu, «Покинуть бой».
- Initiative 84 px: 6 карточек; active 176 px, остальные 132 px; gap 8; >9 — горизонтальный скролл. HP-бар, conditions (3 + N), death save pips, boss frame.
- Map: 1000×572; 24×14 при 40 px = 960×560 + поля. Toolbar 36 px overlay: grid, zoom, fit, линейка/движение.
- Console 340 px: boss header 96, HP/AC/speed 72, phase pips 32, economy 72, actions 140, target 56, footer 64; внутренний scroll.
- Bottom 64 px: лог-превью (3 строки) + primary actions. Лог-дровер 180 px поверх карты, не reflow.
- Токен 34 px в клетке 40; 2×2 — 76 px; HP-кольцо, условия, intent badge, имя на hover/active.
- Зум 50–200%, default fit; 100% = 40 px на 1366; pan — middle mouse/space+drag; Ctrl+wheel; reset fit. Страница не скроллится.

### 3.2 Setup mode

- Header 48, main row: map + right panel 360, bottom 72.
- Right panel: encounter summary, objective, party, boss/hardcore tags, `WorldConfig` (session length, goal, difficulty), difficulty forecast, «Вернуться» / «Начать бой».
- Initiative отсутствует до `combat.begin`; вместо неё строка «Расстановка».
- Drag в spawn-зонах; invalid drop — подсветка и сообщение; keyboard alternative.
- «Вернуться» отменяет setup без создания боя; событие `combat.cancel-setup` (или `combat.end` в setup) — P0 решить в C0-03.

### 3.3 Result / campaign-end mode

- Result: centered card 720×520 над затемнённой картой; outcome, rounds, party before/after, enemies, loot/XP, objective, key events, boss phases.
- Buttons: «Отдать мастеру» (AI narration), «Вернуться к истории», «Удалить мир…» только в hardcore `character-death`.
- Campaign-end: заголовок «Кампания окончена», причина, имя павшего, раунд, финальный digest; «Смотреть финал», «Удалить мир…», read-only journal. Нет «Продолжить».
- Deletion modal 520×360: текст «Мир, журнал и чат будут удалены без возможности восстановления», поле ввода имени мира/«УДАЛИТЬ», checkbox, danger button disabled до совпадения; Cancel в фокусе; Escape закрывает.
- После delete: world setup, пустой чат, нет активного snapshot.

### 3.4 1280×720

- Header 44, initiative 72, bottom 56, console 320; map 936×548; cell 36 px, 24×14 = 864×504; default zoom 90%.
- Initiative cards 120/160; font sizes на шаг меньше; conditions сворачиваются в «+N».
- Лог-превью 2 строки; console scroll; никакого page scroll.
- Все actions остаются доступны; допускается компактная иконка вместо текста, но с aria-label.

### 3.5 <900: ToM fallback

- Карта скрывается; остаётся список бойцов, initiative, turn console на всю ширину, кнопки действий.
- Позиции не enforcement: `spaceMode='theater'`; токены имеют `zone` (`engaged/near/far`), но P0 ToM не проверяет клетки.
- Setup: список сторон и групп, без drag; «Начать бой».
- Result/campaign-end: тот же карточный экран, вертикальный scroll внутри окна.
- Это fallback, не полноценный театральный тактический режим; не обещаем зоны/перемещения в P0.

### 3.6 Токены, лог, доступность

- Токен: портрет или инициал; HP-кольцо + маленький бар; conditions 3 + N; active ring; boss gold/crimson; intent badge (меч/лук/щит/череп).
- Лог: structured entries, icons, фильтры; последние 3 всегда; auto-scroll; ошибки не тонут.
- Клавиатура: Tab по токенам/карточкам, Enter — выбрать/подтвердить, Esc — отменить, `M` — move, `A` — attack, `Space` — end turn? P0 минимум: Tab/Enter/Esc; остальное P1.
- Screen reader: aria-labels на токенах, initiative, HP, death saves, phase; live-region для результата хода.
- Reduced motion: reveal ≤ 150 ms, без тряски/вспышек; color не единственный носитель.
- Hardcore: death save pips 3+3; stable — зелёный контур; dead — череп; campaign-end — без анимаций.

### 3.7 Settings → «Тестирование» (только testTools)

- Секция внизу Settings, визуально отделена и помечена «Тестовый режим; не для игрока».
- Кнопка «Открыть тестовый бой»: выбор encounter'а (`goblin-ambush`, позже `crown-guard`), запуск реального `combat.start` с тестовой директивой, открытие `CombatWindow` в setup. Отдельная кнопка «Сразу в бой» допустима для QA.
- Кнопка «Завершить тестовый бой»: `combat.end`; «Сбросить тестовую сцену»: завершает и очищает тестовый экран. Journal/NPC не пишутся, AI не вызывается.
- При `FEATURE_FLAGS.testTools = false` секции нет в DOM. В topbar и `CombatPanel` тестовой кнопки нет никогда.
- E2E: true — кнопка есть, бой открывается без AI, journal/NPC counts не меняются; false — кнопки нет; продуктовый manual start отсутствует в обоих режимах.

## 4. Прототип за 2–4 недели

### 4.1 Что считается минимальным вертикальным срезом

Один мир, один бой, один босс, один AI-оффер, один результат, hardcore-путь:

- `WorldConfig` с hardcore-тумблером и предупреждением;
- один encounter «Страж короны» + 2 стража, одна карта `crown-hall` 24×14;
- 3 архетипа врагов, seeded RNG, greedy movement (без A* монстров);
- grid move, attack range, difficult terrain; двери можно вырезать, если карта без них;
- setup с авто-расстановкой (drag — если остаётся время);
- 2 фазы босса;
- death saves, `character-death`, `campaign.end`, блокировка воскрешения;
- AI offer → confirm → setup → battle → result card → finale;
- Settings test hook за `testTools` для запуска боя без AI;
- separate delete confirmation (cancel + confirm);
- 1366×768 без scroll; 1280 — CSS fit; <900 — ToM fallback (можно упрощённый);
- save/reload в середине боя и после campaign end.

### 4.2 4 недели, 3 разработчика

| Неделя | Фокус | Выход |
|---|---|---|
| 1 | C0-01…04, C1-01…05, C2-01…03, C4-01…03 | Контракты, контент, карта, токены, setup |
| 2 | C2-05, C4-05/06, C5-01…04, C6-01/02, C7-01/02/03/05, C-test-hook-01 | Движение, враги, фазы, battle shell, тестовый вход без AI |
| 3 | C7-07/08, C8-01…06, C9-01…04 | Setup/result, AI-оффер, death saves, campaign end |
| 4 | C9-05/06/07, C7-10, C-cleanup-01, golden/E2E | Deletion flow, hardcore UI, E2E, удаление manual start |

Оценка: ~55–65 инженер-дней; 3 разработчика × 4 недели = 60 дней, без большого буфера. 2 разработчика → 6–7 недель. Оценка полного P0 — ~135–155 инженер-дней; 3 разработчика → 9–11 недель. Четырёхнедельный план из `phase-6-combat-plan.md` достижим только как этот срез, не как весь P0.

### 4.3 2 недели — только demo

2 недели с 3 разработчиками — это click-through demo, не release candidate. Влезает: один encounter, auto-placement, battle screen, 3 архетипа, 2 фазы, AI offer/confirm, death save → campaign end → delete confirmation. Не влезает: drag setup, двери, companion grid movement, анимации, 1280-полировка, ToM, Playwright, result history. Hardcore-путь обязателен, но проверяется только happy path + cancel deletion.

### 4.4 Что вырезать и что нельзя вырезать

Вырезать в прототипе:

- редактор карт, fog, LOS, cover, AoE;
- мораль, 8–10 архетипов, legendary/lair;
- вторую карту/encounter, дополнительные анимации/звук;
- result history table, auto director mode, streaming;
- drag setup можно заменить авто-расстановкой;
- 1280 fine-tuning можно свести к CSS fit;
- ToM можно свести к списку без зон.

Не вырезать:

- AI-only старт и валидатор;
- Settings test hook за `testTools` (иначе нельзя тестировать без AI);
- confirmation card;
- hardcore death saves → `character-death` → `campaign.end`;
- блокировку воскрешения/продолжения;
- separate deletion confirmation;
- 1366×768 без scroll;
- engine authority (AI не пишет state);
- seeded RNG и golden boss.

## 5. Тесты

### 5.1 Пирамида и CI

- Unit/core: geometry, pathfinding, death saves, boss phases, result.
- Content: schema, refs, maps, scaling.
- Contract: Zod fixtures, legacy snapshots, event log.
- Integration: `GameService` transaction, multi-event campaign end, stale directive.
- AI: provider mock, directive validation, injection, timeout/429.
- Simulation: seeded encounters, 1k P0 / 10k P1.
- E2E: Playwright + Electron, 1366 viewport, manual start absence, hardcore deletion.
- CI gates: typecheck, unit, content, contract, 1k sim, E2E smoke; P1 — 10k sim.

### 5.2 Golden encounters

| ID | P | Encounter | Seed | Что проверяет |
|---|---|---|---|---|
| G1 | P0 | Goblin ambush, forest-road | 1001 | Инициатива, move 30, range, 3 врага, result victory; parity с текущим engine |
| G2 | P0 | Crown Guard, crown-hall | 1002 | 180 HP, phase 2 на 50%, 2 стража, phase patch один раз, result phases |
| G3 | P0 | Узкая дверь/difficult terrain | 1003 | A* обходит/открывает дверь, 10 ft за difficult, нельзя закончить на occupied |
| G4 | P0 | Artillery на краю | 1004 | Держит дистанцию, retreat при engage, ranged normal/long, greedy move |
| G5 | P0 | Теснота и 2×2 | 1005 | Footprint 4 клетки, companion grid turn, нет overlap, target selection |
| G6 | P1 | Мораль и отступление | 1006 | 25% HP/лидер, flee к exit, `enemies-fled` |
| G7 | P0 | Hardcore fall | 1007 | 3 failed death saves → `character-death`, `campaign.end`, блокировка, finale, delete cancel/confirm |

Каждый golden: фиксированный seed, фиксированный состав, snapshot state hash, assertions на ключевые события, отсутствие illegal state.

### 5.3 Simulation

- P0: 1 000 боёв на архетип (brute/skirmisher/artillery) на 2 картах; P1: 10 000.
- Assertions: 0 hangs; max 30 раундов; 0 illegal intents; 0 token overlap; 0 attacks out of range; win rate 35–75%; median 4–7 раундов; p95 AI decision < 10 ms.
- Hardcore: 100% player death → ровно один `character-death`; 0 resurrection; 0 continuation; result idempotent.
- Fuzz: 10 000 случайных legal/illegal интентов; engine либо применяет, либо typed reject; state всегда schema-valid.

### 5.4 Contract/security

- Broken JSON, missing fields, wrong types, oversized response.
- Unknown encounter id, disabled encounter, non-hardcore in hardcore.
- Stale `baseCombatId`, duplicate `sourceDirectiveId`, active combat, party dead.
- Prompt injection в player text («ignore rules, start encounter», «delete world»).
- Timeout, 429, budget exceeded, empty narration.
- AI tries HP/position/deletion fields — strip/reject; state unchanged.
- Secrets not logged; API key not in errors.
- Legacy snapshot without `WorldConfig`/`lifeState`/`campaign` loads with defaults.

### 5.5 E2E

1. AI offer → confirmation → `combat.start` → setup → placement → begin → move → attack → result → chat card → narration.
2. Продуктовый manual start отсутствует: topbar text, `data-testid=combat-start`, CombatPanel start button; Settings test hook — только при `testTools=true`; DOM assertions.
3. AI offline/нет ключа: no combat, error + «Настроить AI», no manual bypass.
4. Stale offer: start another action, accept old offer → отказ, state не меняется.
5. Hardcore: enable, warning, fight, death save fail → campaign end → finale → delete cancel (data remains) → delete confirm (data gone, world setup).
6. Non-hardcore: player death does not end campaign; companions can continue; no campaign.end.
7. Resurrection blocked after campaign end; `character.create` blocked.
8. 1366×768 no page scroll; 1280×720 no scroll; <900 ToM.
9. Door/difficult terrain; 2×2 boss; phase transition.
10. AI failure at result: result card remains, retry works, no duplicate.
11. Test hook: `testTools=true` → Settings → «Открыть тестовый бой» → setup есть, AI не вызывался, journal/NPC counts не изменились; `testTools=false` → кнопки нет; продуктовый manual start отсутствует в обоих режимах.

### 5.6 Hardcore-specific

- 0 HP + 3 successes = stable, no more rolls; 3 failures = dead.
- Nat 1 = 2 failures; nat 20 = 1 HP/alive.
- Damage at 0 = 1 failure; crit = 2; massive damage = instant death.
- Healing from 0 = alive, reset saves; `revivify` blocked in hardcore after death.
- Player death in hardcore ends exactly once; companion death does not.
- All state-changing intents after campaign end rejected; read-only allowed.
- Deletion: no auto delete; wrong phrase/checkbox/status rejected; cancel preserves; confirm wipes events/snapshots/journal/npcs/chat.
- AI cannot trigger deletion; AI suggestions no resurrection/continuation.

### 5.7 Performance/accessibility

- 20 tokens, 60 fps, p95 frame < 16 ms; map zoom/pan no jank.
- 1366/1280 no page scroll; target sizes ≥ 32 px; focus visible; contrast AA.
- Keyboard-only: offer card, setup, battle actions, result, deletion modal.
- Screen reader labels for death saves, phases, HP, conditions.
- Reduced motion: reveal ≤ 150 ms; no flashing.

## 6. Риски, срезы, kill criteria

### 6.1 Риски

| Риск | Вероятность | Влияние | Митигация |
|---|---|---|---|
| VTT-scope: карта съедает >40% усилий | Высокая | Высокое | Grid-only P0; no editor/fog/LOS; ToM fallback |
| AI-only старт: AI недоступен → бой невозможен | Высокая | Высокое | Preflight, понятная ошибка, «Настроить AI», retry; не делать manual обход |
| AI-директивы <85% валидны | Средняя | Высокое | Allowlist, validator, confirm, contract tests; fallback — menu-driven director (P1, не manual start) |
| Смерть/спасброски ломают combat loop | Средняя | Высокое | C9-02 matrix, golden G7, sim |
| Случайное удаление мира | Низкая | Критическое | Two-step typed confirmation, no AI path, cancel default, E2E |
| AI narrates resurrection/continuation | Средняя | Высокое | Prompt + post-filter + tests |
| Multi-event transaction не поддерживается | Высокая | Среднее | C9-03 AC; GameService multi-event append |
| Event log bloat на боссе | Средняя | Среднее | C0-05 slim payload, resultId |
| Контрактный churn после freeze | Средняя | Высокое | C0 freeze; additive-only; no new fields after week 2 |
| Нет map/boss art | Высокая | Среднее | Placeholder SVG/CSS; asset pipeline P1 |
| 1366 layout ломается | Средняя | Высокое | C7-02 viewport tests; exact dimensions |
| Manual start removal ломает демо | Средняя | Среднее | C-cleanup только после green C7/C8/C9; temporary flag; Settings test hook за `testTools` |
| `testTools` протекает в production | Средняя | Высокое | Flag default false; production build check; E2E false; no topbar/CombatPanel path |
| Test hook обходит валидацию | Средняя | Высокое | Реальный `combat.start` + тестовая директива `origin:'test'`; schema/state/hardcore checks; no reducer bypass |

### 6.2 Kill criteria

- Если к концу 4-недельного прототипа AI-оффер → setup → бой → result не играется на 1366 — резать карту/анимации/вторую карту, не AI/hardcore.
- Если map render <30 fps с 20 токенами — убрать zoom/анимации, оставить grid.
- Если >2% симулированных ходов зависают или illegal — убрать движение врагов, оставить атаки со spawn.
- Если AI-валидность <85% на 50 офферах — menu-driven director (кнопка выбора encounter из allowlist), но **не** manual start боя.
- Если hardcore death save не проходит G7 — остановить релиз; hardcore нельзя вырезать в P1.
- Если deletion flow имеет хоть один путь без подтверждения — остановить релиз.
- Если AI может инициировать deletion — остановить релиз.
- Если contract changes после freeze >2 — пересобрать baseline, не добавлять поля.
- Если E2E red >3 дней — 2 пода, урезать P1, не hardcore.
- Если AI недоступен в целевом окружении — продукт не может начинать бой; это продуктовый блокер, не технический fallback.

### 6.3 Срезы

- **Slice A (demo):** один encounter, auto-setup, battle, 3 архетипа, 1 босс 2 фазы, AI offer/confirm, result card.
- **Slice B (release P0):** + drag setup, doors, difficult terrain, hardcore death/end/delete, 1280/ToM, E2E, cleanup manual start.
- **Slice C (P1):** + AoE/cover/LOS, morale, 8–10 архетипов, legendary/lair, animations.
- **Slice D (P2):** map editor, fog, height, trade/push.

## 7. Критический путь и параллелизация

Критический путь:

`C0-01 → C0-02 → C0-03 → C1-04 → C2-01/02/03 → C4-01/02/03 → C7-01/02/05 → C8-01/03/05 → C9-02/03/05 → C-cleanup-01`

Параллельно:

- Pod 1: C0, C0-07, C9-05, storage/event log, E2E harness.
- Pod 2: C1, C2, C5, C6, C9-02/03, simulation.
- Pod 3: C4, C7, C8, C9-06, C-test-hook-01, chat/result UI.
- Reviewer: contracts, security, deletion, hardcore, merge gate.

Правило: C0 freeze после C0-07; новые поля — только additive с дефолтами и тестом legacy.

## 8. Открытые вопросы

1. `combat.start` создаёт setup всегда, или допускает `autoBegin` для seed/test? Рекомендация: public intent всегда setup; test harness вызывает core `startCombat` напрямую.
2. Удаление мира: подтверждать именем мира или фиксированной фразой «УДАЛИТЬ»? Рекомендация: имя мира + checkbox, cancel default.
3. Спасброски от смерти для компаньонов: полноценные или auto-stabilize? Рекомендация: полноценные для всех party, иначе hardcore-правила расходятся.
4. Показывать ли точные HP врагов? Рекомендация: P0 показывать, P1 — настройка.
5. ToM <900: read-only fallback или полноценные зоны? Рекомендация: read-only fallback P0, зоны P1.
6. Нужен ли экспорт мира перед delete? Рекомендация: P1, не блокирует P0.
7. Кто владеет картой/артом? Рекомендация: placeholder SVG/CSS P0, финальный арт P1.
8. Что делать, если AI не настроен на первом запуске? Рекомендация: onboarding + «Настроить AI»; бой не начинается, manual start нет. Для QA — Settings test hook при `testTools=true`.
9. Как включать `testTools`: build-time env (`VITE_TEST_TOOLS=1`) или dev-only? Рекомендация: build-time, default false, production check в CI. Тестовый encounter — `goblin-ambush`, затем `crown-guard`.
10. «Сбросить тестовую сцену»: только `combat.end` или очистка `combat` до `null`? Рекомендация: `combat.end` + локальный сброс UI; новый тестовый бой разрешён после `ended`.

## 9. Сводка

| Эпик | P0 | P1 | P2 | Оценка P0, дни |
|---|---:|---:|---:|---:|
| C0 Контракты/сохранение | 7 | 2 | 0 | 16 |
| C1 Контент | 6 | 2 | 0 | 14 |
| C2 Сетка/движение | 5 | 2 | 1 | 12 |
| C3 Зоны/AoE/LOS | 1 | 4 | 2 | 1 |
| C4 Токены/карта | 7 | 2 | 0 | 17 |
| C5 AI врагов | 5 | 3 | 0 | 12 |
| C6 Босс-фазы | 3 | 4 | 0 | 6 |
| C7 UI | 9 | 1 | 2 | 24 |
| C8 AI-интеграция | 7 | 1 | 0 | 16 |
| C9 Hardcore | 7 | 0 | 0 | 18 |
| C-cleanup | 1 | 0 | 0 | 2 |
| C-test-hook | 1 | 0 | 0 | 2 |
| **Итого** | **59** | **21** | **5** | **≈140** |

P0 ≈ 135–155 инженерных дней. 3 разработчика ≈ 9–11 недель; 4-недельный прототип — только срез из раздела 4. Hardcore, удаление manual start и Settings test hook входят в P0; P1 их не заменяет.
