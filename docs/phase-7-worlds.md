# Phase 7 — Worlds & Heroes

Дата: 2026-11-21. Статус: **план, код не начат**. Решения пользователя учтены; Phase 6 docs и код не меняются. Перед реализацией — freeze-amendment и G0. Область: миры, герои, личная память, компания, чат, смерть/наследник, hardcore.

## 1. Domain model

Миров много; один `activeWorldId`. У мира свои герои, чат, компании и память. Личные данные — по `heroId`, чат — по `worldId`. `WorldConfig.id`=`World.id`=`campaignId`; `campaigns` — storage-имя мира (FK v2).

| Сущность | Ключ | Владелец | Состав |
|---|---|---|---|
| `World` | `worldId` (legacy `campaign-legacy`) | общий | config, shell, `activeHeroId`, lifecycle, hardcore |
| `WorldShell` | `worldId` | общий | `CampaignState`, clock, публичные флаги; без личной памяти |
| `WorldChat` | `worldId` | мир | full history + recap |
| `Hero` | `heroId` (legacy `hero-legacy`) | игрок | profile, sheet, status, predecessor |
| `HeroProfile` | `heroId` | герой | имя, портрет, species/class/level, bio |
| `PersonalKnowledge` | `heroId + type + stableKey` | герой | journal/notes, quests, NPC knowledge, location/faction facts, chronicles |
| `Company` | `companyId` | герой | capacity, состав |
| `Companion` | `companionId` | герой | `templateId`, source, sheet, profile, status |

Правила:

- `activeWorldId` — один; switching загружает snapshot; миры не делят героев, чат, компании, память.
- Один active hero: `active_hero_id` + partial unique; смена — транзакция. Без hero `GameSnapshot` не строится; `WorldOverview`/`List` — выбор.
- `heroId` — ключ владения; `CharacterSheet.id` — боевой id (`heroId` у новых, alias у legacy). `stableKey` уникален в `(heroId, type)`; глобальные unique запрещены.
- `GameSnapshot v3` — проекция active world+hero: `worldId`, `heroId`, `heroProfile`, `companyId`. Чужих героев/миров/памяти нет; `WorldChat` — отдельно.
- Наследник non-hardcore получает всё: level/XP, items, gold, loadout, company, journal, notes, quests, NPC knowledge, facts, chronicles, revealed. Новый `heroId`/sheet; копия/перенос атомарно. Чат мировой, не копируется; видит full + recap.

Видимость:

| Данные | Игра | AI | Snapshot | Другие |
|---|---|---|---|---|
| `WorldShell` | сводка | публичная проекция | да | сводка |
| `WorldChat` | full | recent+recap | отдельная | этот мир |
| `HeroProfile` | active | да | да | card-summary |
| `PersonalKnowledge` | владелец | владелец | `player/active` | нет |
| `Company` | владелец | active состав | владелец | card-summary |
| `npcs` | да | да | да | да |
| `npc_secrets` | нет | только revealed | нет | нет |
| `hero_npc_revelations` | владелец | revealed | владелец | нет |

`npc_secrets` — мировая тайна, main-only. Знание героя — ссылка `hero_npc_revelations`, не текст. `NpcCard` = публичная карточка + knowledge active hero; `attitude` личный. Наследник получает revealed; нераскрытые скрыты. `visibility=secret|gm` не пересекает IPC.

## 2. Migration v3

Одна forward-only миграция `user_version=3`, owner SHELL: backup, integrity, транзакция, fail-injection, future fail-closed. Отчёт — counts; секреты/journal/prompt в логи не попадают.

| Объект | Изменение v3 |
|---|---|
| `campaigns` | `world_config_json`, `hardcore`, `active_hero_id`, `archived_at`; много миров; `activeWorldId` в settings |
| `campaign_state` | world shell; `world_events_json` (публичные) |
| `heroes` | `id`, `world_id`, `status`, `profile_json`, `predecessor_hero_id`, даты |
| `companies`/`companions` | `company_id`, `hero_id`, `capacity`; companion: `template_id`, `source`, `status`, `display_json`, `profile_json`; sheet — в snapshot |
| personal tables | `journal/quests/facts/chronicles/memory_records` + `hero_id`, `origin_hero_id`; unique `(hero_id, stable_key)` |
| NPC | `npcs` — публичная карточка; `hero_npc_knowledge` (`hero_id`, `npc_id`, attitude, notes, goals/fears, `last_seen`, unique); `npc_secrets` — world-only |
| revelations | `hero_npc_revelations(hero_id, secret_id, revealed_at)`; старый `npc_secrets.revealed_at` → ссылка legacy-героя |
| chat | `chat_messages`: `campaign_id` (=worldId), **без `hero_id`**; `world_recaps(world_id, through_seq, text)` |
| events/snapshots | `hero_id`; lookup — `latestByWorld(worldId)` |
| proposals | `memory_proposals/revisions` + `hero_id`; pending истекают |

