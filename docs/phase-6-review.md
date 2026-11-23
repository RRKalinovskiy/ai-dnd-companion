# Phase 6 — независимый архитектурный ревью

Дата: 2026-11-21.  
Область: только документы, код не изменялся.  
Проверены: `phase-6-combat-plan.md`, `phase-6-combat-backlog.md`, `phase-6-trade-backlog.md`, `phase-6-ai-director.md`, `phase-6-notifications-backlog.md`, `phase-6-world-setup-backlog.md`, `phase-6-campaign-memory-backlog.md`, `phase-6-test-harness.md`, `ui-reference.md`.

## Вердикт: BLOCK

По отдельности документы сильные: у боя, торговли, уведомлений, мира и памяти есть внятные инварианты, тесты и срезы. Но между ними остаются **контрактные и security-противоречия уровня P0**. Если начать реализацию сейчас, команда будет вынуждена угадывать:

- какой AI-конверт считать каноническим;
- какой `WorldConfig`/`CampaignState` валидировать;
- где живут секреты и кто их видит;
- является ли тестовый бой песочницей или реальным боем;
- может ли хост начинать бой без AI;
- кто и как удаляет мир;
- какая миграция называется «v2».

Это не «документы плохие». Это значит, что **contract freeze ещё не наступил** и начинать кодирование P0 рано.

---

## 1. Findings

### P0 — блокируют старт и contract freeze

