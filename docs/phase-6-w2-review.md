# Phase 6 — независимое ревью W2

Дата: 2026-11-21.  
Область: W2 (E3.3, E4.1–4.2, E5.1–5.2, E6.1).  
Код не редактировался. Реальные секреты и значения канареек в отчёт не включались.

## Вердикт: **PASS WITH FIXES**

Модульный срез W2 собран аккуратно: один `AiDirectorResponse`/`AiDirective` на уровне shared-контрактов, один validator, prompt-компилятор с бюджетами, чистый combat core, детерминированный enemy AI, boss phase 2 и prop-driven `CombatWindow`. `tsc` (node/web) и все тесты зелёные; P0 в коде W2 не найдено.

Но **V0-G2 нельзя считать доказанным end-to-end**, а W3-интеграцию нельзя начинать «как есть»: рабочий AI-путь всё ещё использует legacy narration-конверт и не создаёт `AiDirectorService`; у confirm-карточки нет IPC/UI; `CombatWindow` никуда не смонтирован, а ручной старт боя и публичный `combat.start` остались. Это четыре P1-разрыва (F1–F4), которые должны быть закрыты до приёмки AI-only боя и до любых W3-работ, зависящих от живого пайплайна.

## 1. Проверки

| Проверка | Результат |
|---|---|
| `npx tsc --noEmit -p tsconfig.node.json` | PASS, 0 ошибок |
| `npx tsc --noEmit -p tsconfig.web.json` | PASS, 0 ошибок |
| `npx vitest run` | **57 test files passed (57), 899 tests passed (899)**, 0 failed, exit 0, 2.37 s |
| `node scripts/check-secrets.mjs src` | PASS |
| build / Electron / native / Playwright | не запускались по условию задания |

Проверенные W2-группы: `worldPrompt` (8), `directorContext` (10), `directorService` (27), `directorValidator` (24), `proposalStore` (9), `combatMachine` (20), `combatAi` (7), `combatContent` (9), `combatWindowModel` (5), `rendererTrust` (5).

## 2. Что закрыто корректно

- **Prompt-бюджеты и redaction (E4.1).** `worldPrompt.ts` держит world ≤1600, campaign ≤400, system ≤2600; блоки собираются детерминированно; `id`/`seed`/`createdAt`/`schemaVersion`/`sessionId` не попадают в prompt; канарейка вычищается из system/user/memory/narration.
- **Director-контекст (E4.2).** `DirectorTurnRequestSchema` strict: renderer может прислать только `playerIntent` и optional `turnId`; `scene`/`party`/`facts`/`tone`/`allow`/`policy`/`world`/`campaign` отклоняются на IPC. `DirectorContextBuilder` собирает сцену, партию, journal, combat, dice, allowlist, policy и лимиты из snapshot; user ≤3k, memory ≤1200, total ≤6.5k; есть детерминированный turnId и redaction.
- **Один validator (E3.1/E3.3).** 13 типов директив, strict unknown fields, envelope `v=1`, `turnId`/`seq`, batch classes, solo `encounter.start`/`priceAdjust`, лимиты, policy, allowlist и state predicates. `npc.upsert` отклоняет `secrets`/`visibility`/`attitude`/`source`/`revision`/`lockedFields`/`status`.
- **ProposalStore.** `proposalId=turnId`, host-computed `directiveId`, TTL 10 min/7 дней, одна pending-карточка на домен, replay без второго эффекта, `stale-state`/`conflict` receipts.
- **AI service.** Confirm/auto/disabled на уровне сервиса; offline → 0 combats; memory/notification/destructive/trade runtime в V0 дают `policy-denied` и не мутируют snapshot; provider отделён портом `DirectorProviderPort`; `usage` не входит в конверт модели.
- **Combat core (E5.1).** `setup → begin → move/attack/next-turn/end`; инициатива, AC, HP, экономика действий; pure state machine; детерминизм на seeded RNG; нет AoE/LoS; grid/placement детерминированы.
- **Enemy AI и контент (E5.2).** 3 playable архетипа (`goblin`, `hobgoblin`, `bugbear`) и boss `crown-guard` 180 HP / phase 2 на ≤50% / telegraph; phase transition идемпотентен; `EncounterDefinition`/`EnemyArchetype` strict; `goblin-ambush` содержит все три архетипа, `crown-hall` — босса.
- **CombatWindow shell (E6.1).** Prop-driven (`mode`, `combat`, `busy`, callbacks), не читает store; в самом компоненте нет создания боя/ручного `combat.start`; setup показывает авто-расстановку и Begin-gated кнопку; 1366×768 отражён в CSS (44 px клетки, внутренний скролл карты, `prefers-reduced-motion`).
- **W1 F1–F3 закрыты.** Renderer-контекст отклоняется (`rendererTrust`), `npc.upsert` strict, root snapshot strict с preprocess только retired-ключей. Повторно как P1 не поднимаются.

