# Phase 6 — независимое ревью W3

Дата: 2026-11-21.  
Область: W3 (E5.3 CombatResult, E5.4 combat content, E6.2/E6.3 combat presentation, E8.1–8.3 trade engine), плюс проверка cross-integration.  
Код не редактировался. Реальные секреты и значения канареек в отчёт не включались.

## Вердикт: **PASS WITH FIXES**

W3-ядро собрано аккуратно: боевой state machine проходит setup → begin → move/attack/next-turn/end, non-player loop детерминирован, `GameService` поднимает revision ровно один раз за dispatch, `CombatWindow` смонтирован в App ровно один раз, закрытие окна не вызывает `combat.end`. Trade engine считает официальные цены, Мирту/6, common stock 3–5, quote/commit, один haggle и коридоры 0.80–1.20 / 1.10. `CombatResult` покрывает все 6 outcomes и не удаляет/не завершает кампанию.

P0 в новом коде W3 не найдено. Но два P1 в identity/semantics результата боя и незакрытый P0-06 (ручной старт и публичный `combat.start`) не позволяют начинать W4-интеграцию результатов и AI-only acceptance «как есть». Trade-сервис остаётся in-memory островом, а `trade`-среза в snapshot нет; это ожидаемый W4-блокер, но его нельзя потерять при планировании.

## 1. Проверки

| Проверка | Результат |
|---|---|
| `npx tsc --noEmit -p tsconfig.node.json` | PASS, 0 ошибок |
| `npx tsc --noEmit -p tsconfig.web.json` | PASS, 0 ошибок |
| `npx vitest run` | **67 test files passed (67), 980 tests passed (980)**, 0 failed, exit 0, 2.69 s |
| `node scripts/check-secrets.mjs src` | PASS |
| build / Electron / native / Playwright | не запускались по условию задания |

Проверенные W3-группы: `combatResult` (25), `combatMachine` (20), `combatAi` (7), `combatContent` (9), `combatEngine` (9), `gameServiceCombat` (1), `combatHost` (4), `tradePricing` (9), `tradeQuote` core (7), `tradeStock` (8), `tradeService` (9), `merchantTiers` (5), `tradeGoods` (5), `contracts/tradeQuote` (5), `contracts/combatResult` (5).

## 2. Что закрыто корректно

- **Combat flow.** `startCombat` создаёт `setup` без броска инициативы; `beginCombat` бросает инициативу и открывает раунд; `moveCombatant` проверяет карту, footprint, занятость и бюджет движения; `attackCombatant` проверяет active-turn, reach, AC/HP и action economy; `nextTurn`/`endCombat` отделяют закрытие боя от удаления данных. `engine.ts` корректно синхронизирует HP/conditions обратно в листы персонажей.
- **Enemy/companion loop.** `runNonPlayerTurns` в `src/core/engine.ts:275-318` детерминированно проигрывает врагов и спутников через те же публичные core-функции, останавливается на player-turn или ended и не крутится бесконечно. `combat.begin` и `combat.next-turn` используют один loop.
- **Revision.** `GameService` валидирует intent и snapshot, применяет reducer и инкрементирует `revision` ровно один раз на успешный dispatch (`src/main/services/gameService.ts:108-114`). Тест `gameServiceCombat` фиксирует 1/2/3 для start/begin/move. Повторных revision на один intent не найдено.
- **Одно окно и закрытие.** В App один `CombatHost` (`src/renderer/App.tsx:730-741`), который рендерит один `CombatWindow`; `CombatHost` возвращает `null` без combat/при `open=false`. `handleCloseCombat` только скрывает окно и не dispatch-ит `combat.end` (`App.tsx:195-198`). Source-тест `combatHost.test.ts:90-124` это подтверждает.
- **CombatResult contract.** Шесть outcomes, раздельные `tpk`/`character-death`, явный mapping в `CampaignEnding.cause`, отсутствие `campaignEnd`/`delete`/`ending` в `CombatResult`, strict-схема. `buildCombatResult` детерминирован: не читает часы, не вызывает randomUUID, digest считается по каноническому телу, повторный вызов возвращает тот же `resultId`.
- **Trade math.** Официальные base prices и source pairs закреплены в `tradeGoods.ts`; Мирта authored rare с 6 товарами; common generated — 3–5 distinct из пула 5; `merchantInstanceId = mi_<16 hex>` стабилен по `(sessionId, sceneId, merchantTemplateId, qualityTier)`; quote эфемерна, transaction immutable; один haggle за визит; caps 20/50/10; `110% = 1.10`; floor 0.40×marked и sell ≤0.35×marked исключают отрицательные цены и buy→sell arbitrage.
- **In-memory boundary.** `TradeService` прямо документирует, что V0 — in-memory authoritative state и ledger, без storage/UI/AI, а интеграция — задача shell (`src/main/services/tradeService.ts:29-36`). Это корректная граница для W3, но она означает, что trade acceptance пока только unit-level.