| ID | Документы и разделы | Проблема | Рекомендация |
|---|---|---|---|
| **P0-01** | `combat-backlog` C8-01/C8-02; `trade-backlog` T5-01/T5-02; `notifications-backlog` N6-01; `campaign-memory-backlog` CM-18; `ai-director` §2.1–2.2, §3.1 | Нет одного AI-конверта. Бой ждёт `encounterOffer` в ответе, торговля — strict `directives` максимум 2, уведомления — `AiNarrationResponse.directives` с `notification.push`/`quest.timer`, память — отдельное поле `memory[]`, а `ai-director` — один `directives` union с domain/memory batch. Взаимонесовместимые схемы и лимиты. | Зафиксировать один `AiDirectorResponse` v1: только `directives`, discriminated union, правило «domain batch или memory batch». `encounterOffer` и `memory[]` объявить legacy/удалить. Обновить C8, T5, N6, CM-18 и добавить один contract-test. |
| **P0-02** | `world-setup` §1.1, §1.7, W3; `ai-director` §4.1, §4.2, §4.3a, §12.3 | Два разных `WorldConfig`: `genreId`/`toneId`/`setting`/`goal.kind`/`difficulty: balanced, challenging`/`contentBoundaries.lines+veils` против `genre`/`tone`/`goal.presetId/customLabel`/`difficulty: standard, tactical`/`contentBoundaries` как массив тегов. `CampaignState.stage/milestones/deadline` в AI-контексте отсутствуют. Дополнительно: `world-setup` W3 разрешает renderer присылать `scene`, партию и факты, а `ai-director` §4.1 — только `playerIntent` и `turnId`. | Сделать `world-setup` §1.1/§1.7 единственным источником `WorldConfig`/`CampaignState`. `ai-director` должен потреблять уже скомпилированный `world`/`campaign`, не дублировать enum. Renderer присылает только `playerIntent`/`turnId`; scene, party и facts собирает main из snapshot. Обновить W3 и AI §4.1. |
| **P0-03** | `ai-director` §3.1, §3A.3, §3A.8, §4.5; `campaign-memory` §2.4, §2.6, §3.8, §11.3 | Конфликт модели секретов. `ai-director` разрешает AI присылать `npc.upsert.secrets` из `revealedSecrets` и `visibility: 'party'/'dm'`. `campaign-memory` требует `visibility: player/secret/gm`, запрещает AI создавать секреты, убирает `secrets` из `npc.upsert` и требует удалить `NpcCard.secrets` из shared-контракта, snapshot и IPC. Если победит AI-версия, текущая утечка `NpcCard.secrets` сохранится. | Принять модель памяти: `npc_secrets` — main-only; `npc.upsert` без `secrets`; AI видит только `visibility=player`/`party`; `dm/gm` — host-only; `revealedSecrets` — отдельная публичная проекция, а не поле записи. Удалить `NpcCard.secrets` из snapshot/contract/UI. Обновить AI §3A.3/§3A.8/§4.5. |
| **P0-04** | `ai-director` §3A.9, §5.1; `campaign-memory` §8.1, CM-25; `world-setup` §0.4, §5.3 | Противоречие о том, пишет ли AI память сам. У `ai-director` `memoryPolicy` по умолчанию `auto`, AI сразу пишет journal/NPC/fact; у `campaign-memory` P0 — ручной approve, auto-apply только P1; `world-setup` прямо говорит «AI не добавляет записи сам». Разные модели provenance и UI. | Для P0 зафиксировать `memoryPolicy=confirm` или очередь proposals; `auto` — P1. AI только предлагает `journal/npc/quest/fact`; пишет `GameService` после approve. Обновить `world-setup` §5.3: AI может предлагать, но не писать. |
| **P0-05** | `test-harness` D1/D2, §5.1, §5.3, §7–8; `trade-backlog` T-test-hook; `combat-backlog` C-test-hook, §1.3; `ai-director` §13.2 | Три разные архитектуры тестового входа. `test-harness`: оба хука в main-песочнице `TestSessionService`, без SQLite/journal/NPC. `trade-backlog`: sandbox-клон в renderer `testTradeStore` + чистый reducer, без `game.dispatch`. `combat-backlog`: реальный `combat.start` + validator + `CombatWindow` в setup. `ai-director`: тестовый бой «запускает реальный бой в текущей сессии». При этом `combat.end` не лечит HP и не восстанавливает ресурсы; реальный тестовый бой оставит урон в save. | Одна архитектура: main-side `TestSessionService` для боя и торговли, без записи в snapshot/storage/journal/NPC/AI. Тестовый бой не трогает live HP/consume. Обновить C-test-hook, T-test-hook, AI §13.2 и test-harness. `testTools` — false по умолчанию (см. P1-01). |
| **P0-06** | `combat-backlog` §1.3, §6.1, §6.2; `ai-director` §1.6, §3.2, §5.5, §7.5, §13.1; `combat-plan` §Риски | «AI — единственный инициатор боя» не выполняется. `combat-backlog` говорит: AI недоступен — продуктовый бой не начинается, ручного обхода нет, fallback menu-driven — P1. `ai-director` v1.1 говорит: при `combatPolicy != disabled` хост предлагает 2–3 encounter-карточки от движка, выбор карточки приводит к `combat.start`. Это продуктовый путь старта без AI и прямое противоречие kill criterion «AI недоступен — продуктовый блокер». | Выбрать одно. Либо AI-only P0: убрать fallback-карточки из v1.1. Либо ввести отдельный `hostMenuPolicy`, признать, что AI не единственный инициатор, и изменить инвариант/kill criteria. `disabled` в любом случае не должен показывать карточки. |
| **P0-07** | `trade-backlog` §1, T5-01, T-rarity-02; `ai-director` §3.3, §3.4, §3.4a, §4.3d, §10.10 | Генератор торговца описан двумя несовместимыми контрактами. Trade: `trade.open` принимает `merchantRarity` + `theme`, AI не присылает itemIds. AI-director: `trade.open` принимает `merchantTemplateId` + `qualityTier`, `merchantRarity` «не используется», поля `theme` нет. В trade генератор — P1 (T-rarity-02), в AI-director — ядро v1.1 с примером 10.10. `merchantInstanceId` есть только в AI-director. | Принять `merchantTemplateId` + `qualityTier`; `theme` оставить метаданными шаблона/контента, не полем AI. Определить, входит ли generated stock в P0 или P1, одинаково в обоих доках. Добавить `merchantInstanceId` в trade state/offer или убрать из AI-контракта. |
| **P0-08** | `combat-backlog` C9-03…C9-06; `world-setup` W4, W5, §4.2, §4.3, §4.5; `ai-director` §4.3c | Разные state machine и удаление. Combat: смерть → `campaign.end` → `CampaignState.status='ended'`; удаление — `world.delete` с hard wipe events/snapshots/journal/npcs/chat. World: смерть → `ending` → `campaign.end` только из `ending` → `ended`; удаление — `campaign.delete` с soft delete, backup, undo 10 минут и purge 24 часа. Разные имена сервисов и разная обратимость. | Один state machine: `active → ending → ended` (при необходимости `character-death` промежуточно), один `CampaignService.delete` с soft delete + backup + undo + purge. Обновить C9-03/05 и world W4/W5; явно описать, что удаляется при soft delete, что при purge. |
| **P0-09** | `combat-backlog` C5-06, C9-03, G7; `ai-director` §4.3c, §10.9; `world-setup` §1.7 | Нет одного enum исхода боя. Combat использует `character-death` и `enemies-fled`; AI-director — `victory/defeat/retreat/tpk`; world использует `ending.cause=death`. AI-промпт, result card и валидатор будут расходиться. | Зафиксировать `CombatResult.outcome`: `victory/defeat/retreat/enemies-fled/character-death/tpk` и явный маппинг в `CampaignEnding.cause`. Обновить G7, AI §4.3c/10.9, result screen и тест-матрицу. |
| **P0-10** | `combat-backlog` C0-01/C0-08; `trade-backlog` T2-04; `notifications-backlog` N3-01; `world-setup` W1; `campaign-memory` CM-04 | Пять документов независимо добавляют «migration v2» и `user_version=2` с разными таблицами. Плюс разные механизмы версий: `schemaVersion`, `snapshotVersion:2`, `user_version`, `priceVersion`, `GameClock.version`. Нет единого порядка миграций и владельца. | Один versioning policy и один migration plan: либо v2 = все таблицы Phase 6, либо v2…v5 с фиксированным порядком и владельцем. Обновить AC каждой задачи, добавить backup/rollback и один migration-test. |
| **P0-11** | `ai-director` §3.1, §3.5, §6.2, §10.3; `notifications-backlog` N6-01…N6-03, §4.3 | AI-пуш описан двумя несовместимыми security-моделями. AI-director разрешает AI `importance: critical`, `clock: real`, поля `title/body`, а пример 10.3 — critical-пуш от AI. Notifications запрещает AI `critical` и `clock=real`, использует `importance: low/normal/high`, `text` → body, optional title. Если реализовать AI-director, AI сможет создавать critical/real пуши вопреки политике уведомлений. | Принять модель notifications: AI только `clock=game`, `importance<=high`, `critical` только engine/quest, без `clock` от AI, единые `title/body` и лимиты. Удалить AI critical из примера 10.3 и из валидатора AI-director. |
| **P0-12** | `ai-director` §3.9, §3.4b, §5.1, §5.6; `trade-backlog` §1, T-ai-pricing-01, T2-03, T5-01 | Trade AI-контракт не сходится. AI-director добавляет intents `trade.open`, `trade.offer`, `trade.price-adjust`; trade GameIntent знает только `trade.commit/haggle/steal`. `priceAdjust` у AI: только `priceMultiplier`, один раз за визит, host-computed `expiresInMinutes`; у trade: `socialTone`, `multiplier/attitude`, `expiresAt` ISO от AI, максимум 2 за визит. При этом `priceAdjust` — P1 в trade и core в AI v1.1. Accepted offer в AI неизменяем, в trade offer — котировка, commit пересчитывает и отвергает stale total. | Добавить `trade.open`/`trade.offer`/`trade.price-adjust` в `GameIntent` или явно описать service-route. Выбрать один `priceAdjust` (предпочтительно AI-версия: host TTL, один раз за визит, без `attitude`). Определить `acceptedOffer` vs `TradeOffer` quote. Если trade P1, пометить `priceAdjust` P1 и в AI-director. |

