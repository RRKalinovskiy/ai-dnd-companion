# Phase 6 — независимое ревью W1

Дата: 2026-11-21.  
Область: W1 (E1 contracts/migration, 2.1–2.2 world/loadout, 3.1–3.2 director validator/proposal store).  
Код не редактировался. Секреты и canary-значения в отчёт не включались.

## Вердикт: **PASS WITH FIXES**

W1-фундамент пригоден для продолжения: один envelope/union, один `WorldConfig`/`CampaignState`, одна v2-миграция и один tier-резолвер собраны без дублей; `tsc` и все тесты зелёные.  
P0 не найдено. Но **V0-G1 нельзя помечать закрытым** до исправления трёх P1-нарушений контрактной границы (F1–F3). Два P2-расхождения (F4–F5) требуют owner/date, иначе W2/W3 начнут строить поверх неверных предположений.

## 1. Проверки

| Проверка | Результат |
|---|---|
| `npx tsc --noEmit -p tsconfig.node.json` | PASS, 0 ошибок |
| `npx tsc --noEmit -p tsconfig.web.json` | PASS, 0 ошибок |
| `npx vitest run` | **49 test files passed, 807 tests passed**, 0 failed, 2.41 s |
| `node scripts/check-secrets.mjs src` | PASS |
| build / Electron / native | не запускались по условию задания |

Проверенные тестовые группы: `directorEnvelope`, `directorValidator`, `proposalStore`, `migrations-v2`, `startingLoadout`, `loadouts`, `worldCampaign` (core + contracts), `seedMockParity`, `npc-secrets`, `gameServiceV2`.

## 2. Что закрыто корректно

- **Один AI envelope и один union.** `AiDirectorResponseSchema` и `AiDirective` живут только в `src/shared/director.ts`; `director.ts` зависит от `phase6.ts`, обратной зависимости нет. Legacy `encounterOffer`, `memory[]`, `memoryProposals[]`, `NpcCard.secrets`, `snapshotVersion` в shared-схемах отсутствуют.
- **Один `WorldConfig`/`CampaignState`.** Оба определены в `src/shared/world.ts`; `phase6.ts` и `contracts.ts` их только реэкспортируют/встраивают. `CampaignState.revision` нет, `GameSnapshot.revision` один.
- **Одна v2-миграция.** `src/storage/migrations.ts` содержит ровно один `version: 2`; `MIGRATION_VERSIONS` = `[1, 2]`; второй `user_version=2` не найден.
- **Snapshot backward compatibility.** Old snapshot без `schemaVersion`/`revision`/`world`/`campaign` парсится с legacy-дефолтами (`campaign-legacy`, `hardcore=false`, `active`/`act-1`). `revision` инкрементируется в `GameService` на каждом успешном dispatch. Seed/mock/default используют один legacy world; canary в snapshot/IPC/renderer/mock отсутствует.
- **Миграция.** Backup через `VACUUM INTO`, `integrity_check`, rollback транзакции на inject-failure, идемпотентный повтор, fail-closed на future version, перенос `npcs.secrets_json` → `npc_secrets`, очистка `secrets` из snapshots/events, `campaign_id='campaign-legacy'` backfill и документированный default. Таблицы/индексы создаются; `foreign_key_check` и orphan-check есть.
- **AI validator/store.** Strict unknown-field rejection, `v===1`, `turnId`/`seq`, stale-state, batch classes, solo `encounter.start`/`priceAdjust`, лимиты, policy, allowlist для основных id, AI-схема `npc.upsert` rejects `secrets`/`visibility`/`source`/`revision`/`lockedFields`/`status`, destructive/notification/memory routes закрыты V0-политиками. Proposal store: `proposalId=turnId`, host-computed `directiveId`, TTL 10 min/7 days, one pending per domain, idempotent replay, stale/conflict receipts.
- **Loadout.** Exact gold 1/5/15/50/100 gp, 5×12=60 комбинаций, отсутствие magic, проверка proficiencies, deterministic resolver, один preview-AC путь (`previewStartingLoadout` → тот же `resolveStartingLoadout`, что и `buildCharacter`). Тесты 60 комбинаций и AC preview проходят.
- **Security.** `FEATURE_FLAGS.testTools=false`, `test:*` IPC/секции нет; `npc_secrets` — только таблица main, без IPC/repository API; `NpcCard` без `secrets`; canary-тест и source secret-scan зелёные.
- **Cross-integration.** `GameService` использует `GameSnapshotV2Schema` (алиас реального `GameSnapshotSchema`) и сохраняет v2-снимки. Публичный `combat.start` пока остаётся сознательно (см. §6).

## 3. Пять главных findings

