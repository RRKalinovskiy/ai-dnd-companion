# Phase 6 — V0 Plan (canonical)

Дата: 2026-11-21. Статус: **единственный рабочий план V0**.  
Контракт: `docs/phase-6-contract-freeze.md` v1 + `docs/phase-6-freeze-amendment-1.md`. Freeze — источник истины; amendment закрывает §13.3–13.10 и объявляет старые docs историческими. При конфликте побеждает freeze.

V0 = freeze §10.4 + trade + boss + loadout. Auto-memory перенесена в V1, чтобы уложиться в 100 pd. Бюджет: 100 pd работы + 20 pd buffer, 8 недель, 3 разработчика (120 pd ёмкости). G0 — sign-off, owner orchestrator; до G0 код не начинается.

**Start blockers:** только G0. Playwright — P1-зависимость; если не одобрена, E2E заменяется mock AI + ручным smoke gate. Остальные вопросы закрыты PD §9.

## 1. V0 scope

- **Контракты + миграция.** Один `AiDirectorResponse v1`, один union, один validator; один `WorldConfig`/`CampaignState`; `GameSnapshot.schemaVersion=2`; одна миграция `PRAGMA user_version=2` со всеми таблицами freeze §9.2, backup/rollback, secrets cleanup, future fail-closed. Второй envelope/WorldConfig/миграции/test store нет.
- **World/Campaign + loadout.** Strict draft→config, `hardcore=false`, `CampaignState=active`; 5 тиров × 12 классов, exact gold 1/5/15/50/100, no magic, proficiencies, legacy без выдачи.
- **AI director.** Маршруты `encounter.start`, `trade.open`, `trade.offer`; остальные 10 типов валидируются, но дают `policy-denied`; journal/npc/quest/fact — V1. Main собирает scene/party/facts/allow/policy; renderer присылает только `playerIntent`/`turnId`. AI offline → 0 боёв, ошибка + «Настройки AI».
- **TestSessionService.** Main sandbox, Settings-only, `testTools=false` default; combat scenario + trade preview; без SQLite/events/journal/NPC/AI; один сеанс, reset идемпотентен, stale session отклоняется.
- **CombatWindow.** setup/battle/result; AI-only start; ручного старта и публичного `combat.start` нет; 3 архетипа (goblin, hobgoblin, bugbear) + boss `crown-guard` (phase 2 на ≤50% HP); auto-placement; без AoE/LoS. V0 производит 4 playable outcomes; character-death/tpk — только контрактные fixtures.
- **TradeWindow.** Мирта authored (6 товаров, rare) + `qualityTier`; generated stock только `common` 3–5; buy/sell, один haggle; quote→commit; rarity frame; `trade.open + trade.offer` — один follow-up. Без priceAdjust/theft/very-rare/legendary.
- **Memory/секреты.** Auto-memory — V1. Secrets boundary остаётся: `npc_secrets` main-only, `NpcCard` без secrets, canary.
- **Hardcore.** V1 по freeze §7/§10.4: death saves, `ending`, `campaign.end`, delete/undo/purge в V0 не входят.

## 2. Явно вне V0

Map editor, fog/LoS, AoE/cover, tactical grid, drag setup, legendary/lair/morale, generated uncommon/rare/very-rare/legendary stock, priceAdjust, destructive-команды, hostFallback, GM/spoiler/secret UI, OS/real push, notifications, multiplayer, second campaign, hardcore lifecycle, theft consequences, full ledger/restock, trade sandbox commit, auto-memory. Ручной старт не фича: он удаляется задачей `V0-cleanup-manual-start`.

## 3. Эпики и задачи

10 эпиков, 28 задач, 100 pd (±30%, с тестами, без ревью/QA). Оценка — идеальные dev-days.

### E1. Контракты и миграция — 8 pd