### P1 — важные, но не блокируют contract freeze

| ID | Документы и разделы | Проблема | Рекомендация |
|---|---|---|---|
| **P1-01** | `test-harness` §4.1/§12; `trade-backlog` T-test-hook; `combat-backlog` §6.1 | `testTools` default: test-harness требует `testTools: true` в shared `features.ts`; trade-backlog — default `false` и dev-override через `VITE_TEST_TOOLS`/`import.meta.env.DEV`; combat-backlog в рисках — default `false`. Разные механизмы (shared-константа vs build-time define). | Default `false` в shared; dev/test build включает compile-time флаг; release CI проверяет `false`. Один механизм и один source of truth. |
| **P1-02** | `trade-backlog` T-rarity-01; `ai-director` §3.4a | Две tuning-матрицы расходятся: common 3–5 vs 4–6, very-rare 13–16 vs 12–16, legendary 17–20 vs 16–20; trade задаёт greed/resistance/haggleDC, AI — haggle-профиль. Content-тесты будут проверять разные ожидания. | Один `merchantTiers.ts` как источник bounds/count/stock/markup; AI-таблица — только презентация. Обновить T-rarity-01 и AI §3.4a. |
| **P1-03** | `trade-backlog` T5-01; `ai-director` §3.3, §3.4, §3.8 | Лимиты директив расходятся: `trade.offer` qty 1…5 у trade и 1…99 у AI; `greeting` ≤400 vs ≤280; максимум директив 2 у trade и 3 у AI; `featuredGoodIds` для authored есть в trade, но отсутствует в AI-схеме. | Одна таблица лимитов; выровнять T5-01, AI §3.3/§3.4/§3.8. `featuredGoodIds` либо добавить в AI-схему, либо убрать из trade. |
| **P1-04** | `combat-backlog` C0-03, C7-07, C-test-hook; `test-harness` §7.3, H3 | `combat.start` создаёт `setup` (combat-backlog), но test-harness описывает текущий `active` и требует «setup не фейковать»; C-test-hook снова ждёт `setup`. | Обновить test-harness под новый `setup`; определить, допускает ли public intent `autoBegin` для test/seed, или тестовый harness вызывает core `startCombat` напрямую. |
| **P1-05** | `combat-backlog` C7-01/C7-02 | Циклическая зависимость: C7-01 зависит от C7-02, C7-02 — от C7-01. | C7-01 зависит только от C0-03; C7-02 — от C7-01. Или объединить в одну задачу. |
| **P1-06** | `combat-plan` §Этапы; `combat-backlog` §4.2/§9; `trade-backlog` §5.3; `world-setup` §6; `notifications-backlog` §0/§7; `campaign-memory` §0 | Арифметика сроков не сходится. Combat: 4-недельный «P0» против полного P0 135–155 dev-days (9–11 недель на 3 разработчиков). Сумма детальных P0 по докам ≈272 dev-days, а «2–3 месяца» на 3 разработчиков — это ~120–195 dev-days. Trade MVP оценён в 24–28 dev-days, но 10 дней × 2 разработчика = 20 dev-days. | Один baseline: 4 недели — только vertical slice, не P0. Пересчитать общий P0 с учётом пересечений (hardcore, prompt compiler, test hooks). Trade: либо 3 разработчика, либо 12–14 дней, либо сократить MVP до 20 dev-days. |
| **P1-07** | `combat-backlog` C9-02; `world-setup` W4/W5; `combat-backlog` C9-01 vs `world-setup` W0; `combat-backlog` C8-02 vs `world-setup` W3; `combat-backlog` C9-06 vs `world-setup` W5; test hooks C/T vs H3/H4/H5; E2E C7-10/H2/H6/W7/T6-09 | Дубли задач и оценок: death saves, `WorldConfig`, prompt compiler, hardcore UI, test hooks и E2E посчитаны в нескольких доках под разными ID. | Один WBS/ownership matrix; оставить одну задачу на компонент, остальные — ссылки. Пересчитать суммы после дедупликации. |
| **P1-08** | `trade-backlog` T-rarity-02/T-ai-pricing-01; `ai-director` v1.1; `campaign-memory` CM-25; `notifications-backlog` §7; `world-setup` §5.5/§7; `combat-backlog` C9-07; `test-harness` H5/H6; `combat-backlog` C-test-hook/trade T-test-hook | Приоритеты противоречат: generated stock P1 vs core; `priceAdjust` P1 vs core; auto-apply P1 vs `memoryPolicy: auto`; notifications P0 vs world P1; AI finale P0 vs world P1; test hooks P0 vs H5/H6 P1. | Одна priority matrix по подсистемам; синхронизировать P0/P1 во всех доках. Явно решить, входит ли AI finale в P0. |
| **P1-09** | `world-setup` W4/§4.7; `combat-backlog` C9-04 | Normal death: world разрешает `character.create` из `ending` при `hardcore=false`; combat C9-04 блокирует `character.create` после `campaign.end`. Если normal death тоже вызывает `campaign.end`, новый герой невозможен. | Определить: normal death не вызывает `campaign.end` до выбора «Завершить кампанию»; либо добавить исключение для `hardcore=false` и тест. |
| **P1-10** | `ai-director` §10.3, §10.5, §10.8, §10.9; `combat-backlog` C8/G1; `test-harness` §7.1 | Примеры не всегда проходят схему и расходятся с id. 10.3 — AI critical (запрещён notifications); 10.5 — sell `item.silver-chalice`, которого нет в inventory/allow; 10.8 — `timerId` без `allow.timers`; 10.9 — `tpk` vs `character-death`; `enc.goblin-ambush` vs `goblin-ambush`; `merchant.traveling-curios` vs `merchant-mirta`. | Все few-shot примеры прогнать через Zod/валидатор; зафиксировать id-namespace; заменить невалидные примеры. |
| **P1-11** | `combat-backlog` C9-05; `world-setup` W5; `ai-director` §3.9; `campaign-memory` CM-10 | Разные имена одного: `world.delete` vs `campaign.delete`; `journal.upsert` vs `journal.append-ai`; `npc.upsert` vs `npc.patch`; `merchant.adjustPrice` vs `trade.price-adjust`; `CampaignService` vs `worldService`; `MemoryService` vs `CampaignMemoryService`. | Один glossary/API registry; все доки ссылаются на канонические имена. |
| **P1-12** | `world-setup` §1.5/§5.4; `ai-director` §4.3a/§4.6 | `difficulty` одновременно «не статы» (AI) и «HP ×0.75, enemy count, AC +1» (world scaling). | Определить: `difficulty` — вход engine-scaling и нарративный сигнал; AI видит только label, не числа. Обновить обе таблицы. |
| **P1-13** | `world-setup` W3/§3.1/§3.6; `ai-director` §4.1/§4.6/§12.2 | Два prompt-компилятора и два бюджета: `worldPrompt.ts` (1600/400/2600) и `DirectorContextBuilder` (2.5k/3k/1.2k). Нет владельца и порядка сборки. | Один pipeline: world-block compiler → director context builder; один бюджет и один owner. Явно указать, какие поля собирает main, а какие renderer не может присылать. |
| **P1-14** | `ai-director` §3A.4/§3A.5; `campaign-memory` §2.3/§3.3 | Расходятся enum памяти: `quest.upsert.status` `paused` vs `abandoned`; `campaign.fact.kind` `world` vs `lore/thread`; `source` `ai/player` vs `ai/player/seed`; `visibility` `party/dm` vs `player/secret/gm`. | Один memory schema; AI-director использует типы из campaign-memory. |