### F1 — P1: renderer всё ещё присылает director-контекст (`scene`/`party`/`facts`)

**Файлы:** `src/shared/contracts.ts:479-486`, `src/preload/index.ts:28-29`, `src/main/ipc.ts:233-240`, `src/renderer/store/gameStore.ts:189-215`.

**Проблема.** Публичный `ai.narrate` принимает от renderer `scene`, `party`, `facts` и `tone`; main валидирует эту форму и передаёт её в `AiService`/provider. Freeze §3.4 (P0-02) разрешает renderer только `{ playerIntent, turnId? }`, а scene/party/facts/allow/policy обязан собирать main из авторитетного snapshot. Скомпрометированный renderer может подменить факты, составить ложную партию или внедрить prompt-контент. Критерий «no renderer scene/party/facts API» не выполнен.

**Исправление.** Ввести main-owned director route (`ai.turn`/`ServerIntent`), принимающий только `playerIntent` и optional `turnId`; контекст строить в `DirectorContextBuilder` из snapshot. Legacy `ai.narrate` либо оставить только для внутреннего/дев-режима с host-built request, либо удалить из preload до W3. Добавить тест: renderer payload с `scene`/`party`/`facts`/`allow`/`policy` отклоняется на IPC.

### F2 — P1: `npc.upsert` не отклоняет `secrets`/`visibility`/`attitude`, а молча их strip-ает

**Файлы:** `src/shared/contracts.ts:401-418`, `src/shared/contracts.ts:568`, `tests/security/npc-secrets.test.ts:37-78`.

**Проблема.** `NpcCardSchema` и `NpcCardInputSchema` — non-strict Zod objects. `GameIntentSchema.npc.upsert` поэтому принимает `secrets` и `visibility`, а Zod их вырезает; тест `strips secrets from npc.upsert` фиксирует именно это поведение. Freeze P0-03 требует обратного: `npc.upsert` с `secrets`/`visibility=secret` должен **отклоняться**; `attitude` в write-контракт `npc.upsert` не входит. Утечки нет, но контрактная граница (и acceptance P0-03) не выполнена, а тест закрепляет неверную семантику.

**Исправление.** Разделить read и write схемы: `NpcCardSchema` оставить tolerant для старых snapshot (strip legacy `secrets`), а `NpcCardInputSchema` сделать strict и без `attitude`/`secrets`/`visibility`/`source`/`revision`/`lockedFields`/`status`. Применить strict-схему в `GameIntentSchema`, IPC и репозитории. Заменить тест «strip» на тест «reject» для `secrets`, `visibility`, `attitude`; отдельно сохранить тест на tolerant-чтение старого snapshot.

### F3 — P1: root snapshot не strict; «unknown fields reject» выполняется только для вложенных world/campaign

**Файлы:** `src/shared/contracts.ts:520-533`, `src/shared/phase6.ts:423-434`, `tests/contracts/worldCampaign.test.ts:194-205`.

**Проблема.** `GameSnapshotSchema` — обычный `z.object`, поэтому любое неизвестное root-поле молча strip-ается. Тест прямо фиксирует это: `snapshotVersion` и «unknown root keys are stripped». Для world/campaign/envelope strictness есть, для snapshot — нет. Это расходится с критерием «unknown fields reject» и с freeze §3.3. Дополнительно `GameSnapshotV2Schema` — просто алиас `GameSnapshotSchema`, а в snapshot пока нет `gameClock`, `quests`, `facts`, `chronicles`, `trade` и лимитов journal 500/npcs 200; это допустимо как поэтапный shell, но должно быть явно закрыто до W3.

**Исправление.** Preprocess только известных retired-ключей (`snapshotVersion`, при необходимости `campaignRevision`), затем `.strict()` на root. Добавить тест, что неизвестное root-поле (например, `hardcoreMode`) отклоняется, а `snapshotVersion` всё ещё принимается старым snapshot. Недостающие collections оформить как tracked W2/W3-задачи с owner/date и отдельным contract-тестом полной v2-формы; не выдавать alias за полный snapshot.

### F4 — P2: миграция добавила `campaign_id`, но storage/GameService всегда пишут в `campaign-legacy`

**Файлы:** `src/storage/repositories.ts:181-185, 239-242, 341-355, 505-512`; `src/storage/types.ts:20-45`; `src/main/services/gameService.ts:118-131`; `src/storage/migrations.ts:503-506`.