## 3. Пять главных findings

### F1 — P1: рабочий AI-путь не использует frozen envelope и не создаёт director pipeline

**Файлы:** `src/main/services/index.ts` (`createServices`/`AppServices`), `src/main/index.ts:30-36`, `src/main/ipc.ts:266-273`, `src/ai/provider.ts:69-81, 348-369`, `src/ai/prompts.ts:16-34`, `src/main/aiDirector/directorService.ts:88-99`.

**Проблема.** В production `createServices` возвращает только `game`/`settings`/`ai`; `AiDirectorService`, `ProposalStore`, `EncounterStartPort` и content-allowlist не собираются. `registerIpcHandlers` вызывается без `directorService`, поэтому `ai:director-turn` уходит в fallback:

```
buildDirectorTurnContext(snapshot, request) → aiService.narrate(context.narration)
```

`context.worldPrompt.systemPrefix` и `context.userPrompt` при этом **не отправляются**. Реальный провайдер по-прежнему строит legacy `NARRATION_SYSTEM_PROMPT` (`src/ai/prompts.ts`) и парсит ответ через `NarrationPayloadSchema` — только `narration`/`addressed`/`suggestions`, без `v`, `turnId`, `seq` и `directives`. То есть в запущенном приложении живёт **второй конверт модели**, а frozen `AiDirectorResponse v1` проверяется только unit-тестами.

**Следствие.** P0-01 («один envelope, один validator») и P0-06 (AI-only start) не выполнены end-to-end; renderer-trust часть P0-02 закрыта, но world/campaign projection и `userPrompt` до модели не доходят. `encounter.start` в production не может возникнуть; `combatPolicy`, allowlist и receipts не применяются; `WorldPromptCompiler` фактически не влияет на запрос к модели. Unit-тесты `directorService` проходят только потому, что порт инжектится вручную.

**Минимальный фикс.** Собрать один `AiDirectorService` в `createServices`; добавить adapter `DirectorProviderPort`, который отправляет `worldPrompt.systemPrefix` + `userPrompt` и возвращает сырой `AiDirectorResponse`; вывести legacy `NarrationPayload` из рабочего пути (или оставить только как renderer projection, но не как ответ модели). Добавить integration-тест: `ai:director-turn` → raw envelope → validator → proposal/receipt.

### F2 — P1: confirm-карточка не доходит до renderer; confirm IPC/UI отсутствует

**Файлы:** `src/main/aiDirector/directorIpcAdapter.ts:36-50`, `src/shared/ipc.ts:10-21`, `src/preload/index.ts:21-30`, `src/main/aiDirector/directorService.ts:260-371`.

**Проблема.** `toAiNarrationResponse` намеренно возвращает только `narration`/`addressed`/`suggestions`/`usage`. `receipts` и `proposal` остаются в main — это правильная часть freeze (§2.6), но UI не получает даже `proposalId`, `domain` или `encounterId`, а отдельного канала `ai:confirm`/`ai:proposal` нет ни в `IpcChannels`, ни в preload. `confirmProposal(proposalId)` существует только как метод сервиса и никем не вызывается.

**Следствие.** `combatPolicy=confirm` (V0 default) создаёт pending-карточку, но игрок не может её увидеть или подтвердить; `combat.start` после confirm не произойдёт. `combatPolicy=auto` мог бы стартовать через порт, но renderer не получает обновлённый snapshot и не знает, что бой начался. Acceptance E3.3 «ровно один `combat.start` после confirm» проверен только на mock-порту, не в приложении.

**Минимальный фикс.** Добавить host-owned proposal/confirm IPC (без renderer-политики): renderer получает безопасный `proposalId` + тип + encounter id, вызывает confirm; main проверяет revision/scene и делает ровно один internal `ServerIntent.combat.start`. Ответ confirm — только безопасный результат, без raw envelope. Тест: confirm → один dispatch → повторный confirm — no-op/`stale-state`.

### F3 — P1: ручной старт боя и публичный `combat.start` остались; `CombatWindow` не смонтирован, а begin/move/place-token, enemy-turn loop и result card отсутствуют

**Файлы:** `src/renderer/App.tsx:14, 173-184, 565-570`, `src/renderer/components/Layout.tsx:157-165`, `src/renderer/components/CombatPanel.tsx:537-539`, `src/shared/contracts.ts:671-705`, `src/core/engine.ts:180-253`, `src/main/services/gameService.ts:336-354`, `src/renderer/components/CombatWindow.tsx:47-59`.

