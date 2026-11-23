# Phase 8 — Demo plan (D1–D3)

Дата: 2026-11-21. Статус: **G0 active**; вторая bounded-правка по `docs/phase-8-review.md`; review 1 — historical (`docs/phase-8-review-2.md`). Контракт — freeze v1 + `docs/phase-8-freeze-amendment.md` + Phase 7; G0 — `docs/phase-8-g0-signoff.md`. Код и старые docs не меняются; второй envelope, `WorldConfig` или чат не вводятся.

## 1. Baseline audit

Проверено по docs и inventory репозитория; код не запускался. Фактическое состояние:

| Область | Состояние | Следствие |
|---|---|---|
| V0 | 100 pd; в repo есть v2-миграция, director/validator, combat, trade, test session; V0-review — PASS WITH FIXES | exit подтвердить на G0; это не demo delta |
| V0 debt | `trade_ledger` и `combat_results` — таблицы без write path/idempotency; loot/XP не применяется | **это V0 debt, не V1**; задачи 4.1/5.1 |
| V1 сверх V0 | не начат: memory, notifications, hardcore lifecycle | старый 69 pd их не покрывал |
| Phase 7 | не начат: нет world/hero/successor/memory/notification/death service; в `shared` нет `WorldChat`, `activeWorldId`, `hero_id` | demo обязан финансировать W0–W7 |
| Character gender | `gender` уже в `CharacterBuildInput` (required), `CharacterSheet` (optional legacy), radio, `HeroSummary`; в `heroes` нет | W0.2 / W3.2 |
| Chat | `chat_messages` v2 есть; repository/service/load нет; `world_recaps` нет; `hero_id` нет | E1 |
| Trade ledger | таблица есть; write path нет | E5 |
| Combat result | таблица есть; persistence/idempotency нет; `combat_id` глобально `UNIQUE` | E4 |
| Memory | таблицы/контракты есть; `MemoryService` нет | E3 |
| Notifications | таблица/schema есть; scheduler/UI нет | E9 |
| Hardcore/death | contracts/state machine есть; lifecycle/UI нет | E8 |
| Localization | 0/691 описаний; 233 смешанных SRD; 1 277 UI-вхождений; батчи `{}` | E7 |
| E2E | `tests/e2e` — только README | E11 |

**Старый 69 pd — не credible demo delta.** Это 23 рабочих дня на 3 разработчиках, меньше 5 недель, и сумма задач, а не работы. Phase 7 — 86 pd; V1-функции и локализация не начаты. Demo-срез снизу: 76 pd Phase 7 + 69 pd нового Phase 8 delta = **145 pd** (включая 4 pd UI-uplift). Старый 69 pd исключён как оценка. Ledger/result DB — V0 debt, не V1; они всё равно входят в 145 pd.

## 2. Re-baseline

- **3 разработчика, 16 недель, 240 pd** ёмкости (5 pd/разработчик/неделя, 60 pd/месяц).
- **145 pd работы** = 76 pd Phase 7 slice + 69 pd Phase 8 delta (UI-01…05 = 9 pd). **Бюджет 169 pd** = 141 pd base + 20%; 4 pd UI-uplift покрыт из 28 pd buffer, остаток резерва — **24 pd**. 169 pd < 240 pd capacity.
- **D1 = 33–41 pd / 8–9 недель**; выбранный critical path 41 pd включает W1.1/W1.3: `W0.1` 3 + `W0.2` 5 + `W0.3` 2 + `W0.4` 4 + `W1.1` 3 + `W1.2` 4 + `W1.3` 6 + `W4.1` 4 + `W4.3` 4 + `1.1` 2 + `W7.1` 4 = 41. Минимум 33 pd — без W1.1/W1.3. G1 — неделя 9.
- **Timeline:** D0 — неделя 0; D1 — недели 1–9; D2 — после W7.1, недели 9–11; D3 — недели 11–16; локализация — недели 1–14; buffer — недели 15–16. G1 — 9, G2 — 10–11, G3/G4 — 14, G5 — 16.
- **Scope уже сокращён:** существующие V0-карты `forest-road`/`crown-hall` вместо новой map art; только in-app notifications; deterministic recap; simplified death trigger; без `priceAdjust`, companion `auto`, world export, второго active hero, AI-recap. Если работа >169 pd — переносится demo, а не ослабляется G4/G5; частичное закрытие gate запрещено.
- **Fallback:** если ёмкость <169 pd, demo = D1+D2 (G1–G2), а G3–G5 переносятся; это фиксируется product decision, а не молчаливым урезанием gate.