**Проблема.** Во всех insert-запросах `events`, `snapshots`, `journal`, `npcs` отсутствует `campaign_id`; repository API не принимает `campaignId`; `GameService` не передаёт `snapshot.world.id`. Работает default `'campaign-legacy'`. Пока V0 — один мир, это маскируется, но W2 создаёт `WorldConfig` с новым UUID, и все его события/снимки/журнал/NPC окажутся привязаны к legacy-кампании. То же относится к `snapshots.latest`/`events.list`: фильтра по кампании нет. Это не скрытый баг миграции (default задокументирован), а незавершённая интеграция v2.

**Исправление.** Добавить `campaignId` в `EventRepository`/`SnapshotRepository`/`JournalRepository`/`NpcRepository` (или отдельный scope-объект), передавать `snapshot.world.id` из `GameService`, оставить `campaign-legacy` только для старых записей. Тест: новая кампания с UUID пишет `campaign_id = world.id`, а legacy snapshot продолжает читаться.

### F5 — P2: content loadout расходится с freeze §11.1, а тесты закрепляют расхождение

**Файлы:** `src/content/loadouts.ts:96-143, 230-265, 309-391`; `src/core/characterBuilder.ts:161-170, 199-200`; `tests/core/startingLoadout.test.ts:255-271`.

**Проблема.**
- `veteran` использует тот же `FULL_CLASS_KITS`, что и `adventurer`, плюс `healers-kit`/`oil-flask`; «одно martial-улучшение» из freeze §11.1 отсутствует.
- `commoner` использует броню/щит/несколько предметов, а freeze описывает «1 простое оружие + 2 mundane gear/tool».
- `pauper` содержит clothes/pouch/waterskin/rations сверх «ровно 1 кинжал».
- При отсутствии `loadoutTier` `buildCharacter` идёт legacy-путём (классовый кит, 0 gp), тогда как freeze §11.1 говорит о default `adventurer` для старых клиентов. Тест `keeps the legacy path unchanged` фиксирует 0 gp.

Исторический `starting-loadouts` документ объясняет решение «no pay-to-win» (veteran = полный кит + расходники) и pauper-исключения. Но freeze — источник истины, а amendment/V0 plan не меняет эти инварианты. Сейчас контракт и тесты противоречат друг другу.

**Исправление.** Либо привести контент к freeze (veteran upgrade, commoner 1+2, pauper строго 1 кинжал, default adventurer), либо внести явное product decision/поправку freeze и V0 plan с точными исключениями, а затем обновить acceptance-тесты. Не оставлять тест единственным носителем решения.

## 4. Дополнительные P2 (не входят в топ-5, но должны иметь owner/date)

| # | Файл:строка | Проблема | Минимальный фикс |
|---|---|---|---|
| P2-a | `src/storage/repositories.ts:342-355, 395-403`; `src/storage/migrations.ts:987-995` | `journal.importance` маппится только внутри миграции. Новые записи после миграции пишут `important`, но не `importance`, поэтому «важная» запись получает `importance=0`. | Писать `importance = important ? 4 : 0` в `add`/`upsert` или централизованно маппить на чтении; тест после миграции. |
| P2-b | `src/main/aiDirector/proposalStore.ts:91`; `src/storage/migrations.ts:756-800` | `ProposalStore.pendingByDomain` и memory unique-keys (`memory_records`, `quests`, `campaign_facts`, `session_chronicles`) не scoped по `campaignId`. Вторая кампания получит ложные `conflict`/UNIQUE. | Добавить `campaignId` в store/keys; сделать unique-keys составными `(campaign_id, stable_key)`. |
| P2-c | `src/main/aiDirector/validator.ts:754-761, 999-1022` | Allowlist обходится, когда `allow.npcIds`/`questIds` не заданы: `recipientNpcId` и `relatedEntity` для npc/quest/location/journal/combat принимаются без проверки. | Deny-by-default для этих kind либо требовать явный allowlist; добавить negative-тесты. |
| P2-d | `src/shared/contracts.ts:529-530` | Лимиты freeze §3.3 (journal 500, npcs 200) не выражены в схеме; snapshot может расти без ограничения. | `.max(500)`/`.max(200)` + тест на отказ/обрезку по policy. |
| P2-e | `src/storage/migrations.ts:20`; `src/shared/world.ts:18` | `LEGACY_CAMPAIGN_ID` продублирован в двух модулях. | Импортировать одну константу из `shared/world` в миграции. |
| P2-f | `src/storage/migrations.ts:728-895` | `memory_records` сосуществует с `journal`/`quests`/`campaign_facts`/`npcs` как второй memory-source. Пока никто не пишет, но W3 может получить split-brain. | Явно назначить один write-path и либо удалить generic-таблицу, либо сделать её единственным источником. |
| P2-g | `src/shared/contracts.ts:525`; `src/shared/world.ts:316-317` | Default `campaign.lastSessionId` всегда `session-phase-0`, а не sessionId старого snapshot. Для не-seed session старый snapshot получит несогласованный `lastSessionId`. | После parse в `GameService` синхронизировать `campaign.lastSessionId` с `snapshot.sessionId` для legacy-пути. |
| P2-h | `src/content/equipment.ts:49-62`; `src/content/loadouts.ts:96-228` | Формально есть два источника классовых китов: legacy `DEFAULT_EQUIPMENT_BY_CLASS` и tier-таблицы `SIMPLE/FULL_CLASS_KITS`. Сейчас это осознанный legacy/custom-путь, но он может разойтись с tier-контентом. | Зафиксировать правило: новый UI использует только `loadoutTier`; legacy-таблица доступна только import/manual-пути, с тестом на отсутствие tier-вызовов из неё. |