### 2.1 Cross-integration: что ожидаемо не подключено

| Область | Состояние в коде | Классификация |
|---|---|---|
| Result UI | `CombatResult` нигде не вызывается из `src`; `EndedConsole` не строит результат | Ожидаемо W4; B6 |
| AI runtime | `createServices` не создаёт `AiDirectorService`; `ipc` уходит в legacy narration | Ожидаемо W4 (W2 B1–B4); B7 |
| Test harness | `TestSessionService`/`test:*` отсутствуют; `testTools=false` | Ожидаемо W4 E7; B8 |
| Trade UI | Нет `TradeWindow`/`TradeCart`/`RarityFrame`, нет `trade.*` IPC | Ожидаемо W4 E9.1; B4 |
| `campaign_id` | Repository API не принимает `campaignId`, новые записи идут в `campaign-legacy` | W1 F4 debt; B5 |
| Snapshot `trade` | `GameSnapshot` не содержит `trade`; `GameSnapshotV2Schema` — alias | W4 blocker; B4 |

## 3. Пять главных findings

### F1 — P1: `combatId` не уникален между боями; `combat_results.combat_id UNIQUE` сделает второй бой несохраняемым

**Файлы:** `src/core/combat/machine.ts:123-137`, `src/core/combat.ts:174-181`, `src/storage/migrations.ts:1175-1184`, `src/core/combatResult.ts:220-236`.

**Проблема.** Оба `startCombat` строят id как `combat-${encounterId}`. Это не идентификатор экземпляра боя, а константа контента. При этом таблица `combat_results` объявляет `combat_id TEXT NOT NULL UNIQUE`, а `resultId` выводится из digest тела, где `combatId` — один из входов. Два последовательных боя `goblin-ambush` получат одинаковый `combatId`; при совпадении остальных полей (rounds, party before/after, enemies, loot, xp, objective, keyEvents) совпадёт и `resultId`.

**Следствие.** W4 result persistence либо упадёт на UNIQUE `combat_id`, либо dedupe по `resultId` примет новый бой за повтор старого. Это не абстрактный риск: table уже создана миграцией, а контракт `resultId` требует идемпотентности. Для W4 это блокер записи истории боёв.

**Минимальный фикс.** Генерировать per-instance `combatId` (например, `combat-<encounterId>-<uuid>` или отдельный `combatInstanceId`), либо изменить уникальность `combat_results` на `(campaign_id, combat_id)` и не выводить `resultId` из encounter-id. Добавить тест: два подряд `goblin-ambush` → разные `combatId`/`resultId`, обе записи сохранены.

### F2 — P1: `CombatResult` считает 0 HP смертью, хотя движок ставит PC `unconscious`; V0 может произвести `character-death`/`tpk`

**Файлы:** `src/core/combat.ts:246-251`, `src/core/combat.ts:322-334`, `src/core/combatResult.ts:264-277`, `src/core/combatResult.ts:298-325`, `src/core/combatResult.ts:213-218`.

**Проблема.** При 0 HP движок ставит врагу `dead`, а PC — `unconscious` (`combat.ts:246-251`). `CombatResult` смотрит только на `hp.current > 0` и не различает `dead`/`unconscious`. Поэтому:
- один PC на 0 HP при живых спутниках → `character-death`;
- все PC на 0 HP → `tpk`, даже если это «без сознания», а не смерть;
- `victory` с любым PC на 0 HP отклоняется как `outcome-mismatch`.