| Gate | Depends on | Owner | Evidence | Fail |
|---|---|---|---|---|
| **G0** (week 0) | 0.1 | ARCH + REVIEW | подписанные freeze, amendment, plan; V0 debt re-check | нет подписи — код не начинается |
| **G1** (week 9) | W0.1–W0.4, W1.1–W1.3, W4.1, W4.3, 1.1, W7.1 | WORLD | 2-world/2-hero service fixture; restart/switch; successor full chat + recap | потеря/утечка чата — стоп D1 |
| **G2** (weeks 10–11) | W2.1, W2.2, W3.1, W3.2, W7.1, 4.1, 4.2, 5.1, 6.1 | COMBAT + TRADE | playable shell; result/ledger; map/tokens; icons | double apply или duplicate ledger — стоп |
| **G3** (week 14) | W4.2, W5.1, W5.2, W6.1, W6.2, 3.1, 3.2, 8.1, 9.1, 9.2 | MEM + NOTIF | memory/companion/death/purge tests | secret leak, AI stats, неполный purge — стоп |
| **G4** (week 14) | 7.1–7.6, 6.1 | LOC | L-audit + C-00 + content + UI + L-review; AST; licenses | EN UI с кириллицей или missing content — G4 blocked |
| **G5** (week 16) | все P0, 11.1, 11.2, 12.1 | REVIEW | L2 + E2E §11 + metrics | любой P0 или metric miss — demo не принят |

G4 зависит от audit + content + UI, а не от «audit 319/269». G5 зависит от всех P0; orphan-задач нет: 39/40 feature task IDs входят в G1–G5, `0.1` — в G0.

## 3. Demo decisions

- **Один мир — один чат.** `chat_messages.campaign_id` = `worldId`; `hero_id` нет. Личные данные — только по `heroId`; чат не копируется наследнику.
- **Один active world и один active hero.** Switch загружает snapshot и чат; миры не делят героев, компании, память. В бою switch/active-hero disabled.
- Demo идёт по Phase 7 W0–W7, без второй модели мира. Любая заглушка, скрывающая потерю или cross-world leakage, — провал.

## 4. Chat persistence

| Поле | Правило |
|---|---|
| `campaign_id` | `worldId`, NOT NULL, FK `campaigns(id)` |
| `seq` | монотонный в мире; `UNIQUE(campaign_id, seq)` |
| `role` | `player` \| `assistant` \| `system` |
| `text` | 1–4000; только публичный текст |
| `created_at` | ISO UTC |
| `session_id`, `addressed_json`, `suggestions_json` | как есть |
| `world_recaps` | `world_id`, `through_seq`, `text`, `created_at`; unique `(world_id, through_seq)`; FK cascade |

`hero_id` отсутствует: чат world-scoped, атрибуция не хранится. Repository: `append(worldId, message)`, `page(worldId, beforeSeq, limit)`, `latestSeq(worldId)`, `getRecap(worldId)`, `saveRecap`, `purge(worldId)`. API без `worldId` — тест-провал. `append` в транзакции; повтор с тем же `id` идемпотентен. Player message пишется до AI; assistant — после validator; ошибка AI оставляет player и retry. Switch/death прерывает in-flight ответ; чужой `worldId`/`heroId`/`revision` отбрасывается.

**Load.** При выборе мира — последние 200, затем страницы по 50. Successor и preview видят **full history + latest recap** (постранично, без обрезки). Чат не входит в snapshot; живёт до удаления мира.

**AI context.** Единицы явные: world block ≤1600 **символов**; campaign block ≤400 **символов**; chat recent ≤1800 **токенов**; memory ≤800 **токенов** (recap ≤400 внутри memory); hero/company ≤400 **токенов**. User ≤3000 токенов = 1800 chat + 800 memory + 400 hero/company. Total request ≤6.5k токенов; system prefix ≤2600 символов. Связка 1800+400+1200 = 3400 >3000 отклонена. Переполнение: старые сообщения → recap → low-importance memory с явным `budget`; world/campaign/turn/hero не режутся; memory не теряется молча. Full chat в prompt не идёт.

