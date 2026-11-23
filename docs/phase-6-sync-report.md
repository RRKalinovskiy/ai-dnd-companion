# Phase 6 — Docs sync report

Дата: 2026-11-21.  
Статус: **остановлено по указанию**. Синхронизация не завершена; BLOCK не снят; к re-review не готово.

Источник истины: `docs/phase-6-contract-freeze.md` (v1). Этот отчёт фиксирует фактическое состояние, а не план.

## 1. Что обновлено

Во все 10 целевых документов добавлен канонический баннер:

> Канонический контракт: `docs/phase-6-contract-freeze.md`; при конфликте побеждает freeze.

| Документ | Фактически сделано |
|---|---|
| `docs/phase-6-ai-director.md` | Баннер + частичная синхронизация: §0 (пуши/секреты), §1.6 (fallback), §3.1 (один union), §3.2 (`combat.start` internal, нет fallback V1), §3.4a (tier-матрица freeze §6.2), §3.5 (`low/normal/high`, без clock/critical), §3.6 (`quest.timer` без action), §3.8/§3.9 (лимиты/маршруты), §3A (memory-схема: `targetId`/`expectedRevision`/`op`, без secrets/attitude/visibility), §4.2/§4.3/§4.3a (проекция `WorldConfig`, canonical ids). |
| `docs/phase-6-combat-backlog.md` | Только баннер. |
| `docs/phase-6-trade-backlog.md` | Только баннер. |
| `docs/phase-6-notifications-backlog.md` | Только баннер. |
| `docs/phase-6-world-setup-backlog.md` | Только баннер. |
| `docs/phase-6-campaign-memory-backlog.md` | Только баннер. |
| `docs/phase-6-test-harness.md` | Только баннер. |
| `docs/phase-6-combat-plan.md` | Только баннер. |
| `docs/ui-reference.md` | Только баннер. |
| `docs/phase-6-starting-loadouts.md` | Только баннер; тиры не переписывались. |

`docs/phase-6-contract-freeze.md`, `docs/phase-6-review.md`, код и ассеты не изменялись.

## 2. Grep-конфликты на момент остановки

Счётчики: вхождения, не строки. Колонка «10 целевых» — без freeze/review. Колонка «все docs» включает freeze/review, поэтому выше; в исходном сообщении были указаны 10/9/14/12/17/5/11 — это сопоставимо со «все docs», а не с целевыми.

| Legacy-термин | 10 целевых | Все docs | Где реальный конфликт | Где допустимое упоминание запрета |
|---|---:|---:|---|---|
| `encounterOffer` | 5 | 12 | `combat-backlog` — 4 (C8-01, поток §1.1, схема §1.1) | `ai-director` — 1 (ban-list union) |
| `memory[]` | 3 | 11 | `campaign-memory` — 2 (§3.1 поток, CM-18 title/AC) | `ai-director` — 1 (ban-list) |
| `merchantRarity` | 9 | 16 | `trade-backlog` — 7 (контракт §1, T0-04, T-rarity-02, T5-01/02, §3.2) | `ai-director` — 2 («не используется»/ban-list) |
| `featuredGoodIds` | 3 | 14 | `trade-backlog` — 2 (§1, поток §3.1) | `ai-director` — 1 (ban-list) |
| `world.delete` | 7 | 17 | `combat-backlog` — 2 (§1.2, C9-05) | `ai-director` — 5 (ban-list/«не существует») |
| `merchant.adjustPrice` | 2 | 5 | `trade-backlog` — 2 (T-ai-pricing-01, §7.1) | — |
| `testTradeStore` | 4 | 11 | `trade-backlog` — 4 (T-test-hook, §3.4, §7.1) | — |
| `clock: real` | 0 | — | — | — |
| `snapshotVersion` | 5 | 5 | `world-setup` — 3 (§5.2, W1), `starting-loadouts` — 2 (§5.6) | — |
| `user_version=2` | 1 | — | `campaign-memory` CM-04 описывает «свою» v2 без ссылки на единый SHELL `S0-01` | — |
| `NpcCard.secrets` | 8 | — | `campaign-memory` — 5 (устаревшие утверждения «сейчас утекает»); `ai-director` — 3 (ban-list) | `ai-director` — 3 |
| `quest.timer.action` | 1 | — | — | `ai-director` — 1 (ban-list) |
| `ambient` | 9 | — | `ai-director` — 9 реальных: §5.6 (лимиты/cooldown), §6 (таблицы/примеры) | — |

Дополнительно:

- `critical` как AI-поле: 35 вхождений в `ai-director`; не все конфликтны, но реальные остаются в §6 (классы/примеры), §9.2 (system prompt), §10.3 (critical-пуш), §11 (тест-кейсы), §13.3. В `notifications-backlog` `critical` корректно оставлен только engine/quest.
- `combat.start` как публичный renderer-интент: остаётся в `test-harness` (D2, §5.2, §7.2, H1/H3/H6), `combat-backlog` (C0-03/C-test-hook), `ai-director` §13.2; freeze требует internal/`TestSessionService` + core `startCombat`.
- `manual start` как продуктовый: в целевых docs в основном уже описан как запрещённый; реальные остатки — `combat-backlog` §1.1/§3.2 (CTA «Начать бой» в setup) и `combat-plan` §P0.
- `testTools=true` default: `test-harness` TL;DR, D6, §4.1, H0 — противоречит freeze (`false`).
- Fallback encounter-карточек: `ai-director` §7.5, §11.2, §12.4, §13.1; `combat-backlog` §6.1/kill criteria; `combat-plan` kill criteria. В V1 fallback нет, только P1 default off.

