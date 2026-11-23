# Phase 6 — Contract Freeze v1

Дата: 2026-11-21.  
Статус: **FROZEN на уровне контрактных решений**. Это единственный источник истины для реализации Phase 6.  
Область: AI-директор, бой, торговля, уведомления, мир/кампания, память, test harness, миграции и оценки.

## 0. Как читать и как менять

1. При конфликте этого файла с любым Phase 6 документом побеждает **этот файл**. Документы обязаны быть приведены к нему, а не наоборот.
2. P0-решения ниже не имеют вариантов «или/или». Если вариант остался, он помечен `PRODUCT DECISION` и имеет безопасный default.
3. Новые поля, enum и директивы не добавляются «на будущее». Сначала меняется этот файл, затем `src/shared/contracts.ts` / `src/shared/ai.ts`, затем реализация.
4. Имена сервисов, интентов, id и ошибок — канонические из Appendix A. Алиасы существуют только на границе миграции.
5. Этот файл **не является** разрешением писать код. Условия снятия BLOCK — в конце §13.

Термины:

- **AI** — LLM-директор. Он предлагает, но не пишет в state и не удаляет данные.
- **main** — Electron main process: единственный владелец snapshot, storage, секретов и lifecycle.
- **renderer** — UI. Присылает только player intent и выбор игрока.
- **engine** — чистые правила `src/core`: бой, цены, смерть, стадии.
- **service** — транзакционная граница main: `GameService`, `CampaignService`, `TradeService`, `MemoryService`, `SchedulerService`, `TestSessionService`.

---

## 1. P0 resolution table (P0-01 … P0-12)

Все 12 P0 закрыты на уровне решения. Колонка «Acceptance» — обязательный тест, а не пожелание.

| ID | Решение | Почему | Канон | Документы к правке | Owner | Acceptance |
|---|---|---|---|---|---|---|
| **P0-01** | Один `AiDirectorResponse v1`: только `directives[]`, один discriminated union, один validator. Никаких `encounterOffer`, `memory[]`, `memoryProposals[]`, отдельных trade/notification-конвертов. | Пять несовместимых конвертов нельзя реализовать одним кодом; разные лимиты и batch-правила создают двойную запись. | §2 этого файла + `src/shared/ai.ts` | `ai-director` §2.1–2.2, §3.1; `combat-backlog` C8-01/C8-02; `trade-backlog` T5-01; `notifications-backlog` N6-01; `campaign-memory` CM-18; `combat-plan` инвариант | AI | Один fixture проходит ровно одну схему; `encounterOffer`/`memory[]` отклоняются как `invalid-schema`; mixed batch отклоняется; contract-test `tests/ai/directorEnvelope.test.ts`. |
| **P0-02** | `WorldConfig` и `CampaignState` — только из `world-setup` §1.1/§1.7. AI-директор потребляет уже скомпилированную проекцию `world`/`campaign`; своих enum не имеет. Renderer присылает только `playerIntent` + `turnId`; scene/party/facts/allow/policy собирает main. | Два разных конфига и два trust boundary — прямой путь к подмене мира и prompt injection. | §3 этого файла + `world-setup` §1.1/§1.7 | `ai-director` §4.1–4.3a, §12.3; `world-setup` W3; `combat-backlog` C8-02 | WORLD + AI | Один `WorldConfig` fixture проходит world-валидатор и AI-компилятор; renderer с `scene`/`party`/`facts` получает отказ; AI-контекст не содержит второго набора enum. |
| **P0-03** | Секреты — main-only: таблица `npc_secrets`, API `NpcSecret`, никаких `NpcCard.secrets` в snapshot/IPC/UI. `npc.upsert` не содержит `secrets`, `visibility` и `attitude`. AI видит только `player` и уже раскрытые `revealedSecrets`. `dm/gm` — host-only. | Если победит AI-версия, текущая утечка секрета сохранится. Публичная проекция не должна быть полем записи. | `campaign-memory` §2.4/§2.6/§3.8 + §4 этого файла | `ai-director` §3A.3/§3A.8/§4.5; `campaign-memory` §11.3; `world-setup` §5.3 | MEM + SHELL | Маркер `SECRET_MARKER` отсутствует в snapshot, IPC, prompt, логах и renderer-фикстуре; `npc.upsert` с `secrets`/`visibility=secret` отклоняется; `NpcCard` в shared-контракте не имеет `secrets` (в коде уже так — зафиксировать тестом). |
| **P0-04** | AI только **предлагает** memory-директивы; пишет `MemoryService`/`GameService`. `memoryPolicy` default `auto` **только для player-visible** journal/NPC/fact; смена статуса квеста на `completed/failed/abandoned` всегда confirm; секреты — только main-proposal, не AI. `confirm` и `disabled` доступны. | Пользователь хочет автозаписи; при этом секреты и закрытие квестов нельзя отдавать модели. «AI пишет сам» неверно: пишет сервис после валидации. | §4 этого файла | `ai-director` §3A.9; `campaign-memory` §4.3, CM-25; `world-setup` §5.3 | MEM | auto создаёт player-visible journal/NPC/fact и не создаёт secret/gm; `quest.completed` даёт pending card; player edit блокирует AI-перезапись; повторный approve — no-op. |
| **P0-05** | Одна песочница — `TestSessionService` в main. И бой, и торговля идут через неё; renderer не держит отдельный `testTradeStore`. Нет записи в SQLite/events/journal/NPC/AI; клон snapshot живёт в памяти. `testTools` default `false`, только Settings, compile-time для dev/QA. | Три архитектуры тестового входа и «реальный тестовый бой» оставляют урон в save. Песочница — инвариант по конструкции. | §5 этого файла + `test-harness` D1/D2 | `test-harness` §4.1, §5.1/§5.3, §7–8; `combat-backlog` C-test-hook; `trade-backlog` T-test-hook; `ai-director` §13.2 | QA | `testTools=true`: Settings открывает sandbox; snapshot/events/journal/NPC/ledger до и после deep-equal; `testTools=false`: секции и IPC нет; реальный save не меняется. |
| **P0-06** | AI — единственный продуктовый инициатор боя. Ручной кнопки нет; fallback encounter-карточек в V1 нет. Если AI недоступен/невалиден — бой не начинается, показывается ошибка и «Настройки AI». `hostFallback` — P1, default off, только при `combatPolicy != disabled`. | Смешивать «AI-only» и «host menu» нельзя: это разные kill criteria и разный audit. Безопасный default — не начинать бой. | §5.1 этого файла | `ai-director` §1.6, §3.2, §5.5, §7.5, §13.1; `combat-backlog` §1.3, §6.1/§6.2; `combat-plan` риски | COMBAT + AI | В renderer/bundle нет `combat.start` и manual start; AI offline → 0 боёв; `confirm` → карточка → ровно один `combat.start`; `disabled` → 0 карточек. |
| **P0-07** | Генератор торговца — P0. `trade.open` принимает `merchantTemplateId` + `qualityTier`; `theme` — метаданные шаблона, не поле AI. Движок создаёт `merchantInstanceId` и stock. `merchantRarity` не существует. `featuredGoodIds` — контент authored-торговца, не AI-поле. | Пользователь требует tier + engine stock; без этого AI выбирает предметы. Два контракта несовместимы. | §6 этого файла | `trade-backlog` §1, T5-01, T-rarity-01/T-rarity-02 (P1→P0); `ai-director` §3.3/§3.4/§3.4a/§4.3d | TRADE | `trade.open` без template/tier отклоняется; тот же seed → тот же `merchantInstanceId` и stock; AI с itemIds/merchantRarity/theme отклоняется; `merchantInstanceId` виден в `trade` state. |
| **P0-08** | Один lifecycle: `active → ending → ended → deleted(soft) → purged`. Один `CampaignService.delete` (main/UI only), backup + undo 10 минут + purge 24 часа. `combat.end` и `CombatResult` ничего не удаляют. `world.delete`/`worldService` — retired. | Два разных удаления и hard wipe в бою — риск потери данных. Soft delete и один владелец дают восстановление. | §7 этого файла | `combat-backlog` C9-03/C9-05/C9-06; `world-setup` W4/W5, §4.2/§4.3; `ai-director` §4.3c | WORLD + SHELL | Матрица переходов зелёная; delete только из `ending/ended`; combat result → 0 удалений; backup/undo/purge; AI не имеет пути к delete. |
| **P0-09** | Один `CombatResult.outcome`: `victory / defeat / retreat / enemies-fled / character-death / tpk`. Явный маппинг в `CampaignEnding.cause`: `character-death → character-death`, `tpk → tpk`; остальные кампанию не завершают. | Промпт, result card и валидатор должны говорить одним enum. | §7.2 этого файла + `CombatResult` | `combat-backlog` C0-04, C9-03, G7; `ai-director` §4.3c/§10.9; result screen | COMBAT | Все 6 outcomes проходят result card и AI aftermath; `tpk` не превращается в `character-death`; `victory/defeat/retreat/enemies-fled` не меняют `CampaignState.status`. |
| **P0-10** | Один migration plan: `PRAGMA user_version=2` и **одна** v2-миграция со всеми Phase 6 таблицами. Один owner — SHELL. `snapshotVersion` удаляется; `GameSnapshot.schemaVersion=2`. `WorldConfig.schemaVersion=1`; `GameClock.version=1`; `priceVersion` — не schema. | Пять независимых «v2» невозможно упорядочить и откатить. Версии разных объектов должны называться по-разному. | §9 этого файла | AC всех C0/T2/N3/CM-04/W1; `world-setup` §5.2; `trade-backlog` T2-04; `notifications` N3-01; `campaign-memory` CM-04 | SHELL | Один `tests/storage/migrations-v2.test.ts`: v1 fixture → v2, повторный запуск, backup/rollback, future version fail-closed; grep не находит второй `user_version=2`. |
| **P0-11** | Уведомления — канон `notifications-backlog`. AI: только `clock=game` (host), `importance ≤ high`, без `critical`, без absolute due. `critical` — только engine/quest. Единые `title/body`, `relatedEntity.kind`, лимиты. | AI critical/real — обход политики доставки. Одна модель priority нужна UI и scheduler. | §8 этого файла | `ai-director` §3.1/§3.5/§6.2/§10.3; `notifications-backlog` N6-01…N6-03, §4.1/§4.3 | NOTIF + AI | AI `critical`/`clock=real`/absolute due → `invalid-schema`; storage enum принимает critical только от engine/quest; combat deferral; dedupe/expiry. |
| **P0-12** | Trade AI-контракт: `trade.open`/`trade.offer` — domain directives через `TradeService`; `trade.priceAdjust` — один модель: только `priceMultiplier`, host TTL, 1 per exchange/visit, caps 0.85–1.15 / 0.8–1.2, accepted immutable. P1. `TradeQuote` (котировка) ≠ `TradeTransaction` (committed, immutable). | Иначе AI задаёт цену/attitude, а accepted offer пересчитывается. Одна модель и один тип транзакции закрывают stale/duplicate. | §6 этого файла | `trade-backlog` §1, T-ai-pricing-01, T2-03, T5-01; `ai-director` §3.4b/§3.9/§5.1/§5.6 | TRADE | `priceMultiplier` вне 0.85–1.15 → reject; cumulative clamp; второй adjustment → `price-adjust-limit`; accepted transaction не меняется; stale quote → `stale-quote`; AI не присылает `unitPriceCp/totalCp/attitude`. |

