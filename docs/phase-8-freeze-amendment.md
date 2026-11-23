# Phase 8 — Freeze Amendment

Дата: 2026-11-21. Статус: **принят G0 2026-11-21**. Меняет только delta Phase 8; freeze v1 и Phase 7 остаются источником истины.

1. **Один мир — один чат.** `chat_messages` скоупится `campaign_id` (=`worldId`); `hero_id` отсутствует. `world_recaps(world_id, through_seq, text, created_at)`, unique `(world_id, through_seq)`, FK `campaigns(id) ON DELETE CASCADE`. Чат и recap загружаются при switch; наследник видит full chat + recap; чат не копируется. `purge(worldId)` удаляет сообщения и recap.
2. **`heroes.gender`.** Nullable `male|female` или NULL; NULL отображается как `unspecified`; третий persisted enum не вводится; новый герой требует `male|female`; карточка выбора и sheet показывают пол. `CharacterBuildInput.gender` обязателен, `CharacterSheet.gender` optional для legacy.
3. **`companion.add`.** Одна директива Phase 7: `templateId` только из `allow.companionTemplates`, `npcId` — известный NPC; `companionPolicy=confirm`; AI не присылает `name/stats/level/hp/ac/inventory/currency/loyalty/portrait/sheet`; sheet собирает main; decline — no-op, повтор идемпотентен.
4. **`combat_results`.** `result_id` — PK; `UNIQUE(campaign_id, combat_id)` вместо глобального `combat_id UNIQUE`; запись один раз, идемпотентность по `resultId`/`clientRequestId`; повтор не меняет loot/XP.
5. **Бюджет контекста.** World ≤1600 символов; campaign ≤400 символов; chat recent ≤1800 токенов; memory ≤800 токенов (recap ≤400 внутри memory); hero/company ≤400 токенов. User ≤3000 токенов = 1800 + 800 + 400. Total ≤6.5k. Связка 1800+400+1200 = 3400 >3000 отклонена; memory cap 800. При переполнении режутся старые сообщения, затем recap; memory не вытесняется молча.
6. **G0.** Sign-off = принятый freeze + этот amendment + утверждённый Phase 8 plan. До G0 код, v3-миграция и `companion.add` не начинаются.
7. **Канон.** World lifecycle — `CampaignService`, notifications — `SchedulerService`, память — `MemoryService`, чат — тонкий `ChatService` над repository. `worldService`/`notificationService` не вводятся. Freeze-инварианты notifications/memory/companion обязательны для acceptance.