Legacy mapping:

1. `campaign-legacy` — первый world; config из последнего snapshot, иначе `LEGACY_WORLD_CONFIG`; `hardcore=false`; `activeWorldId=campaign-legacy`.
2. `character` → `hero-legacy`; profile из sheet; `companions` → `company-legacy`; personal-строки получают `hero_id='hero-legacy'`.
3. `npcs` разделяются: публичная карточка, attitude/notes/goals/fears/lastSeen → `hero_npc_knowledge`; старые колонки не удаляются (P1 cleanup).
4. `npc_secrets` не копируются в snapshot; раскрытые → `hero_npc_revelations`, текст — в `npc_secrets`.
5. `chat_messages` — world-scoped, привязка `campaign-legacy`; никакого hero_id/копирования чата.
6. `GameSnapshot.schemaVersion=3`; старый snapshot парсится с legacy-героем; новые миры — новые строки `campaigns`; повтор идемпотентен.

Проверки: v2 fixture с journal/NPC/секретами/companions/чатом → v3 без потерь; rollback при inject-failure; `>3` reject; один `user_version=3`; `SECRET_MARKER` отсутствует в snapshot, отчёте, events, логах.

## 3. UI: world switcher, wizard, hero selection

**World switcher.** Topbar-dropdown + «Миры»: имя, жанр/тон, длина, hardcore, heroes, last played, статус active/archived/ended. Действия: switch/create/archive; switch сохраняет snapshot, меняет `activeWorldId`; миры не смешиваются. Active мир не архивируется напрямую — сначала switch; архивный при открытии разархивируется. В бою switch disabled. 1366: switcher в topbar, 2–3 карточки без скролла.

**Wizard** — полноэкранный.

| # | Шаг | Поля |
|---|---|---|
| 1 | Мир и тип игры | имя, genre/custom, регион, описание; тип = жанр |
| 2 | Сюжет и цель | goal preset/custom, success/failure, custom 20–300 |
| 3 | Тон и предпочтения | tone, notes, difficulty, lines/veils; предупреждения |
| 4 | Длина | 4 карточки; сессии/акты/этапы/финал |
| 5 | Hardcore | toggle off, warning, чекбокс, «что удаляется»; preview=runtime |

Hardcore: default `false`, после старта не меняется; старт disabled без ack. Черновик — `localStorage` только поля; ack сбрасывается, `seed/id` не хранятся. 1366×768: `min(1040px,100vw-32px)`, шаги 220 px + контент, footer 64 px; 1280×720 те же правила; ≤1024 — прогресс сверху. `main`, `ol[aria-current]`, radio-карточки, `aria-live`, focus-visible, 44 px, reduced-motion. После создания мир active, открывается hero selection.

**Hero selection.** Заголовок: имя мира, жанр/тон, длина, hardcore, статус, active hero, «Назад к мирам». Карточки: портрет, имя, species/class/level, HP/AC, last played, company count, status; 1366 — 3, 1024 — 2. Dead/archived — summary; журнал закрыт до наследования. Действия: «Продолжить», «Создать героя», «Создать наследника», «Финал/Архив». Company: active hero, роли, capacity, «пусто». Successor — только non-hardcore + dead: preview всего (level/XP, items, gold, loadout, company, journal, knowledge, revealed, full chat + recap), новый `heroId`/sheet, confirm; идемпотентен. Hardcore: successor нет; death screen — export/delete.

## 4. AI session builder и `companion.add`

Renderer присылает только `playerIntent`; `worldId`/`heroId` берёт main. Renderer не выбирает чужой мир/героя.

```
WorldShell + WorldChat(recent+recap) + Hero + Company
  → PersonalKnowledge(heroId) → WorldPromptCompiler → provider → validator
```