V0 plan говорит, что V0 производит только 4 playable outcome, а `character-death`/`tpk` — contract fixtures. Фактически бой 1 PC + 2 companions может оставить PC на 0 HP, продолжить бой спутниками, а затем `combat.end`/авто-end даст terminal state. `v0Only` существует, но ни один production-путь его не передаёт; `EndedConsole` вообще не строит `CombatResult`.

**Следствие.** После подключения result card в W4 нормальный «упавший» PC может получить ending-карточку и `CampaignEnding.cause='character-death'` без death saves. Это одновременно нарушает V0 scope и freeze §7.5 (normal death — V1 lifecycle). Сейчас баг скрыт только тем, что результат не отображается.

**Минимальный фикс.** Определить явную семантику: `character-death`/`tpk` только при условии `dead` (или отдельного terminal-флага), а `unconscious` на 0 HP — `defeat`/`retreat`/V0 «выведен из боя». Для V0-путей передавать `v0Only: true` и тестировать runtime-сценарий «PC на 0 HP + живые спутники»; для V1 — death saves. Добавить тест, что `unconscious` не превращается в `character-death`.

### F3 — P1 (carried P0-06): ручной старт и публичный `combat.start` всё ещё живы

**Файлы:** `src/renderer/App.tsx:175-193`, `src/renderer/components/Layout.tsx:155-166`, `src/shared/contracts.ts:675-682`, `src/shared/director.ts:472-484`.

**Проблема.** В App остаётся `handleStartCombat`, который dispatch-ит публичный `combat.start`; topbar `Layout` показывает «Начать бой»; `GameIntent` принимает `combat.start`; `CombatPanel` как компонент больше не импортируется, но manual path не удалён. `ServerIntent.combat.start` с `sourceDirectiveId` существует, но production-путь его не использует. Это не регрессия W3, а незакрытый E6.4/W1-долг, который W2 уже поднял до P1.

**Следствие.** P0-06 / V0-G1 не выполнены: AI-only start не доказан, а ручной CTA остаётся продуктовой кнопкой. W4 AI-only acceptance и E2E `manual-start` нельзя начинать до cleanup. При этом положительная часть проверки выполнена: App монтирует одно окно, закрытие не завершает бой, `combat.end` вызывается только явной кнопкой.

**Минимальный фикс.** Удалить topbar CTA, `handleStartCombat`, `handleOpenCombat`-fallback и публичный `combat.start` из `GameIntent`/preload/i18n; оставить только внутренний `ServerIntent.combat.start` с `sourceDirectiveId`; добавить DOM/grep-тест «в game-mode нет start CTA».

### F4 — P2: duplicate `offerId` не сверяет payload; другой cart возвращается как `duplicate`

**Файлы:** `src/main/services/tradeService.ts:255-275`, `src/core/trade/quote.ts:358-373`.

**Проблема.** `commit` сначала проверяет только `offerId` в `transactionsByOfferId` и сразу возвращает исходную транзакцию. `direction` и `expectedTotalCp` валидируются формально, но `lines` не сравниваются с исходной транзакцией/quote. Тот же `offerId` с другим набором товаров или другой суммой получит `status: 'duplicate'` и старую транзакцию вместо `conflict`/`stale-quote`. `applyTradeQuote` при этом проверяет merchant/direction/priceVersion и line totals, но duplicate-path до него не доходит.

**Следствие.** Денежной двойной записи нет — это плюс. Но idempotency-контракт неполный: клиент, переиспользовавший `offerId`, не узнает, что его корзина не совпала с уже принятой. Для W4 UI это может выглядеть как «commit прошёл», хотя применён другой набор строк.

**Минимальный фикс.** Хранить payload рядом с транзакцией (`direction` + нормализованные `lines` + `totalCp`); при совпадении — `duplicate`, при другом payload — `conflict` без мутации. Тест: same offerId + different lines → `conflict`, одна транзакция.

### F5 — P2 (W4 blocker): trade engine — in-memory остров; в snapshot нет `trade`, в `GameService`/IPC/UI нет торговли

**Файлы:** `src/main/services/tradeService.ts:29-36`, `src/shared/contracts.ts:625-638`, `src/shared/phase6.ts:423-432`, `src/main/services/index.ts:78-91`.

