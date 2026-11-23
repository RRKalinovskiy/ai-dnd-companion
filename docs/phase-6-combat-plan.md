# Phase 6 — Combat editor, boss, trade, notifications (план)

> **Канонический контракт:** `docs/phase-6-contract-freeze.md` (v1). При конфликте побеждает freeze; этот документ обязан быть приведён к нему.

Статус: обсуждение завершено, код не начат.

## Вердикт

Функционально реализуемо, но это не «одно окно», а три подсистемы:
1. пространственный бой (карта, токены, движение, AoE, укрытия);
2. AI-директор (бой/торговля/пуши как валидируемые директивы);
3. мировые часы и планировщик уведомлений.

Главный риск — расползание в полноценный VTT. Первая версия — **grid-only**,
без редактора карт, тумана, LoS и pathfinding-монстра.

## Главный инвариант

`LLM → AiDirective (Zod) → Validator (снапшот + контент + allowlist) → GameIntent → GameService (транзакция) → receipt + facts → нарратив`

- LLM не меняет HP, золото, позиции, статы и инвентарь.
- AI не передаёт механические числа: только `encounterId`, `merchantId`, `itemIds`, текст.
- Все id — из allowlist текущей сцены.
- Подтверждение боя/сделки игроком (настройка: авто / подтверждение / запрещено).
- `directiveId` + `seq` для идемпотентности и stale-state.
- Только текст без HTML; длины ограничены.

## Сущности

- `EncounterDefinition`: id/version, mapId, spaceMode, objective, factions, группы врагов, behavior profiles, bossId, triggers, loot, outcome rules, AI hints.
- `MonsterDefinition`: AC/HP/скорости/атаки/способности/резисты/легендарные действия/фазы.
- `MapDefinition`: сетка 5 ft, стоимость местности, стены/двери, укрытия, spawn-зоны, локальные ассеты.
- `Token`: combatantId, cell, size, height, hidden, portrait, controller. Хранится в `CombatState`.
- `BossPhase`: trigger (`hpBelow`, `roundAtLeast`, `minionsDefeated`, `manual`), изменения статов/действий, эффект входа, legendary reset.
- `Merchant`: npcId, archetype, attitude, buy policy, gold, stock, markup bounds, DC.
- `TradeOffer`: merchantId, direction, lines `[itemId, qty, unitPriceCp]`, total, status, expiry.
- `ScheduledNotification`: clock `game|real`, due time, delay, status, dedupeKey, expiresAt, payload.
- `CombatResult`: outcome, rounds, party before/after, enemies, loot, XP, objective, key events, digest.

`CombatState` расширяется `schemaVersion`, `mapId/version`, `tokens`, `objective`, `bossRuntime`, `resultId`.

## Пространство

- Квадратная сетка 5 ft, Chebyshev (диагональ = 5 ft), базовая клетка 40 px.
- A*: blocked, difficult terrain x2, occupied cells, doors.
- LOS: supercover по рёбрам стен; полное укрытие блокирует, ½/¾ дают +2/+5.
- AoE: sphere/cone/cube/line/cylinder; выбор целей детерминирован.
- `spaceMode: theater` — зоны engaged/near/far без координат.
- `combat.move` intent: движок считает путь и `movementUsed`.
- Первая версия: один слой фона, без тумана/света/стен? Стены — P1; P0 — grid + difficult terrain.

## Скриптовый AI врагов

- Behavior tree для потока + utility для выбора.
- Профили: brute, skirmisher, artillery, support, leader, boss.
- Веса: threat, низкий HP/AC, focus-fire, лекарь, изоляция, дистанция.
- Мораль: смерть лидера, HP ниже порога, отступление к exit.
- Детерминированный seeded RNG, чистые решения.
- Boss: фазы меняют веса/действия; legendary actions — scripted-реакции; lair action на инициативе 20; legendary resistance тратит движок.
- LLM не участвует в тактике врагов.

## AI-директивы (MVP)

- `encounter.start` — encounterId, причина, опциональный масштаб. Статы партии и врагов — из снапшота/контента.
- `trade.open` — merchantId/template + приветствие.
- `trade.offer` — merchantId, direction, `[itemId, qty]`; цену считает движок.
- `notification.push` — text, clock, delay, relatedEntity; лимит 5 pending, delay ≤30 дней.
- `quest.timer` — authored timerId, не свободный текст.