| Блок | Содержимое | Бюджет |
|---|---|---|
| world | жанр, тон, цель, длина, boundaries, hardcore | ≤1600 символов |
| shell | stage, milestones, public events, clock | ≤400 |
| chat | последние N мира + recap; full — в UI | user ≤3k токенов |
| hero | имя, species/class/level, HP/AC/conditions, цели | user |
| company | active companion: имя, роль, personality; без sheet | user |
| memory | journal/notes, quests, NPC knowledge, facts, chronicles; `player/active`, top-N | ≤1200 токенов |

Память — `heroId`; chat — `worldId`; repository без scope не проходит тест. Чужие миры/герои, unrevealed secrets, `gm` и скрытая правда в prompt не входят. Нет hero → `no-active-hero`; нет world → `no-active-world`; provider не вызывается. In-flight AI после смерти/смены героя/мира отбрасывается по `worldId`/`heroId`/`revision`.

`companion.add` — **solo** domain-указание в единственном envelope:

```
{ type:'companion.add', templateId:string, npcId?:string, reason:1..200 }
```

- `templateId` — только из `allow.companionTemplates` (authored sheet/level/role/portrait); `npcId` — из известных герою NPC/сцены.
- Запрещены `name`, `stats`, `level`, `hp`, `ac`, `inventory`, `currency`, `loyalty`, `controlMode`, `tactics`, `portrait`, `sheet` → `invalid-schema`; AI не создаёт статы.
- Batch: одна директива, без encounter/trade/notification/memory; в бою/смерти — `policy-denied`.
- MVP: `companionPolicy=confirm`; карточка с именем/ролью/причиной/портретом; decline no-op. `auto` — P1.
- Проверки capacity/duplicate/level/combat. Confirm → `CompanyService.addCompanion(heroId, templateId, sourceDirectiveId)`; sheet собирает main, event/snapshot/receipt. AI не пишет в БД.
- Ошибки: `unknown-id`, `company-full`, `duplicate-companion`, `policy-denied`, `no-active-hero`.

## 5. Death / successor / hardcore

```
Hero:  draft → active → dead
World: setup → active ↔ archived → ending → ended → deleted(soft) → purged
                    ending → active (successor, non-hardcore)
```

Смерть фиксирует только engine по `CombatResult.outcome='character-death'|'tpk'`; AI не объявляет смерть. `combat.end` не удаляет и не завершает мир. Archive — UI-пауза, не story ending; active мир — только после switch.

- **Non-hardcore.** `hero.dead`, `activeHeroId=null`, `status=ending`, `cause='character-death'|'tpk'`. AI/чат остановлены. Экран: «Создать наследника», «Завершить мир», export. Наследник — из `ending`, `hardcore=false`, после боя: новый `heroId`/sheet; **перенос** level/XP, items, gold, loadout, company; **копия** journal/notes/quests/NPC knowledge/facts/chronicles/revealed; запись журнала; `ending=null`, `status=active` — одной транзакцией. Чат мировой; наследник видит full + recap. Старый герой dead, snapshot read-only; повтор — no-op.
- **Hardcore.** `dead` → `ending` → `ended` сразу; successor/resurrect нет. Финал: export/delete. Delete — только main/UI из `ending/ended`, typed phrase `УДАЛИТЬ МИР`, backup, soft delete, undo 10 минут, purge 24 часа; удаляются герои, компании, память, чат, snapshots/events; настройки/ключ остаются. Restore возвращает `ended`.
- **Инварианты:** один active world и один active hero в мире; смена/смерть/наследник — транзакция; AI не имеет `campaign.end/delete` или `world.delete`; renderer не присылает `worldId/heroId/hardcore/cause`; чат не копируется в память.

## 6. Tasks W0–W7

Оценки — идеальные dev-days без ревью/QA. P0 — MVP, P1 — после. Файлы — границы, не готовые изменения.