### P2 — мелкие расхождения и гигиена

| ID | Документы и разделы | Проблема | Рекомендация |
|---|---|---|---|
| **P2-01** | `campaign-memory` §Связанные/§11; `test-harness` header; `trade-backlog` T-test-hook; `combat-backlog` C-test-hook | Устаревшие ссылки «документ отсутствует», хотя `ai-director`, `world-setup`, trade и test-harness уже существуют. | Обновить cross-references; убрать «ожидается/отсутствует». |
| **P2-02** | `trade-backlog` §1/T5-01; `ai-director` §3.3; `campaign-memory` §2.3 | `featuredGoodIds` есть у authored-торговца в trade, но нет в AI-схеме. `attitude` — число у торговца, полоса у NPC, AI не может менять `attitude` в памяти. | Явно разделить `Merchant.attitude` (число) и `NpcCard.attitude` (полоса/движок); `featuredGoodIds` либо добавить в AI, либо убрать. |
| **P2-03** | `ui-reference` §Торговля; `trade-backlog` T6-03 | В макете кнопка «Купить», в backlog — «В корзину». | Выбрать один copy; макет не должен быть контрактом. |
| **P2-04** | `ai-director` §3.5; `notifications-backlog` §4.1/§4.3 | `relatedEntity` — `kind` vs `type`; AI включает `encounter/merchant/timer`, notifications — `journal/combat`; title/body лимиты 80/280 vs 120/1000. | Один `RelatedEntity` и один набор лимитов. |
| **P2-05** | `ai-director` §3.1/§3.6; `notifications-backlog` N6-01/N6-04; `trade-backlog` §1 | `quest.timer` у AI имеет `action: start/cancel`; notifications говорит, что AI не может отменять. `TradeOffer` — то котировка, то accepted offer с locked price. | Убрать `cancel` из AI-директивы (P1) и явно определить `acceptedOffer` как отдельную сущность. |