| ID | Задача | Файлы | Dep | Acceptance и тесты | pd |
|---|---|---|---|---|---:|
| 1.1 | Frozen-контракты: один envelope/union, WorldConfig, CampaignState, snapshot v2, CombatResult, TradeQuote/Transaction, ItemRarity, LoadoutTier; `combat.start` — internal `ServerIntent` only; удалить legacy §3.6; `testTools=false`. | `src/shared/contracts.ts`, `ai.ts`, `features.ts` | freeze + amendment | typecheck; один envelope fixture; grep legacy=0; `directorEnvelope` | 3 |
| 1.2 | Одна v2-миграция §9.2/9.3: backup/rollback, campaigns/chat/npc_secrets/memory/trade/inventory/notifications/combat_results; secrets cleanup; FTS; report; `user_version=2`; future fail-closed. | `src/storage/migrations.ts` | 1.1 | v1→v2; repeat; inject-failure; `>2` reject; один `user_version=2`; `migrations-v2` | 5 |

### E2. World/Campaign и loadout — 12 pd

| ID | Задача | Файлы | Dep | Acceptance и тесты | pd |
|---|---|---|---|---|---:|
| 2.1 | WorldConfig/CampaignState в snapshot: strict draft→config, `hardcore=false`, stage, без `revision`; renderer только draft. | `src/core/world.ts`, `campaign.ts`, `gameService.ts` | 1.1, 1.2 | unknown field reject; renderer scene/party/facts reject; `worldConfig`, `campaignState` | 3 |
| 2.2 | Loadout: 5 тиров × 12 классов; gold 1/5/15/50/100; no magic; proficiency; legacy unchanged; deterministic. | `src/content/loadouts.ts`, `src/core/startingLoadout.ts`, `inventory.ts`, `characterBuilder.ts` | 1.1 | exact gold; 60 комбинаций; no magic; повторный резолв byte-identical; `loadouts` | 6 |
| 2.3 | CharacterBuilder: 5 native radio, summary AC/gold/weight, warnings, 1366×768. | `CharacterBuilder.tsx`, `characterBuilderPreview.ts`, CSS | 2.2 | tier заменяет kit; AC preview = final; keyboard/aria; component test | 3 |

### E3. AI director — 10 pd

| ID | Задача | Файлы | Dep | Acceptance и тесты | pd |
|---|---|---|---|---|---:|
| 3.1 | Один validator: size/depth, envelope, turnId/seq, text safety, strict union, batch, allowlist, policy/state, limits, receipts; `npc.upsert` rejects secrets/visibility. | `aiDirector/validator.ts` | 1.1 | 13 типов; unknown field reject; mixed batch reject; stale-state 0; `directorDirectives`; `noSecrets` | 4 |
| 3.2 | ProposalStore: `proposalId=turnId`, `directiveId`, TTL 10 min, одна pending/domain, идемпотентные receipts. | `proposalStore.ts` | 3.1 | same turnId no-op; вторая карточка reject; TTL; unit | 3 |
| 3.3 | AiDirectorService: `encounter.start`; journal/npc/quest/fact и notifications/destructive — `policy-denied`; AI offline → 0 боёв. | `aiDirectorService.ts`, `gameService` | 3.1, 3.2, 4.2 | ровно один `combat.start` после confirm; memory routes denied; `noAiMutation` | 3 |

### E4. Prompt pipeline — 6 pd

| ID | Задача | Файлы | Dep | Acceptance и тесты | pd |
|---|---|---|---|---|---:|
| 4.1 | WorldPromptCompiler: world ≤1600, campaign ≤400, system ≤2600; difficulty только label; без секретов. | `src/main/ai/worldPrompt.ts` | 2.1 | budgets enforced; renderer fields отсутствуют; unit | 3 |
| 4.2 | DirectorContextBuilder: scene/party/facts/allow/policy/destructive из snapshot; user ≤3k, memory ≤1200 (пусто в V0), total ≤6.5k; redaction order. | `directorContextBuilder.ts` | 2.1, 3.1 | budget; redaction; SECRET_MARKER отсутствует; `noSecrets` | 3 |