| ID | Задача | Файлы | Dep | Acceptance / tests | P | pd |
|---|---|---|---|---|---|---:|
| W0.1 | Contract v3: миры, `activeWorldId`, `WorldChat`, full successor, `companion.add`, ownership | `shared/world.ts`, `contracts.ts`, `director.ts`, `phase6.ts` | amendment | strict; 1 active; chat world; full inherit; `worldHeroes`, `directorEnvelope` | P0 | 3 |
| W0.2 | Schema v3: worlds, `archived_at`, config, `active_hero_id`, predecessor/origin, chat+recaps, backup | `storage/migrations.ts` | W0.1 | v2→v3; repeat; inject; `>3` reject; `migrations-v3` | P0 | 5 |
| W0.3 | Legacy: `campaign-legacy`→world, `hero-legacy`, company, personal, chat world, `activeWorldId`, secrets | `storage/migrations.ts` | W0.2 | counts; no loss; no `SECRET_MARKER`; `migrations-v3-legacy` | P0 | 4 |
| W0.4 | Repos: world list/switch/archive, hero/company/knowledge/chat; mandatory scopes | `storage/repositories.ts`, `types.ts`, `index.ts` | W0.2 | cross-world deny; switch tx; `worldRegistry`, `heroRepositories`, `worldChat`, `multiworldIsolation` | P0 | 4 |
| W1.1 | CampaignService: create/list/switch/archive, `activeWorldId`, overview, one active world | `main/services/campaignService.ts`, settings | W0.4 | switch persists; archive rules; no hero→overview; `campaignService`, `worldSwitcher` | P0 | 3 |
| W1.2 | Hero/Company: cards, create/archive, active switch, capacity | `main/services/heroService.ts`, `companyService.ts` | W1.1 | one active per world; inactive not loaded; `heroService`, `companyService` | P0 | 4 |
| W1.3 | Successor: full transfer/copy (XP, items, gold, loadout, company, knowledge, revealed), new IDs, recap | `main/services/successorService.ts` | W1.2, W0.4 | full inherit; old dead read-only; repeat no-op; `successorFull` | P0 | 6 |
| W2.1 | Wizard 1–4: type, plot, tone, length; validation, draft, 1366/a11y | `WorldWizard.tsx`, CSS, `worldWizardModel.ts` | W0.1 | unknown reject; path→field; draft; `worldWizard` | P0 | 5 |
| W2.2 | Hardcore step+preview: warning, ack, delete list, same compiler; new world active | `WorldWizardHardcore.tsx`, `worldPreview.ts` | W2.1 | no ack→disabled; preview=runtime; `worldWizardHardcore` | P0 | 3 |
| W3.1 | World switcher + hero selection: list/dropdown, cards, archive/switch, hero cards, company | `WorldSwitcher.tsx`, `HeroSelect.tsx`, CSS, models | W1.2, W2.2 | active marker; archive rules; no mixing; `worldSwitcher`, `heroSelect` | P0 | 6 |
| W3.2 | Hero create/successor UI: builder, profile, full inheritance preview | `HeroCreate.tsx`, `SuccessorDialog.tsx` | W3.1, W1.3 | new id/sheet; all assets; full chat+recap; `heroCreate`, `successorFull` | P0 | 4 |
| W4.1 | Context: active world + chat recent/recap + hero + company; guards; cache | `directorTurnContext.ts`, `directorService.ts` | W1.2, W0.1 | budgets; no cross-world; 0 calls; `heroContext`, `worldChatContext` | P0 | 4 |
| W4.2 | PersonalKnowledge: scoped reads, visibility/status, inheritance | `main/ai/personalKnowledge.ts` | W4.1, W0.4 | `heroId` mandatory; secret/gm excluded; `personalKnowledge`, `heroIsolation` | P0 | 4 |
| W4.3 | World chat: full history by world, recap, successor, hardcore purge | `main/services/chatService.ts`, store | W0.4, W4.1 | restart; switch; successor; purge; `worldChat` | P0 | 4 |
| W5.1 | `companion.add` schema/validator: template, solo, no stats, capacity/duplicate/combat, confirm | `shared/director.ts`, `validator.ts`, `directorTurnContext.ts` | W0.1, W1.2 | stats reject; unknown; full; combat; `companionDirective` | P0 | 4 |
| W5.2 | Companion card/apply: confirm→CompanyService, main sheet, event | `directorService.ts`, `services/index.ts`, `CompanionProposal.tsx` | W5.1, W1.2 | decline no-op; once; no DB write; `directorCompanionConfirm` | P0 | 3 |
| W6.1 | Death/successor: result→dead, ending, full inheritance, hardcore, idempotent | `deathService.ts`, `core/campaign.ts`, `gameService.ts` | W1.3, W5.2 | dead→successor/ended; no auto end; repeat; `heroDeath` | P0 | 6 |
| W6.2 | Hardcore lifecycle: final, delete/undo/purge, backup, phrase, AI no path | `campaignService.ts`, `main/ipc.ts`, `FinalScreen.tsx` | W6.1 | delete only ending/ended; restore ended; 10m/24h; `hardcoreLifecycle`, `rendererTrust` | P0 | 5 |
| W7.1 | Routing/legacy: Worlds→Setup→HeroSelect→Game→Ending; switcher; no hero/world no AI | `renderer/App.tsx`, routes, `Layout.tsx` | W2.2, W3.1, W6.1 | legacy→select; switch; no chat; `worldRouting` | P0 | 5 |
| W7.2 | Hardening: multiworld/chat isolation, successor atomicity, v2→v3 stress, L2 | tests, CI | W0–W6 | 0 leaks; 2 worlds/3 heroes; release suite | P0 | 4 |