**Проблема.** `TradeService` документированно in-memory; `GameSnapshot` не содержит `trade: TradeSlice`; `phase6.ts` прямо пишет, что `trade`, quests, facts, chronicles и `gameClock` ещё не входят в snapshot; `createServices` возвращает только `game/settings/ai`; IPC-каналов `trade.*` и `TradeWindow` нет. `trade_ledger` в миграции создан, но repository/write-path отсутствует.

**Следствие.** E8.4 (`trade.open + trade.offer` route), E9.1 (TradeWindow), W4 trade acceptance и E2E не могут начаться. Все текущие trade-тесты доказывают математику и сервисную границу, но не жизненный путь приложения. Это ожидаемый W4-блокер, а не ошибка W3-математики; но его нужно явно держать в gate, иначе V0-G4 будет «зелёным» на unit-тестах без пользовательского сценария.

**Минимальный фикс.** Добавить `TradeSlice`/`MerchantState` в snapshot (или отдельный host-owned read model с явным контрактом), пробросить `campaign_id`, собрать `TradeService` в `createServices`, добавить repository/`trade_ledger`, IPC `trade.quote/commit/haggle` и prop-driven `TradeWindow`; тест полного quote→commit на snapshot.

## 4. Дополнительные P2 (owner/date обязателен)

| # | Файл:строка | Проблема | Минимальный фикс |
|---|---|---|---|
| P2-a | `src/core/combatResult.ts:1` | `src/core` импортирует `node:crypto`; это нарушает правило «core не импортирует Node» (`contracts.ts:14-19`) и не даст использовать builder в renderer/mock. Сейчас web-tsc не ловит, потому что core не входит в web-include, а renderer его не импортирует. | Перенести digest в main-adapter или использовать Web Crypto/чистую реализацию; отдельный core-тест без Node. |
| P2-b | `src/renderer/components/CombatWindow.tsx:585-624` | `EndedConsole` показывает только счётчики и обещает награды «позже»; `CombatResultCard` отсутствует. W3 plan E6.3 не закрыт, хотя result builder готов. | Добавить prop-driven `CombatResultCard` для 6 outcomes; 4 playable без campaign effect, 2 fixture-only с ending card. |
| P2-c | `src/storage/repositories.ts:183,241,343,347,506`; `src/main/services/gameService.ts` | `campaign_id` не передаётся в events/snapshots/journal/npcs; все новые записи уходят в `campaign-legacy`. W1 F4 остаётся. | Добавить `campaignId` в repository API и передавать `snapshot.world.id`; тест на новый UUID. |
| P2-d | `src/shared/contracts.ts:625-638`; `src/shared/phase6.ts:423-432` | Snapshot v2 всё ещё без `trade`, `quests`, `facts`, `chronicles`, `gameClock`; `GameSnapshotV2Schema` — alias. | Закрыть до W4 trade/memory/notification acceptance; не выдавать alias за полный v2. |
| P2-e | `src/core/combat/ai.ts:88-107`; `src/core/combat/types.ts:42`; `src/content/enemies.ts:134-139` | `boss.phase2Attack` (2d6+5) не используется: phase 2 либо объявляет телеграф, либо бьёт только телеграфом. W2 P2-a не закрыт. | Определить rotation: обычная phase-2 атака + отдельный telegraph; тест на оба профиля. |
| P2-f | `tests/renderer/combatHost.test.ts` | Только static markup; нет component/a11y-теста begin-gated, busy, Escape, 1366×768. W2 P2-b не закрыт. | Добавить DOM/component test или явный ручной smoke gate. |
| P2-g | `src/main/services/tradeService.ts:132-170` | `TradeHaggleRequest` содержит optional `rng`; если W4 пробросит этот тип в IPC без отделения, renderer сможет влиять на бросок. | Разделить публичный request и internal options; запретить `rng` из IPC, тест malicious payload. |
| P2-h | `src/shared/phase6.ts:144` | `CombatPartyMemberState.hp` — `int()` без `min(0)`; результат может закодировать отрицательный HP. | Добавить `.min(0)` и contract-тест. |
| P2-i | `tests/**` | Обязательные имена `combatOutcome` и `manualStart` отсутствуют; эквивалентное покрытие есть в `combatResult.test.ts`/`combatIntents.test.ts`. | Привести имена/gate к DoD или явно зафиксировать alias. |

## 5. W4 start conditions

### Можно начинать сразу