**Проблема.** В App остаётся `CombatPanel`, topbar-кнопка «Начать бой» и `handleStartCombat`, который вызывает публичный `combat.start`. В `GameIntent` по-прежнему есть `combat.start` (deprecated-комментарий) и нет `combat.begin`, `combat.move`, `combat.place-token`; `GameService`/`engine` поддерживают только legacy `start/attack/next-turn/end`. `CombatWindow` требует `onBegin`/`onMove`/`onAttack`/`onNextTurn`/`onEnd`, но не импортируется ни в `App`, ни в другой host. Сам shell не обязан монтироваться в W2 (это интеграция E6.2/E6.4), но публичный manual start и отсутствие интентов — уже не «отложенная интеграция», а незакрытый P0-06.

**Следствие.** Инвариант P0-06 «ручного старта нет; `combat.start` — internal `ServerIntent` only» всё ещё нарушен. W1-review считал публичный `combat.start` tracked debt «до `CombatWindow`»; shell теперь есть, поэтому отсрочка больше не действует. Даже если смонтировать `CombatWindow`, кнопка Begin не сможет вызвать `combat.begin`, а клик по клетке — `combat.move`. Дополнительно нет host-цикла `executeEnemyTurn` (новый `src/core/combat/ai.ts` вызывается только тестами; App/`GameService` идут через legacy `autoResolveActiveTurn`) и нет `CombatResultCard` — `EndedConsole` показывает только счётчики и обещает награды «позже». E6.1 shell готов, но E6.2/E6.3 и V0-G1 (manual cleanup) не закрыты.

**Минимальный фикс.** Удалить topbar CTA/`CombatPanel`/публичный intent и вызов из `App`; добавить `combat.begin/move/attack/next-turn/end` в renderer-контракт и reducer; `combat.start` оставить только внутренним `ServerIntent` с `sourceDirectiveId`; смонтировать prop-driven `CombatWindow` в App; после хода игрока вызывать `executeEnemyTurn` в host-loop; добавить `CombatResultCard` для 6 outcomes. DOM/grep-тесты «в game-mode нет start CTA».

### F4 — P1: confirm не проверяет revision/смену сцены; pending-карточка может стартовать бой после изменения состояния

**Файлы:** `src/main/aiDirector/proposalStore.ts:23-24, 280-305`, `src/main/aiDirector/directorService.ts:260-371, 97-99`.

**Проблема.** `ProposalStore` истекает карточку только по TTL. `confirmProposal(proposalId)` не принимает текущий snapshot/revision и не сверяет `proposal.seq` с `GameSnapshot.revision`; `EncounterStartPort.applyEncounterStart(encounterId, sourceDirectiveId)` тоже не получает seq. Freeze §2.5 требует TTL **или смену сцены/начало боя**. Сейчас карточка, выданная в сцене A, может быть подтверждена после ручного боя, торговли или смены сцены, и порт начнёт encounter из устаревшего контекста.

**Следствие.** Idempotency по `directiveId` защищает от повторного confirm, но не от state drift. В худшем случае — второй бой или encounter, начатый после того, как сцена уже потеряла смысл. Это P1 для любой будущей confirm-интеграции.

**Минимальный фикс.** Передавать в confirm текущий snapshot/revision; отклонять `stale-state`, если `proposal.seq !== snapshot.revision` или сцена/бой изменились; порт должен проверять `combat` и быть сериализованным через `GameService`. Тест: «смена сцены/начало боя инвалидирует карточку, 0 `combat.start`».

### F5 — P2: контекст не содержит state/allowlist для encounter/trade/memory/destructive

**Файлы:** `src/main/aiDirector/directorTurnContext.ts:442-460, 780-796, 812`, `src/main/aiDirector/directorService.ts:101-115`.

**Проблема.** `buildAllowlist` жёстко возвращает пустые `encounterIds`, `authoredMerchantIds`, `merchantTemplates`, `timerIds`; `itemIds` — только инвентарь игрока и спутников, без stock торговца. `state` содержит только `{ combatActive }`; `ownedItems`, `walletCp`, `trade`, `memory`, `destructive`, `notifications`, `pendingDomains` не собираются. `AiDirectorService` умеет принимать `allow`/`policy` override, но production-композиции нет.

**Следствие.** Даже после F1 AI не сможет предложить authored `goblin-ambush` без ручного allow-override; `trade.offer` на stock торговца будет отклонён как `unknown-item`; `trade.offer` sell, destructive, memory и notification predicates будут работать «слепо». Для V0 encounter это обходится инъекцией allow в тестах, для W4 trade/memory — нет. Это W4-блокер, не W3.

