# Phase 6 — независимый review V0-плана

Дата: 2026-11-21.  
Область: только документы; код и старые docs не изменялись.  
Проверены: `docs/phase-6-v0-plan.md`, `docs/phase-6-contract-freeze.md`, `docs/phase-6-review.md`, `docs/phase-6-sync-report.md`, `docs/phase-6-starting-loadouts.md`, `docs/phase-6-trade-backlog.md`, текущие контракты/контент.

## Вердикт: PASS WITH FIXES

План — самый сильный документ Phase 6: он последовательно ссылается на freeze как на единственный источник, не вводит второй envelope/WorldConfig/миграцию/merchant model и даёт играбельный срез. Формальные лимиты выполнены: **11 эпиков, 30 задач, 2167 слов, 4 волны, 100 pd**; сумма pd по эпикам сходится (8+11+10+6+15+9+5+14+6+7+9=100); циклов и задач-сирот нет.

Но **стартовать V0 сегодня нельзя**. Два P0 (незакрытый freeze §13 / отсутствие G0 и неудалённый ручной старт боя), а также незакрытые ворота, оценки, trade-пул и E2E делают план неисполнимым «как есть». После P0-фиксов и G0 план можно запускать в W1.

## 1. Findings

| ID | Severity | Раздел/задача | Проблема | Рекомендация |
|---|---|---|---|---|
| **P0-01** | P0 | Header, §4, §7 | План говорит только о неподписанных §13.1–13.2, но freeze §13 требует строки 1–11 + re-review. План объявляет старые Phase 6 docs историческими, однако freeze §13.3–13.10 всё ещё требует их синхронизации; `phase-6-sync-report.md` фиксирует: 9 из 10 целевых docs не синхронизированы, BLOCK не снят. В плане нет G0, owner'ов и exit criteria для blockers; «Blockers» смешивает sign-off, цены, контент и E2E — разные типы работ. | Добавить **G0 до W1**: подпись freeze, owner-confirmed §13.3–13.10, contract tests, reviewer. До G0 код не начинать. Разделить «start blockers» и «wave risks»; у каждого — owner и дата. |
| **P0-02** | P0 | E6.1, E11.1; существующий UI | План создаёт `CombatWindow` и объявляет manual start отсутствующим, но в текущем коде есть ручной старт: `CombatPanel.tsx` («Начать засаду гоблинов»), `Layout.tsx` (topbar «Начать бой»), `App.tsx` (`combat.start`), `contracts.ts` (публичный intent). E1.1 удаляет публичный intent, но ни одна задача не удаляет UI-кнопки и вызов в `App.tsx`. `phase-6-test-harness.md` §TL;DR требует удалить ручной старт из topbar/CombatPanel (H3), но H3 в V0-плане нет. | Добавить cleanup в E6.1 или 11.1: удалить/retire `CombatPanel`, topbar CTA, публичный `combat.start` из `App.tsx`/`contracts.ts`/i18n; тест «в game-режиме нет start CTA»; grep по preload API и production-renderer, а не по всему репо. |
| **P1-01** | P1 | §4 Gates | G1–G5 — только метки в таблице волн. Нет exit-тестов, артефактов, owner'ов; «Gate — не дата, а доказанный тест» не выполняется. Хуже: те же G1–G5 уже заняты golden-сценариями в `phase-6-combat-backlog.md` (goblin ambush, Crown Guard, дверь, artillery, 2×2). | Определить **WG1–WG5** отдельной таблицей: тест/артефакт/owner/что считается провалом. Добавить G0. Переименовать, чтобы не путать с combat G1–G5. |
| **P1-02** | P1 | §3, §4 Estimates | 100 pd на 3 разработчиков и 8 недель = 120 pd ёмкости, то есть 83% загрузки; W1 — 29/30 pd, без буфера. Оценки ниже источников: trade E8+E9 = 20 pd против 30–34 в freeze §10.3; memory = 7 pd против 36; loadout = 8 pd против 18 в `starting-loadouts`. Freeze §10.4: V1 = 110–135 pd / 10–12 недель. План включает босса, которого в V1 freeze нет, и trade/auto-memory из V1, но без hardcore/notifications; 100 pd всё равно ниже V1-baseline. При ±30% получается 130 pd > 120. | Перебазировать: 120–135 pd / 10 недель **или** резать босса/auto-memory. Добавить 15–20% буфера на review/QA/integration. Не фиксировать 8 недель как обязательство. |
| **P1-03** | P1 | E8.1, E8.4 | В каталоге `tradeGoods.ts` ровно 6 товаров (5 common + 1 rare; категории consumable/equipment). Для generated `common` нужно 3–5 distinct — хватает; для `uncommon` — 6–8, а common-товаров только 5; для `rare` — 9–12, пул физически не даёт. План говорит «generated stock common/uncommon/rare», но не фиксирует tier шаблона; 8.4 требует «missing tier reject», а контентного ответа нет. | Для V0 выбрать generated template **common** (3–5 позиций из 6) и тестировать common; либо добавить контентную задачу на 12+ позиций, что выходит за 4 pd E8.1. Явно указать tier каждого шаблона и pool bounds в AC. |
| **P1-04** | P1 | E5.3, E6.3 | E6.3 требует «все 6 outcomes; campaign не меняется». Freeze §7.2: `character-death`/`tpk` → `ending` (далее lifecycle; hardcore → `ended`); «campaign не меняется» верно только для 4 playable outcomes. PD-V0-5 сам говорит, что death/tpk — только контракт. E5.3 при этом добавляет campaign mapping table, то есть lifecycle V1. | Разделить AC: 4 playable outcome (victory/defeat/retreat/enemies-fled) не меняют кампанию; 2 contract-fixture (character-death/tpk) только рендерятся и не производятся V0-боем; mapping table — контракт/V1, не runtime. |
| **P1-05** | P1 | E3.3, E8.4 | `trade.offer` объявлен contract-only/policy-denied, но freeze §2.3 разрешает authored `trade.open` + `trade.offer` в одном domain batch. Если validator трактует policy-denied как отказ всего domain-batch (freeze: «всё-or-ничего»), окно Мирты не откроется из-за лишней offer-директивы модели. | Явно определить: policy-denied даёт per-directive receipt, а `trade.open` применяется; либо запретить `trade.offer` в V0-prompt/allowlist и добавить тест `open + offer` → окно открыто, offer отклонён. |
| **P1-06** | P1 | E11.3, E4, §4 | Нет задачи на mock AI provider и E2E harness. `package.json` не содержит Playwright; Electron E2E не подтверждён (сам план это признаёт). E11.3 — 4 pd на 5 сценариев + CI + p95. Зависимости E11.3 не включают 6.3 и 8.4, хотя `ai-combat`/`trade` E2E без них не пройдут; 6.2 не зависит от 5.2; 7.1 не зависит от 8.3, если preview использует quote. | Добавить spike/harness + mock provider в W1/G1 (1–2 pd), зафиксировать сценарии и deps. Для V0 E2E выбрать browser-mock, Electron smoke — отдельно; иначе 4 pd нереалистичны. |
| **P1-07** | P1 | Header, §8 Product decisions | «Blockers» смешивает настоящий start-blocker (freeze sign-off) с задачами (цены, content ids, E2E). В §8 нет PD для цен, content ids/stats и E2E; gold-блокер уже снят PD-V0-2 (freeze §11.1 = 0/5/15/50/100), но остался в списке. Нет owner'ов/exit criteria. | Добавить PD-V0-6…8: цены = T-prices-01; content ids/stats = конкретные id + stat blocks; E2E = harness/mock. У каждого owner/дата. Убрать gold из blockers; оставить как doc-sync. |
| **P1-08** | P1 | E5.2, E5.4 | Босс `ogre` с phase 2/telegraphed ability не имеет enemy/phase-схемы в E1.1: 1.1 перечисляет `CombatResult`, но не `EnemyDefinition`/phase/ability. `ogre-camp`/`ogre`/`bugbear` — новые id; `forest-road` есть только как план карты в combat-backlog. Текущий `goblin-ambush` — 2 goblins + hobgoblin; 5.4 не фиксирует bugbear в составе, то есть третий архетип может остаться только в unit-тесте. При этом в combat-backlog G2 уже описан boss-сценарий `crown-guard`/`crown-hall`: 180 HP, phase 2 на 50%, есть готовый портрет (`assets/registry.ts`). | Либо переиспользовать `crown-guard`/`crown-hall` как V0-босса, либо явно authorить `ogre`/`bugbear` статы и ассеты. Добавить phase/telegraph в контракт или в content-схему и AC; поставить bugbear в V0-encounter; content test на все 3 архетипа. |
| **P1-09** | P1 | E1.2, E8.3 | AC 1.2 покрывает v1→v2, повторный запуск, inject-failure, future reject, но не требует freeze §9.2/9.3: перенос `npcs.secrets_json` → `npc_secrets`, strip `secrets` из snapshot/events, orphan-check, FTS rebuild, migration report, backup/restore. E8.3 в файлах указывает «migration» — риск второй `user_version=2`. | Расширить AC 1.2 пунктами §9.2/9.3 + `SECRET_MARKER`; закрепить 1.2 единственным owner миграции; в 8.3 писать «consume schema 1.2, no new version»; grep `user_version=2` = ровно одно вхождение. |
| **P2-01** | P2 | E6.1, E9.1, E11.1; пути | Три гигиенических разрыва: (1) grep «bundle без `combat.start`» не задан по scope, а строка есть в i18n/mock/engine; (2) `TradeWindow` не имеет `mode`/бейджа «Тестовый режим · песочница», хотя freeze §5.2 его требует; (3) пути `Settings.tsx` vs существующий `SettingsPanel.tsx`, `src/core/combat/*` vs `src/core/combat.ts`. | Задать scope grep: preload API + production-renderer, внутренние engine-строки разрешены; убрать i18n-лейбл. Добавить `mode`/badge в TradeWindow и тест. Исправить пути или явно указать refactor. |