**Recap producer.** `RecapBuilder` — каноническая часть `ChatService` (отдельного `recapService` нет): детерминированно из public events/сообщений при switch/death/ending; `through_seq` = последний chat seq; текст ≤400 токенов; save в `world_recaps`; идемпотентно; пустая история → пустой recap, блока нет. AI-recap — P1. Successor с ≥N сообщений обязан увидеть non-empty recap; `through_seq` совпадает с последним seq при switch.

**Secrets.** В чат/prompt/логи/snapshot не попадают `npc_secrets`, gm/secret, raw prompt, allowlist. Canary `SECRET_MARKER` отсутствует.

## 5. Worlds / heroes

Одна v3-миграция: миры, `activeWorldId`, `active_hero_id`, heroes, company, personal scopes, chat delta (`world_recaps`), legacy `campaign-legacy`/`hero-legacy`, backup/rollback, `combat_results` unique fix. Один wizard 1–5, один switcher, hero selection. `heroes.gender` nullable: `male|female` или NULL; NULL отображается как `unspecified`; третий persisted enum не вводится; новый герой требует `male|female`; карточка hero selection показывает пол. Successor non-hardcore: full transfer XP/items/gold/loadout/company; copy journal/notes/quests/NPC knowledge/facts/chronicles/revealed; новый `heroId`/sheet; full chat + recap; old hero read-only. Hardcore: successor нет; death → ending/ended; delete с typed phrase, backup, undo 10 мин, purge 24 ч. Acceptance: два мира с разными героями/чатами; switch не смешивает; один active hero; в бою switch disabled.

## 6. Memory / companion

Auto-запись player-visible `journal`, `npc`, `fact` — P0; закрытие/провал/abandon квеста — всегда confirm. Память по `heroId`, чат по `worldId`; «чат в память» запрещён. Player edit wins, `lockedFields`, tombstone, `expectedRevision`, `conflict`/`duplicate`; AI не перезаписывает player-owned; удалённое не воссоздаётся. Secrets/gm — никогда AI.

`companion.add`: `{type, templateId, npcId?, reason}`; `templateId` только из `allow.companionTemplates`, `npcId` — известный NPC; запрещены stats/level/hp/ac/inventory/currency/loyalty/controlMode/portrait/sheet. `companionPolicy=confirm`; solo, без mixed batch; в бою/смерти `policy-denied`; decline no-op; повтор идемпотентен; capacity/duplicate проверяет main; sheet собирает main, AI не пишет в БД.

## 7. Combat / trade / assets

- **Combat.** Два V0-encounter с `forest-road`/`crown-hall`; grid/tokens; без map editor/AoE/LoS. `combat_results`: `result_id` PK, `UNIQUE(campaign_id, combat_id)` вместо глобального `combat_id UNIQUE`; запись один раз, `resultId`/`clientRequestId` идемпотентен; loot/XP ровно один раз; 6 outcomes; `character-death`/`tpk` ведут в E8.
- **Death trigger.** V0 даёт только victory/defeat/retreat/enemies-fled; death/tpk — fixtures, ими G3/G5 не закрыть. Задача 8.1: 0 HP → death saves, 3 fail → `character-death`; all PCs dead → `tpk`; engine only; оба пишутся в `combat_results` и дают ending. TestTools off — тот же путь.
- **Trade.** Мирта + generated common; `trade.offer`/commit; `trade_ledger.offer_id UNIQUE`; duplicate/conflict различаются; restart сохраняет history; accepted transaction immutable.
- **Assets.** `assets/incoming/spell-icons` — единственный источник: 319 assignable, V0 13/13, ≥259 exact/strong, 60 gap с fallback; license manifest покрывает иконки и обе карты. Новых map art нет; если источник карт не подтверждён — G2 blocked.

## 8. Localization

| Batch | Работа | pd |
|---|---|---:|
| L-audit | измерить 1 277 UI, 691 контент, 233 mixed, names baseline 319/269/95/2/6/27/2; name policy: translate, ids stable, exception — proper names only | 2 |
| C-00 | нормализовать 233 RU-лейбла внутри SRD-описаний | 2 |
| C-01…14 | 319 spells + 269 features: RU/EN descriptions; names — L-audit tables | 8 |
| C-15/C-18 | **P0**: 55 item descriptions + 55 homebrew EN (items/NPC/world); names translated by tables | 3 |
| UI-01…05 | **P0**: 21 компонент + 3 model-файла; 1 277 вхождений (924 string + 353 JSX) | 9 |
| L-review | AST: 0 Cyrillic literals в EN UI; 0 missing keys; spot-check 319/269; name coverage | 2 |