- **`CombatResultCard` shell** — prop-driven компонент против чистого `buildCombatResult`, без App-монтажа и без записи в БД. Но только после F1/F2: иначе вторая карточка будет спорить с identity и 0 HP semantics.
- **`TradeWindow` shell / `RarityFrame`** — против интерфейса `TradeService` и pure pricing; не зависит от AI runtime. Для реального snapshot нужен F5.
- **Unit-тесты trade pricing/stock/quote** — уже зелёные; новые сценарии можно писать без W4-интеграции.
- **Подготовка `campaign_id` plumbing** — можно делать параллельно, но до trade/result repository.

### Нельзя начинать до закрытия блокеров

- **Result persistence/acceptance** — до F1 (уникальный `combatId`) и F2 (0 HP vs dead, `v0Only`).
- **AI-only combat acceptance** — до W2 B1–B4 (production director, confirm IPC, confirm revision check, manual cleanup).
- **Trade E8.4/E9.1 и E2E** — до F5 (`trade` slice, `TradeService` в composition, ledger/repository, IPC/UI) и `campaign_id` (P2-c).
- **TestSessionService / sandbox** — до W4 E7; сейчас `testTools=false` и `test:*` IPC отсутствуют, это правильно.
- **Release/E2E gates** — до 10.1/10.2/9.1 и удаления manual start.

## 6. Blockers: bugs vs W4 blockers

| ID | Тип | Условие снятия |
|---|---|---|
| B1 | W3 bug → W4 blocker | F1: уникальный `combatId`/`resultId` на экземпляр боя; тест двух подряд боёв |
| B2 | W3 bug → W4 blocker | F2: явная семантика `dead`/`unconscious`; `v0Only` на всех V0-путях; runtime-тест |
| B3 | Carried P0-06 | F3: удалить topbar CTA, `handleStartCombat` и публичный `combat.start`; `ServerIntent` only |
| B4 | W4 blocker | F5: `trade` slice, `TradeService` в `createServices`, ledger, IPC, `TradeWindow` |
| B5 | W4 blocker | P2-c: `campaign_id` в repository API и `GameService` |
| B6 | W4 blocker | P2-b: `CombatResultCard` и подключение 6 outcomes к `combat.end`/auto-end |
| B7 | W4 blocker | W2 B1–B4 (AI runtime/confirm/manual cleanup) остаются открытыми; здесь не переоткрываются |
| B8 | W4 blocker | E7 TestSessionService + `testTools` gate |

**Про V0-G3.** Математическая часть E5.3/E8.1–8.3 проходит: 6 outcomes валидны, mapping верный, Mirta prices/common stock/quote/commit покрыты. Но E6.3 (result card) в коде отсутствует. Если orchestrator действительно перенёс 6.3 в W4, это надо зафиксировать в плане/gate; иначе **V0-G3 нельзя помечать закрытым** по его же acceptance.

## 7. Что не считать новым P1

- W1 F1–F3 (renderer trust, `npc.upsert` strict, snapshot root strict) — закрыты; повторно не поднимаются.
- W2 F1/F2/F4/F5 (legacy narration path, confirm IPC, confirm revision, allowlist/state) — остаются открытыми и ожидаются в W4; в этом ревью не переоткрываются как новые findings.
- W2 F3 manual start — не новая W3-находка, а просроченный W1/E6.4-долг; в отчёте он идёт как carried P0-06.
- Отсутствие trade UI, AI runtime, test harness, полного snapshot v2 и `campaign_id` — ожидаемые W4-разрывы, а не дефекты W3-математики.
- W2 P2-a/P2-b/P2-j остаются в трекере; P2-a/P2-b повторены выше только потому, что W3 их не закрыл.

## 8. Итог

W3 можно принять как **PASS WITH FIXES** на уровне pure combat/content/trade-engine: 67 файлов и 980 тестов зелёные, typecheck node/web чистый, секрет-скан PASS, P0 в новом коде нет.

Но **нельзя объявлять result/trade/AI-only готовыми к W4** без B1–B3. Главный технический долг — не математика боя или цен, а identity результата (B1) и семантика 0 HP (B2); главный продуктовый долг — всё ещё живой manual start (B3). После их закрытия W4 может начинать result card, trade shell и persistence; AI-only acceptance остаётся за W2 B1–B4.