---

## 2. Что проверено и сошлось

Чтобы не создавать ложных проблем, отдельно фиксирую места, где противоречий **не** найдено:

- **`qualityTier` vs item `rarity` не смешаны.** `trade-backlog` T-rarity-frame и `ai-director` §3.4a явно разделяют качество торговца (tier) и редкость предмета (rarity). Это хороший инвариант, его нужно сохранить.
- **Hardcore default off** согласован: `combat-backlog` C9-01, `world-setup` §0.6/§1.1, `ai-director` §4.3a.
- **AI не удаляет мир/кампанию**: ни в одном union нет `world.delete`/`campaign.end`; удаление — UI/main. Это согласовано, хотя имена и semantics удаления расходятся (P0-08).
- **Уведомления внутренне согласованы**: game clock, real clock, dedupe, expiry, deferral, catch-up, claim/lease/ack. Проблема только на стыке с AI-контрактом (P0-11).
- **Арифметика внутри каждого документа сходится**: combat 59/21/≈140, trade 30/18/35.5, notifications 29/8/15, world 8/1/33, memory 33/4/42, harness 5/2/6.5. Расхождения — на уровне cross-doc sums и приоритетов (P1-06/P1-08).
- **Задач-сирот не обнаружено**; единственный явный цикл зависимостей — C7-01/C7-02 (P1-05). Остальные зависимости внутри доков разрешаются.
- **Торговая формула, caps и идемпотентность** внутри `trade-backlog` согласованы: `finalBuy ≥ 0.40 × markedBase`, `baseSell ≤ 0.35`, `offerId` + ledger, stale-quote. Проблема — в `priceAdjust` и accepted offer (P0-12).
- **UI-размеры** торговли 760×560 и боя 1366×768 совпадают между `ui-reference`, `trade-backlog` и `combat-backlog`.