**Минимальный фикс.** Собирать allowlist из main-owned контента и snapshot (encounter ids, authored merchants, templates/tiers, timers, stock item ids) и state (owned/wallet/trade/memory/destructive/notifications/pendingDomains) в одном builder; renderer не должен участвовать. Добавить integration-тест контекста с реальным `goblin-ambush` и stock.

## 4. Дополнительные P2 (не входят в топ-5, но требуют owner/date)

| # | Файл:строка | Проблема | Минимальный фикс |
|---|---|---|---|
| P2-a | `src/core/combat/ai.ts:86-105` | `boss.phase2Attack` не используется: в phase 2 босс всегда берёт `telegraph.attack`, поэтому authored `2d6+5` мёртв, а босс либо ждёт телеграф, либо бьёт только телеграфом. | Определить rotation: обычная phase-2 атака `phase2Attack`, телеграф — отдельная способность; тест на оба профиля. |
| P2-b | `src/renderer/components/CombatWindow.tsx:47-59`; `tests/renderer/combatWindowModel.test.ts` | Нет `error` prop и нет component/a11y-теста; E6.1 в V0 plan требует component test. 1366×768 проверяется только CSS-комментарием, не тестом. | Добавить `error?: string` и тест begin-gated/busy/Escape/1366 (или явно зафиксировать ручной smoke gate). |
| P2-c | `src/main/aiDirector/directorTurnContext.ts:330-338`; `src/main/aiDirector/validator.ts:490-491` | `combat.status='ended'` даёт `mode='aftermath'`, а validator разрешает `encounter.start` только в `exploration`. После первого боя (combat не обнуляется) новый encounter навсегда `policy-denied`. `mode='trade'` не выставляется никогда. | Считать `aftermath` допустимым для нового encounter или обнулять `combat` после result; добавить `trade` mode при открытой торговле. |
| P2-d | `src/main/aiDirector/directorTurnContext.ts:780-796` | `userContext`/`userPrompt` не содержат `memory` и `destructive`; E4.2 прямо перечисляет `destructive`, freeze §3.5 — memory. V0 memory пуста, но shape неполный. | Включить memory/destructive в сериализуемый user context либо явно зафиксировать, что они передаются отдельным provider-полем. |
| P2-e | `src/main/aiDirector/directorTurnContext.ts:398-401` | `combat.log` уходит в prompt последними 4 строками; legacy-лог содержит точные HP/урон (`12/20 HP`, `Урон: 8`), хотя system rules запрещают AI называть числа. | Фильтровать механические числа из combat log или передавать только narrative-события. |
| P2-f | `src/main/aiDirector/directorTurnContext.ts:60` | `MAX_OUTPUT_TOKENS=1000` объявлен, но нигде не применяется; `AiSettings.maxTokens` допускает 8192. Freeze A.4: output ≤1k. | Клампить `max_tokens` в provider adapter и добавить тест. |
| P2-g | `src/main/ai/worldPrompt.ts:109-114, 191-250` | `redactPromptText` убирает только канарейку/control chars, но не HTML/URL; `setting.description`, `toneNotes`, `goal.customText` попадают в **system prefix** без data-границы. | Явно обернуть world prose в data-блок и/или вычищать HTML/URL; добавить negative-тест. |
| P2-h | `src/main/aiDirector/directorTurnContext.ts:528-583`; `src/main/aiDirector/validator.ts` | `userPrompt.allow` тримится (включая `encounterIds`), а validator получает полный `allow`; модель видит подмножество, validator разрешает больше. При переполнении encounters могут исчезнуть из prompt. | Использовать один trimmed allowlist для prompt и validator; encounters не тримить ниже доступного набора. |
| P2-i | `src/main/aiDirector/directorService.ts:175`; `src/main/aiDirector/proposalStore.ts:86-92` | `turnCache`, `proposals`, `turns` не evict-ятся; долгая сессия растёт без границы. | Добавить LRU/лимит и очистку по TTL. |
| P2-j | `src/shared/contracts.ts:625-639`; `src/shared/phase6.ts:433` | Snapshot v2 всё ещё без `gameClock`, `trade`, `quests`, `facts`, `chronicles`; `GameSnapshotV2Schema` — alias. W1 P2/F3 не закрыт. | Закрыть до W3 trade/memory acceptance; не выдавать alias за полный v2. |
| P2-k | `src/renderer/components/combatWindowModel.ts:213-233`; `src/core/combat/machine.ts:159-169` | Tie-break инициативы: UI `localeCompare('ru')`, core — lowercased compare. При равной инициативе/ловкости порядок карточек может не совпасть с реальным turn order. | Один comparator в shared/core, использовать его в UI. |
| P2-l | `src/main/aiDirector/validator.ts:999-1022` | W1 P2-c не закрыт: `relatedEntity` для `location`/`journal`/`combat` всегда true; `npcIds`/`questIds` при `undefined` разрешают любой id. | Deny-by-default или требовать явный allowlist; negative-тесты. |
| P2-m | `src/main/aiDirector/proposalStore.ts:91` | W1 P2-b не закрыт: `pendingByDomain` не scoped по campaignId. Вторая кампания получит ложный `conflict`. | Составной ключ `(campaignId, domain)`. |
| P2-n | `src/main/aiDirector/directorTurnContext.ts:812` | `pendingDomains` всегда пуст; validator-проверка «вторая карточка» в production не работает, конфликт ловит только store. | Передавать `store.listPendingDomains()` в context или убрать дублирующую проверку. |