## Торговля

- Оверлей 760×560, каталог/фильтры/цена, кошелёк, инвентарь на продажу.
- Цена: база × репутация × торг; движок владеет золотом/стоком.
- Persuasion — один бросок, DC виден, цена меняется в допустимом коридоре.
- Кража — проверка, последствия (стража/бой/репутация).
- Одна SQLite-транзакция: инвентарь, кошелёк, сток/золото, ledger, событие.
- Двойное принятие `offerId` отвергается.

## Пуши

- `SchedulerService` в main.
- Игровое время — авторитетные game minutes; двигается отдыхом/переходом/событием.
- Real-time — интервал 30 с + catch-up при старте.
- Immediate = delay 0, но сначала запись в БД.
- Toast (3 max, 6 с, hover pause) + inbox; critical — до подтверждения.
- Во время боя non-critical копятся и приходят сводкой после боя.
- Дедупликация по `dedupeKey`; просроченные не показываются.

## UI

- Полноэкранный бой: шапка 48 px, инициатива 76 px, карта + консоль хода 340 px, низ 72 px.
- Инициатива — горизонтальная лента, активный шире; >9 — скролл.
- Токен: портрет/инициал, HP-кольцо, состояния, намерение; имя на hover/active.
- Ход врага: намерение → действие → результат (1.2–1.8 с, 2×/instant).
- Босс: широкая HP-полоса, фазы, legendary pips, золотая/багровая рамка.
- Победа: итоговая карточка → «Отдать мастеру» → structured CombatResult в AI-чат.
- Торговля — оверлей.
- 1366×768 без скролла страницы; 1280×720 поддержать; ниже 900 — ToM.

## Этапы

### P0 — каркас (4 недели)
- Контракты/версии, вынос encounter/enemy profiles из engine в контент.
- Grid-математика, токены, `combat.move`, карта, инициатива.
- `AiDirective` + `encounter.start` + подтверждение.
- `CombatResult` → AI-нарратив.
- Скрипты врагов v0: 3 архетипа.
- Один босс с 2 фазами.
- DoD: AI-оффер → grid-бой → отчёт в чат на 1366×768.

### P1 — тактика (2–4 недели)
- Difficult terrain, укрытия, AoE, LOS/стены, 8–10 архетипов, мораль, босс 2–3 фазы, legendary/lair.

### P2 — торговля (2 недели)
- Merchant/offer, цены, persuasion, atomic transaction, UI.

### P3 — пуши (1–2 недели)
- Scheduler, game clock, toast/inbox, catch-up, dedupe.

### P4 — полировка
- Анимации, звук, редактор encounter/map, зоны.

## Риски и kill criteria

- **VTT-scope:** карта съедает >40% усилий или нет тактических решений → вернуть ToM.
- **AI-директивы:** <85% валидных с первого раза или p95 >8 с → menu-driven директор.
- **Враги:** >2% зависаний в симуляции → упростить скрипты.
- **Торговля:** дюпы/эксплойты → только каталог, без свободного торга.
- **Пуши:** ненадёжны при закрытом приложении → только in-app.
- **Интеграция:** 3×3 даёт красную сборку >3 дней → 2 пода.

##Тестирование

- 6 golden encounters с фиксированным seed.
- 10 000+ симуляций на архетип, win rate/длительность/зависания.
- AI contract tests: битый JSON, неизвестные id, не тот ход, injection, timeout/429, budget.
- E2E: AI-оффер → карта → движение → атака/AoE → фаза → отчёт; торговля; catch-up.
- Метрики: до боя <10 с/≤2 клика; 0 AI-записей в state; 60 fps/20 токенов; p95 AI <6 с.

## Команда

- Pod 1: shell/storage/scheduler/persistence.
- Pod 2: core geometry/combat/scripts/trade/quest clock.
- Pod 3: renderer map/combat/trade + AI director.
- Reviewer/architect: contracts, security, perf, merge gate.

## Что вырезать из первой версии

Редактор карт, туман, LoS (P1), pathfinding-монстра, высота/полёт, автоукрытия, opportunity attacks, 3D-кубики, real-time countdown, push при закрытом приложении, свободный торг, катсцены, 120+ подклассов.