Итого **26 pd**, не 4; UI-01…05 — 8–10 pd, в плане 9. Текущее: 0/691 переведено, 233 смешанных, 1 277 захардкожено; «audit complete» ≠ «translated complete». G4 требует L-audit + C-00 + C-01…14 + C-15/C-18 + UI-01…05 + L-review, а не только 319/269. C-15/C-18 — P0; C-16/C-17 — 0 новых: RU-источник уже есть. Имена переводятся таблицами (`contentRu.ts`, `en-homebrew.json`), ids стабильны; whitelist только для proper names.

## 9. Tasks

**40 task IDs, 145 pd** (20 Phase 7 + 20 Phase 8). Все — P0; P1 вынесен в post-demo. 40/40 task IDs имеют gate; orphan-задач нет. L0 — на задачу, L1 — на волну/gate.

### Phase 7 slice — 76 pd

| ID | Задача | Dep | Acceptance | Gate | pd | Wave |
|---|---|---|---|---|---|---:|---|
| W0.1 | Contract v3: worlds/heroes/chat/companion/gender (`shared/world.ts`, `contracts.ts`, `director.ts`) | 0.1 | strict; 1 active world; chat world; full inherit; no `hero_id`; gender nullable | G1 | 3 | D1 |
| W0.2 | Schema v3: worlds/chat/recaps/gender/combat fix (`migrations.ts`) | W0.1 | v2→v3; backup; `world_recaps`; `heroes.gender` NULL; `combat_results` unique | G1 | 5 | D1 |
| W0.3 | Legacy v2→v3 (`migrations.ts`) | W0.2 | campaign-legacy/hero-legacy; counts; no secrets; rollback | G1 | 2 | D1 |
| W0.4 | Repositories (`repositories.ts`, `types.ts`) | W0.3 | world/hero/chat scopes; switch tx; purge | G1 | 4 | D1 |
| W1.1 | World registry/switch (`CampaignService`) | W0.4 | one active; create/switch/archive; overview | G1 | 3 | D1 |
| W1.2 | Hero/company service | W0.4 | one active hero; create; capacity; gender required | G1 | 4 | D1 |
| W1.3 | Successor service full transfer/copy | W1.2 | full inherit; chat untouched; repeat no-op | G1 | 6 | D1 |
| W2.1 | Wizard 1–5 | W0.1 | draft; validation; 1366/a11y | G2 | 3 | D2 |
| W2.2 | Wizard hardcore step | W2.1 | ack; preview=runtime; new world active | G2 | 2 | D2 |
| W3.1 | World switcher/hero select | W1.2, W2.2 | active marker; no mixing; card shows gender | G2 | 5 | D2 |
| W3.2 | Hero create/successor UI | W1.3, W3.1 | new id/sheet; gender required; full chat+recap; old read-only | G2 | 4 | D2 |
| W4.1 | AI context builder (`directorTurnContext.ts`) | W1.2, W0.1 | budgets; no cross-world; secrets excluded; stale discard | G1 | 4 | D1 |
| W4.2 | Personal knowledge scoped reads | W4.1, W0.4 | `heroId` mandatory; visibility; inheritance | G3 | 3 | D3 |
| W4.3 | ChatService + IPC/store (hosts RecapBuilder) | W0.4, W4.1 | append/restart/switch; purge; no unscoped; recap canon | G1 | 4 | D1 |
| W5.1 | `companion.add` validator/schema | W1.2, W0.1 | template-only; no stats; solo; policy combat/death | G3 | 4 | D3 |
| W5.2 | Companion confirm/apply | W5.1, W1.2 | confirm once; decline no-op; main sheet; event | G3 | 3 | D3 |
| W6.1 | Death/successor lifecycle | W1.3, W5.2 | dead→ending; full inheritance; repeat no-op | G3 | 6 | D3 |
| W6.2 | Hardcore final/delete/undo/purge | W6.1, W4.3, 1.1 | ended; phrase; backup; undo 10m; purge 24h; chat/recap purge | G3 | 4 | D3 |
| W7.1 | Routing/boot/empty/1366 (`App.tsx`, `Layout.tsx`) | W1.2, W0.1 | Worlds→Wizard→Hero→Game; no world no AI; combat lock | G1 | 4 | D1 |
| W7.2 | Hardening: isolation/successor atomicity/v2→v3 stress | W6.2, W4.3 | 0 leaks; 2 worlds/3 heroes; release suite | G5 | 3 | D3 |