### E5. Combat engine — 16 pd

| ID | Задача | Файлы | Dep | Acceptance и тесты | pd |
|---|---|---|---|---|---:|
| 5.1 | Combat core: `startCombat`→setup; begin/move/attack/next-turn/end; initiative/AC/HP; без AoE/LoS. | `src/core/combat/*`, `gameService` | 2.1 | state machine; deterministic; damage/AC; `combatCore` | 5 |
| 5.2 | 3 архетипа + boss: goblin/hobgoblin/bugbear; `crown-guard` 180 HP, phase 2 на ≤50% HP, одна telegraphed ability; stats authored; без lair/legendary. | `src/content/enemies.ts`, `src/core/combat/ai.ts` | 5.1 | каждый архетип действует; phase transition один раз; content test; `combatArchetypes` | 5 |
| 5.3 | CombatResult: 6 outcomes, mapping table contract/V1, digest, `resultId` идемпотентен; V0 производит 4 playable; character-death/tpk — fixtures only; без delete/end. | `src/core/combatResult.ts` | 5.1 | все 6 валидны; tpk≠character-death; repeat no-op; `combatOutcome` | 3 |
| 5.4 | Content: `goblin-ambush` (goblin/hobgoblin/bugbear) + `crown-hall` boss `crown-guard`; auto-placement. | `src/content/encounters.ts`, maps | 5.1, 5.2 | schema; deterministic spawns; no drag; все 3 архетипа playable; content test | 3 |

### E6. CombatWindow — 11 pd

| ID | Задача | Файлы | Dep | Acceptance и тесты | pd |
|---|---|---|---|---|---:|
| 6.1 | Shell + setup: prop-driven `mode game\|test`, auto-placement, Begin gated; manual start отсутствует. | `CombatWindow.tsx`, `CombatSetup.tsx` | 5.1 | setup→begin; 1366; component test | 3 |
| 6.2 | Battle: grid, tokens, move/attack/next-turn, HP/conditions, busy. | `CombatBattle.tsx`, `CombatToken.tsx` | 6.1, 5.1 | 3 раунда; no overlap; keyboard; component test | 4 |
| 6.3 | Result card для 6 outcomes: victory — «Победа», loot/XP/objective, return; defeat — «Поражение», хотя бы один PC жив, retreat/continue; retreat — «Отступление», без loot; enemies-fled — «Враги бегут», objective partial/complete; character-death — «Гибель героя», ending card, cause, V1; tpk — «Отряд погиб», ending card, cause, V1. Последние два — fixture-only; campaign меняется только в contract fixtures; AI aftermath hook; return game/test. | `CombatResultCard.tsx` | 5.3, 6.1 | каждый outcome; только 4 производятся; idempotent; component + `combatOutcome` | 2 |
| 6.4 | **`V0-cleanup-manual-start`**: удалить topbar «Начать бой» (`Layout.tsx`), кнопку `CombatPanel` «Начать засаду гоблинов», вызов `combat.start` из `App.tsx`, публичный intent из contracts/preload/i18n; `combat.start` — internal `ServerIntent` only с `sourceDirectiveId`. | `Layout.tsx`, `CombatPanel.tsx`, `App.tsx`, preload, i18n | 1.1 | DOM game-mode без manual start; grep preload + production renderer; AI-only start работает; e2e `manual-start` | 2 |

### E7. TestSessionService — 5 pd

| ID | Задача | Файлы | Dep | Acceptance и тесты | pd |
|---|---|---|---|---|---:|
| 7.1 | Main sandbox: structuredClone, test session id, пустые memory, no storage/AI/ledger, один сеанс, reset идемпотентен, stale-session; combat + trade preview. | `testSessionService.ts` | 5.1, 8.2 | deep-equal до/после; 0 AI calls; 0 writes; `sandboxNoSave` | 3 |
| 7.2 | Settings-only test section + flag: compile-time `testTools` default false; dev/QA true, release false; без флага нет секции/IPC; sandbox badge. | `Settings.tsx`, `features.ts`, preload | 7.1, 6.1, 1.1 | flag off → no section/IPC; release grep; `test-tools` E2E | 2 |