## 5. W3 start conditions

### Можно начинать сразу (pure core/content, не зависит от F1–F4)

- **E5.3 CombatResult** — pure `src/core/combatResult.ts`: 6 outcomes, mapping, digest, `resultId` idempotency.
- **E5.4 content** — authored encounter/map tests, boss phase integration, deterministic spawns.
- **E6.2/E6.3 presentation shells** — battle/result components можно писать prop-driven, без App mount.
- **E8.1–E8.3 trade engine** — `merchantTiers`, authored Мирта, quote/commit/ledger; не зависит от director context.

### Нельзя начинать до закрытия блокеров

- **Любая E2E/acceptance AI-only боя** — до F1 и F2.
- **`combatPolicy=confirm` acceptance** — до F2 и F4.
- **E6.2/E6.3 integration в App** — до F3 (`combat.begin/move/place-token`, App mount, enemy-turn host loop, result card, удаление manual start).
- **E8.4 `trade.open + trade.offer` route** — до F1/F5 (allowlist/stock/state) и до появления snapshot `trade`.
- **Memory/notifications W3/W4** — до появления snapshot v2 полей и контекстного state (P2-j/F5).

### Blockers (P1; B1–B4 — до W3-интеграции и V0-G2, B5 — до W4 trade)

| ID | Блокер | Условие снятия |
|---|---|---|
| B1 | F1: production не создаёт director pipeline, живёт legacy narration-конверт | Один `AiDirectorService` в `createServices`, raw-envelope adapter, integration-тест `ai:director-turn` |
| B2 | F2: нет confirm IPC/UI, `AiNarrationResponse` не даёт proposal | Host-owned proposal/confirm route, карточка, ровно один `combat.start` |
| B3 | F3: manual start + публичный `combat.start`; нет begin/move/place-token; `CombatWindow` не смонтирован | Удалить CTA/panel/public intent, добавить интенты, смонтировать окно, DOM/grep-тесты |
| B4 | F4: confirm не проверяет revision/смену сцены | Confirm принимает snapshot/revision, stale-card → `stale-state`, 0 dispatch |
| B5 | F5 (W4): пустой allowlist/state для encounter/trade/memory/destructive | Main-owned allowlist из контента + snapshot, integration-тест |

## 6. Что не считать новым P1

- W1 F1 (renderer scene/party/facts), F2 (`npc.upsert` secrets), F3 (snapshot root strict) — **закрыты**; повторно не поднимаются.
- W1 F4 (`campaign_id` в репозиториях), F5 (loadout/kit) — остаются tracked debt; W2 их не касается. Gold-часть F5 закрыта amendment 2.
- W1 P2-a…h остаются в трекере; P2-l/P2-m выше — это те же незакрытые W1-пункты, а не новые находки.
- Ручной старт/публичный `combat.start` — не новая находка, а просроченный E6.4/W1 tracked debt; в W2 он становится P1, потому что `CombatWindow` shell уже существует и условие отсрочки снято.

## 7. Итог

W2 можно принять как **PASS WITH FIXES** на уровне модулей: prompt/context, validator, combat core, enemy AI и `CombatWindow` shell имеют хорошее покрытие и не содержат P0. Но **нельзя объявлять AI-only бой готовым**: production всё ещё использует legacy narration-конверт, confirm-карточка недоступна renderer'у, ручной старт жив, а `combat.begin/move` отсутствуют. W3 должен начать с B1–B4 либо ограничиться pure-core задачами (E5.3/E5.4/E8.1–8.3) до их закрытия.