### Phase 8 delta — 69 pd

| ID | Задача | Dep | Acceptance | Gate | pd | Wave |
|---|---|---|---|---|---|---:|---|
| 0.1 | Freeze amendment + G0 + V0 debt re-check | — | sign-off; plan; no code before | G0 | 1 | D0 |
| 1.1 | `RecapBuilder` canonical in `ChatService` | W4.3 | `through_seq`; ≤400; switch/death; idempotent; successor non-empty | G1 | 2 | D1 |
| 3.1 | `MemoryService` auto journal/NPC/fact | W4.2, W4.3 | auto player-visible; `heroId`; no secrets; edit wins; conflict | G3 | 7 | D3 |
| 3.2 | Quest confirm + memory UI | 3.1 | close/fail card; decline no-op; apply once | G3 | 3 | D3 |
| 4.1 | **V0 debt**: result DB + loot/XP | W0.2, W7.1 | `UNIQUE(campaign_id, combat_id)`; resultId no-op; once | G2 | 6 | D2 |
| 4.2 | Existing map/token integration | W7.1 | `forest-road`/`crown-hall`; tokens; 1366 | G2 | 1 | D2 |
| 5.1 | **V0 debt**: trade ledger persistence | W0.2, W7.1 | `offer_id UNIQUE`; duplicate/conflict; restart | G2 | 3 | D2 |
| 6.1 | Spell icons + licenses | W7.1 | 319 assignable; V0 13/13; ≥259 exact/strong; manifest | G2 | 3 | D2 |
| 7.1 | L-audit + names baseline | — | 1 277/691/233 measured; name policy; report | G4 | 2 | D1p |
| 7.2 | C-00 normalize 233 | 7.1 | no RU labels in EN body; batch test | G4 | 2 | D1p |
| 7.3 | C-01…14 content | 7.1, 7.2 | 319 spells/269 features RU/EN; 0 missing | G4 | 8 | D3 |
| 7.4 | C-15/C-18 **P0** items/homebrew | 7.1 | 55 items + 55 homebrew EN; names tables | G4 | 3 | D3 |
| 7.5 | UI-01…05 **P0** 1 277 occurrences | 7.1 | 21 components + 3 models; no hardcoded RU in EN | G4 | 9 | D3 |
| 7.6 | L-review/gate | 7.3–7.5 | AST 0 Cyrillic in EN UI; 0 missing; spot-check; names | G4 | 2 | D3 |
| 8.1 | Death trigger: simplified death saves/TPK | W6.1, 4.1 | 0 HP→saves; 3 fail→`character-death`; all dead→`tpk`; ending | G3 | 4 | D3 |
| 9.1 | In-app notification service (`SchedulerService`) | W1.1, W4.3 | game clock; toast/inbox; dedupe/expiry; combat deferral; limits | G3 | 4 | D3 |
| 9.2 | AI `notification.push` path | 9.1, W4.1 | ≤high; no critical/real; one per turn; dedupe | G3 | 2 | D3 |
| 11.1 | Release harness (`features.ts`) | W7.1 | testTools off; L2; sandbox no-save | G5 | 1 | D3 |
| 11.2 | Demo E2E | все P0 1.1–9.2, W0–W7 | full scenario; restart; RU/EN; 1366 | G5 | 4 | D3 |
| 12.1 | Acceptance + metrics | 11.1, 11.2 | G5; 0 P0; metrics; L2 | G5 | 2 | D3 |

**Waves:** D1 critical path = 41 pd (W0.1–W0.4, W1.1–W1.3, W4.1, W4.3, 1.1, W7.1); 7.1/7.2 — D1p parallel, не в critical path. D2 starts after W7.1 (week 9): W2/W3 + 4.1/4.2/5.1/6.1. D3 tasks стартуют по deps, не все с недели 11. G1 — service-level, UI — G2; G1 — week 9, G2 — 10–11, G3/G4 — 14, G5 — 16.