### E8. Trade engine — 15 pd

| ID | Задача | Файлы | Dep | Acceptance и тесты | pd |
|---|---|---|---|---|---:|
| 8.1 | `merchantTiers` single matrix + generated stock только `common` 3–5 distinct; seed stable; pool bounds; uncommon/rare/very-rare/legendary — V1. | `src/content/merchantTiers.ts`, `src/core/trade/stock.ts` | 1.1 | same seed → same `merchantInstanceId`/stock; common only; pool error; `merchantTiers` | 4 |
| 8.2 | Мирта authored 6 товаров rare + `qualityTier=rare`; pricing/haggle: formula, caps, 110% = 1.10, одна попытка/визит; prices из `src/content/tradeGoods.ts`. | `src/content/merchants.ts`, `pricing.ts` | 8.1 | 6 price/source pairs; haggle once; AI не задаёт attitude; `tradeQuote` | 5 |
| 8.3 | Quote/commit/ledger: ephemeral quote, immutable transaction, `offerId` unique, stale/duplicate/out-of-stock, `expectedTotalCp`; consume schema 1.2, no new version. | `tradeService.ts` | 8.2, 1.2 | double commit → one tx; stale re-quote; wallet/gold; `tradeQuote` | 4 |
| 8.4 | `trade.open + trade.offer` route: authored Мирта — open+offer в одном ответе; validator применяет open, затем один follow-up offer; invalid/denied offer — receipt, batch не отклоняется; generated — offer только следующим ходом; greeting 280; без itemIds/rarity/theme. | `aiDirectorService.ts`, `tradeService.ts` | 3.1, 3.3, 8.3 | open+offer → окно открыто; denied offer receipt; missing tier reject; AI prices reject; `merchantInstanceId` visible; E2E | 2 |

### E9. Trade UI — 6 pd

| ID | Задача | Файлы | Dep | Acceptance и тесты | pd |
|---|---|---|---|---|---:|
| 9.1 | TradeWindow 760×560 + RarityFrame: stock, qualityTier, buy/sell, cart, quote, commit, stale/duplicate, busy, mode badge; RarityFrame — один ItemIcon wrapper, 5 frames, aria/title, без копий иконок; без priceAdjust. | `TradeWindow.tsx`, `TradeCart.tsx`, `RarityFrame.tsx`, CSS | 8.3, 1.1 | quote→commit; 760×560; keyboard; 5 frames; no new assets; `rarity-frame`; `trade` E2E | 6 |

### E10. Hardening — 11 pd

| ID | Задача | Файлы | Dep | Acceptance и тесты | pd |
|---|---|---|---|---|---:|
| 10.1 | IPC auth matrix: renderer не шлёт scene/party/facts/allow/policy; нет public `combat.start`/`campaign.end`/`world.delete`; `test:*` отсутствует при flag off; contextIsolation; `npc_secrets` main-only; NpcCard без secrets; `npc.upsert` rejects secrets/visibility. | `src/main/ipc/*`, `src/preload/*` | 3.3, 7.2, 8.4, 1.1 | malicious payload reject; bundle grep scope preload + production renderer; no SQL из renderer; `noSecrets` | 4 |
| 10.2 | Mock AI provider + smoke: deterministic stub для encounter.start, trade.open+offer, offline/error; без network; Electron smoke optional. | `tests/mocks/aiProvider.ts`, smoke script | 3.3, 8.4 | fixtures; offline → 0 боёв; 0 real API calls; smoke script | 2 |
| 10.3 | E2E + release CI: ai-combat, trade, test-tools, rarity, manual-start, migration; Playwright — P1, если зависимость не одобрена; иначе ручной smoke S1/S2/S5; no-save deep-equal; snapshot p95; 1366/1280; a11y. | `tests/e2e/*`, CI | 10.1, 10.2, 9.1, 7.2, 6.3 | CI green; 0 writes; p95 ≤512 KB; flag off; smoke signed | 5 |