## 3. Что не завершено

1. **`combat-backlog`**: C8-01/C8-02 (envelope/validator), §1.1/§1.2 (поток, `encounterOffer`, `world.delete`), C9-03/C9-05/C9-06 (lifecycle/delete/outcomes), C7-01↔C7-02 dependency, C-test-hook → main sandbox, §6 kill criteria, оценки 135–155 → freeze §10.3/V1.
2. **`trade-backlog`**: §1 (`merchantTemplateId`+`qualityTier`, `merchantInstanceId`, `TradeQuote` vs `TradeTransaction`), T-rarity-02 P1→P0, T5-01 (qty/greeting/envelope), T-ai-pricing-01 (one model, P1), T-test-hook (main `TestSessionService`, no `testTradeStore`), rarity frame P0, 6/20/30, §3/§7 остатки.
3. **`notifications-backlog`**: N6-01 всё ещё `AiNarrationResponse` + `directives`/`text`/optional title/dedupeKey; нужен один `AiDirectorResponse` и обязательные `title/body/dedupeKey`; §4.1 `relatedEntity.type` → `kind`, добавить `encounter/merchant/timer`; title/body/dedupe лимиты; §0 оценка 15 → ссылка на freeze §10.3 (13 после дедупа); storage limits.
4. **`world-setup-backlog`**: §1.7 (`CampaignState.revision` удалить, `CampaignEnding.cause` 6 значений), §3.1 renderer trust (`scene/party/facts` не присылает), §4.1–4.5 (одна state machine, delete только main/UI, combat result ничего не удаляет, `character-death`/`tpk`), §5.2 `snapshotVersion` → `GameSnapshot.schemaVersion=2`, §5.3 AI proposes/service writes, W1/W4/W5, §0.8, W3.
5. **`campaign-memory-backlog`**: §3.1 `memory[]`, §3.2/§3.3 поля директив (freeze: `targetId/expectedRevision/op/importance`, без `trigger/reason`), §4.3 default pending → auto player-visible, CM-18, CM-25 (P1→P0), CM-04 → SHELL `S0-01`, §11 blockers (секреты уже не «утекают» по freeze), enum P1-14.
6. **`test-harness`**: `testTools=false`, D2/§5.2/H1/H3 — core `startCombat` в `setup`, не публичный `combat.start`; пустые `journal/npcs/quests/facts/chronicles`; trade sandbox — main `TestSessionService`, не renderer store; H5/H6; цена/сток Мирты.
7. **`combat-plan`**: один envelope, AI-only, no manual start, `CombatOutcome` 6, оценки V0/V1 (4 недели = V0, не P0).
8. **`ui-reference`**: «В корзину» вместо «Купить» на карточке, `RarityFrame`, loadout tier selector, пометка «размеры не контракт».
9. **`starting-loadouts`**: добавлена только ссылка-баннер; остались `snapshotVersion` и расхождение `loadout` vs `loadoutTier` (тиры не переписывались по указанию).
10. **`ai-director`**: остатки `ambient`/`critical` в §5.6/§6/§9/§10.3, fallback §7.5/§11/§12/§13, testTools §13.2 («реальный бой в текущей сессии»), §10.8 legacy-поля примера, §11 матрица.

## 4. Требует решения

- **Оценки.** Freeze §10.3: combat 120–140 после дедупа (не 135–155), memory 36 (не 42), harness 5 (не 6.5/9), notifications 13 (не 15), trade 30–34. 4 недели — V0, 2–3 месяца — V1. Нужно подтвердить, что локальные таблицы оценок помечаются ссылкой на freeze §10.3, а не пересчитываются заново.
- **Цены в `test-harness`.** Таблица Мирты (scroll 7500, antitoxin 4000, torch 200, rope 1000, pack 2500) конфликтует с `trade-backlog`/`T-prices-01` (scroll 250000, antitoxin 5000, torch 1, rope 100, pack 1000). Freeze не фиксирует цены; нужен content-owner.
- **`loadout` vs `loadoutTier`.** Freeze §11.1: вход `CharacterBuildInput.loadoutTier`. `starting-loadouts` использует `loadout` как хранение. Нужно разделить input и storage, не переписывая тиры.
- **Лимиты уведомлений.** Freeze: AI `title` 1–80, `body` 1–500, `dedupeKey` 64; `notifications-backlog` хранит title 120, body 1000, dedupe 120. Нужно явно разделить AI-лимит и storage-лимит или привести storage к freeze.
- **`6/20/30`.** Подтвердить, что это UI-фикстуры (6 Мирта, 20 legendary, 30 стресс-фикстура), а не tier-диапазоны; trade/UI не должны менять матрицу freeze.
- **`featuredGoodIds`.** Freeze: authored-метаданные, не AI-поле. В trade осталось как поле AI/потока; решение mechanical, но нужно единообразие.

## 5. Готовность

**Не готово к re-review.** Добавлены баннеры и частично синхронизирован только `ai-director`; остальные 9 документов содержат перечисленные конфликты. Минимальное условие повторного ревью: закрыть §3–§4 этого отчёта, повторить grep по 10 целевым docs (с учётом допустимых ban-упоминаний), затем отдать REVIEW по §13.