## 2. Product decisions — отдельно, без правки плана

| ID | Вопрос | Что сейчас | Recommendation |
|---|---|---|---|
| **PD-A** | Gold тиров | Freeze §11.1: `0/5/15/50/100`; `starting-loadouts`: `1/5/25/50/100`. План PD-V0-2 выбирает freeze. | **Принять freeze 0/5/15/50/100.** Обновить исторический loadout-doc и добавить exact-gold content test. Учесть, что pauper с 0 gp теряет «1 gp на копьё»; кинжал + классовый фокус остаются, этого достаточно. Не возвращать 1/25. |
| **PD-B** | Цены Мирты | T-prices-01: potion 50 gp, scroll 2500 gp (homebrew), antitoxin 50 gp, torch 1 cp, rope 1 gp, pack 10 gp. В test-harness — устаревшие 7500/4000/200/1000/2500 (в cp). План пишет «prices», не фиксируя источник. | **T-prices-01 — канон.** Добавить content test на 6 пар price/source; удалить старую таблицу. Для E2E при 15 gp покупать torch/rope/pack, а не potion; если нужен potion-тест — seed 50+ gp или `lord` 100 gp. Scroll 2500 gp — display-only, не E2E-покупка. |
| **PD-C** | Content ids/stats | `goblin-ambush` существует (2 goblins + hobgoblin). `forest-road` есть в combat-backlog как план карты. `ogre-camp`/`ogre`/`bugbear` — новые. `crown-guard`/`crown-hall` — boss-сценарий, описанный в combat-backlog G2: 180 HP, phase 2 на 50%, есть готовый портрет. | Либо **переиспользовать `crown-guard`/`crown-hall`** для V0-босса (меньше контента/ассетов), либо явно authorить `ogre`/`bugbear` статы и ассеты. В любом случае: bugbear — в playable encounter, exact stat blocks и phase data — в контент, content test на 3 архетипа. |
| **PD-D** | E2E | Playwright в `package.json` нет; Electron E2E не подтверждён; E11.3 — 4 pd. | **Добавить harness spike в W1/G1.** Для V0 — browser-mock с детерминированным AI stub; Electron smoke — отдельно, не в критическом пути. Зафиксировать 1366×768/1280×720, wealth и корзину. |
| **PD-E** | V0 label/scope | 100 pd / 8 недель; freeze V1 = 110–135 pd / 10–12 недель; план включает босса (вне V1) + trade/auto-memory (V1), но без hardcore/notifications. | Либо **перебазировать на 120–135 pd / 10 недель**, либо резать босса/auto-memory. Называть срез **V0+**, а не V0 freeze §10.4; не обещать 8 недель. |
| **PD-F** | Manual start | Продуктовое решение freeze — AI-only; план это повторяет, но старый topbar/CombatPanel CTA остаётся. | **Удалить ручной старт** (H3) в V0; fallback encounter-карточек нет. Это не «shipping polish», а P0-инвариант. |
| **PD-G** | testTools | План 7.2: default `false`, dev/QA `true`, release `false`; freeze P1-01. | **Принять.** Release grep + отсутствие runtime-тумблера; dev/QA-флаг compile-time. |