## 5. Tracked debt (не P0 и не блокирует W1)

- **Публичный `combat.start`.** `src/shared/contracts.ts:539-545`, `src/renderer/App.tsx:174`, `src/core/engine.ts:180`, `src/renderer/mock/mockApi.ts:2012`. Это осознанный временный мост до `CombatWindow`/`V0-cleanup-manual-start` (E6.4). Не считать P0; при W2 не добавлять новые renderer-вызовы `combat.start` и не строить на нём AI-flow.
- **`AiDirectorService`/`ServerIntent` route ещё не существует.** `ServerIntentSchema` есть, но `GameService` принимает только публичный `GameIntent`; `combat.start` с `sourceDirectiveId` пока не подключён. Это W2 E3.3, не дефект W1.
- **Snapshot v2 — shell.** `trade`, `quests`, `facts`, `chronicles`, `gameClock` ещё не в `GameSnapshotSchema` (комментарий `phase6.ts:423-434`). W2 может начать combat/world, но E4.2 `DirectorContextBuilder` и W3 trade/memory нельзя считать готовыми, пока этих полей нет.
- **`testTools`.** Флаг `false` и `test:*` IPC нет; dev/QA override и `TestSessionService` — W4.
- **`npc_secrets` API.** Таблица main-only есть, публичного API нет — это правильно для W1; не добавлять чтение в renderer/snapshot.

## 6. Можно ли начинать W2

### Можно

- **E2.3 CharacterBuilder** — UI уже собран, preview AC использует тот же resolver; W2 может добавить component/a11y-тесты и закрыть 1366×768.
- **E4.1 WorldPromptCompiler** — pure-компилятор можно начинать.
- **E4.2 DirectorContextBuilder** — можно начинать после решения по F1: контекст должен собираться в main; в V0 memory/facts пустые, поэтому отсутствие `facts` в snapshot не блокирует минимальный вариант, но контракт на поле нужно зафиксировать.
- **E5.1 combat core** — pure `src/core/combat/*` не зависит от незакрытых P1.
- **E6.1 CombatWindow shell** — prop-driven shell можно начинать; manual start не добавлять.
- **E3.3 AiDirectorService** — только после E4.2 и исправления F1/F2 (V0 plan прямо запрещает начинать 3.3 без 4.2).

### Нельзя

- **Не закрывать V0-G1** до исправления F1–F3; F4/F5 должны получить owner/date. Иначе gate фиксирует неверную trust boundary и permissive snapshot.
- **Не подключать `AiDirectorService` к renderer**, пока `scene`/`party`/`facts`/`allow`/`policy` не собираются в main. Это прямой prompt-injection путь.
- **Не начинать E3.3 без E4.2** — это прямое ограничение V0 plan §4, а не только техническая зависимость.
- **Не начинать W3 trade/memory** на предположении, что snapshot v2 уже содержит `trade`/`quests`/`facts`/`chronicles`/`gameClock`: этих полей нет, а `campaign_id` в repository API не проброшен.
- **Не включать release/testTools/TestSession** и не запускать Electron/native проверки в рамках W1.
- **Не добавлять второй envelope/`WorldConfig`/v2-миграцию/`testTradeStore`** — все текущие точки входа уже канонические.
- **Не удалять `combat.start` до `CombatWindow`**: это tracked E6.4, а не W1-дефект.

## 7. Условия повторного ревью

1. F1–F3 исправлены, тесты обновлены (renderer trust reject, `npc.upsert` reject, snapshot root strict).
2. F4/F5 имеют owner/date и явное решение (код или amendment freeze/V0 plan).
3. P2-a…h заведены в трекер с owner/date; P2-a (journal importance) исправлен до memory-работы.
4. `tsc` node/web и `vitest run` остаются зелёными; secret scan — PASS.
5. После этого можно ставить **PASS** и открывать W2 AI/world work.