Deps: `11.1` не зависит от P1 polish; `11.2` зависит от всех P0; `12.1` — от 11.1 + 11.2. L2 — после 11.2.

## 10. Verification

- **L0 (задача):** `tsc` затронутых tsconfig + 1–3 targeted files, ≤~50 тестов, ≤60 c. Без build/native/Electron/full suite.
- **L1 (волна/gate):** оба typecheck + impacted suites по `phase-6-verification-policy.md`; D1 — chat/world/migration; D2 — combat/trade/assets; D3 — memory/notifications/localization/death.
- **L2 (release):** `npm test → npm run build → npm run check:secrets → npm run rebuild:electron → npm run verify:native → smoke`; v2→v3 fixture. L2 — после 11.2, не вместо E2E.
- **DoD задачи:** targeted tests + typecheck + 1-line risk note. **DoD волны:** L1. **DoD demo:** L2 + G5. Audit локализации — один отчёт, не серия документов.

## 11. Demo acceptance

Один прогон, чистый `userData`:

1. World A (normal) → hero (gender required) → 3 chat хода → restart → чат на месте.
2. World B → switch: свой пустой чат/герой; B не виден в A; возврат — чат A цел, recap A.
3. Memory: AI пишет journal/NPC/fact; закрытие квеста — confirm; decline не меняет state.
4. `companion.add` → confirm → companion в company; decline — no-op.
5. AI `encounter.start` → map/tokens → 3 раунда → victory → result card → loot/XP один раз; повтор result — no-op.
6. Trade: Мирта → buy/sell → quote/commit → ledger; restart → history; duplicate — одна транзакция.
7. Death: normal death → ending → successor видит full chat + recap, получает XP/items/gold/company/knowledge; old hero read-only.
8. Hardcore: death → ended → typed phrase → undo → purge; чат и recap удалены.
9. RU/EN: 319 spells/269 features + UI; 1366×768; no horizontal scroll.

| Метрика | Цель |
|---|---|
| Cross-world chat/memory leaks | 0 (canary, 2 worlds) |
| Chat loss после 20 restart/switch | 0 |
| Chat load p95 (200 сообщений) | ≤100 ms |
| AI context | ≤6.5k tokens; 0 secrets; budget event при trim |
| Combat result / loot / XP | ровно один раз; 100% persisted |
| Trade ledger | 1 row на `offerId`; 0 double-commit |
| Successor inheritance | 100% полей; full chat + non-empty recap; chat count не изменился |
| RU/EN coverage | 100% audit; 0 missing; 0 Cyrillic literals в EN UI |
| Demo run | ≤30 мин; 0 P0 blocker |

## 12. Risks / stop conditions

| Риск | Митигация | Stop |
|---|---|---|
| Потеря чата / cross-world leakage | mandatory `worldId`; canary; restart/switch tests; tx seq | любой leak/потеря — стоп D1 |
| AI context overflow / stale | budget 1800+800+400; recap inside memory; `budget`; discard by world/hero/revision | >6.5k или чужой мир в prompt — стоп |
| Localization false green | L-audit + AST gate + spot-check; 0 Cyrillic в EN UI | audit <100% или Cyrillic в EN UI — G4 blocked |
| Death trigger отсутствует | 8.1 simplified death trigger/TPK; full death saves — P1; testTools off | G3/G5 нельзя закрыть fixtures |
| Contract drift | amendment + G0; canonical services; review 1 historical | новый контракт — amendment, не код |
| Capacity | 169 pd budget + 24 pd reserve; scope cut list | >169 pd — перенос demo, не partial gate |

Главные риски: **chat loss/leak**, **AI budget**, **localization gate**, **death trigger**, **capacity**. Asset licenses и hardcore purge — блокирующие stop conditions.

## 13. Post-demo

Map editor, fog/LoS, AoE/cover, tactical grid; OS/real push, quest timers, digest/lease; 120+ subclasses; multiplayer/cloud, второй active hero; world import/export/templates; AI recap; full death saves/UI; companion auto/removal/romance; memory search/merge/edit/secret UI; trade theft/restock/very-rare/legendary и полный `priceAdjust`; уникальные иконки всех 319; дополнительные языки и литературная вычитка.