## 3. Что проверено и сошлось

- **Лимиты:** 11 эпиков (≤12), 30 задач (≤30), 2167 слов (≤2600), 4 волны, 100 pd. Сумма pd по эпикам = 100; все 30 задач распределены по W1–W4, orphan-задач нет.
- **Один контракт:** E1.1 — один envelope/union; E3.1 — один validator; E2.1/4.1 — один WorldConfig/CampaignState; E1.2 — одна v2-миграция; E7.1 — одна sandbox; E8.1 — одна `merchantTiers`-матрица. Второго AI envelope, WorldConfig, migration v2, test harness и merchant model в плане нет.
- **V0 scope:** combat setup/battle/result, AI-only start (заявлен), 3 архетипа + boss 2 phases, trade Мирта/stock/quote/commit, loadout, auto memory, canary, sandbox — всё присутствует.
- **Deferred:** hardcore, notifications, `priceAdjust`, destructive, legendary/very-rare stock, manual start, fallback, map editor/AoE/LoS — вне V0; список закрыт на 10 пунктах.
- **Security:** `SECRET_MARKER` в 10.1/DoD; `NpcCard` без secrets; `npc.upsert` reject secrets/visibility; `testTools=false`; no real save; canary в snapshot/IPC/prompt/logs. Это соответствует freeze §4/§5.
- **1366×768:** E2.3, E6.1, E11.2, DoD S5; 1280×720 и TradeWindow 760×560 присутствуют.
- **Gold:** 2.2/PD-V0-2 = freeze §11.1; это правильный выбор, несмотря на старый loadout-doc.
- **Зависимости:** циклов нет; все задачи имеют путь от 1.1/1.2. Замечание P1-06 — не цикл, а неполный список зависимостей E2E/UI.

## 4. Можно ли стартовать V0

**Сегодня — нет.** Причины: P0-01 (freeze §13/G0), P0-02 (ручной старт), P1-01 (ворота), P1-02 (оценки), P1-03/P1-04/P1-05/P1-06 (trade-пул, outcomes, batch, E2E).

**После исправлений — да.** Минимальный порядок:

1. G0: freeze подписан, §13.3–13.10 owner-confirmed, contract tests зелёные.
2. P0-02: удалён ручной старт; public `combat.start` отсутствует; grep scope определён.
3. WG1–WG5: таблица ворот с тестами/owner'ами.
4. Перебазирование: 120–135 pd / 10 недель **или** cut boss/auto-memory.
5. Trade: V0 template = common; цены = T-prices-01; E2E basket affordable.
6. E2E: harness + mock provider + deps 6.3/8.4.

После этого W1 можно начинать. Если дедлайн 8 недель фиксирован, первым режется босс (freeze V1 его не содержит), вторым — auto-memory; trade/loadout/sandbox/security остаются.