---

## 3. Пять главных зависимостей для старта

| # | Зависимость | Почему без неё нельзя | Что зафиксировать |
|---:|---|---|---|
| 1 | **Единый contract freeze** | Сейчас каждый док предлагает свой AI-конверт, `WorldConfig`, `CampaignState`, `CombatResult`, trade и notification. Без freeze команды начнут с разных схем. | Один `phase6-contracts.v1`: `AiDirectorResponse`, `WorldConfig`, `CampaignState`, `CombatResult`, `TradeState/Offer`, `ScheduledNotification`, `MemoryRecord`. Один owner — architect/reviewer. |
| 2 | **Единый migration/version plan** | Пять «v2» и четыре механизма версий. Миграции нельзя делать параллельно без порядка. | Один `user_version` plan: v2 = Phase 6 tables или v2…v5 с фиксированным порядком; backup/rollback; один migration-test. |
| 3 | **Main-authoritative service path** | AI и renderer не должны писать state. Сейчас сервисы названы по-разному и часть путей идёт мимо `GameIntent`. | `GameService` (transaction) + `CampaignService` + `SchedulerService/GameClock` + `TradeService` + `MemoryService` + `ProposalStore`. Инвариант: AI → validator → intent → service; renderer только `playerIntent`. |
| 4 | **Security/test boundary** | Секреты, testTools и destructive delete — три главных риска. | `npc_secrets` main-only; никаких секретов в prompt/snapshot/IPC; `testTools=false` default; тестовый бой/торговля — main-sandbox; delete только UI/main, AI не имеет пути. |
| 5 | **UI shells + harness** | Без `CombatWindow`, `TradeWindow`, `NotificationHost` и sandbox нельзя проверить ни один контракт end-to-end. | Prop-driven `CombatWindow` (`mode: game/test`), `TradeWindow`, `NotificationHost`, Settings test section, Playwright/Electron harness. Один sandbox-контракт для боя и торговли. |

Критический путь старта:

`contracts freeze → migration v2 → GameService/CampaignService skeleton → Director validator/ProposalStore → CombatWindow shell + sandbox → AI encounter offer → result`

---

## 4. Минимальный вертикальный срез

### V0 — стартовый срез (1–2 недели, без торговли/пушей/памяти)

Один мир, один бой, один AI-оффер:

1. `WorldConfig` с `hardcore=false` и `CampaignState=active`; `GameSnapshot` с `world/campaign`.
2. Один authored encounter `goblin-ambush`, одна карта `forest-road`, 3 врага (goblin/hobgoblin), без босса.
3. AI `encounter.start` → validator → confirmation card → `combat.start` (setup) → `combat.begin` → move → attack → `CombatResult` → result card в чате.
4. Main-side test sandbox из Settings: тот же `combat.start`, но без записи в save/journal/NPC/AI.
5. Contract/migration/state tests + один E2E-сценарий.
6. Явно **не входит**: торговля, пуши, память, hardcore death/delete, босс, AoE/укрытия/LOS.

Этот срез проверяет все пять зависимостей и не требует решать P0-07/P0-11/P0-12.

### V1 — релизный минимум Phase 6

Добавляет:

- hardcore death → `ending` → `campaign.end` → final screen → delete cancel/confirm (soft delete + undo);
- authored Мирта: `trade.open`/`offer`, buy/sell, haggle, atomic commit;
- `notification.push` на game clock + combat deferral;
- memory proposal → approve → journal/NPC;
- world prompt compiler в main;
- 1366×768 и 1280×720, E2E.

Генератор торговцев, `priceAdjust`, OS/real push, auto-apply памяти и AI-эпилог можно оставить P1, если контракты зафиксированы.

---

## 5. Что реально режется

| Срез | Входит | Режется |
|---|---|---|
| **2 недели, 3 разработчика** (combat §4.3) | один encounter, auto-placement, battle screen, 3 архетипа, 2 фазы, AI offer/confirm, death save → campaign end → delete confirmation | drag setup, двери, companion grid, анимации, 1280-полировка, ToM, Playwright, result history |
| **4 недели, 3 разработчика** (combat §4.2) | контракты, карта, токены, setup, движение, враги, фазы, AI-оффер, death saves, campaign end, deletion, test hook, E2E | полный P0 (135–155 dev-days): вторая карта, 8–10 архетипов, morale, legendary/lair, AoE/cover/LOS, полировка |
| **2 недели торговли** (trade §5) | Мирта, 6 товаров, официальные цены, buy/sell, haggle, theft, atomic commit, sandbox test | generator, `priceAdjust`, ledger/history, restock, mixed cart, a11y, Playwright |
| **Notifications MVP** (notifications §7.1) | часы, scheduler, immediate/delayed AI push, dedupe/expiry/catch-up, toast/inbox, combat deferral | настройки, authored quest timer, recovery, retention, a11y, OS/real, mock parity |
| **World setup MVP** (world §7) | W0–W7: контракт, кампании/чат, визард, компилятор, стадии/death saves, final screen/delete/undo, Journal/NPC, scaling, дедлайн | W8: push/archive, генерация NPC/партии, мультимир, level progression, real countdown, Markdown-экспорт, en-локализация |
| **Memory MVP** (memory §8) | journal/quest/NPC proposals, approve/reject, facts, chronicle, FTS, budget, dedupe, secrets main-only | AI fact proposals, AI-хроника, вкладка «Хроника»/«Нити», auto-apply, bulk, embeddings, cross-campaign |

---

## 6. Условия снятия BLOCK

Перевести ревью в **PASS WITH FIXES** можно после того, как:

1. P0-01…P0-12 закрыты одним ADR/contracts freeze, а не правками в пяти направлениях.
2. Появился один migration plan и один owner миграций.
3. Появился один authorization matrix: AI / host fallback / test tools / UI / engine для боя, торговли, памяти и удаления.
4. Появился один id-namespace и один glossary сервисов/intents.
5. Пересчитан общий P0 с учётом дублей; 4-недельный и 2–3-месячный планы помечены как разные срезы.

До этого реализацию P0 лучше не начинать: цена исправления контрактов после кода будет выше, чем сейчас.