**Итог: 12/12 P0 закрыты на уровне контракта.** BLOCK снимается не этим фактом, а выполнением checklist §13 (правки документов и подтверждение owner'ов).

---

## 2. Единый AI envelope

### 2.1 `AiDirectorResponse v1`

Модель возвращает ровно один JSON-объект. Других конвертов нет.

```ts
type AiDirectorResponse = {
  v: 1
  turnId: string                 // ^turn-[A-Za-z0-9-]{1,40}$
  seq: number                    // int >= 0, копия context.turn.seq
  narration: string              // 80..1800 символов, plain text
  addressed: string[]            // 0..8 имён из context.party
  suggestions: string[]          // 0..3, каждая 3..90
  directives: AiDirective[]      // 0..3, один batch class
  confidence?: number            // 0..1, только телеметрия
}
```

Правила:

- `usage` не является полем ответа модели. Его добавляет провайдер/main.
- `turnId` и `seq` выдаёт main; модель обязана их скопировать. Несовпадение — `stale-state`.
- `directiveId` модель **не присылает**. Host вычисляет `<turnId>:<index>`.
- `proposalId = turnId`. Повторный ответ с тем же `turnId` возвращает закэшированные receipts и не применяет директивы второй раз.
- `confidence` не влияет на auto/confirm и не показывается игроку.
- Сырой ответ ≤24 КБ, глубина JSON ≤8. Больше — `invalid-json`/`unsafe-content`.

### 2.2 `AiDirective` — один union

```ts
type AiDirective =
  // domain batch
  | { type: 'encounter.start'; encounterId: string; reason: string; scale?: 'small'|'standard'|'large' }
  | { type: 'trade.open'; merchantId?: string; merchantTemplateId?: string; qualityTier?: QualityTier; greeting: string }
  | { type: 'trade.offer'; merchantId: string; direction: 'buy'|'sell'; lines: Array<{ itemId: string; qty: number }> }
  | { type: 'trade.priceAdjust'; merchantId: string; priceMultiplier: number; reason: string; idempotencyKey: string; expiresInMinutes: number } // P1
  | { type: 'notification.push'; title: string; body: string; delayMinutes: number; relatedEntity?: RelatedEntity; importance: 'low'|'normal'|'high'; dedupeKey: string }
  | { type: 'quest.timer'; timerId: string }

  // destructive batch — ровно три, других нет
  | { type: 'inventory.break'; itemId: string; severity: 'broken'|'destroyed'; reason: string; idempotencyKey: string }
  | { type: 'inventory.confiscate'; itemId: string; quantity: number; reason: string; recipientNpcId?: string; idempotencyKey: string }
  | { type: 'currency.take'; amountCp: number; reason: string; idempotencyKey: string }

  // memory batch
  | { type: 'journal.upsert'; stableKey: string; targetId?: string; expectedRevision?: number; op: 'create'|'update'|'append'; title: string; body: string; tags: string[]; importance: 0|1|2|3|4|5; confidence?: number }
  | { type: 'npc.upsert'; stableKey: string; targetId?: string; expectedRevision?: number; op: 'create'|'update'; name: string; role: string; faction: string; location: string; goals: string[]; fears: string[]; lastSeen: string; notesAppend?: string; importance: 0|1|2|3|4|5; confidence?: number }
  | { type: 'quest.upsert'; stableKey: string; targetId?: string; expectedRevision?: number; op: 'create'|'update'; title: string; objective: string; status: QuestStatus; steps: Array<{ text: string; done: boolean }>; timerId?: string; importance: 0|1|2|3|4|5; evidenceRefs?: string[]; confidence?: number }
  | { type: 'campaign.fact.upsert'; stableKey: string; targetId?: string; expectedRevision?: number; op: 'create'|'update'; kind: FactKind; subjectKey: string; predicate: string; value: string; objectKey?: string; threadStatus?: 'open'|'resolved'|'dormant'; title?: string; body?: string; importance: 0|1|2|3|4|5; confidence?: number }
```

Зафиксированные enum:

```ts
type QualityTier = 'common' | 'uncommon' | 'rare' | 'very-rare' | 'legendary'
type ItemRarity = 'common' | 'uncommon' | 'rare' | 'very-rare' | 'legendary'
type QuestStatus = 'active' | 'completed' | 'failed' | 'paused' | 'abandoned'
type FactKind = 'location' | 'faction' | 'relationship' | 'event' | 'lore' | 'thread'
type RelatedEntity = { kind: 'quest'|'npc'|'location'|'item'|'journal'|'combat'|'encounter'|'merchant'|'timer'; id: string }
```

Чего в union **нет** и не будет: `encounterOffer`, `memory[]`, `memoryProposals[]`, `window.open`, `hp.*`, `stat.*`, `position.*`, `inventory.set/delete`, `currency.set`, `xp.grant`, `condition.add`, `resurrect`, `campaign.end`, `world.delete`, `character.death`, `time.advance`, `notification.push.critical`, `notification.push.clock`, `quest.timer.action`, `priceAdjust.socialTone`, `priceAdjust.attitude`, `merchantRarity`, `theme` (как AI-поле), `featuredGoodIds`, `rarity`.

### 2.3 Batch rules

Один ответ — ровно один класс batch:

| Batch | Типы | Лимит | Атомарность |
|---|---|---:|---|
| domain | `encounter.start`, `trade.open`, `trade.offer`, `trade.priceAdjust`, `notification.push`, `quest.timer` | ≤3 директив | всё-or-ничего для domain; `confirm` ставит всё предложение одной карточкой |
| destructive | `inventory.break`, `inventory.confiscate`, `currency.take` | ровно 1 | один эффект; audit обязателен |
| memory | `journal.upsert`, `npc.upsert`, `quest.upsert`, `campaign.fact.upsert` | ≤3 записей | каждая запись независима; конфликт одной не блокирует остальные |

Внутри domain:

| Правило | Значение |
|---|---|
| `encounter.start` | ≤1; только соло, без trade/notification/timer в этом же ответе |
| `trade.open` | ≤1; `merchantId` XOR `merchantTemplateId`; `qualityTier` обязателен для template, для authored — совпадает с контентом |
| `trade.offer` | ≤1; для authored можно вместе с `trade.open`; для generated — только следующим ходом, после появления stock |
| `trade.priceAdjust` | ≤1; только при открытой торговле; соло, без open/offer; 1 за визит (P1) |
| `notification.push` | ≤1; можно с `quest.timer` |
| `quest.timer` | ≤1; только authored `timerId`; без `action` (AI не отменяет) |
| Бой + торговля | запрещено в одном ответе |
| Пуш + бой | `notification.push` не может сопровождать `encounter.start`; бой имеет приоритет |

Смешивание классов — `invalid-schema`, всё предложение отвергается. Narration при этом может быть показан, если он безопасен.

### 2.4 Один validator

Пайплайн (единственный для боя, торговли, уведомлений, памяти и destructive):

1. Лимит размера/глубины; JSON parse; только объект.
2. Envelope schema, `v === 1`.
3. `turnId`/`seq` против запроса; `attempt` не в ответе.
4. Text safety: plain text, запрет HTML/URL/control chars, длины.
5. Strict `AiDirective` union; неизвестное поле — `invalid-schema`.
6. Batch class + cross-directive rules.
7. Allowlist id из main-контекста (`encounter`, `merchant`, `template`, `tier`, `item`, `timer`, `npc`, `quest`, `fact`).
8. Policy/mode: `combatPolicy`, `tradePolicy`, `priceAdjustPolicy`, `destructivePolicy`, `notificationPolicy`, `memoryPolicy`; `mode` (`exploration|combat|trade|aftermath|epilogue`).
9. State predicates: бой не идёт, торговец видим/не враждебен, stock существует, карточка не pending, квест не закрыт, NPC secret не запрашивается.
10. Limits/budget (Appendix A.4).
11. Proposal store: `proposalId=turnId`, `directiveId`, TTL, одна pending-карточка на домен.
12. Apply: domain — одна транзакция; memory — по записям; destructive — одна транзакция + audit; receipts.

Один validator = `src/main/services/aiDirector/validator.ts`. `TradeService`, `SchedulerService`, `MemoryService` не валидируют AI-ответ повторно; они принимают уже проверенный `ServerIntent` и проверяют только доменные предикаты.

### 2.5 Idempotency, seq, TTL

- `turnId` — ключ идемпотентности ответа; `directiveId = <turnId>:<index>`.
- `seq` — ревизия `GameSnapshot.revision` на момент запроса. Не совпал — `stale-state`, 0 применений.
- `idempotencyKey` обязателен для `trade.priceAdjust`, `inventory.break`, `inventory.confiscate`, `currency.take`; regex `^[a-z0-9][a-z0-9._-]{0,63}$`. Тот же ключ + тот же payload → `deduplicated`; другой payload → `conflict`.
- `dedupeKey` обязателен для `notification.push`; уникален в `(sessionId, dedupeKey)` среди незавершённых.
- TTL domain-карточки: 10 реальных минут или смена сцены/начало боя.
- TTL memory proposal в режиме `confirm`: 7 дней; auto не создаёт pending.
- TTL `priceAdjust`: `expiresInMinutes` 1…720 игровых минут, host вычисляет `expiresAt`; не абсолютное время от AI.
- TTL destructive pending: 10 реальных минут; повторный `commandId` — no-op/`conflict`.

### 2.6 Receipts и ошибки

Receipt: `{ directiveId, type, status: 'applied'|'rejected'|'deduplicated'|'pending', code?, entityId? }`.

Коды (стабильные, без текста пользователя): `invalid-json`, `invalid-schema`, `unknown-id`, `tier-unavailable`, `price-adjust-limit`, `price-in-text`, `unknown-item`, `insufficient-quantity`, `insufficient-funds`, `destructive-limit`, `protected-item`, `amount-in-text`, `player-owned`, `not-revealed`, `deleted`, `ui-control`, `stale-state`, `policy-denied`, `invalid-args`, `conflict`, `unsafe-content`, `budget`, `provider-*`, `internal`.

Игроку технические коды не показываются; narration показывается, даже если все директивы отклонены, кроме `unsafe-content`.

---

## 3. World / Campaign

### 3.1 `WorldConfig` (immutable)

Канон — `world-setup` §1.1. Поля:

| Поле | Тип/значения | Обяз. | Правила |
|---|---|---:|---|
| `schemaVersion` | literal `1` | да | Версия конфига, не БД. |
| `id` | UUID v4 | да | Генерирует main; равен `campaignId`. |
| `name` | string 2–80 | да | Trim; хотя бы одна буква/цифра. |
| `genreId` | `dark-fantasy\|heroic\|intrigue\|exploration\|custom` | да | Только эти id. |
| `customGenre` | string 2–60 | условно | Только при `genreId=custom`; иначе запрещён. |
| `toneId` | `grim\|hopeful\|tense\|wondrous\|grounded` | да | Не зависит от жанра. |
| `toneNotes` | string 0–200 | нет | Не механика. |
| `setting.region` | string 2–80 | да | Регион/место старта. |
| `setting.description` | string 0–600 | нет | Завязка, атмосфера. |
| `sessionLength` | `one-shot\|short\|campaign\|endless` | да | Определяет шаблон структуры. |
| `goal` | `{kind:'preset',presetId}` \| `{kind:'custom',customText}` | да | Ровно один вариант; custom 20–300. |
| `difficulty` | `story\|balanced\|challenging\|brutal` | да | Вход engine-scaling; AI видит только label, не числа. |
| `hardcore` | boolean | да | Default `false`; после старта не меняется. |
| `contentBoundaries.lines` | string[] 0–8, 2–80 | да | Жёсткие запреты. |
| `contentBoundaries.veils` | string[] 0–8, 2–80 | да | Fade to black. |
| `contentBoundaries.notes` | string 0–300 | нет | Мягкие пожелания. |
| `seed` | string 8–64 | да | Main генерирует 16 hex, если пусто; не в промпт. |
| `createdAt` | ISO UTC | да | Генерирует main. |

`WorldConfigDraft` = те же поля без `schemaVersion`, `id`, `createdAt`; `seed` optional. `hardcoreAcknowledged` — отдельное поле запроса, не часть конфига. Strict: неизвестное поле — ошибка.

`hardcore=true` требует `hardcoreAcknowledged=true` в запросе старта. `WorldConfig` read-only после `active`; единственное возможное P1-исключение — ужесточение `lines`.

### 3.2 `CampaignState` (mutable)

| Поле | Тип/значения | Правила |
|---|---|---|
| `status` | `setup\|active\|ending\|ended\|deleted` | `deleted` — soft delete; `purged` — физическая очистка, в snapshot не попадает. |
| `stage` | `prologue\|act-1\|act-2\|act-3\|finale\|ended` | Только вперёд; нельзя перескочить акт. |
| `arcNumber` | int 1–999 | Для endless; иначе 1. |
| `milestones` | 0–12 объектов | `{id,title,act,kind:'main'\|'side'\|'personal',status:'pending'\|'done'\|'failed'\|'skipped',completedAt?}`. |
| `deadline` | `{kind:'milestones',remaining:0..12}` \| `{kind:'game-time',dueAtGameMinutes:int}` | MVP — milestones; game-time — P1. |
| `ending` | `null` \| `CampaignEnding` | Только при `ending/ended`. |
| `startedAt` | ISO | Начало кампании. |
| `lastSessionId` | string | Технический id последней сессии. |

`CampaignEnding`:
```ts
type CampaignEnding = {
  cause: 'character-death'|'tpk'|'goal-complete'|'goal-failed'|'player-ended'|'one-shot-complete'
  at: string
  title: string
  summary: string
  epitaph: string
  hardcore: boolean
  finalSeq: number
}
```

`CampaignState.revision` **удаляется**. Единственная ревизия — `GameSnapshot.revision`; она растёт на каждом успешном dispatch. Это же значение AI получает как `seq`. `campaignRevision` — retired.

`CampaignDeleteRequest`: `{ campaignId, confirmationPhrase:'УДАЛИТЬ МИР', keepBackup?: true, exportRequested?: true, requestId?: string }`. Проверяется в main, не только в UI.

### 3.3 `GameSnapshot`

```ts
type GameSnapshot = {
  schemaVersion: 2
  sessionId: string
  revision: number                 // монотонная ревизия; AI seq
  world: WorldConfig
  campaign: CampaignState
  gameClock: GameClock
  character: CharacterSheet
  companions: Companion[]
  combat: CombatState | null
  journal: JournalEntry[]          // только player-visible
  quests: Quest[]                  // только player-visible
  facts: CampaignFact[]            // только player-visible
  chronicles: SessionChronicle[]   // последние 10
  npcs: NpcCard[]                  // без secrets
  trade: TradeSlice
  diceHistory: DiceRollResult[]
}
```

В snapshot **нет**: `chat`, `notifications`, `npc_secrets`, `memory_proposals`, rejected/archived/secret/gm, raw AI response, API key, `pendingDirectives`.

Лимиты snapshot: journal 500, npcs 200, quests 100, facts 300, chronicles 10; p95 ≤512 КБ, hard limit 1 МБ. При переполнении — `memory.getView` (P1), а не раздувание snapshot.

`GameSnapshot.schemaVersion` — единственное имя версии snapshot. `snapshotVersion` удаляется.

### 3.4 Trust boundary

| Вход | Кто присылает | Что разрешено | Что запрещено |
|---|---|---|---|
| AI-ход | renderer | `{ playerIntent, turnId? }` | `scene`, `party`, `facts`, `allow`, `policy`, `systemPrompt`, `world`, `campaign`, `merchantId`-allowlist |
| Старт кампании | renderer | `WorldConfigDraft`, `hardcoreAcknowledged`, `loadoutTier` (для персонажа) | `id`, `seed`, `createdAt`, `schemaVersion`, готовый `WorldConfig` |
| Character creation | renderer | `CharacterBuildInput` с `loadoutTier` | готовые статы, AC, HP, цены, магические предметы |
| Trade action | renderer | `trade.commit/haggle/steal` с `merchantId`, `offerId`, `expectedTotalCp` | цена, stock, gold, `aiPriceMultiplier`, `attitude` |
| Test tools | Settings renderer | `scenarioId`, `merchantId`, `test:dispatch` из allowlist | `encounterId`, `CombatState`, trade patch, прямой `game.dispatch` |
| Delete | UI | `CampaignDeleteRequest` | прямой SQL, `world.delete`, AI-директива |

Main собирает `scene`, `party`, `facts`, `allow`, `policy`, `limits`, `memory`, `destructive` из авторитетного snapshot/контента. Renderer не может прислать allowlist или policy. Скомпрометированный renderer не должен обойти валидатор.

### 3.5 Prompt pipeline и budgets

Один pipeline, один владелец — W3:

```
snapshot (main)
  → WorldPromptCompiler (world + campaign state block)
  → DirectorContextBuilder (scene/party/facts/allow/policy/memory/destructive)
  → AiProvider.narrate(system + user context)
```

Два блока, но не два конкурирующих компилятора. `WorldPromptCompiler` отвечает за системный префикс; `DirectorContextBuilder` — за user-контекст и не дублирует world-правила.

| Блок | Бюджет | Владелец |
|---|---|---|
| world block | ≤1600 символов | W3 |
| campaign state block | ≤400 символов | W3 |
| system prefix | ≤2600 символов | W3 |
| user context | ≤3k токенов | AI |
| memory + quests/npcs | ≤1200 токенов | MEM |
| output | ≤1k токенов | AI |
| total request | ≤6.5k токенов | AI |

При переполнении режет `DirectorContextBuilder` в порядке: старые facts → старые worldFacts → lastSession → менее релевантные NPC → items торговцев → encounters → revealedSecrets вне сцены. Не режутся: `turn`, `world`, `campaign`, `policy`, `limits`, `party`, `scene`, `mode`.

### 3.6 Удаляемые старые поля

Удалить из контрактов/документов/примеров:

- `genre`, `tone`, `goal.presetId/customLabel`, `difficulty: standard|tactical`, `contentBoundaries: string[]` в AI-контексте.
- `snapshotVersion`, `campaignRevision`, `CampaignState.revision`.
- `NpcCard.secrets`.
- `encounterOffer`, `memory[]`, `memoryProposals[]`.
- `notification.push.clock`, `importance: critical` для AI, `importance: ambient` (alias → `low`).
- `quest.timer.action`.
- `merchantRarity`, `theme` как AI-поле, `featuredGoodIds` как AI-поле.
- `trade.priceAdjust.socialTone`, `trade.priceAdjust.attitude`, `merchant.adjustPrice`.
- `world.delete`, `worldService`, `CampaignMemoryService`, `journal.append-ai`, `npc.patch`, `testTradeStore`.
- `combat.start` и `campaign.end` как публичные renderer-интенты.

---

## 4. Secrets и memory

### 4.1 Граница секретов

| Объект | Где живёт | AI | Renderer | Snapshot | Prompt |
|---|---|---|---|---|---|
| `npc_secrets` | таблица main-only | нет | нет | нет | нет |
| `NpcSecret` API | main-only | нет | нет | нет | нет |
| `NpcCard` | snapshot/IPC | да, без секретов | да | да | да |
| `revealedSecrets` | публичная проекция после раскрытия | да, только revealed | да | да, как public fact | да |
| `gm` memory | main-only | нет | нет (MVP) | нет | нет |
| API key | safeStorage | нет | нет | нет | нет |

`NpcCard.secrets` удалён из shared-контракта (в коде уже отсутствует — зафиксировать тестом). Старый snapshot с `secrets` парсится через Zod strip, но значение никогда не возвращается в renderer.

Раскрытие секрета — отдельный host action: `npc_secrets.revealed_at` заполняется, создаётся player-visible факт/запись. Только после этого текст может попасть в AI-контекст как `revealedSecrets`. AI не создаёт и не «угадывает» секрет.

### 4.2 Модель memory

Типы: `journal`, `quest`, `npc`, `fact`, `chronicle`. `note` — это `journal` с `source=player`.

Канонические enum:

```ts
type MemorySource = 'player' | 'ai' | 'seed' | 'engine'
type MemoryVisibility = 'player' | 'secret' | 'gm'
type RecordStatus = 'active' | 'archived' | 'deleted'
```

- `visibility`: `player` — в UI, prompt, snapshot; `secret`/`gm` — только main. `party` — legacy alias → `player`; отдельных `party`-записей нет.
- `source`: `player` (ручное/явно сохранённое), `ai` (после валидации), `seed`, `engine` (детерминированный digest).
- `importance`: 0…5; legacy `important` = `importance >= 4`; обратный маппинг `important ? 4 : 0`.
- `stableKey`: `type:scope:slug`, например `npc:olhovy-brod:selvin-krou`; канонический regex `^[a-z0-9][a-z0-9._:-]{0,127}$`; хост канонизирует NFKC/trim/lower/`ё→е`/транслит. AI-ключ — подсказка, не истина.
- `revision`: монотонная версия записи; update/append требует `expectedRevision`.
- `lockedFields`: поля, закреплённые игроком; AI их не меняет.
- `deletedByPlayer`: tombstone; AI не воссоздаёт.
- `originDirectiveId`: аудит.

AI всегда пишет `visibility=player`, `source=ai`; эти поля **не входят** в директиву. Попытка прислать `visibility`, `source`, `sessionId`, `revision`, `createdAt`, `updatedAt`, `lockedFields`, `status`, `attitude`, `secrets` → `invalid-schema`/`visibility-denied`.

### 4.3 Auto vs approve

| Тип | auto (default) | confirm | disabled |
|---|---|---|---|
| journal player-visible | применить сразу | карточка | reject |
| npc player-visible | применить сразу | карточка | reject |
| campaign.fact player-visible | применить сразу | карточка | reject |
| quest create/active/paused | применить сразу | карточка | reject |
| quest completed/failed/abandoned | **всегда карточка** | карточка | reject |
| secret/gm | **никогда AI** | main-only proposal | reject |

`memoryPolicy: auto|confirm|disabled`, default `auto`. `questStatusConfirm` всегда `true`. Auto не означает «AI пишет в БД»: `MemoryService.apply` пишет в транзакции `GameService`, `source=ai`, с аудитом.

`PRODUCT DECISION`: auto для player-visible journal/NPC/fact выбран по требованию пользователя «хочу автозаписи». Секреты и закрытие квестов остаются confirm/main-only.

### 4.4 Player edits win

- Если запись `source=player` или поле в `lockedFields`, AI не меняет её; может только `append` (journal) или отдельную AI-запись с другим `stableKey`.
- Редактирование AI-записи игроком → `source=player`, `lockedFields` на изменённые поля, `revision+1`.
- Удаление игроком → `status=deleted`, tombstone; AI не воссоздаёт.
- Approve идемпотентен: `proposalId` + `contentHash`; повторный approve — no-op `already-applied`.
- Merge: `update` только при `targetId` + актуальном `expectedRevision`; stale → `conflict`; fuzzy duplicate → `duplicate`, не молчаливое слияние.
- «Player body byte-identical» — обязательный тест.

### 4.5 Snapshot и prompt redaction

- `GameSnapshot` содержит только `visibility=player`, `status=active`.
- `NpcCard` не содержит `secrets`.
- Prompt получает `memory.summary`, `lastSession`, `worldFacts`, `revealedSecrets`, top-N `quests`/`npcs`; не получает secret/gm, полные заметки игрока, `lockedFields`-текст.
- `revealedSecrets` — отдельная публичная проекция `{npcId, text, revealedAt}`, не поле `NpcCard` и не поле `npc_secrets` в snapshot.
- Канарейка `SECRET_MARKER` проверяется в prompt-snapshot, IPC, snapshot, renderer fixture, логах и текстах ошибок.

---

## 5. Combat: AI-only и test harness

### 5.1 Продуктовый поток

```
playerIntent
  → main: DirectorContextBuilder (world, campaign, scene, party, allow.encounters)
  → AI → AiDirectorResponse[encounter.start]
  → один validator
  → Proposal (combatPolicy: confirm | auto)
  → main: GameService.startCombat({encounterId, sourceDirectiveId})
  → combat setup → combat.begin → бой
  → CombatResult → result card → AI aftermath
```

Правила:

- `encounter.start` передаёт только `encounterId`, `reason`, authored `scale`. Статы, HP, AC, позиции, инициатива, состав, лут — engine.
- `combatPolicy: auto|confirm|disabled`, default `confirm`. `disabled` — бой не начинается, narration остаётся.
- `combat.start` **удаляется** из публичного `GameIntent` renderer. Он существует только как `ServerIntent`/`TestSession` internal. Это принудительный IPC-инвариант, а не только скрытие кнопки.
- Ручной кнопки «Начать бой» нет; `C-cleanup-01` обязателен.
- AI offline/invalid → 0 боёв. Показывается ошибка + «Настройки AI». Fallback encounter-карточек в V1 **нет**.
- `PRODUCT DECISION`: `hostFallback` (2–3 authored карточки) — P1, default `false`, только при `combatPolicy != disabled`. Если product owner включит, карточка проходит тот же validator и `confirm`; это не прямой `combat.start`. В V0/V1 не включается.
- `CombatWindow` prop-driven: `mode: 'game'|'test'`, `snapshot`, `combat`, `busy`, callbacks; не читает глобальный store напрямую.

### 5.2 `TestSessionService` (одна песочница)

| Свойство | Решение |
|---|---|
| Где | main, `src/main/services/testSessionService.ts` |
| Вход | только Settings → «Тестирование» |
| Флаг | `FEATURE_FLAGS.testTools`, compile-time, default `false`; dev/QA build `true`; release `false` |
| Данные | `structuredClone(GameService.getSnapshot())`; `sessionId='test-...'`; `journal=[]`, `npcs=[]`, `quests=[]`, `facts=[]`, `chronicles=[]` |
| Storage | не вызывает `events.append`, `snapshots.save`, `journal.*`, `npcs.*`, `trade_ledger`, `scheduled_notifications` |
| AI | 0 вызовов `ai.narrate`; 0 AI-сообщений; sandbox-торговец не попадает в AI-контекст |
| Один сеанс | да; второй `open` отклоняется; `reset` идемпотентен; старый `sessionId` → `stale-session` |
| Бой | `scenarioId` из allowlist; main вызывает core `startCombat` в песочнице, статус `setup`; `test:dispatch` — `combat.place-token/begin/attack/next-turn/end/move` |
| Торговля | `merchantId` из allowlist; preview P0, sandbox commit P1; тот же `TradeService`, но storage no-op |
| UI | `TestCombatStage` / `TradeWindow` с бейджем «Тестовый режим · песочница»; после закрытия — возврат в Settings |
| Release | `test:*` IPC отказывает; секции нет; grep бандла |

Запрещено: отдельный `testTradeStore` с копией reducer, `game.dispatch` из sandbox, реальный `combat.start` в основном save, «тестовый бой в текущей сессии» (это оставляло бы урон).

### 5.3 Authorization matrix

| Действие | AI | Renderer | testTools (main sandbox) | Engine/main | UI |
|---|---|---|---|---|---|
| Начать бой | `encounter.start` only | нет | да, через core `startCombat` в sandbox | `GameService.startCombat` | confirm card / ошибка |
| Ход/атака/движение | нет | playerIntent | да, sandbox | `reduceGameIntent` | боевое окно |
| Открыть торговлю | `trade.open` | нет | да, sandbox | `TradeService` | окно |
| Предложить товар | `trade.offer` | нет | да, sandbox | `TradeService` | подсветка |
| Commit/haggle/steal | нет | playerIntent | да, sandbox | `GameService`/`TradeService` | корзина |
| `priceAdjust` | P1 directive | нет | нет | `TradeService` clamp | чип/карточка |
| Memory write | proposal only | player edit | нет | `MemoryService` | approve/edit |
| Секреты | нет | нет | нет | main-only | нет |
| `inventory.break/confiscate/currency.take` | 3 directives, P1 delivery | нет | нет | `GameService` + audit | confirm/chip |
| Завершить кампанию | нет | выбор в UI | нет | `CampaignService.end` | final screen |
| Удалить кампанию | нет | `CampaignDeleteRequest` | нет | `CampaignService.delete` | delete dialog |

---

## 6. Merchant / trade

### 6.1 Идентичность и генерация

- `QualityTier`: `common|uncommon|rare|very-rare|legendary`.
- `MerchantDefinition`: authored-торговец, фиксированный `qualityTier`, `goods`, `goldCp`, `attitude`, `greed`, `haggleResistance`, `maxDiscount`, `critDiscount`, `failurePenalty`, `markupPct`, `theftDC`.
- `MerchantTemplate`: `id`, `label`, `tiers`, `publicNote`, `categoryPool`, `theme` (контент-метаданные). AI `theme` не присылает.
- `merchantId` в AI-директиве: authored id **или** сгенерированный `merchantInstanceId`.
- `merchantInstanceId = "mi_" + 16 lowercase hex`; стабилен для seed `(sessionId, sceneId, merchantTemplateId, qualityTier)`.
- `trade.open`:
  - ровно один из `merchantId` / `merchantTemplateId`;
  - `qualityTier` обязателен для template; для authored — совпадает с authored, иначе `invalid-args`;
  - `greeting` 1–280 plain text, без цен/itemIds/stock;
  - никаких `itemIds`, `stock`, `price`, `markup`, `haggle`, `rarity`.
- Движок генерирует stock из authored-пула шаблона: count, категории, max item rarity, stock, markup, haggle. Если пул меньше нижней границы — content error, не молчаливое урезание.
- Authored Мирта: `merchant-mirta`, `rare`, 6 товаров — допустимое authored-исключение из generated 9–12.
- `featuredGoodIds` — authored-метаданные для подсветки; **не** AI-поле. AI не выбирает itemIds.

`PRODUCT DECISION`: generated stock — P0 (требование пользователя). В V1 scene allowlist включает `common`, `uncommon`, `rare`; `very-rare`/`legendary` включаются только после content-теста пула (17–20 позиций). Это не откладывает контракт, а ограничивает контент.

### 6.2 Единая tier-матрица

Источник — `src/content/merchantTiers.ts`. Таблица `ai-director §3.4a` — только презентация и обязана совпадать.

| Tier | Позиций (distinct) | Пул категорий | Max item rarity | Stock/позиция | Markup | Greed | Haggle resistance | `haggleDC` @ attitude 0 |
|---|---:|---|---|---:|---:|---:|---:|---:|
| common | 3–5 | consumable, gear | common | 3–8 | 0–5% | 2–4 | 0–2 | 14–20 |
| uncommon | 6–8 | + tool | uncommon | 2–6 | 5–10% | 3–5 | 0–3 | 16–23 |
| rare | 9–12 | + scroll | rare | 1–4 | 10–18% | 5–7 | 2–5 | 22–29 |
| very-rare | 13–16 | + wondrous | very-rare | 1–3 | 15–25% | 7–9 | 4–7 | 28–30 |
| legendary | 17–20 | + legendary | legendary | 1–2 | 20–35% | 8–10 | 6–8 | 30 |

`haggleDC = clamp(10 + greed×2 + haggleResistance − attitude, 1, 30)`. Таблица — tuning, не официальные правила. `qualityTier` ≠ `ItemRarity`: rare-торговец может продавать common-факелы и rare-свиток; AI не выбирает редкость.

### 6.3 State, quote и transaction

`MerchantState` (в `GameSnapshot.trade.merchants[]`):

```ts
type MerchantState = {
  merchantId: string              // runtime id: authored id или merchantInstanceId
  authoredId?: string             // заполнен только для authored
  merchantInstanceId?: string     // mi_... для generated
  templateId?: string
  qualityTier: QualityTier
  goldCp: number
  attitude: number                // -5..5, engine-only
  stock: Array<{ itemId: string; qty: number }>
  haggle: HaggleResult | null
  aiPriceMultiplier: number       // 0.80..1.20
  priceVersion: number
  theftAttempts: number
  hostile: boolean
  generatedSeed?: string
  visitId: string
  priceAdjustment?: { currentMultiplier: number; adjustedThisVisit: boolean; expiresAtGameMinute: number | null }
  updatedAt: string
}
```

- `TradeQuote` — эфемерная котировка, не персистится: `{offerId, merchantId, direction, lines[{itemId,qty,unitPriceCp,lineTotalCp}], subtotalCp, totalCp, priceVersion, expiresAt}`. Цена не заблокирована; `offerId` — ключ идемпотентности, а не обещание цены.
- `TradeTransaction` — committed, immutable: `{id, offerId, merchantId, direction, lines, totalCp, walletBefore/After, merchantGoldBefore/After, haggle, priceVersion, createdAt}`; `offerId UNIQUE` в `trade_ledger`.
- `AcceptedOffer` как отдельная mutable-сущность **не существует**. После commit есть только `TradeTransaction`; его цена/строки не меняются.
- Commit request: `{offerId, direction, lines, expectedTotalCp}`. При несовпадении `expectedTotalCp`/`priceVersion`/stock → `stale-quote`/`out-of-stock`, re-quote. Двойной commit с тем же `offerId` → `duplicate`, одна транзакция.
- `recentTransactions` ≤20; полная история — `trade_ledger`.

`TradeSlice` в snapshot: `{ merchants: MerchantState[], recentTransactions: TradeTransaction[], lastResult: TradeResult | null }`.

### 6.4 Intents и routes

| Слой | Тип | Кто |
|---|---|---|
| Player intent | `trade.commit`, `trade.haggle`, `trade.steal` | renderer → `GameService` |
| Director intent | `trade.open`, `trade.offer`, `trade.price-adjust` | AI → validator → `TradeService`/`GameService` |
| Internal | `trade.apply`, `trade.rollback` | main only |

AI не вызывает `TradeService` напрямую. Renderer не присылает цену, stock, gold, `aiPriceMultiplier`, `attitude`.

### 6.5 `priceAdjust` — одна модель (P1)

- Только `priceMultiplier` 0.85…1.15 за шаг, 2 знака; cumulative clamp 0.80…1.20.
- `reason` 1–200; `idempotencyKey`; `expiresInMinutes` 1–720 игровых минут; `expiresAt` вычисляет host.
- 1 adjustment за exchange/visit; второй → `price-adjust-limit`; тот же ключ → `deduplicated`.
- Только buy-цены; sell не меняется. BasePrice/stock/markup/haggle не меняются.
- Accepted `TradeTransaction` не меняется; корзина и новые quotes пересчитываются.
- Нет `socialTone`, нет `attitude` delta. Отношение — отдельная memory-запись, не побочный эффект торга.
- `priceAdjustPolicy: auto|confirm|disabled`, default `confirm`; P1 delivery, V1 default `disabled`.
- AI не называет точные цены/проценты/суммы в narration/reason; `price-in-text`.

### 6.6 Haggle и 110%

- Одна попытка за визит; сохраняется в `MerchantState.haggle`; повторный intent отклоняется до броска.
- `dc = clamp(10 + greed×2 + haggleResistance − attitude, 1, 30)`.
- `d20 + persuasion`; crit 20 → `1 − min(critDiscount,50)/100`; успех → `1 − min(maxDiscount, 2×d10)/100`; провал margin ≤−5 → `1 + min(failurePenalty,10)/100`, иначе `1.0`.
- **`110%` — это коэффициент `1.10`, то есть +10% к цене, а не DC 110 и не сопротивление 110.**
- `finalBuy = max(ceil(markedBase×0.40), max(1, halfUp(baseBuy×aiMultiplier×haggleMultiplier)))`; `baseSell ≤0.35×markedBase`; `finalBuy > baseSell`.
- Haggle — player intent, не AI-директива. AI narrates реакцию из facts, не называет числа.

### 6.7 Rarity frame

- Канонический `ItemRarity`: `common|uncommon|rare|very-rare|legendary`; `TradeGood.rarity` — тот же enum; `Item.rarity?` добавляется как optional default `common`.
- `Merchant.qualityTier` — отдельный enum; не путать с `ItemRarity`.
- `RarityFrame` оборачивает существующий `ItemIcon`: меняет только `box-shadow`/`outline`/pseudo-element и лёгкий фон; **не** создаёт 5 копий SVG/PNG, не меняет `width/height`/форму.
- Цвета: common — серый, uncommon — зелёный, rare — синий, very-rare — фиолетовый, legendary — оранжевый; legendary не совпадает с danger-red.
- Приоритет rarity: `Item.rarity` → `TradeGood.rarity` по id → `common`.
- Доступность: не только цвет — `aria-label`/`title` с названием редкости; focus-ring не заменяется.
- Применение: карточки магазина, инвентарь/экипировка; позже лут. Не применять к портретам/токенам/заклинаниям.
- AI не присылает `rarity`/`itemIds`; generated stock назначает редкость engine по tier cap.

---

## 7. Hardcore

### 7.1 Одна state machine

```
setup
  → active
      → ending (character-death | tpk | goal-complete | goal-failed | player-ended | one-shot-complete)
          → active        (только normal death + character.create; hardcore=false)
          → ended         (campaign.end; hardcore death — автоматически; normal — по выбору игрока)
              → deleted   (soft; только main/UI, backup + undo 10 мин)
                  → ended (undo)
                  → purged (24 ч / при запуске)
```

- `hardcore` default `false`, включается только в визарде, с warning + checkbox; после `active` не меняется.
- `ending` — финальный экран; чат/композер отключены; AI не вызывается для смерти, но может narrate эпилог.
- `deleted` — soft delete; мир скрыт, `activeCampaignId` очищен, восстановление возможно.
- `purged` — строки и backup удалены; восстановление невозможно.

### 7.2 Outcomes

`CombatResult.outcome` — ровно:

```ts
type CombatOutcome =
  | 'victory'
  | 'defeat'
  | 'retreat'
  | 'enemies-fled'
  | 'character-death'
  | 'tpk'
```

| Outcome | Campaign effect |
|---|---|
| `victory` | нет |
| `defeat` | нет (хотя бы один PC жив; кампания продолжается/отступает) |
| `retreat` | нет |
| `enemies-fled` | нет |
| `character-death` | `ending`, `cause='character-death'`; hardcore → `ended` сразу |
| `tpk` | `ending`, `cause='tpk'`; hardcore → `ended` сразу |

`character-death` — только PC, не компаньон. `tpk` — все PC мертвы. `defeat` не является TPK. `CombatResult` не содержит `campaignEnd`/`delete`; lifecycle решает `CampaignService`.

`CombatResult` поля: `resultId`, `combatId`, `encounterId`, `outcome`, `rounds`, `partyBefore/After`, `enemies`, `loot`, `xp`, `objective`, `keyEvents`, `digest`. `before/after` — из стартового snapshot; digest стабилен; повторный вызов идемпотентен по `resultId`.

### 7.3 Кто завершает и кто удаляет

| Действие | Кто | Как |
|---|---|---|
| `campaign.end` | engine/main | `CampaignService.end(campaignId, cause)`; вызывается из combat result handler или UI-выбора |
| `campaign.delete` | main/UI only | UI → `CampaignDeleteRequest` → main validates → `CampaignService.delete` |
| `campaign.restore` | main/UI | undo 10 минут; возвращает `ended`, не `active` |
| `campaign.purge` | main | 24 часа/при запуске; удаляет строки + backup |
| `combat.end` | engine | только закрывает бой; не лечит HP, не удаляет, не завершает кампанию |
| AI | никто | в union нет `campaign.end`/`campaign.delete`/`world.delete` |

`campaign.end` **не** является публичным `GameIntent`. Это `CampaignCommand`/service. AI не имеет пути. Renderer не вызывает SQL.

### 7.4 Soft delete, backup, undo, purge

| Данные | Soft delete | Purge | Остаётся |
|---|---|---|---|
| `campaigns` | `deleted_at` | DELETE | — |
| snapshot/world/campaign | скрыт | DELETE | — |
| events | скрыты | DELETE | — |
| journal/npcs/quests/facts/chronicles | скрыты | DELETE | — |
| chat_messages | скрыты | DELETE | — |
| trade/inventory ledger | скрыты | DELETE | — |
| scheduled_notifications | скрыты | DELETE | — |
| `activeCampaignId` | очищается | — | — |
| AI settings/key | — | — | да |
| UI/theme/locale | — | — | да |
| backup для undo | — | DELETE | 24 ч/до purge |
| экспорт пользователя | — | — | да |

Требования:

- Backup JSON в `userData/backups/` до soft delete; проверка схемы; если backup включён и не создан — delete blocked.
- Typed phrase `УДАЛИТЬ МИР` проверяется в main; checkbox; cancel default; без hotkeys.
- Undo 10 минут; restore → `ended`, не `active`.
- Purge 24 часа/при запуске; orphan-check по `campaign_id = 0`; `PRAGMA foreign_keys=ON`.
- Ошибка экспорта не удаляет; пользователь выбирает «удалить без экспорта» с двойным предупреждением.
- AI-ответ в полёте после смерти/удаления игнорируется по `campaignId`/`revision`.
- Персистентность чата (§9.4) — предусловие hardcore delete: без `chat_messages` удаление неполное. `W1`/`CM-04` не закрываются раньше чата.

`PRODUCT DECISION`: delete доступен только из `ending` (hardcore death) или `ended`; в `active` — только архив, не delete. Normal death сначала предлагает «Новый герой» или «Завершить кампанию»; удаление — отдельная опасная зона.

### 7.5 Normal death

- Death saves те же: 0 HP → `unconscious`, 3 fail → `dead`, 3 success → stable, nat 20/nat 1, massive damage.
- Normal death → `ending`; `campaign.end` не вызывается автоматически.
- «Новый герой» → `character.create` из `ending` при `hardcore=false` и завершённом бое; `ending` очищается, `status=active`; journal получает запись; мир/NPC сохраняются.
- «Завершить кампанию» → `campaign.end` с `cause='character-death'|'player-ended'`; архив без удаления.
- Hardcore: «Новый герой» недоступен; только экспорт/удаление.

---

## 8. Notifications

### 8.1 Один clock

- `GameClock` в `GameSnapshot.gameClock`: `{ minute:int>=0, version:1, lastAdvancedAtUtc?, lastReason? }`.
- Старт: День 1, 08:00 → `minute=480`. Legacy snapshot без clock → 480.
- Двигается только `time.advance`/`time.rest`; AI не двигает время; в бою `time.advance`/rest отклоняются.
- `game` due — `dueGameMinute`; `real` due — `dueAtUtc`. Один clock на уведомление; expiry того же clock.
- AI всегда `clock=game`; absolute due AI не присылает; host вычисляет `dueGameMinute`.
- При закрытом приложении game clock стоит; real время проходит; доставка — после запуска, если не истекло. OS/tray push при закрытом приложении — нет (P0/P1).

### 8.2 Priority enum

`ScheduledNotification.importance`: `low|normal|high|critical`.

| Importance | Toast | Inbox | Combat | Кто создаёт |
|---|---|---|---|---|
| `low` | нет | да, badge | deferred | AI/engine |
| `normal` | да, 6 с | да | deferred | AI/engine |
| `high` | да, 6 с | да | deferred | AI/engine/quest |
| `critical` | да, до ack, max 1 | да | компактный banner, без modal | **только engine/quest** |

AI `importance ≤ high`; `critical`/`clock=real` в AI-схеме отсутствуют. `ambient` — legacy alias → `low`.

### 8.3 AI limits

- `notification.push` ≤1 на ответ; `quest.timer` ≤1.
- Pending/deferred/claimed от AI ≤5 в сессии; ≤10 за игровой день; anti-spam 1 non-critical push / 20 реальных секунд.
- `delayMinutes` 0…43200; `title` 1–80; `body` 1–500; `relatedEntity.kind` из union; `dedupeKey` обязателен (`^[a-z0-9][a-z0-9._-]{0,63}$`).
- `critical` pending ≤1 (engine/quest); critical delay 0.
- Текст с absolute countdown («2 часа», «3 дня») отклоняется; countdown — только authored `quest.timer` с шаблоном.
- AI не пушит ход, урон, HP, состояния, смерть врагов.

### 8.4 Combat deferral и catch-up

- Источник истины — `snapshot.combat.status === 'active'`.
- Non-critical в бою → `deferred`, не в badge, не показываются; critical → компактный banner без фокуса.
- После `combat.end`: 1 — обычный toast; 2–20 — один `combat.digest`; >20 — digest только в inbox; expired не входят; повторный `combat.end` не создаёт второй digest (`dedupeKey='combat:<combatId>'`).
- Catch-up: после `notifications:ready`; unread/unacked; claim/lease/ack; duplicate id не создаёт второй toast; long rest +8h — один tick; max lateness game 1 день / real 7 дней; expired — «Пропущено».
- При закрытом приложении: нет scheduler/OS push; real due доставляется после запуска; game due ждёт advance.

### 8.5 `ScheduledNotification`

Поля: `id`, `sessionId`, `kind` (`ai.push|quest.timer|system|combat.digest|digest|meta.reminder`), `title`, `body`, `clock`, `dueGameMinute|null`, `dueAtUtc|null`, `status` (`pending|deferred|claimed|delivered|expired|cancelled|failed`), `importance`, `dedupeKey`, `expiresAt`, `relatedEntity`, `payload` ≤4 КБ, `source` (`ai|engine|quest|user`), `directiveId`, timestamps, claim/lease, `deliveredChannel`, `readAtUtc`, `acknowledgedAtUtc`, `attempts`, `deferredByCombatId`, `digestId`.

`relatedEntity` — `{kind, id, label?}` с kind из §2.2. Не `type`.

`quest.timer` — только authored `timerId`; AI не отменяет; `action` удалён. Таймер — набор строк `ScheduledNotification`, не отдельная state machine.

---

## 9. Migrations

### 9.1 Version registry

| Объект | Поле | Значение | Owner |
|---|---|---|---|
| SQLite schema | `PRAGMA user_version` | `2` | SHELL |
| Snapshot | `GameSnapshot.schemaVersion` | `2` | SHELL/ARCH |
| WorldConfig | `schemaVersion` | `1` | WORLD |
| Memory record | `schemaVersion` | `1` | MEM |
| GameClock | `version` | `1` | NOTIF |
| MerchantState | `priceVersion` | monotonic, не schema | TRADE |
| Content | `EncounterDefinition.version`, `MerchantDefinition.version` | authored | CONTENT |

`snapshotVersion`, `campaignRevision`, `CampaignState.revision` — retired. Пять независимых «v2» запрещены.

### 9.2 Один ordered plan v2

Owner: SHELL. Reviewer: ARCH. Один файл `src/storage/migrations.ts`, одна запись `version:2`.

Порядок внутри v2:

1. Backup `game.db.bak-v2-<timestamp>`; `PRAGMA integrity_check`; restore при ошибке.
2. `campaigns` (`id`, `name`, `status`, `created_at`, `updated_at`, `ended_at`, `deleted_at`, `purge_after`).
3. `campaign_id` в `events`, `snapshots`, `journal`, `npcs`; backfill legacy `campaign-legacy`; индексы `(campaign_id, created_at)`.
4. `chat_messages` (`id`, `campaign_id`, `session_id`, `role`, `text`, `addressed_json`, `suggestions_json`, `created_at`, `seq`); индекс `(campaign_id, seq)`.
5. `npc_secrets` (`id`, `npc_id`, `campaign_id`, `text`, `visibility`, `source`, `revealed_at`, `created_at`); перенос `npcs.secrets_json`; `secrets_json` не читается в snapshot.
6. Memory: `quests`, `campaign_facts`, `session_chronicles`, `memory_proposals`, `memory_revisions`, `memory_fts`; расширение `journal`/`npcs` (`stable_key`, `source`, `visibility`, `importance`, `status`, `revision`, `locked_fields`, `deleted_by_player`, `origin_directive_id`, `updated_at`).
7. Trade: `trade_ledger` (`offer_id UNIQUE`, `merchant_id`, `direction`, `status`, `total_cp`, wallet/merchant after, payload, created_at).
8. Destructive: `inventory_ledger` (`command_id UNIQUE`, `directive_id`, `kind`, `item_id`/`amount_cp`, `before_json`, `after_json`, `reason`, `policy`, `created_at`).
9. Notifications: `scheduled_notifications` (все поля §8.5), индексы `(status, due_game_minute)`, `(session_id, dedupe_key)`, `(status, due_at_utc)`.
10. Combat history: `combat_results` (`result_id UNIQUE`, `combat_id`, `campaign_id`, `outcome`, `payload_json`, `created_at`); P1-таблица, но входит в v2, чтобы не плодить v3.
11. Индексы/constraints; `PRAGMA user_version=2`; orphan-check; FTS rebuild; migration report (counts, redactions).

Требования:

- Транзакционно; повторный запуск идемпотентен; `user_version > 2` — fail-closed typed error.
- Один `tests/storage/migrations-v2.test.ts`: v1 fixture с journal/NPC/secrets; повторный запуск; inject-failure на каждом шаге; restore; future version.
- Никакая другая задача не добавляет «свою v2»; новые таблицы — только сюда или в v3+ с новым owner sign-off.

### 9.3 Legacy secrets cleanup

- `npcs.secrets_json` → `npc_secrets` (`visibility='secret'`, `source='seed'`, `revealed_at=null`).
- Удалить `secrets` из `snapshots.state_json`; Zod strip + явная очистка при upgrade.
- Удалить `secrets` из `events.payload_json`, если ключ присутствует; audit-count без текста.
- `NpcCard.secrets` отсутствует в shared-контракте; IPC-схема не содержит.
- Чат не переписывается семантически: если секрет уже был показан игроку, это история; но structured secret fields из БД удаляются. Тест `SECRET_MARKER` проверяет snapshot/IPC/prompt/logs, не пользовательский текст.
- Backup до миграции содержит старые байты; это документируется. После purge/backup rotation старые копии удаляются.

### 9.4 Snapshots/events/chat

- Snapshot — источник состояния; `schemaVersion=2`; lazy upgrade v1: legacy «Осколки короны», `hardcore=false`, `campaign.status=active`, `stage=act-1`.
- Events получают `campaign_id`; payload не содержит секретов и raw AI.
- Chat — отдельная таблица, не в snapshot; лимит текста 1–4000, addressed ≤8, suggestions ≤3×200; UI грузит последние 200, экспорт — все.
- Notifications/ledgers — отдельные таблицы; не в snapshot.
- Backup/export: world/state/character/companions/journal/npcs/chat/ending/milestones; без API key/headers/settings.

---

## 10. Dependencies и estimates

### 10.1 Исправленный цикл

- **C7-01** (`CombatWindow` shell) зависит только от `C0-03` (и `C7-02` больше не Dependency).
- **C7-02** (layout 1366/1280/ToM) зависит от `C7-01`.
- `C7-07` (setup) зависит от `C4-05`, `C1-06`, `C9-01`; не создаёт цикл.
- `C8-01` зависит от `C0-02`; `C8-03` — от `C8-01/C8-02/C0-06`; cycle нет.

### 10.2 Один WBS / дедупликация

| Компонент | Каноническая задача | Дубли, которые становятся ссылками |
|---|---|---|
| Death saves | `C9-02` | `W4` death-saves, `C9-03` |
| WorldConfig/CampaignState | `W0` | `C9-01`, `C1-06` |
| Prompt compiler | `W3` | `C8-02`, AI §4.3b/4.6 |
| Hardcore UI | `C9-06` + `W5` (разные экраны, один flow) | `C9-07`, `C7-08` hardcore variant |
| Test harness | `H0–H4` | `C-test-hook`, `T-test-hook` |
| E2E harness | `C7-10` | `W7`, `T6-09`, `H3` |
| AI envelope/validator | `A0-01/02` (новый, main/AI) | `C8-01…C8-03`, `T5-01`, `N6-01/02`, `CM-18` |
| Migration v2 | `S0-01` (SHELL) | `C0-08`, `T2-04`, `N3-01`, `CM-04`, `W1` |
| Rarity frame | `T-rarity-frame` | `T6-03`, `T6-05` |

Оценки дублей не суммируются. `A0-01/02` и `S0-01` — новые канонические ID; остальные документы ссылаются на них.

### 10.3 Арифметика

Исходные P0 из документов (dev-days, без ревью):

| Подсистема | P0 pd (doc) | После дедупа | Комментарий |
|---|---:|---:|---|
| Combat | 135–155 | 120–140 | убраны death saves/hardcore UI/test hooks/E2E дубли |
| Trade | 30 + 4 generator = 34 | 30–34 | generator elevated P0; `priceAdjust`/theft consequences outside |
| Notifications | 15 | 13 | AI envelope/validator вынесен в `A0` |
| World | 33 | 28 | W1/W4/W5 пересекаются с combat/migration |
| Memory | 42 | 36 | auto-player-visible, secrets уже в контракте, одна миграция |
| Harness | 6.5 | 5 | одна песочница, без `testTradeStore` |
| AI contract/validator | spread | 6–8 | `A0-01/02`, proposal store |
| Integration/E2E/release | spread | 10–12 | один E2E harness |
| **Итого** | **265–286** | **228–255** | +15% buffer → **262–293** |

Вывод:

- Полный P0 — **не 2–3 месяца**, а **~4,5–5 месяцев** на 3 разработчиках (60 productive pd/мес). 2–3 месяца — это V1, не полный P0.
- 4-недельный план — **V0+**, не P0. Он не включает торговлю, пуши, память, hardcore delete, босса, AoE/LOS.
- Trade: 34 pd; 2 разработчика = **17 рабочих дней**, 3 = **11–12 дней**. «10 дней × 2 = 20 pd» неверно для полного состава. Минимальный trade-срез V1 — 28 pd (без priceAdjust, theft consequences, history, части a11y) = **14 рабочих дней** на 2 разработчиках.
- Notifications: 15 pd P0; MVP 12,75 pd; AI envelope уже учтён в `A0`.

### 10.4 V0 / V1

**V0 — 1–2 недели, 10–15 pd, 2–3 разработчика.** Один мир, один бой, один AI-оффер:

1. `WorldConfig` + `CampaignState` + `GameSnapshot.schemaVersion=2`; `hardcore=false`.
2. `encounter.start` → validator → confirm → `GameService.startCombat` (setup) → begin → move/attack → `CombatResult` → result card.
3. Один authored encounter `goblin-ambush`, карта `forest-road`, 3 врага; без босса.
4. `TestSessionService` из Settings: тот же бой в песочнице, без save/journal/NPC/AI.
5. Contract/migration/state tests + один E2E.
6. Loadout tiers и rarity frame можно включить в V0, если успевают; иначе V1.
7. **Не входит:** торговля, пуши, память, hardcore death/delete, boss, AoE/укрытия/LOS.

**V1 — релизный минимум Phase 6, 110–135 pd, 10–12 недель на 3 разработчиках:**

- V0 целиком.
- Hardcore: death saves, `ending`, `campaign.end`, final screen, delete cancel/confirm (soft + undo).
- Мирта + `trade.open`/`offer`, buy/sell, haggle, atomic commit, `TradeQuote`/`Transaction`.
- Generated stock для authored template + `qualityTier`; `common/uncommon/rare`.
- `notification.push` на game clock + combat deferral; `quest.timer` authored.
- Memory auto player-visible journal/NPC/fact + approve для quest status; secrets main-only.
- World prompt compiler в main; `WorldConfig`/`CampaignState` в snapshot.
- Loadout tiers; rarity frame; test harness; 1366×768 и 1280×720; E2E.
- **Не входит:** `priceAdjust`, destructive-команды, very-rare/legendary generated pool, OS/real push, AI epitaph, boss/legendary/lair, AoE/LOS, full tactical combat, editor, second campaign.

**Full P0** добавляет: boss + phases, AoE/cover/LOS, 8–10 архетипов, morale/legendary/lair, priceAdjust, destructive, OS/real push, very-rare/legendary stock pools, полный W6/W8, bulk memory actions, полировку.

Что режется в первую очередь при красном статусе:

1. generated `very-rare`/`legendary` → authored only; contract остаётся.
2. `priceAdjust` → disabled; haggle остаётся.
3. destructive → union/validator остаётся, UI/ledger — P1.
4. AI epitaph → шаблон.
5. combat tactical P1 (AoE/LOS/morale/boss) → ToM/grid только.
6. notifications real/OS → in-app only.
7. memory AI facts → journal/NPC only.

Не резать: atomic commit, idempotency, host price/stock, allowlist, secrets boundary, migration, no-save sandbox, hardcore delete safety.

---

## 11. Новые фичи и их место в контракте

### 11.1 Loadout tiers (P0)

`CharacterBuildInput.loadoutTier` — новый канонический вход создания персонажа. Tier выбирается в CharacterBuilder; main резолвит предметы и золото из `src/content/loadouts.ts`; renderer не присылает статы/цены.

```ts
type LoadoutTier = 'pauper' | 'commoner' | 'adventurer' | 'veteran' | 'lord'
```

| Tier | Содержимое (инварианты) | Золото |
|---|---|---:|
| `pauper` | ровно 1 кинжал; без брони, без набора | 0 gp |
| `commoner` | 1 простое оружие, 2 mundane gear/tool предмета; без магии | 5 gp |
| `adventurer` | class default kit (PHB starting equipment) | 15 gp |
| `veteran` | adventurer kit + одно martial-улучшение (shield или better mundane armor/weapon), допустимое proficiencies | 50 gp |
| `lord` | полный mundane set: weapon + armor + shield (если proficient) + pack + 5 tools/gear | 100 gp |

Правила:

- Только `ItemRarity='common'`, `properties.magic !== true`; никаких magic items, potions of healing, scrolls, wondrous items.
- Набор учитывает proficiencies класса; если martial item недоступен — safe mundane замена.
- `equipmentIds` — legacy/import-only; новый UI присылает только `loadoutTier`. Если пришли оба, main игнорирует `equipmentIds` для нового персонажа; для импорта — валидирует подмножество tier.
- `loadoutTier` default `adventurer` только для старых клиентов; новый UI обязан выбрать tier.
- Тесты: 5 tiers × 12 классов; exact gold; no magic; no proficiency violation; deterministic; existing characters unchanged.

`PRODUCT DECISION`: exact middle-tier gold (`5/15/50 gp`) и item counts — безопасный default; item ids утверждает контент-owner. `pauper` и `lord` зафиксированы пользователем.

### 11.2 Destructive: ровно три (P0 contract, P1 delivery)

- Разрешены только `inventory.break`, `inventory.confiscate`, `currency.take`.
- Никаких `inventory.delete/remove/set`, `hp.*`, `stat.*`, `position.*`, `condition.*`, `xp.*`, `resurrect`, `campaign.end`, `world.delete`.
- `destructivePolicy: auto|confirm|disabled`, default `confirm`; `auto` только для мелких потерь; крупные (equipped, rare+, ≥50 gp, ≥25% кошелька, всё золото, последний weapon/armor, quest item, `destroyed`) — всегда confirm.
- Один destructive за сцену, ≤3 за сессию; `idempotencyKey`; audit `inventory_ledger`.
- `inventory.break`: `broken` оставляет строку, снимает equipped, engine пересчитывает AC/атаки; `destroyed` удаляет одну единицу/стак; quest/last item → `protected-item`.
- `inventory.confiscate`: qty ≤ owned; recipient — audit/relationship; не меняет инвентарь NPC; merchant recipient может увеличить stock по catalog id.
- `currency.take`: `amountCp` 0…balance; `> balance` → `insufficient-funds`; всё золото → confirm; canonical `fromCp`; audit before/after.
- AI не называет суммы/количества в narration; карточка показывает цифры.
- Delivery: P1. В V1 union/validator уже отклоняет любые другие destructive и не включает AI destructive UI; security boundary закрыт.

### 11.3 Rarity frame (P0)

См. §6.7. Контракт: `ItemRarity`, `Item.rarity?`, `TradeGood.rarity`, `RarityFrame`. P0 — рамка и доступность; P1 — анимации/свечение, лут, legendary-полировка.

---

## 12. P1 dispositions

| ID | Решение | Owner |
|---|---|---|
| P1-01 | `testTools=false` default; compile-time dev/QA override; release CI проверяет false; один `features.ts`. | QA/SHELL |
| P1-02 | `merchantTiers.ts` — единственный источник bounds/count/stock/markup; AI §3.4a только презентация; trade-таблица канон. | TRADE |
| P1-03 | Одна таблица лимитов (Appendix A.4): greeting 280; qty 1–99; max directives 3; `featuredGoodIds` удалён из AI. | AI/TRADE |
| P1-04 | Test harness использует `setup` через core `startCombat`; никакого `autoBegin` в public intent; `C7-07` — setup UI. | COMBAT/QA |
| P1-05 | C7-01 зависит только от C0-03; C7-02 — от C7-01. | COMBAT |
| P1-06 | Оценки пересчитаны (§10.3); 4 недели = V0; 2–3 месяца = V1. | ARCH |
| P1-07 | Один WBS/ownership (§10.2); дубли — ссылки; суммы после дедупа. | ARCH |
| P1-08 | Priority matrix: generator P0; priceAdjust P1; memory auto P0 (user); notifications P0; AI finale narration P0 / AI epitaph P1; test hooks combat P0 / trade sandbox P1. | ARCH |
| P1-09 | Normal death → `ending`; `character.create` разрешён из `ending` при `hardcore=false`; `campaign.end` — только по выбору. | WORLD/COMBAT |
| P1-10 | Все few-shot примеры прогнать через схему; id — существующие content ids (`goblin-ambush`, `merchant-mirta`, `potion-of-healing`); `tpk` exact; AI critical убрать; timers только с allow. | AI |
| P1-11 | Один glossary/API registry (Appendix A): `campaign.delete`, `journal.upsert`, `npc.upsert`, `trade.price-adjust`, `CampaignService`, `MemoryService`. | ARCH |
| P1-12 | `difficulty` — engine-scaling; AI видит только label, не HP/AC/числа; world §1.5/§5.4 и AI §4.3a/§4.6 согласованы. | WORLD/AI |
| P1-13 | Один prompt pipeline: `worldPrompt` (system/world block) → `DirectorContextBuilder` (user context); budgets в Appendix A.4; один owner — W3. | WORLD/AI |
| P1-14 | Memory enum: `QuestStatus` 5 значений; `FactKind` 6; `source` 4; `visibility` 3; AI только `player`. | MEM |

---

## 13. Contract freeze checklist

Порядок обязателен. Никакой документ не «побеждает» freeze.

| # | Объект | Owner | Что сделать | Gate |
|---:|---|---|---|---|
| 1 | `docs/phase-6-contract-freeze.md` | ARCH | Подписать freeze; зафиксировать 12/12 P0. | sign-off |
| 2 | `src/shared/contracts.ts`, `src/shared/ai.ts`, `src/shared/features.ts` | ARCH | Внести `AiDirectorResponse`, `AiDirective`, `WorldConfig`, `CampaignState`, `GameSnapshot.schemaVersion`, `CombatResult`, `TradeQuote/Transaction`, `ScheduledNotification`, `MemoryRecord`, `ItemRarity`, `LoadoutTier`; убрать legacy-поля §3.6; `testTools=false`. | typecheck + contract fixtures |
| 3 | `docs/phase-6-ai-director.md` | AI | §2 один envelope; §3 union; убрать `encounterOffer`/fallback cards/`memory[]`/secrets/critical/clock/`merchantRarity`/`theme`/`featuredGoodIds`/`quest.timer.action`; §4.1 renderer trust; §3A memory schema; §13 testTools; §10 examples через схему. | grep legacy = 0; fixtures pass |
| 4 | `docs/phase-6-combat-backlog.md` | COMBAT | C8 — envelope/validator; C9 — lifecycle/delete/outcomes; C7-01/C7-02 deps; C-test-hook → main sandbox; `combat.start` не публичный; G7 outcome enum; §0.3/§1.3/§6 kill criteria. | contract/E2E matrix |
| 5 | `docs/phase-6-trade-backlog.md` | TRADE | §1 `merchantTemplateId`+`qualityTier`; `merchantInstanceId`; T-rarity-02 P0; `priceAdjust` P1 one model; `TradeQuote` vs `Transaction`; greeting 280; qty 1–99; `featuredGoodIds` не AI; `T-test-hook` main sandbox; rarity frame P0; 6/20/30. | trade contract tests |
| 6 | `docs/phase-6-notifications-backlog.md` | NOTIF | N6-01 один envelope; enum low/normal/high/critical; AI ≤high/no clock/no critical; relatedEntity.kind; AI limits; `quest.timer` без cancel; storage limits. | notification fixtures |
| 7 | `docs/phase-6-world-setup-backlog.md` | WORLD | §1.1/§1.7 canon; §0.8 AI not writer; §3.1 renderer trust; §4.2 state machine; §5.2 `schemaVersion`; §5.3 AI proposes/service writes; W4/W5 delete/undo; W1 migration ref. | world schema/migration tests |
| 8 | `docs/phase-6-campaign-memory-backlog.md` | MEM | §2.4 visibility/source; §2.6 no secrets; §3.2 directive fields; §3.3 no secrets/attitude; §4.3 auto/confirm matrix; CM-18/CM-25 (auto player-visible P0, quest status confirm); §11 blockers resolved; enum P1-14. | memory/secret tests |
| 9 | `docs/phase-6-test-harness.md` | QA | D1/D2 main sandbox; `testTools=false`; no `testTradeStore`; combat `setup` via core; trade preview P0/sandbox P1; no real save; Settings-only; H5/H6 update. | no-save E2E |
| 10 | `docs/phase-6-combat-plan.md`, `docs/ui-reference.md` | ARCH/UI | combat-plan: AI-only, envelope, no manual start, estimates V0/V1; ui-reference: «В корзину», rarity frame, loadout tier selector, размеры не контракт. | doc review |
| 11 | Contract test set | QA | `directorEnvelope`, `directorDirectives`, `worldConfig`, `campaignState`, `combatOutcome`, `tradeQuote`, `notification`, `memory`, `migration-v2`, `testHarness`, `noSecrets`. | CI green |
| 12 | Re-review | REVIEW | Проверить §1 (12 P0), §12 (14 P1), §13 (checklist) и Appendix A; вернуть PASS WITH FIXES/PASS. | verdict |

Условия снятия BLOCK:

- [ ] Пункты 1–11 выполнены; каждый owner подтвердил свой документ.
- [ ] Один migration plan и один owner (`SHELL`); нет второго `user_version=2`.
- [ ] Одна authorization matrix (§5.3) и один AI validator; нет второго конверта.
- [ ] Один id/glossary registry (Appendix A); нет `world.delete`/`merchant.adjustPrice`/`memory[]`.
- [ ] Оценки §10.3 приняты; 4-недельный и 2–3-месячный планы помечены как V0/V1, не P0.
- [ ] Contract tests (пункт 11 §13) зелёные или имеют owner/дату.
- [ ] Reviewer снял BLOCK.

---

## 14. PRODUCT DECISIONS (не блокируют контракт)

Это defaults, выбранные безопасно. Их можно изменить продуктовым решением, но не в коде без обновления freeze.

| ID | Вопрос | Default | Почему безопасно |
|---|---|---|---|
| PD-1 | Точные gold/items для `commoner`/`adventurer`/`veteran` | 5 / 15 / 50 gp; item counts из §11.1 | Не меняет pauper/lord; контент-owner может уточнить ids |
| PD-2 | Включать `very-rare`/`legendary` generated stock в V1 | Нет, только `common/uncommon/rare` | Нет пула 17–20 legendary; контракт готов |
| PD-3 | `priceAdjust` и destructive в V1 | Нет; P1 | Ядро торговли/боя работает без них; security boundary закрыт |
| PD-4 | `hostFallback` при AI offline | Нет в V1; P1 default off, gated `combatPolicy != disabled` | AI-only; нет обхода policy |
| PD-5 | Delete normal `ended` кампании | Разрешён в опасной зоне; hardcore death — основной путь | Не автоматически; backup/undo |
| PD-6 | GM/spoiler UI | Нет в MVP; `gm` main-only | Игрок — единственный пользователь; утечка исключена |
| PD-7 | Auto memory для player-visible | Да, default auto | Требование пользователя; секреты/quest status — confirm |
| PD-8 | `defeat` vs `tpk` | `defeat` = PC живы, цель проиграна; `tpk` = все PC мертвы | Убирает двусмысленность result screen |

---

## Appendix A. Canonical names / ids

### A.1 Services

| Канон | Не использовать |
|---|---|
| `GameService` | `worldService` |
| `CampaignService` | `worldService`, `CampaignMemoryService` |
| `TradeService` (thin service over `src/core/trade`) | `merchantService` |
| `SchedulerService` | `notificationService` (как владелец таблицы) |
| `MemoryService` | `CampaignMemoryService` |
| `ProposalStore` | `pendingStore` |
| `TestSessionService` | `testTradeStore`, `testCombatStore` |
| `AiDirectorService` | `aiService` для директив (aiService — только provider/narration) |

### A.2 Intents / commands

| Канон | Слой |
|---|---|
| `combat.start` | internal `ServerIntent` only; требует `sourceDirectiveId` |
| `combat.begin`, `combat.place-token`, `combat.move`, `combat.attack`, `combat.next-turn`, `combat.end` | player/engine intent |
| `trade.commit`, `trade.haggle`, `trade.steal` | player intent |
| `trade.open`, `trade.offer`, `trade.price-adjust` | director intent |
| `notification.schedule` | internal director intent |
| `quest.timer.start` | internal director intent |
| `inventory.break`, `inventory.confiscate`, `currency.take` | director intent, ровно три |
| `journal.upsert`, `npc.upsert`, `quest.upsert`, `campaign.fact.upsert` | memory director intent |
| `campaign.start`, `campaign.advance-stage`, `campaign.milestone.complete`, `campaign.end`, `campaign.delete`, `campaign.restore`, `campaign.purge` | `CampaignCommand`, main only |

### A.3 Ids

- Authored content ids — существующие строки контента: `goblin-ambush`, `crown-guard`, `merchant-mirta`, `potion-of-healing`, `torch`, `hempen-rope`, `explorers-pack`.
- Generated merchant: `mi_<16 hex>`.
- `turnId`: `turn-000042`.
- `directiveId`: `<turnId>:<index>`.
- `proposalId`: `turnId`.
- `offerId`, `resultId`, `notification.id`: UUID v4.
- Memory `stableKey`: `type:scope:slug`.
- `relatedEntity.kind` — enum §2.2; не `type`.

### A.4 Canonical limits

| Объект | Лимит |
|---|---|
| `narration` | 80–1800 |
| `addressed` | 0–8 |
| `suggestions` | 0–3 × 3–90 |
| `directives` | 0–3 |
| world block | ≤1600 chars |
| campaign block | ≤400 chars |
| system prefix | ≤2600 chars |
| user context | ≤3k tokens |
| memory + quests/npcs | ≤1200 tokens |
| output | ≤1k tokens |
| total request | ≤6.5k tokens |
| `encounter.reason` | 1–200 |
| `trade.open.greeting` | 1–280 |
| `trade.offer.lines` | 1–8 |
| `trade.offer.qty` | 1–99 |
| `priceMultiplier` | 0.85–1.15 step; 0.80–1.20 cumulative |
| `expiresInMinutes` | 1–720 game min |
| `notification.title` | 1–80 |
| `notification.body` | 1–500 (AI); storage max 1000 |
| `notification.delayMinutes` | 0–43200 |
| `notification.push` per response | 1 |
| `quest.timer` per response | 1 |
| memory directives per response | 3 |
| new journal per response | 1 |
| new NPC per response | 1 |
| new facts per response | 2 |
| journal body | 4000 |
| npc notesAppend | 2000 |
| quest objective | 500 |
| fact body | 1000 |
| destructive per response | 1 |
| destructive per scene | 1 |
| destructive per session | 3 |
| pending domain proposal per domain | 1 |
| domain card TTL | 10 real min |
| memory proposal TTL | 7 days |
| pending notifications | 5 |
| AI pending notifications | 5 |
| AI pushes per game day | 10 |
| critical pending | 1 |

---

## Appendix B. Contract test matrix (must exist)

| Test | Проверяет |
|---|---|
| `tests/ai/directorEnvelope.test.ts` | one envelope, turnId/seq, sizes, mixed batch, legacy fields rejected |
| `tests/ai/directorDirectives.test.ts` | all 13 directive types, strict unknown fields, limits, allowlist |
| `tests/ai/noAiMutation.test.ts` | AI response does not change snapshot except via service; delete/end absent |
| `tests/ai/noSecrets.test.ts` | `SECRET_MARKER` absent from prompt/snapshot/IPC/logs |
| `tests/content/worldConfig.test.ts` | WorldConfig/Draft strict, enums, hardcore default/ack |
| `tests/core/campaign.test.ts` | CampaignState/stage/ending/outcomes, normal vs hardcore |
| `tests/core/combatOutcome.test.ts` | 6 outcomes + mapping, result idempotency |
| `tests/core/tradeQuote.test.ts` | quote vs transaction, stale, accepted immutable, formula/floor |
| `tests/core/merchantTiers.test.ts` | one matrix, all tiers, Mirta authored exception |
| `tests/content/loadouts.test.ts` | 5 tiers × classes, no magic, exact gold, proficiencies |
| `tests/notifications/notificationContract.test.ts` | clock/priority/AI limits/deferral/catch-up |
| `tests/memory/memoryContract.test.ts` | visibility/source/auto/confirm/player-owned/tombstone |
| `tests/storage/migrations-v2.test.ts` | one v2, backup/rollback, secrets cleanup, future fail-closed |
| `tests/test-harness/sandboxNoSave.test.ts` | no storage/AI/journal/NPC/ledger changes |
| `tests/e2e/ai-combat.spec.ts` | AI offer → confirm → setup → battle → result |
| `tests/e2e/trade.spec.ts` | AI open → quote → commit → receipt; stale/duplicate |
| `tests/e2e/hardcore-delete.spec.ts` | death → ending → ended → delete/undo/purge |
| `tests/e2e/test-tools.spec.ts` | Settings-only, flag off, no real save |
| `tests/e2e/rarity-frame.spec.ts` | one asset, 5 frames, aria labels, no icon copies |

---

## Appendix C. Definition of Done для freeze

- 12/12 P0 имеют одно решение, owner и acceptance.
- 14/14 P1 имеют disposition.
- Нет P0-строки с «или/или».
- Один AI envelope, один WorldConfig/CampaignState, один migration plan, один test harness, один hardcore lifecycle, один notification clock/priority, один trade priceAdjust, один rarity enum.
- Все старые имена либо удалены, либо объявлены alias-only.
- Оценки пересчитаны; V0/V1 определены; полный P0 не называется 4 неделями.
- BLOCK снимается только после checklist §13 и re-review.