## 4. Порядок поставки

| Волна | Недели | Содержимое | pd | Gate |
|---|---|---:|---:|---|
| W1 | 2 | E1; 2.1–2.2; 3.1–3.2; 6.4 | 26 | V0-G1 |
| W2 | 2 | 2.3; 3.3; 4.1–4.2; 5.1–5.2; 6.1 | 25 | V0-G2 |
| W3 | 2 | 5.3–5.4; 6.2–6.3; 8.1–8.3 | 25 | V0-G3 |
| W4 | 2 | 7.1–7.2; 8.4; 9.1; 10.1–10.3 | 24 | V0-G4–G5 |

Итого 100 pd + 20 pd buffer. W1 = 26, не 29/30; 4.1 перенесена в W2, 10.1 — в W4. Параллелить: E2.2 ∥ E3, E8 ∥ E6, E9 ∥ E7. Не начинать 3.3 без 4.2; 8.3 без 8.2; 9.1 без 8.3; 10.3 без 10.1/10.2/9.1.

## 5. Gates

| Gate | Когда | Exit | Owner | Провал |
|---|---|---|---|---|
| V0-G0 | до W1 | freeze + amendment + V0 plan; §13.3–13.10 closed | orchestrator | нет sign-off |
| V0-G1 | конец W1 | contracts, одна миграция, manual cleanup; `combat.start` internal | ARCH/UI | public intent/CTA |
| V0-G2 | конец W2 | world/loadout, director, prompt, combat core, shell | WORLD/AI/COMBAT | missing test |
| V0-G3 | конец W3 | 6 outcomes, crown-guard phase 2, Mirta prices, common stock, quote/commit | COMBAT/TRADE | outcome mismatch |
| V0-G4 | W4 | trade UI, open+offer follow-up, sandbox, secrets | TRADE/QA/SHELL | batch reject/no-save |
| V0-G5 | release | E2E/CI или ручной smoke; flag off; p95 | QA/ARCH | Playwright без smoke |

**Verification levels.** Каждая задача закрывается на **L0**: typecheck затронутых tsconfig + 1–3 targeted test files (≤~50 тестов, команда ≤60 c), без build/native/full suite. **V0-G1…V0-G4** — это **L1**: оба typecheck + impacted suites по матрице; smoke/SSR/secret scan только если затронуты. **V0-G5/release** — **L2**: полный `npm test`, build, `check:secrets`, `verify:native`, smoke. Полная политика и матрица: `docs/phase-6-verification-policy.md`.

G0 — sign-off, не дата. До G0 код не начинается. V0-G1…V0-G5 — пять delivery gates.

## 6. Definition of Done V0

**Сценарии.** S1: новый мир `hardcore=false` → loadout tier (exact gold) → AI `encounter.start` → confirm → setup auto-place → begin → 3 раунда → result victory → return; в DOM нет manual start; `combat.start` internal. S2: AI `trade.open` Мирта → окно → buy+sell → quote/commit; stale/duplicate rejected; generated common с тем же seed даёт тот же stock; `open+offer` в одном ответе → окно открыто, offer applied или receipt. S3: `testTools=true` Settings → combat sandbox, save deep-equal; `testTools=false` → нет секции/IPC. S4: 1366×768 и 1280×720 без горизонтального скролла; TradeWindow 760×560; keyboard. S5: AI offline → 0 боёв, ошибка + «Настройки AI»; topbar/CombatPanel CTA отсутствуют.

**Метрики.** 0 записей sandbox в snapshot/events/journal/NPC/ledger; p95 snapshot ≤512 КБ, hard limit 1 МБ; AI request ≤6.5k tokens, output ≤1k; 60 loadout-комбинаций; 0 SECRET_MARKER; 6 outcomes валидны, 4 производятся.