Итого: **8 эпиков, 20 задач, 86 pd** (P0 — 20). P1-кандидаты: companion `auto`, AI recap, world import/export, cross-world transfer, companion removal, shared world events UI.

## 7. MVP slice и deferred

**S1.** Создать два мира через wizard → переключаться; у каждого свои герои, чат, компания, память. Создать героя → играть: journal/notes, quests, NPC knowledge, facts, company видны только герою; AI получает active world + chat (recent+recap) + hero + company. AI предлагает `companion.add` → карточка → confirm. Герой погибает в non-hardcore → `ending` → наследник получает level/XP, items, gold, loadout, company, journal, знания и revealed secrets; видит полный чат + recap. Hardcore-мир: смерть → `ended`, без наследника, export/delete. Archive/switcher на 1366×768, keyboard.

**Deferred.** World import/export и cross-world transfer; world templates; AI recap; companion `auto`; companion removal/romance/leveling; пользовательские шаблоны; AI-эпитафия; GM/secret UI; second active hero в мире; multiplayer; cloud; map editor; полная симуляция фракций.

## 8. Verification policy

До release — **L0/L1**; полный suite — **L2** на release.

- **L0 (задача):** `npx tsc --noEmit -p tsconfig.node.json` и/или `tsconfig.web.json`; 1–3 targeted test files; ≤~50 тестов; ≤60 c. Без build/native/Electron/full suite.
- **L1 (волна):** оба typecheck; impacted suites по матрице (contracts, storage, AI, UI); smoke/SSR — только при изменении оболочки; `check-secrets` — только secrets/prompt.
- **L2 (release):** `npm test`, `npm run build`, `npm run check:secrets`, `npm run verify:native`, migration fixture, smoke; перед Electron — `rebuild:electron`.

Обязательные targeted: `worldHeroes`, `migrations-v3`, `migrations-v3-legacy`, `worldRegistry`, `worldChat`, `worldSwitcher`, `heroRepositories`, `campaignService`, `heroService`, `successorFull`, `heroContext`, `personalKnowledge`, `companionDirective`, `heroDeath`, `hardcoreLifecycle`, `multiworldIsolation`, `worldRouting`. DoD задачи: tests + typecheck + risk note; DoD волны: L1; DoD release: L2.

## 9. Risks

1. **Утечка между мирами/героями.** Mandatory `worldId`/`heroId`, scoped unique, snapshot/AI только active world+hero, canary. Риск — fallback без scope.
2. **Чат и личная память перепутаны.** Чат — `worldId`, не копируется; личные записи — `heroId`; тест «чат не в personal memory».
3. **Полное наследование.** Транзакция transfer/copy, `originHeroId`, old sheet read-only; двойное применение по `clientRequestId` запрещено; snapshot limits.
4. **AI-инъекция статов компаньона.** Только `templateId`; strict schema; main собирает sheet; stats/level/loyalty/control отклоняются; capacity/duplicate/combat.
5. **Migration/legacy.** v3 backup/rollback/future fail; legacy world; chat world-scoped; pending expire; нет snapshot — не блокер; counts-only отчёт.
6. **Switch/death race.** In-flight AI отбрасывается по `worldId`/`heroId`/`revision`; switch/death/active hero — транзакция; active combat блокирует switcher.

## 10. Open questions и границы

Код и Phase 6 docs не меняются; единственное изменение — этот файл. Остаточные вопросы:

1. Non-hardcore мир: удаление из switcher или только archive? MVP — archive, delete только hardcore/ended.
2. Recap: deterministic при switch/death или AI? MVP — deterministic, AI — P1.
3. Active мир: archive только после switch или auto-switch?