**Обязательные тесты.** `directorEnvelope`, `directorDirectives`, `worldConfig`, `campaignState`, `combatOutcome`, `tradeQuote`, `merchantTiers`, `loadouts`, `migrations-v2`, `sandboxNoSave`, `noSecrets`, `manualStart`; E2E `ai-combat`, `trade`, `test-tools`, `rarity-frame`, `manual-start`.

**Проверка.** DoD задачи — L0: targeted tests + typecheck + 1-line risk note. DoD волны — **L1 impacted suites** по матрице; полный suite на каждую волну не нужен. Полный suite/build/native — только **L2 release**. Детали: `docs/phase-6-verification-policy.md`.

**Security canary.** `SECRET_MARKER` отсутствует в snapshot, IPC, prompt, логах и renderer fixture; `NpcCard.secrets` нет; `npc.upsert` с `secrets`/`visibility` отклоняется; AI не имеет пути к `campaign.end`/`campaign.delete`/`world.delete`.

**1366×768.** CombatWindow и TradeWindow не дают горизонтального скролла, все цели ≥44 px, focus-visible, контраст ≥4.5:1; 200% zoom не обрезает текст; `prefers-reduced-motion` отключает анимации.

## 7. Historical docs

`phase-6-combat-plan.md`, `phase-6-combat-backlog.md`, `phase-6-trade-backlog.md`, `phase-6-ai-director.md`, `phase-6-notifications-backlog.md`, `phase-6-world-setup-backlog.md`, `phase-6-campaign-memory-backlog.md`, `phase-6-test-harness.md`, `phase-6-starting-loadouts.md`, `ui-reference.md`, `phase-6-sync-report.md`.

Все перечисленные — исторические: **не контракт; см. freeze/amendment/V0**. Построчная синхронизация не выполняется.

## 8. Stop conditions и deferred

Любая задача вне §1 не добавляется в план. Она идёт в deferred; список закрыт на 10 пунктах и меняется только новым planning pass.

1. Hardcore: death saves, `ending`, `campaign.end`, delete/undo/purge (V1, freeze §7/§10.4).
2. Auto-memory: journal/NPC/fact, quest confirm (V1; V0 routes policy-denied).
3. Notifications: game clock, scheduler, combat deferral, quest timers (V1).
4. `priceAdjust` (P1, freeze §6.5).
5. Destructive `inventory.break/confiscate/currency.take`: delivery/UI (P1).
6. Generated `uncommon`/`rare` (pool <12), `very-rare`/`legendary`, legendary/lair/morale (V1/full P0).
7. `hostFallback`, fallback encounter cards (P1 default off).
8. Map editor, fog/LoS, AoE/cover, tactical grid, drag setup (full P0).
9. GM/spoiler/secret UI, OS/real push, multiplayer, second campaign, export/Markdown, en localization.
10. Trade theft consequences, full ledger/restock, trade sandbox commit (V1).

## 9. Product decisions

| ID | Решение | Значение | Зачем V0 |
|---|---|---|---|
| PD-V0-1 | Scope V0 | trade + boss + loadout; auto-memory V1; контракты не меняются. | 100 pd сходятся без новых эпиков. |
| PD-V0-2 | Gold тиров | pauper 1, commoner 5, adventurer 15, veteran 50, lord 100 gp; pauper=1 gp — решение product owner, exact-gold test; no magic. | Убирает конфликт 0/1 gp. |
| PD-V0-3 | Цены | `src/content/tradeGoods.ts` — единственный источник; test-harness не дублирует; Мирта 6 товаров. | Один price source. |
| PD-V0-4 | Boss и content ids | `crown-guard` stats authorить в контенте, `crown-hall`; не новый `ogre`; bugbear — в `goblin-ambush`; owner ids/stat blocks — content owner. | Переиспользует существующий контент. |
| PD-V0-5 | Generated stock | только `common` 3–5; `uncommon`/`rare` — V1, пока пул <12; `T-stock-pool` не добавляется. | Пул `tradeGoods.ts` не даёт больше. |
