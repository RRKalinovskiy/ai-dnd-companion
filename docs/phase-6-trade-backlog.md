# Phase 6 — Trade backlog

> **Канонический контракт:** `docs/phase-6-contract-freeze.md` (v1). При конфликте побеждает freeze; этот документ обязан быть приведён к нему.

Статус: implementation-backlog, код не начат.
Область: окно торговли «Лавка странника», Мирта, 6 товаров; AI открывает окно и предлагает товары; движок считает цены, сток, золото и проводит сделки.
Сеть не трогаем. Ruleset — D&D 5e 2014.

## 0. Как читать

- **P0** — входит в полную версию окна торговли Phase 6. Без этого окно не считается готовым.
- **P1** — можно отложить без нарушения инвариантов; перечислено отдельно.
- Оценки — идеальные dev-days одного разработчика, включая тесты, но без ревью и ручного QA.
- Все суммы — целые числа в меди (`cp`). `1 gp = 100 cp`, `1 sp = 10 cp`, `1 ep = 50 cp`, `1 pp = 1000 cp`.
- «Визит» в MVP = одна сессия/снапшот: отдельного игрового календаря ещё нет.
- Контракты меняются первыми: сначала `src/shared/contracts.ts`, потом реализация.

### Сводка

| Приоритет | Задач | Оценка |
|---|---:|---:|
| P0 | 30 | 35.5 dev-days |
| P1 | 19 | 29.0 dev-days |
| Всего | 49 | 64.5 dev-day |

Полный P0 не влезает в две недели одной пары разработчиков. Двухнедельный MVP — отдельное подмножество с упрощениями, см. раздел 4. Тестовый вход `T-test-hook` входит в P0, потому что без него окно нельзя проверить до подключения AI. `T-haggle-01` заменяет прежнюю ценовую механику Persuasion: отдельной кнопки «Убедить» с другим эффектом нет. Генератор ассортимента по quality tier — P1: окно с authored-Миртой работает без него, но данные tier и матрица входят в P0.

## 1. Контрактный минимум

Все схемы — Zod, `.strict()` для входов от AI и renderer. Неизвестное поле — отказ, а не «проглотить».

| Контракт | Где | Поля | Инварианты |
|---|---|---|---|
| `TradeGood` | `src/shared/contracts.ts`, данные в `src/content/tradeGoods.ts` | `id`, `name`, `description`, `priceCp`, `priceSource`, `priceNote`, `edition`, `category`, `iconId`, `rarity`, `stock` | `priceCp` int ≥1; `priceSource` из `SRD 5.1/PHB/DMG/homebrew`; `rarity` — `ItemRarity` (`common…legendary`); `stock` — только seed, runtime-сток живёт в `MerchantState` |
| `MerchantDefinition` | contracts + content | `id`, `name`, `shopName`, `greeting`, `attitude`, `goldCp`, `theftDC`, `qualityTier`, `greed`, `haggleResistance`, `maxDiscount`, `critDiscount`, `failurePenalty`, `markupPct`, `goods[]` | attitude −5…+5; `qualityTier` из enum; greed 0…10; haggleResistance 0…10; maxDiscount ≤20; critDiscount ≤50; failurePenalty ≤10; markup 0…50; goods 1…60 |
| `MerchantState` | `GameSnapshot.trade.merchants[]` | `merchantId`, `goldCp`, `attitude`, `stock[{goodId,qty}]`, `haggle`, `aiPriceMultiplier`, `priceVersion`, `theftAttempts`, `hostile`, `generatedSeed?`, `updatedAt` | qty int ≥0; каждый goodId из каталога; нет отрицательного золота; `haggle` не null после попытки; `aiPriceMultiplier` 0.80…1.20 |
| `TradeOffer` | read model, не персистится | `id`, `merchantId`, `qualityTier`, `direction`, `lines[{goodId,qty,unitPriceCp,lineTotalCp}]`, `subtotalCp`, `totalCp`, `haggle`, `priceMultiplier`, `expiresAt`, `source` | цена только из движка; `totalCp` = сумма строк; offer не является блокировкой цены |
| `TradeTransaction` | snapshot history + ledger | `id`, `offerId`, `merchantId`, `sessionId`, `direction`, `status`, `lines`, `totalCp`, `walletBefore/After`, `merchantGoldBefore/After`, `haggle`, `createdAt` | completed-сделка всегда имеет один `offerId`; failed-theft тоже пишется в ledger |
| `TradeResult` | `trade.lastResult` + event payload | `ok`, `code`, `message`, `transaction?`, `facts[]` | бизнес-отказ до мутации бросается ошибкой и не создаёт result |
| `GameIntent` | contracts | `trade.commit`, `trade.haggle`, `trade.steal`, `inventory.break`, `inventory.confiscate`, `currency.take` | commit не принимает цены/сток/золото — только id, qty, direction, offerId, expectedTotalCp; haggle не принимает multiplier; destructive — только три перечисленных интента |
| `AiDirective` | contracts + `src/main/services/aiService.ts` | `trade.open` (`merchantId` для authored; `merchantRarity`+`theme` для generated), `trade.offer`, `inventory.break`, `inventory.confiscate`, `currency.take` | id назначает main; AI не присылает itemIds для generated, цену, сток, золото, DC, total, HP/статы/позиции; destructive — только три команды и только через GameService |
| `MerchantTier` | contracts + matrix | `common`, `uncommon`, `rare`, `very-rare`, `legendary` | tier задаёт bounds количества, пул категорий, max item rarity, stock, markup, greed, resistance; tuning, не «жёсткая цена» |
| `GameSnapshot.trade` | contracts | `merchants[]`, `recentTransactions[]` (≤20), `lastResult` | старые снапшоты без `trade` парсятся через default |

`TradeOffer` — это котировка для UI. `offerId` — ключ идемпотентности, а не обещание цены. Цена пересчитывается в момент commit.

`110%` в механике торга — это **ценовой коэффициент 1.10**, то есть +10% к цене, а не DC и не сопротивление 1–110. Сопротивление торговца задаётся `haggleDC` (1–30), а случайность — d20 на проверку и d10 на величину скидки.

Смена модели для generated-торговцев: AI присылает `merchantRarity` + `theme`, движок генерирует ассортимент и сток. AI больше не выбирает itemIds для generated; для authored-Мирты `featuredGoodIds` остаются допустимыми, но только из уже существующего каталога.

Разрушительный AI-контур ограничен **ровно тремя** командами: `inventory.break`, `inventory.confiscate`, `currency.take`. Общего destructive API, `inventory.remove`, `stat.set`, `hp.damage` или AI-позиций нет; неизвестный интент отклоняется.

## 2. Эпики и задачи

### T0 — Контракты и контент

#### T0-01 · P0 · 1.5 d — Shared trade contracts
- **Цель:** один валидируемый словарь торговли для main, core, renderer, storage и AI.
- **Файлы:** `src/shared/contracts.ts`; при разрастании — `src/shared/trade.ts` без циклического импорта; `src/shared/ipc.ts` не меняется, если commit идёт через `game.dispatch`.
- **Зависит:** нет.
- **AC:** схемы выше парсят валидные фикстуры; отрицают float, qty 0/100, отрицательные цены, дубли goodId, >60 товаров, неизвестные ключи; `qualityTier`/`rarity` — только enum; `maxDiscount` >20, `critDiscount` >50, `failurePenalty` >10 отклоняются; `GameSnapshotSchema` парсит старый снапшот без `trade` и выдаёт пустой `trade`; типы `TradeGood`/`MerchantDefinition` больше не дублируются в content.
- **Тесты:** `tests/content/tradeContracts.test.ts` — valid/invalid fixtures, tier/rarity enum, cap violations, legacy snapshot, strict unknown key.

#### T0-02 · P0 · 0.5 d — MerchantDefinition Мирты
- **Цель:** превратить каталог из макета в полноценного торговца, сохранив 6 id/имён/иконок; цены приходят из T-prices-01.
- **Файлы:** `src/content/tradeGoods.ts`; `tests/content/tradeGoods.test.ts`.
- **Зависит:** T0-01.
- **AC:** Мирта: attitude `+1`, gold `15000 cp` (150 зм), theftDC `15`, `qualityTier: 'rare'`, `greed: 5`, `haggleResistance: 2`, `maxDiscount: 20`, `critDiscount: 50`, `failurePenalty: 10`, `markupPct: 0` (авторская цена не переоценивается markup-ом); stock seed 5/2/3/12/4/2; `TradeGood.rarity` заполнен (зелье/противоядие/факел/верёвка/набор — `common`, свиток — `rare` по DMG); authored-исключение: 6 позиций Мирты меньше generated-диапазона rare 9–12, это допустимо только для authored merchant; `MerchantDefinitionSchema.parse(travelingMerchant)` проходит; `findTradeGood` и тесты зелёные; `stock` помечен как seed-only.
- **Тесты:** content test на конфиг, tier/greed/caps, уникальность id, все goodId имеют иконку, scroll rarity rare, authored 6<9–12 разрешён; цены сверяются с T-prices-01, а не с макетом.

#### T-prices-01 · P0 · 1.0 d — Официальные базовые цены и источники
- **Цель:** заменить цены макета на официальные/явно homebrew-цены с прослеживаемым источником по каждой позиции.
- **Файлы:** `src/content/tradeGoods.ts` (разрешённое точечное изменение), `tests/content/tradeGoods.test.ts`; справочная таблица ниже — часть контента.
- **Зависит:** T0-01/T0-02 по типам, но данные можно готовить параллельно.
- **AC:** у каждого `TradeGood` есть `priceCp` (int ≥1, медь), `priceSource` (`SRD 5.1`/`PHB`/`DMG`/`homebrew`), `priceNote` (непустой, с названием таблицы/строки или объяснением), `edition: '5e-2014'`; цены макета не выдаются за официальные; если точной печатной цены нет — `priceSource: 'homebrew'` и объяснение, а не случайное число; `findTradeGood` возвращает те же id; тесты проверяют точные цены/источники и положительность.
- **Тесты:** `tradeGoods.test.ts` — 6 точных пар `priceCp/source`, `Number.isSafeInteger`, `priceSource` непустой, `priceNote` непустой, неизвестный id → undefined; отдельный тест, что scroll помечен homebrew, а не SRD/PHB.

| itemId | basePriceCp | priceSource | edition | priceNote |
|---|---:|---|---|---|
| `potion-of-healing` | 5000 (50 зм) | PHB | 5e-2014 | PHB, Adventuring Gear: Potion of Healing — 50 gp |
| `scroll-of-protection` | 250000 (2500 зм) | homebrew | 5e-2014 | DMG: rare magic item, rarity band 501–5,000 gp; exact printed price absent. 2,500 gp — homebrew table convention, not SRD/PHB |
| `antitoxin` | 5000 (50 зм) | PHB | 5e-2014 | PHB, Adventuring Gear: Antitoxin — 50 gp |
| `torch` | 1 (1 мм) | PHB | 5e-2014 | PHB, Adventuring Gear: Torch — 1 cp |
| `hempen-rope` | 100 (1 зм) | PHB | 5e-2014 | PHB, Adventuring Gear: Hempen Rope (50 ft) — 1 gp |
| `explorers-pack` | 1000 (10 зм) | PHB | 5e-2014 | PHB, Adventuring Gear: Explorer's Pack — 10 gp |

В коде поле называется `priceCp`; `basePriceCp` в таблице — концептуальное имя. Баланс: у Лиэль 25 зм. Зелье лечения (50 зм) и противоядие (50 зм) ей недоступны; свиток защиты (2,500 зм) — недоступен; факел (1 мм), верёвка (1 зм) и набор (10 зм) доступны. Это не меняет rules и стартовое золото; отметить в QA и не «подгонять» цены под макет.

#### T0-03 · P0 · 1.0 d — `trade` slice в снапшоте и seed
- **Цель:** host-authoritative состояние торговца и история последних сделок переживают перезапуск вместе со снапшотом.
- **Файлы:** `src/shared/contracts.ts`, `src/content/seed.ts`, `src/renderer/mock/mockApi.ts`, `src/core/engine.ts` (только проброс), `tests/storage/snapshots.test.ts`.
- **Зависит:** T0-01.
- **AC:** `GameSnapshot.trade = { merchants: [], recentTransactions: [], lastResult: null }` по умолчанию; `createEmptySnapshot` и mock валидны; старый snapshot JSON парсится; `MerchantState` создаётся лениво при первом открытии/сделке, а не обязательным seed.
- **Тесты:** roundtrip snapshot со старым JSON; mock snapshot parse; пустой trade не ломает UI.

#### T0-04 · P1 · 1.0 d — Реестр торговцев и scene allowlist
- **Цель:** убрать хардкод одной Мирты и дать AI список доступных merchantId.
- **Файлы:** `src/content/merchants.ts`, `src/core/trade.ts`, `src/ai/prompts.ts`.
- **Зависит:** T0-01, T0-02.
- **AC:** `findMerchant(id)` и `merchantGoods(id)`; allowlist текущей сцены (authored id + допустимые `qualityTier`/`theme`) передаётся в prompt; неизвестный merchant/tier/theme отклоняется до открытия окна.
- **Тесты:** registry, unknown id, unknown tier/theme, allowlist filtering.

#### T-rarity-01 · P0 · 1.0 d — Tier-модель торговца и tuning-матрица
- **Цель:** качество торговца становится данными, от которых зависят количество, пул, редкость, сток, markup и сложность торга.
- **Файлы:** `src/shared/contracts.ts`, `src/content/merchantTiers.ts` (новый), `src/content/tradeGoods.ts`, `tests/content/merchantTiers.test.ts`.
- **Зависит:** T0-01, T0-02, T-prices-01.
- **AC:** `MerchantDefinition.qualityTier` обязателен; enum `common|uncommon|rare|very-rare|legendary`; `tierDefaults(tier)` возвращает bounds из таблицы ниже; `greed`/`haggleResistance`/caps валидируются; авторская Мирта — `rare`, 6 товаров (authored-исключение из generated 9–12); неизвестный tier — ошибка; таблица помечена как tuning, а не как официальные правила; `maxDiscount≤20`, `critDiscount≤50`, `failurePenalty≤10` enforced.
- **Тесты:** каждый tier → count/pool/maxRarity/stock/markup/greed/resistance bounds; Mirta rare + authored exception; unknown tier; cap violations.

| qualityTier | Позиций | Пул категорий | Max item rarity | Stock/позиция | Markup | Greed | Haggle resistance | `haggleDC` при attitude 0 |
|---|---:|---|---|---:|---:|---:|---:|---:|
| common | 3–5 | consumable, gear | common | 3–8 | 0–5% | 2–4 | 0–2 | 14–20 |
| uncommon | 6–8 | + tool | uncommon | 2–6 | 5–10% | 3–5 | 0–3 | 16–23 |
| rare | 9–12 | + scroll | rare | 1–4 | 10–18% | 5–7 | 2–5 | 22–29 |
| very-rare | 13–16 | + wondrous | very-rare | 1–3 | 15–25% | 7–9 | 4–7 | 28–30 |
| legendary | 17–20 | + legendary | legendary | 1–2 | 20–35% | 8–10 | 6–8 | 30 |

`haggleDC = clamp(10 + greed×2 + haggleResistance − attitude, 1, 30)`. Диапазон в таблице — при attitude 0; выше tier означает богаче пул и выше markup, но не гарантирует дешевле: редкость товаров растёт быстрее, чем скидка.

#### T-rarity-02 · P1 · 4.0 d — Seeded-генератор ассортимента
- **Цель:** generated-торговец сам собирает сток по tier/theme, а AI не выбирает предметы.
- **Файлы:** `src/content/merchantPools.ts`, `src/core/merchantGenerator.ts`, `src/core/trade.ts`, `src/shared/contracts.ts`, `src/ai/prompts.ts`, `src/main/services/aiService.ts`, `TradeWindow`.
- **Зависит:** T-rarity-01, T5-01.
- **[P1 justification]** Authored-Мирта покрывает окно Phase 6; генератор меняет AI-контракт, требует пула на 20 legendary-позиций и отдельного security-ревью. Без него окно работает, поэтому не P0.
- **AC:** `generateStock({tier, theme, seed, merchantId})` детерминирован: один seed → один и тот же сток, разные seed → разные в bounds; count строго в tier-диапазоне; только категории пула; `item.rarity ≤ maxItemRarity`; stock в tier-диапазоне; без дублей; цены только из `priceCp` T-prices-01; `generatedSeed` и tier сохраняются в `MerchantState`; повторный `trade.open` в том же визите переиспользует сток, новый визит/restock — новый seed; AI `trade.open` принимает только `merchantRarity` + `theme` из allowlist и **не принимает itemIds** для generated; `trade.offer` ссылается только на сгенерированный сток; AI не задаёт count/цены/сток; UI показывает tier и число товаров; если пул меньше нижней границы — явное пустое состояние/ошибка контента, а не молчаливое урезание.
- **Тесты:** 1000 seed × 5 tier → count/category/rarity/stock bounds; deterministic same seed; different seed varies; unknown tier/theme; AI itemIds rejected; AI price/stock fields rejected; `trade.offer` unknown good rejected; repeated open idempotent; no duplicates; empty pool.

### T1 — Движок цен

#### T1-01 · P0 · 0.5 d — Валюта в меди
- **Цель:** исключить float и ошибки округления при оплате.
- **Файлы:** `src/core/currency.ts`; `tests/core/currency.test.ts`.
- **Зависит:** T0-01.
- **AC:** `toCp` принимает только неотрицательные целые; `fromCp` канонизирует в `pp=0, ep=0, gp/sp/cp`; `toCp(fromCp(n)) === n` для 0…1 000 000; сумма safe integer; формат `25 зм`, `23 зм 8 см`, `1 зм 9 см 6 мм`; отрицательный результат запрещён.
- **Тесты:** roundtrip-перебор, границы 0/1/99/100/1000/1e6, float/NaN/negative reject.

#### T1-02 · P0 · 1.5 d — Формула цены и коридоры
- **Цель:** одна чистая функция цены для UI-котировки и commit-пересчёта.
- **Файлы:** `src/core/trade.ts`; `tests/core/tradePricing.test.ts`.
- **Зависит:** T1-01, T0-02.
- **AC:** база — `priceCp`; сначала markup торговца: `markedBase = round(priceCp × (100 + markupPct) / 100)`; затем attitude: `attitudeBuy = 1 − 0.02 × attitude`, `baseBuy = round(markedBase × attitudeBuy)`, коридор `[0.80, 1.30]`; затем AI-множитель `aiMultiplier` из `MerchantState` (`0.80…1.20`, default 1.0); затем haggle-multiplier из T-haggle-01. `rawBuy = markedBase × attitudeBuy × aiMultiplier × haggleMultiplier`; `finalBuy = max(ceil(markedBase × 0.40), max(1, halfUp(rawBuy)))`. `haggleMultiplier`: нет попытки — `1.0`; crit 20 — `1 − min(critDiscount, 50)/100` (`0.50` у Мирты); успех — `1 − min(maxDiscount, 2 × d10)/100` (`0.80…0.98` при maxDiscount 20); провал — `1.0` или `1 + failurePenalty/100` (`1.10` у Мирты) по margin. Sell от AI/haggle не зависит: `sellRate = clamp(0.275 + 0.015 × attitude, 0.20, 0.35)`, `baseSell = max(0, floor(markedBase × sellRate))`; если `baseSell === 0`, товар не продаётся (`not-sellable`), а не отдаётся за 0. Жёсткий инвариант: `finalBuy ≥ 0.40 × markedBase` и `baseSell ≤ 0.35 × markedBase`, поэтому `finalBuy > baseSell`; критическая скидка и AI-множитель не создают buy→sell арбитраж. Округление — half-up до целого cp; `finalBuy` минимум 1 cp, sell — floor, 0 → not-sellable; никаких отрицательных цен.
- **Тесты:** таблица 11 attitude × 4 haggle-состояния (нет/успех/крит/провал) × 3 AI-множителя (0.8/1.0/1.2) × 6 товаров; границы `[0.80,1.30]`, `[0.80,1.20]`, `[0.20,0.35]`; `finalBuy ≥ 0.40 × markedBase`; `buy > sell`; отсутствие float/negative; пример зелья 5000 (attitude +1, AI 1.0): baseBuy 4900, успех d10=10 → 3920, crit → 2450, fail margin −1 → 4900, fail margin −5 → 5390, sell → 1450.

#### T1-03 · P0 · 1.0 d — Валидация корзины и котировка
- **Цель:** одна функция отвечает, можно ли провести корзину, и почему нельзя.
- **Файлы:** `src/core/trade.ts`; `tests/core/tradeCart.test.ts`.
- **Зависит:** T1-02.
- **AC:** проверяет qty 1…99, ≤12 строк, дубли goodId складываются, stock, кошелёк, золото торговца, equipped при продаже, товар не из каталога; возвращает стабильные коды (`insufficient-funds`, `out-of-stock`, `merchant-cannot-afford`, `item-equipped`, `not-sellable`, `invalid-quantity`, `too-many-lines`); не мутирует входа; при ошибке total всё равно рассчитан для показа.
- **Тесты:** каждая ошибка отдельно; несколько ошибок; нулевой сток; пустая корзина; unknown id.

#### T1-04 · P1 · 1.0 d — Разбивка цены и объёмные правила
- **Цель:** объяснить цену игроку и добавить скидку за количество, не ломая базовую формулу.
- **Файлы:** `src/core/trade.ts`, tooltip в `TradeWindow`.
- **Зависит:** T1-02.
- **AC:** `PriceBreakdown` с полями base/markup/attitude/ai/haggle/final; при выключенных объёмных правилах результат байт-в-байт совпадает с T1-02; qty-скидка не выводит итоговый buy ниже `0.40 × markedBase` и sell выше `0.35 × markedBase`; crit + qty всё равно уважает жёсткий пол.
- **Тесты:** breakdown sums to total; volume off = baseline; clamp; crit + qty.

### T2 — Сток, золото, атомарность

#### T2-01 · P0 · 0.5 d — Bootstrap `MerchantState`
- **Цель:** лениво создать runtime-состояние торговца из контента, не теряя уже проданное.
- **Файлы:** `src/core/trade.ts`; `tests/core/tradeState.test.ts`.
- **Зависит:** T0-03, T1-01.
- **AC:** `ensureMerchantState(snapshot, merchantId)` идемпотентен; создаёт запись на каждый good; gold/attitude из definition; `haggle:null`, `aiPriceMultiplier:1.0`, `priceVersion:0`, `generatedSeed` — только для generated; повторный вызов не сбрасывает stock/haggle; неизвестный merchant — ошибка; функция чистая.
- **Тесты:** first call, second call, unknown id, all goods present, defaults for haggle/AI multiplier/priceVersion.

#### T2-02 · P0 · 2.0 d — Атомарный `trade.commit`
- **Цель:** одна чистая операция меняет кошелёк, инвентарь, сток, золото торговца и историю.
- **Файлы:** `src/core/trade.ts`, `src/core/engine.ts` (case `trade.commit`), `src/shared/contracts.ts`, `src/main/services/gameService.ts` (event payload).
- **Зависит:** T1-03, T2-01.
- **AC:** buy уменьшает stock, списывает total, добавляет item; sell увеличивает stock, начисляет total, уменьшает merchant gold; всё или ничего; при любой ошибке снапшот не меняется; `TradeTransaction` и `TradeResult` заполнены; `recentTransactions` ≤20; `lastResult` обновлён; событие `trade.commit` содержит result, не весь snapshot.
- **Тесты:** `tests/core/engine.trade.test.ts` — buy/sell, все коды отказа, инварианты до/после, no mutation on throw.

#### T2-03 · P0 · 1.0 d — Идемпотентность и stale quote
- **Цель:** двойной клик, retry и устаревшая корзина не проводят сделку дважды.
- **Файлы:** `src/core/trade.ts`, `src/main/services/gameService.ts`, `src/storage/repositories.ts`.
- **Зависит:** T2-02, T2-04.
- **AC:** `offerId` обязателен и уникален; повторный commit с тем же id отклоняется до мутации; `expectedTotalCp` не совпал с пересчётом — отказ `stale-quote`; после haggle/AI priceAdjust/смены стока старый total отклоняется; в снапшоте/ledger остаётся ровно одна транзакция.
- **Тесты:** sequential double dispatch, `Promise.all` double dispatch, retry после рестарта, stale after haggle, stale after AI priceAdjust, stale after stock change.

#### T2-04 · P0 · 1.5 d — `trade_ledger` и транзакция GameService
- **Цель:** durable append-only журнал сделок и доказательство атомарности.
- **Файлы:** `src/storage/migrations.ts` (v2), `src/storage/types.ts`, `src/storage/repositories.ts`, `src/storage/index.ts`, `src/main/services/gameService.ts`, `tests/storage/tradeLedger.test.ts`, `tests/main/gameService.trade.test.ts`.
- **Зависит:** T2-02.
- **AC:** таблица `trade_ledger` (`id`, `offer_id UNIQUE`, `session_id`, `merchant_id`, `direction`, `status`, `total_cp`, `wallet_after_json`, `merchant_gold_after`, `payload_json`, `created_at`); миграция идемпотентна; `append/findByOfferId/list`; `GameService` пишет ledger + event + snapshot в одной `db.transaction`; сбой на любом шаге откатывает всё; дубль `offer_id` даёт понятную ошибку, не `storage-failed`.
- **Тесты:** migration v1→v2, unique, rollback на inject-failure после ledger и после snapshot, event/ledger counts, restart.

#### T2-05 · P1 · 1.0 d — Restock и сброс визита
- **Цель:** вернуть ассортимент и попытку убеждения на новом игровом дне/визите.
- **Файлы:** `src/core/trade.ts`, `src/main/services/gameService.ts`.
- **Зависит:** T2-01, будущие игровые часы.
- **AC:** restock возвращает stock к seed (или новому generated seed), gold к базе, сбрасывает `haggle`/`theftAttempts`/`aiPriceMultiplier` и инкрементирует `priceVersion`, не трогает attitude; идемпотентен по `dayKey`; без часов — только ручной вызов.
- **Тесты:** double restock, attitude preserved, stock capped, haggle reset, generated seed changes, priceVersion bump.

### T3 — Покупка, продажа, корзина

#### T3-01 · P0 · 1.5 d — Покупка end-to-end
- **Цель:** купленный товар корректно появляется в инвентаре и не дублирует строки.
- **Файлы:** `src/core/trade.ts`, `src/core/engine.ts`, `src/content/tradeGoods.ts`, `tests/core/tradeBuy.test.ts`.
- **Зависит:** T2-02.
- **AC:** stock −qty; wallet −total; новый item с id goodId, type `consumable`/`gear`, qty; если item id уже есть — qty складывается, name/description/equipped существующей строки не перезаписываются; `explorers-pack` из стартового набора корректно merge-ится; купленное не экипируется автоматически; нулевой qty невозможен.
- **Тесты:** новый item, merge с `explorers-pack`, qty>1, несколько строк, цена/сток.

#### T3-02 · P0 · 1.5 d — Продажа end-to-end
- **Цель:** продажа не создаёт отрицательных quantity, дюпов и не ломает AC.
- **Файлы:** `src/core/trade.ts`, `src/core/inventory.ts` (только чтение), `tests/core/tradeSell.test.ts`.
- **Зависит:** T2-02.
- **AC:** продаются только goodId из каталога; qty ≤ quantity; equipped item отклоняется `item-equipped`; `baseSell === 0` → `not-sellable`; stock +qty; wallet +total; merchant gold −total; если quantity стало 0 — строка удаляется; продажа последнего item не оставляет `quantity: 0`.
- **Тесты:** partial stack, last item, equipped reject, non-catalog reject, zero-sell torch, merchant gold insufficient, qty>owned.

#### T3-03 · P0 · 0.5 d — Read model окна
- **Цель:** один снимок для UI: что показать в покупке/продаже и какие действия доступны.
- **Файлы:** `src/core/trade.ts`; `tests/core/tradeView.test.ts`.
- **Зависит:** T0-03, T2-01, T3-02.
- **AC:** `buildTradeWindow(snapshot, merchantId)` возвращает definition, state, `qualityTier`/item count, wallet, sellable items, `haggleDC`/haggle result/theft flags, hostile/combat flags; не мутирует snapshot; не создаёт MerchantState в снапшоте; цены не считает — их даёт quote.
- **Тесты:** empty state, seeded state, tier/count, sellable filter, hostile/combat flags, haggle used.

#### T3-04 · P0 · 1.5 d — Состояние корзины в renderer
- **Цель:** предсказуемая корзина на два направления без доверия к UI-цене.
- **Файлы:** `src/renderer/hooks/useTradeCart.ts`, `src/renderer/components/TradeWindow.tsx`, `src/renderer/mock/mockApi.ts`; `tests/renderer/tradeCart.test.ts` (pure reducer).
- **Зависит:** T3-03.
- **AC:** отдельные buy/sell drafts; add/remove/qty; max 12 строк; qty clamp; quote пересчитывается на каждое изменение; `offerId` новый на изменение корзины; `expectedTotalCp` берётся только из quote; busy блокирует повторный commit; смена вкладки сохраняет черновики; закрытие очищает; mockApi обрабатывает `trade.commit`/`trade.haggle`/`trade.steal`, иначе typecheck падает на `assertNever`; после haggle mock пересчитывает quote.
- **Тесты:** reducer-переходы, tab switch, max lines, busy, quote mismatch, mock dispatch, mock haggle reprice.

#### T3-05 · P1 · 1.5 d — Смешанная корзина
- **Цель:** покупать и продавать в одной сделке с нетто-расчётом.
- **Файлы:** `src/core/trade.ts`, `TradeWindow`.
- **Зависит:** T3-04.
- **AC:** buy и sell строки в одном commit; итог = buy − sell; запрет, если merchant gold не хватает на нетто; ledger хранит обе стороны; при отказе не применяется ни одна.
- **Тесты:** net positive/negative/zero, merchant gold, rollback.

#### T3-06 · P1 · 0.5 d — «Продать всё» и пресеты количества
- **Цель:** ускорить рутину.
- **Файлы:** `TradeWindow`, `useTradeCart`.
- **Зависит:** T3-04.
- **AC:** «Продать всё» добавляет все sellable, «1/5/10» clamp по stock/qty; ничего не коммитит само.
- **Тесты:** clamp, equipped excluded, empty.

### T4 — Торг и кража

#### T-haggle-01 · P0 · 2.0 d — «Выпросить скидку»
- **Цель:** одна попытка за визит меняет **ценовой коэффициент** покупки; игрок видит бросок, результат и причину, а движок — единственный источник цены.
- **Файлы:** `src/core/trade.ts`, `src/core/character.ts` (`skillBonusFromSheet`), `src/core/engine.ts`, `src/shared/contracts.ts`, `src/renderer/components/TradeCart.tsx`, `TradeWindow.css`, `tests/core/tradeHaggle.test.ts`.
- **Зависит:** T1-02, T2-02; UI-кнопка встраивается в T6-04.
- **Данные торговца (MerchantDefinition):** `attitude` (−5…+5), `greed` (0…10), `haggleResistance` (0…10), `maxDiscount` (≤20), `critDiscount` (≤50), `failurePenalty` (≤10), `markupPct`, `qualityTier`. `qualityTier` даёт defaults из T-rarity-01; авторский торговец может переопределить. `haggleDC` **не хранится отдельно**: `haggleDC = clamp(10 + greed×2 + haggleResistance − attitude, 1, 30)`. `haggleResistance` — модификатор, а не DC; UI показывает вычисленный DC.
- **Формула (каноническая, одна проверка + d10 величины):**
  1. `bonus = skillBonusFromSheet(sheet, 'persuasion')`.
  2. `dc = clamp(10 + greed×2 + haggleResistance − attitude, 1, 30)`.
  3. `d20`; `total = d20 + bonus`; `margin = total − dc`.
  4. `crit = d20 === 20`; `fumble = d20 === 1`.
  5. `priceMultiplier`:
     - crit 20: `1 − min(critDiscount, 50)/100` → `0.50` у Мирты (максимум −50%);
     - иначе успех (`!fumble && margin ≥ 0`): `d10` 1…10, `discountPct = min(maxDiscount, 2 × d10)` → `2…20`; `priceMultiplier = 1 − discountPct/100` → `0.98…0.80` (максимум −20%, никогда ниже 0.80 при maxDiscount 20);
     - иначе провал: `penaltyPct = margin ≤ −5 ? min(failurePenalty, 10) : 0`; `priceMultiplier = 1 + penaltyPct/100` → `1.00` или `1.10`.
  6. `finalBuy = max(ceil(markedBase × 0.40), max(1, halfUp(baseBuy × aiMultiplier × priceMultiplier)))`; `baseBuy = markedBase × attitudeBuy`. Жёсткий пол 0.40 нужен, чтобы crit/AI-множитель не создали buy→sell арбитраж (sell max 0.35).
  - **`110%` — это `1.10`, ценовой коэффициент +10%, а не DC и не сопротивление 1–110.** В тестах `100 → 110` — это 100 тестовых единиц × 1.10; реальные цены товаров берутся только из T-prices-01. При нейтральных attitude/AI crit даёт ровно `100 → 50`; если attitude/AI уже ниже 1.0, итог ограничивается полом `0.40 × markedBase`, чтобы crit не создал buy→sell арбитраж.
  - nat 20 — критический успех независимо от margin; nat 1 — провал независимо от total. Это homebrew-правило торга, а не общее правило проверок 5e 2014.
- **Одна попытка:** результат (`d20`, `bonus`, `dc`, `margin`, `d10`, `priceMultiplier`, `discountPct`/`penaltyPct`, `nat20`, `nat1`) сохраняется в `MerchantState.haggle`; повторный `trade.haggle` отклоняется до броска, RNG не тратится, цена не меняется. Сброс — только новый визит/restock (P1) или reset тестовой сцены.
- **Применение:** `priceMultiplier` — **только к покупке**, sell не меняется. Цены всех buy-строк пересчитываются от `markedBase`; корзина, subtotal, total, «останется золота» и `expectedTotalCp` пересчитываются. Уже выданный `TradeOffer` иммутабелен: новая попытка создаёт новый quote/`offerId`; commit со старым `expectedTotalCp` получает `stale-quote`, а не пересчёт задним числом.
- **AC:** кнопка «Выпросить скидку» доступна только вне боя, при не-hostile и при `haggle === null`; после попытки disabled с причиной «Мирта уже назвала окончательную цену»; результат виден текстом и `aria-live`, не только цветом; при crit — badge «Критический успех −50%»; при провале — «0%» или «+10%»; при успехе — точный `−N%`. В 1366×768 кнопка и результат помещаются в 236 px корзины; на 1280×720 — без page scroll.
- **AI:** AI narrates реакцию Мирты из facts (успех/провал, без выдачи решения), но не выбирает `priceMultiplier`, не бросает кубик и не называет механические числа в narration. `trade.haggle` — только player intent, не AI-директива.
- **Тесты:** `100 → 80` при успехе с d10=10; `100 → 98` при d10=1; `100 → 50` при nat 20; `100 → 100` при провале margin −1; `100 → 110` при margin ≤−5; nat 1 — fail; одна попытка и повторный вызов без RNG; пересчёт всех строк корзины; старый offer → `stale-quote`; `maxDiscount`/`critDiscount` caps; `finalBuy ≥ 0.40 × markedBase`; нет нулевых/отрицательных цен.
- **Open question (только диапазон случайного коэффициента):** должен ли успех всегда давать хотя бы 2% скидки (`0.80–0.98`, рекомендуется: успех ощущается успехом) или допускать «успех без скидки» (`0.80–1.00`, d10 0…10)? Вариант с `0.90–1.10`/`1.00–1.10` не подходит: он смешивает скидку и наценку и ломает требование «success ≥ 0.8, fail 1.0/1.1». Рекомендация — `0.80–0.98`; `110% = 1.10` уже зафиксировано и вопросом не является.

#### T4-02 · P0 · 1.5 d — Кража
- **Цель:** дать рискованный немеханический способ получить товар.
- **Файлы:** `src/core/trade.ts`, `src/core/engine.ts`, `src/shared/contracts.ts`, `tests/core/tradeTheft.test.ts`.
- **Зависит:** T2-02.
- **AC:** `trade.steal` только qty 1 и stock >0; проверка `1d20 + skillBonusFromSheet(sheet,'sleight-of-hand')` против theftDC; успех: stock −1, item +1, золото не меняется, `theftAttempts=1`; провал: item не появляется, attitude −2 (min −5), hostile=true, `theftAttempts=1`, ledger status failed; повторная кража отклоняется; в бою нельзя.
- **Тесты:** success, failure, last item, repeat reject, hostile close, no gold delta, ledger failed.

#### T4-03 · P1 · 2.0 d — Последствия кражи
- **Цель:** провал кражи влияет на мир, а не только на окно.
- **Файлы:** `src/core/trade.ts`, `src/content/encounters.ts`, `src/core/engine.ts`.
- **Зависит:** T4-02.
- **AC:** hostile сохраняется между визитами; повторный открытый визит только с закрытием; опционально `combat.start` для стражи; репутация в NPC card обновляется; theft-флаг виден в ledger.
- **Тесты:** persistence, combat handoff, reputation clamp.

#### T4-04 · P1 · 1.0 d — Проверка через компаньона
- **Цель:** использовать профильного персонажа (Кай) для кражи/торга.
- **Файлы:** `src/core/trade.ts`, `TradeWindow`.
- **Зависит:** T4-02, T-haggle-01.
- **AC:** выбор actorId из партии; бонус берётся из листа выбранного; предмет всё равно попадает в инвентарь игрока (MVP-правило); UI явно показывает, кто бросает; нельзя выбрать недееспособного; для торга используется Persuasion выбранного, для кражи — Sleight of Hand.
- **Тесты:** actor bonus, destination inventory, invalid actor, haggle actor.

### T5 — AI-интеграция

#### T5-01 · P0 · 1.0 d — `AiDirective` и валидация в main
- **Цель:** AI может открыть окно и предложить товары, но не может менять механику.
- **Файлы:** `src/shared/contracts.ts`, `src/main/services/aiService.ts`, `src/ai/provider.ts`, `tests/ai/tradeDirectives.test.ts`.
- **Зависит:** T0-01, T0-02.
- **AC:** `AiDirective` — strict union `trade.open`/`trade.offer`; max 2 директивы; `open` раньше `offer`; main назначает `directiveId`; для authored-Мирты проверяет merchantId/goodId по allowlist; для generated требует `merchantRarity` + `theme` из allowlist и **запрещает itemIds** (P0 валидирует поле, исполнение generated stock — P1 T-rarity-02); unknown tier/theme — validation error; `open.greeting` ≤400 символов, plain text; `offer.lines` ≤8, qty 1…5 и только id из уже сгенерированного стока; любое поле `priceCp`, `totalCp`, `stock`, `goldCp`, `dc`, `itemIds` для generated → вся директива отбрасывается; невалидная директива не меняет state и не ломает narration.
- **Тесты:** valid open/offer, unknown merchant/good/tier/theme, extra price field, generated itemIds, wrong order, 3 directives, oversized text, HTML/injection, no state write.

#### T5-02 · P0 · 1.5 d — Prompt, allowlist и парсинг провайдера
- **Цель:** модель знает только id/имена товаров и формат директив, но не цены/сток.
- **Файлы:** `src/ai/prompts.ts`, `src/ai/provider.ts`, `src/ai/mockProvider.ts`, `src/shared/contracts.ts`, `tests/ai/prompts.trade.test.ts`.
- **Зависит:** T5-01.
- **AC:** в user prompt секция `<trade_allowlist>` с merchant id/name/shopName, `qualityTier`, `theme` и (для authored) good id/name/category/rarity, без price/stock/gold; для generated — только tier/theme, без itemIds; системный prompt требует JSON `directives`, запрещает выдумывать id, количество, цены и механику; provider парсит `directives` и не теряет их; mock-провайдер отдаёт `trade.open` на «Мирта/лавка/торг» для dev/E2E; narration остаётся 120–220 слов и не называет механические числа.
- **Тесты:** prompt snapshot, no price/stock strings, tier/theme allowlist, generated no itemIds, parse directives, invalid JSON fallback, mock trigger.

#### T5-03 · P0 · 1.0 d — Мост directive → окно
- **Цель:** AI-ответ открывает ровно одно окно и не открывает его повторно.
- **Файлы:** `src/renderer/store/gameStore.ts`, `src/renderer/App.tsx`, `src/renderer/components/TradeWindow.tsx`, `tests/renderer/directiveBridge.test.ts`.
- **Зависит:** T5-01, T6-01.
- **AC:** `narrate` складывает директивы в `pendingDirectives`; App открывает окно для `trade.open`; повторный `directiveId` игнорируется; окно того же merchant фокусируется, а не дублируется; для generated `trade.open` движок создаёт сток, а окно получает уже готовый список; `trade.offer` применяется только к открытому тому же merchant и только к существующему стоку; в бою окно не открывается, показывается narration; close очищает pending.
- **Тесты:** reducer store, duplicate id, same merchant, offer before open, offer unknown generated good, combat block.

#### T5-04 · P0 · 0.5 d — Нарратив после сделки
- **Цель:** игрок получает реакцию Мирты, но факты берутся из движка.
- **Файлы:** `src/renderer/store/gameStore.ts`, `src/renderer/components/ChatPanel.tsx`, `src/main/services/aiService.ts`.
- **Зависит:** T2-02, T5-03.
- **AC:** после commit сразу появляется system-сообщение с чеком; затем `ai.narrate` получает `facts` из `TradeResult` (товары, итог, остаток, сток, tier, haggle) и не получает права менять state; AI narrates реакцию без механических чисел; при ошибке AI чек остаётся, добавляется короткий fallback; повторный narration не дублируется.
- **Тесты:** facts builder, no numbers in narration, AI error fallback, no double message, receipt survives.

#### T5-05 · P1 · 2.0 d — Диалог внутри окна
- **Цель:** игрок может спросить Мирту, не закрывая окно.
- **Файлы:** `TradeWindow`, `gameStore`, `prompts.ts`.
- **Зависит:** T5-03.
- **AC:** поле «Спросить Мирту»; AI отвечает narration + `trade.offer`; offer не меняет корзину без действия игрока; лимит запросов/стоимости; ошибка не ломает окно.
- **Тесты:** offer highlights, no auto-cart, rate limit, error.

#### T-ai-pricing-01 · P1 · 2.5 d — AI-множитель цены через общение
- **Цель:** AI может отреагировать на вежливость/грубость ограниченным merchant-wide множителем, но финальную цену, капы, сток и транзакцию считает движок.
- **Файлы:** `src/shared/contracts.ts`, `src/main/services/aiService.ts`, `src/ai/prompts.ts`, `src/core/trade.ts`, `src/core/engine.ts`, `src/renderer/store/gameStore.ts`, `TradeWindow.tsx`, `tests/ai/aiPricing.test.ts`, `tests/core/tradeAiPricing.test.ts`.
- **Зависит:** T5-01, T1-02, T2-02.
- **[P1 justification]** Это расширение прежнего инварианта «AI не задаёт цены» и новый trust boundary; окно с authored-Миртой работает без него. Требует отдельного security-ревью и AI-eval, поэтому не P0.
- **Контракт `trade.priceAdjust` / `merchant.adjustPrice`:** `merchantId`, `socialTone: friendly|respectful|neutral|rude|threat`, `adjustment` — ровно один вариант; в P1 max директив в одном narration response расширяется с 2 до 3 (open + offer + priceAdjust):
  - `{ kind: 'multiplier', value: 0.85…1.15 }` — немедленный merchant-wide множитель к buy-ценам;
  - `{ kind: 'attitude', delta: −1…+1 }` — постоянное изменение attitude, цена меняется через существующую формулу.
  - `reason` ≤200 символов, plain text; `expiresAt` ISO; `idempotencyKey` ≤100. AI не присылает `itemId`, `priceCp`, `basePriceCp`, `stock`, `total`, `discountPct`, `haggleDC`.
- **Валидация и капы:** per-adjustment `0.85…1.15`; cumulative `MerchantState.aiPriceMultiplier` clamp `0.80…1.20`; attitude clamp `−5…+5`; один adjustment за обмен (один narration response), максимум 2 за визит; повторный/просроченный `idempotencyKey` отклоняется; sign enforcement: friendly/respectful → multiplier ≤1.0 или attitudeDelta ≥0, rude/threat → multiplier ≥1.0 или attitudeDelta ≤0, neutral — любой в коридоре. Нарушение знака — отказ, не clamp «наоборот».
- **Применение:** движок обновляет `priceVersion`, пересчитывает buy-цены и корзину; basePrice/stock/gold не меняются; уже выданный `TradeOffer` иммутабелен, старый `expectedTotalCp` → `stale-quote`; commit всегда пересчитывает финальную цену. Финальная цена = `markedBase × attitudeBuy × aiPriceMultiplier × haggleMultiplier`, с полом `0.40 × markedBase` и sell-капом `0.35`, чтобы не было арбитража.
- **UI/AI:** после narration цены обновляются, появляется banner «Мирта смягчилась»/«Мирта насторожилась» с причиной; AI narrates реакцию, но **не называет числа** (проценты/итог); числа показывает только UI движка. Prompt-injection в `reason` не исполняется.
- **Тесты:** clamp per-adjustment/cumulative; floor/ceiling; знак для каждого tone; один adjustment за exchange и 2 за визит; duplicate/expired key; base/stock/gold unchanged; cart reprice; accepted offer unchanged; unknown merchant; AI item/price fields rejected; prompt-injection; no numbers in narration contract.

#### T-destructive-01 · P1 · 3.0 d — Три разрушительные AI-команды
- **Цель:** AI может сломать/уничтожить предмет, конфисковать его или забрать деньги — только через валидируемый GameService, с причиной, аудитом и подтверждением крупных потерь.
- **[P1 justification]** Окно торговли работает без разрушительных команд; это отдельный trust boundary с необратимыми потерями, policy и confirm-UI. Требует security-ревью, поэтому не P0.
- **Файлы:** `src/shared/contracts.ts`, `src/core/inventory.ts`, `src/core/equipment.ts`, `src/core/engine.ts`, `src/main/services/gameService.ts`, `src/storage/migrations.ts` (`inventory_ledger`), `src/storage/repositories.ts`, `src/renderer/components/DestructiveCard.tsx`, `CharacterSheet.tsx`, `EquipmentPanel.tsx`, `src/renderer/store/gameStore.ts`, tests.
- **Зависит:** T2-02/T2-04 (атомарная транзакция и ledger-паттерн), T5-01/T5-03 (directive/confirm-мост).
- **Item condition:** `Item.condition?: 'intact'|'broken'`; `destroyed` — только audit-снимок, строка удаляется. Legacy `broken: true` читается как `condition:'broken'`; наружу `broken` — derived. Broken item: `equipped=false` при поломке, не даёт AC/бонусов, не выбирается для атаки, не экипируется; UI badge «Сломано» + repair-подсказка. Ремонт — отдельный player-only `inventory.repair` (P1, не AI-команда); замена — обычная покупка.
- **`inventory.break`:** `{ mode: 'broken'|'destroyed', itemId, reason, commandId, sceneKey }`; без quantity — одна inventory-строка/стак. `broken` оставляет строку и снимает equipped; `destroyed` удаляет строку; в обоих случаях AC/атаки пересчитываются, audit хранит snapshot. Consumable можно только `destroyed`; breakable — weapon/armor/shield/gear/tool.
- **`inventory.confiscate`:** `{ itemId, quantity (1…stack), reason, recipient?: {kind:'npc'|'merchant'|'guard', id}, commandId, sceneKey }`; атомарно снимает equipped, убирает qty, пересчитывает AC, пишет audit. Если recipient — merchant и itemId есть в каталоге, stock += qty без изменения gold; если нет — audit-only, не появляется в shop grid. Non-merchant recipient — audit/relationship, без inventory-модели NPC.
- **`currency.take`:** `{ amountCp (int ≥1), reason, recipient?, commandId, sceneKey }`; `amountCp ≤ balance`, `== balance` разрешён (остаток 0), больше — отказ `insufficient-funds`; после списания canonical `fromCp`, баланс не отрицательный; audit before/after.
- **Policy:** `destructivePolicy: 'auto'|'confirm'|'disabled'` (settings/session, default `confirm`). `disabled` — директива отклоняется, AI narrates без эффекта. `confirm` — pending-карточка, state не меняется до «Принять»; «Отклонить»/expiry — no-op + audit declined. `auto` — применяется сразу, но **major loss всё равно требует confirm**: equipped, rarity `rare+`, item value ≥50gp, amount ≥25% кошелька (tuning). Silent removal запрещён: всегда card + event + audit.
- **Limits:** ровно один destructive-интент за сцену (`sceneKey`), reason обязателен (1…300 plain text), `commandId` уникален; повторный/просроченный отклоняется. AI не может брать HP, статы, позиции, заклинания, опыт; только три команды. Один item/одна сумма — не пакетный API.
- **Trade interaction:** конфискат торговцу увеличивает stock только по catalog goodId, `trade_ledger` не переписывается; если предмет был в sell-корзине, строка инвалидируется/`stale-quote`; break/destroy не меняет stock и не даёт refund. Продажа stolen-предмета — P1 (флаг `stolenFrom`, реакция торговца/стражи), не входит в базовые три команды.
- **UI:** карточка последствия в чате/inbox: icon + rarity frame, имя, qty/amount, причина, recipient, policy; «Принять»/«Отклонить» для confirm, «Понятно» для auto; `role="alert"`, фокус, 1366×768; broken badge в inventory/equipment; деньги — «Списано X, осталось Y». Никаких toast-only удалений.
- **Тесты:** break equipped weapon/armor → unequip + AC/attack recalc; destroyed row removed; broken не экипируется/не атакует; confiscate qty/partial/full/equipped/recipient merchant stock; gold cap/==balance/over-balance reject; policy auto/confirm/decline/disabled/expiry; major hard-confirm; one per scene; reason missing; duplicate commandId; no HP/stats/position mutation; audit/event/ledger counts; trade cart invalidated; stolen P1.

### T6 — UI

Компоновка — раздел 3. Все размеры в CSS px при 100% масштабе.

#### T6-01 · P0 · 1.5 d — Каркас окна
- **Цель:** оверлей 760×560, который не ломает рабочий стол и доступность.
- **Файлы:** `src/renderer/components/TradeWindow.tsx`, `TradeWindow.css`, `src/renderer/App.tsx`.
- **Зависит:** T3-03.
- **AC:** `role="dialog"`, `aria-modal`, labelledby; backdrop; focus trap; Esc и «Закрыть окно»; возврат фокуса в композер; background scroll заблокирован; close disabled во время commit; ширина `min(760px, calc(100vw - 32px))`, высота `min(560px, calc(100dvh - 32px))`.
- **Тесты:** Playwright/ручной checklist: open/close/Esc/focus return, no page scroll, double-open.

#### T6-02 · P0 · 1.0 d — Шапка, вкладки, поиск, фильтры, кошелёк
- **Цель:** верх окна как в макете и быстрый доступ к покупке/продаже.
- **Файлы:** `TradeWindow.tsx`, `TradeWindow.css`, `src/i18n/ru.ts` (P0 можно локальные ru-константы).
- **Зависит:** T6-01.
- **AC:** eyebrow «Торговля», title shopName, «Торговец: Мирта», AI-бейдж «Ассортимент и атмосфера» с tooltip, бейдж качества (`Обычный/Необычный/Редкий/Очень редкий/Легендарный`), кошелёк, close; вкладки «Покупка/Продажа» с counts; поиск 150 мс, регистронезависимый, по name/description; фильтры Все/Расходники/Снаряжение (+категории tier-пула); счётчик «N товаров» и tier-bound; строки не переполняют шапку на 760.
- **Тесты:** поиск, фильтр, tab counts, wallet format, 6/20/30 count, tier label, count bounds.

#### T6-03 · P0 · 1.5 d — Сетка товаров
- **Цель:** товар читается, цена и сток не врут, добавление в корзину очевидно.
- **Файлы:** `TradeItemCard.tsx`, `TradeWindow.css`, `src/renderer/components/ItemIcon.tsx` (использование).
- **Зависит:** T6-02, T3-03.
- **AC:** 2 колонки; icon 40 px с fallback и `RarityFrame` (T-rarity-frame); name, price, stock, qty stepper, «В корзину»; tooltip цены показывает `priceSource`/`priceNote` (например «PHB · 50 gp»), но не выдаёт homebrew за SRD; stock 0 — disabled «Нет в наличии»; не хватает золота — disabled с причиной; qty clamp по stock; карточка не растягивается на 20–30 товарах; пустой результат поиска — empty state.
- **Тесты:** 6/20/30 fixture, stock 0, qty clamp, icon fallback, rarity frame class/label, filter+search, price source tooltip, homebrew marker.

#### T6-04 · P0 · 2.0 d — Корзина, итог, CTA, ошибки, чек
- **Цель:** игрок всегда понимает, сколько платит, сколько останется и почему кнопка недоступна.
- **Файлы:** `TradeCart.tsx`, `TradeReceipt.tsx`, `TradeWindow.css`, `useTradeCart.ts`.
- **Зависит:** T6-03, T3-04, T-haggle-01.
- **AC:** строки с qty stepper/remove; subtotal, haggle row, total, «Останется»; CTA «Купить за N зм»/«Продать за N зм»; disabled + inline reason для нехватки золота/стока/золота торговца; ошибка не toast-only; чек после commit с составом, итогом, кошельком; «Продолжить»/«Вернуться в историю»; кнопка «Выпросить скидку» с состояниями idle/rolling/result/disabled, `aria-live` результата и причиной disabled; busy state.
- **Тесты:** empty, over budget, merchant poor, stock race, receipt, continue, double-click, haggle success/crit/fail/repricing, disabled after attempt.

#### T6-05 · P0 · 1.0 d — Вкладка продажи
- **Цель:** продажа не выглядит как копия покупки и не предлагает невозможное.
- **Файлы:** `TradeSellList.tsx`, `TradeWindow.css`.
- **Зависит:** T6-04, T3-02.
- **AC:** только sellable catalog items; qty ≤ owned; equipped disabled с «Снимите предмет»; unit buyback; total; merchant gold remaining; empty state «Мирта не берёт ничего из вашего рюкзака»; переход «К покупкам».
- **Тесты:** empty, equipped, partial qty, merchant gold, sell last item.

#### T6-06 · P0 · 1.0 d — 1366×768, 1280×720, 6/20/30 товаров
- **Цель:** окно одинаково рабочее на двух целевых разрешениях и не разваливается на длинном каталоге.
- **Файлы:** `TradeWindow.css`, `tests/fixtures/trade30.ts`, `docs/ui-reference.md` (обновить фактические размеры).
- **Зависит:** T6-04, T6-05.
- **AC:** 1366×768 и 1280×720 — окно 760×560, страница не скроллится; 6 товаров — 3 ряда без внутреннего скролла; 20 (legendary) и 30 (fixture) — скроллится только каталог, поиск/фильтры/корзина закреплены; <620 px высоты — окно `calc(100dvh - 16px)`, каталог в одну колонку, корзина в нижнем листе (деградация, не P0-красота); 0 horizontal overflow.
- **Тесты:** screenshots 1366/1280 × 6/20/30; no page scroll; 20/30-item scroll metrics.

#### T6-07 · P1 · 1.5 d — История сделок
- **Цель:** посмотреть прошлые покупки/продажи без журнала.
- **Файлы:** `TradeHistory.tsx`, `TradeWindow.css`.
- **Зависит:** T2-04, T7-03.
- **AC:** вкладка/секция «История»; дата, направление, строки, total, wallet after; пустое состояние; ≤20 из snapshot, полная — из ledger.
- **Тесты:** empty, 20 cap, pagination.

#### T6-08 · P1 · 1.0 d — Доступность и клавиатура
- **Цель:** окно не только для мыши.
- **Файлы:** `TradeWindow.tsx`, CSS.
- **Зависит:** T6-04.
- **AC:** Tab order, arrow/+- для qty, Enter в поиске, Esc, focus-visible, aria-live на total/error, reduced-motion, контраст AA.
- **Тесты:** axe/manual, keyboard-only сценарий.

#### T6-09 · P1 · 2.0 d — E2E-каркас
- **Цель:** проверять окно в реальном Electron, а не только функции.
- **Файлы:** `package.json`, `playwright.config.ts`, `tests/e2e/trade.spec.ts`.
- **Зависит:** T6-06, T5-03.
- **AC:** `@playwright/test` + Electron launch; отдельный script `test:e2e`; 3 сценария: AI-open → buy → receipt; insufficient funds; 20/30 goods scroll. Учитывает `rebuild:electron` vs `rebuild:node`.
- **Тесты:** сам каркас + 3 сценария.

#### T6-10 · P1 · 1.0 d — Полировка
- **Цель:** окно выглядит частью «бумажного» интерфейса.
- **Файлы:** CSS, `TradeItemCard`, `TradeCart`.
- **Зависит:** T6-04.
- **AC:** subtle open animation (reduced-motion safe); «Мирта советует» badge на featured; haggle dice chip (d20 + d10, crit badge); theft confirmation dialog; no layout shift.
- **Тесты:** visual screenshot, reduced motion, dialog focus, crit/penalty chips.

#### T-rarity-frame · P1 · 1.0 d — Рамка редкости без новых иконок
- **Цель:** показать редкость предмета цветной рамкой/подсветкой одной и той же иконки; не плодить 5 вариантов ассетов.
- **Файлы:** `src/renderer/components/RarityFrame.tsx`, `RarityFrame.css`, `src/renderer/components/ItemIcon.tsx`, `src/renderer/assets/registry.ts` (только проверка/без новых файлов), `src/renderer/styles/tokens.css`, `TradeItemCard.tsx`, `EquipmentPanel.tsx`, `CharacterSheet.css`/`EquipmentPanel.css` (только рамка, без изменения размеров).
- **Зависит:** T-rarity-01; для generated stock — T-rarity-02; визуально — T6-03/T6-05.
- **[P1 justification]** Механика и доступность покупки не зависят от рамки; fallback — текстовый badge/tooltip. Это полировка, которая не должна блокировать P0-транзакции.
- **AC:**
  - Канонический enum `ItemRarity`: `common|uncommon|rare|very-rare|legendary`. `TradeGoodRarity`/`MerchantQualityTier` — алиасы/совместимые типы; `artifact` не добавляем в Phase 6 (зарезервировать можно позже для лута).
  - Цвета: common — серый, uncommon — зелёный, rare — синий, very-rare — фиолетовый, legendary — оранжевый. Один PNG/SVG на все редкости; `RarityFrame` меняет только `box-shadow`/`outline`/pseudo-element и лёгкий фон, не `width/height`, не форму иконки.
  - CSS-переменные: `--rarity-common`, `--rarity-uncommon`, `--rarity-rare`, `--rarity-very-rare`, `--rarity-legendary` + soft-варианты; цвета проходят контраст ≥3:1 к `--surface`/`--surface-alt`; legendary не совпадает с danger-red.
  - `ItemIcon` получает optional `rarity`; приоритет: `Item.rarity` → `TradeGood.rarity` по id → `common`. Отсутствие rarity не ломает старые предметы; размеры `sm/md/lg` и fallback-ромб не меняются.
  - Применение: карточки магазина, иконки инвентаря/экипировки; позже — лут. Не применять к портретам, токенам, иконкам заклинаний.
  - Доступность: не только цвет — `aria-label`/`title` содержит «Обычный/Необычный/Редкий/Очень редкий/Легендарный»; для `rare+` — видимый badge или tooltip; visually-hidden текст в `RarityFrame`; рамка не заменяет focus-ring.
  - **Merchant tier ≠ item rarity:** Мирта `rare` может продавать common-факелы и rare-свиток; generated stock назначает редкость движок по tier/пулу; AI не присылает `rarity`/`itemIds` и не выбирает редкость.
  - UI не создаёт 5 копий SVG; `registry.ts` остаётся 6 item icons, меняется только обёртка.
- **Тесты:** pure mapping `rarity → token/label`; CSS token snapshot/contrast check; `ItemIcon` class/aria-label (DOM-тест или Playwright); registry count не вырос; отсутствие rarity → common; generated stock `rarity ≤ tier.maxItemRarity` (T-rarity-02); AI `trade.open/trade.offer` с `rarity` отклоняется.
- **Не делать:** отдельные иконки на редкость, анимацию «свечения» на каждом кадре, разные размеры рамки, цветовую кодировку без текста.

### T7 — История, журнал, ledger

#### T7-01 · P0 · 0.5 d — Чек и последние сделки
- **Цель:** результат сделки доступен сразу и после перезапуска.
- **Файлы:** `src/core/trade.ts`, `src/shared/contracts.ts`, `tests/core/tradeHistory.test.ts`.
- **Зависит:** T2-02.
- **AC:** `TradeResult.facts` содержит товары/итог/остаток, tier торговца и результат haggle (успех/провал, без решения AI); `trade.lastResult` переживает save/load; `recentTransactions` ≤20, старые вытесняются; ledger/event содержат полный payload; UI не вычисляет факты сам.
- **Тесты:** facts exact, tier/haggle facts, cap 20, reload, ledger/event match.

#### T7-02 · P1 · 0.5 d — Запись в журнал
- **Цель:** важные сделки и кражи попадают в историю кампании.
- **Файлы:** `src/core/trade.ts`, `src/main/services/gameService.ts`.
- **Зависит:** T7-01.
- **AC:** journal entry только для theft/сделки ≥50 зм (порог в контенте); title/body без механики; не дублируется при retry; обычные покупки не спамят журнал.
- **Тесты:** threshold, theft, no duplicate, no entry for small buy.

#### T7-03 · P1 · 1.5 d — Ledger history IPC/export
- **Цель:** полная история и аудит без раздувания снапшота.
- **Файлы:** `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/ipc.ts`, `src/storage/repositories.ts`, `TradeHistory.tsx`.
- **Зависит:** T2-04.
- **AC:** `trade.history` с limit/offset; только чтение; CSV/JSON export; секретов нет; p95 <50 мс на 10k строк.
- **Тесты:** pagination, ordering, export escaping, perf.

#### T7-04 · P1 · 1.0 d — Метрики и kill criteria
- **Цель:** понимать, где торговля ломается, без сети.
- **Файлы:** `src/main/services/gameService.ts`, `src/storage/repositories.ts`, docs.
- **Зависит:** T2-04.
- **AC:** счётчики open/commit/reject по code/duplicate/stale/AI invalid; пишутся локально (events/settings), не в сеть; отчёт SQL/CLI; p95 quote/commit.
- **Тесты:** counters, no secrets, report query.

### T-test-hook — Тестовый вход в торговлю без AI

#### T-test-hook · P0 · 1.5 d — Settings → «Тестирование» → «Открыть тестовую торговлю»
- **Цель:** QA и разработка могут открыть `TradeWindow` с Миртой и 6 товарами до подключения AI, не загрязняя основной save.
- **Файлы:** `src/shared/features.ts` (флаг `testTools`), `src/renderer/components/SettingsPanel.tsx`, `SettingsPanel.css`, `src/renderer/App.tsx`, `src/renderer/components/TradeWindow.tsx`, `TradeWindow.css`, `src/renderer/store/testTradeStore.ts`.
- **Зависит:** T6-01 и T3-03/T3-04 для окна и корзины; preview-режим можно сделать сразу после T6-03, sandbox-commit — после T2-02/T2-03. AI не требуется.
- **AC:**
  - `FEATURE_FLAGS.testTools` добавлен и по умолчанию `false`; секция «Тестирование» рендерится в «Настройках» только при включённом флаге; в основной навигации, topbar, rail и композере кнопки нет. Dev/test-сборка включает флаг явно (`VITE_TEST_TOOLS=1` или `import.meta.env.DEV`), production — нет.
  - Кнопка «Открыть тестовую торговлю» закрывает «Настройки» и открывает `TradeWindow` с `travelingMerchant` (Мирта, «Лавка странника»), 6 товарами из `tradeGoods.ts`, без `pendingDirectives` и без вызова `ai.narrate`.
  - Цены (`priceCp` + `priceSource`), сток, золото торговца, attitude, `qualityTier` и `haggleDC` берутся из контента/`MerchantState`; ручной вход не зависит от API-ключа, провайдера и ответа AI.
  - **Sandbox:** при открытии клонируется текущий `GameSnapshot` в `testTradeStore`; `trade.commit`/`trade.haggle`/`trade.steal` применяются к клону через чистый `reduceGameIntent` (или эквивалентный sandbox-reducer). `window.dnd.game.dispatch` не вызывается; events, `trade_ledger` и snapshots основного save не пишутся.
  - **Preview-only fallback:** если trade-intent ещё не реализован, окно работает в режиме `preview`: каталог, поиск, фильтры, цены, сток и корзина доступны, но CTA disabled с текстом «Preview: транзакции ещё не подключены». Это позволяет проверить вёрстку до T2-02.
  - Баннер в окне: «Тестовая торговля · изменения не сохраняются» + кнопка «Сбросить тестовую сцену». В «Настройках» та же кнопка доступна, пока sandbox-сессия существует, и показывает статус `Sandbox` или `Preview`.
  - Сброс возвращает baseline-клон, stock/gold/attitude Мирты к контенту, `haggle:null`, `aiPriceMultiplier:1.0`, очищает корзину, чек, theft и `lastResult`; основной save не меняется.
  - Закрытие окна не пишет в основной save; повторное открытие начинает с нового baseline-клона. Во время sandbox-commit close блокируется, как в обычном окне.
  - **Главный save не загрязняется:** до/после сессии `getSnapshot()` deep-equal, число events/ledger/snapshot-rows не изменилось, после reload видны прежние золото/инвентарь/сток.
- **Тесты:**
  - unit: `tests/renderer/testTradeSandbox.test.ts` — clone isolation, reset, flag gating, preview CTA, no `game.dispatch` spy calls.
  - integration/E2E: Settings (флаг включён) → «Тестирование» → «Открыть тестовую торговлю» → 6 карточек и официальные цены/источники из T-prices-01; купить 2 факела: 2 мм, sandbox-кошелёк 25 зм → 24 зм 9 см 8 мм, stock 12 → 10; «Сбросить»: 25 зм и stock 12; закрыть; основной save и event/ledger counts не изменились.
  - E2E с флагом выключенным: секции «Тестирование» нет, прямой URL/кнопки нет.
  - Ручной checklist: preview-режим (до commit), AI не вызывается, фокус возвращается после закрытия.
- **Связанный документ:** `docs/phase-6-test-harness.md` — на момент написания в репозитории отсутствует; при создании он становится источником истины по sandbox-режиму и E2E-сценариям, эта задача ссылается на него.

## 3. Поток

### 3.1 Основной сценарий

```
Игрок: «Иду к Мирте» (чат)
  → main: AiService.narrate
  → LLM: narration + directives[trade.open, trade.offer]
  → main: strict Zod + allowlist + max 2 + порядок
  → renderer: pendingDirectives
  → App: TradeWindow(merchantId | merchantRarity+theme, greeting, featuredGoodIds)
  → TradeWindow: buildTradeWindow(snapshot); для generated — seeded stock из движка
  → core: quoteTrade(featured) → TradeOffer для подсветки
  → игрок: корзина (buy/sell, qty)
  → core: quoteTrade(cart) на каждое изменение (debounce 100–150 мс)
  → игрок: «Выпросить скидку» (один раз)
  → game.dispatch({ type:'trade.haggle', merchantId })
  → core: d20 + Persuasion vs haggleDC; d10 → priceMultiplier 0.80–0.98 / crit 0.50 / fail 1.0–1.1
  → snapshot.trade.merchants[].haggle = result; quoteTrade пересчитывает корзину
  → (P1) AI priceAdjust → engine clamp 0.8–1.2 → priceVersion; старый offer остаётся прежним
  → игрок: «Купить за N зм»
  → game.dispatch({ type:'trade.commit', offerId, direction, lines, expectedTotalCp })
  → GameService queue
  → core: пересчёт цены, stock, wallet, merchant gold
  → SQLite tx: trade_ledger + events + snapshots
  → snapshot.trade.lastResult = TradeResult
  → TradeWindow: чек; ChatPanel: system-чек
  → AiService.narrate(facts) → реакция Мирты
  → закрытие: корзина очищена, state не менялся
```

### 3.2 Ветки отказа

| Где | Что | Поведение |
|---|---|---|
| AI | битый JSON/неизвестный id/лишнее поле | директива отбрасывается целиком, narration показывается, окно не открывается |
| AI | `trade.open` в бою | окно не открывается, narration «сейчас не до торговли» |
| AI | unknown `merchantRarity`/`theme` | validation error, директива отброшена, state не меняется |
| AI | generated `trade.open` с itemIds | validation error, движок не принимает выбор предметов |
| AI | `priceAdjust` вне коридора/знака | clamp/отказ по контракту, цена не меняется; narration остаётся |
| Открытие | merchant hostile | окно не открывается или только экран «Мирта не хочет говорить» |
| Корзина | не хватает золота | CTA disabled + «Не хватает X зм», ссылка на продажу |
| Корзина | stock 0 | карточка disabled + «Нет в наличии» |
| Commit | stock изменился | отказ `out-of-stock`, re-quote, сообщение |
| Commit | total изменился | отказ `stale-quote`, re-quote, повторное подтверждение |
| Commit | duplicate offerId | отказ, вторая мутация не происходит, показывается «Сделка уже проведена» |
| Commit | merchant gold < sell total | CTA disabled + «Мирта может заплатить только X зм» |
| Haggle | уже был | кнопка disabled, чип с прошлым результатом; повторный intent отклонён |
| Haggle | nat 20 | `priceMultiplier 0.5`, цены/корзина пересчитаны, offer прежний |
| Haggle | провал margin ≤ −5 | `priceMultiplier 1.1`, цены/корзина пересчитаны, offer прежний |
| Theft | провал | item не появляется, hostile, окно закрывается, ledger failed |
| AI narration | ошибка/таймаут | чек остаётся, короткий fallback, state не меняется |
| Storage | сбой в транзакции | полный rollback, ошибка «Сделка не сохранена», state прежний |

### 3.3 Где живёт истина

- `src/core/trade.ts` — единственная формула цены, проверки и применение.
- `src/core/merchantGenerator.ts` — seeded-ассортимент; AI не выбирает предметы.
- `GameSnapshot.trade.merchants` — runtime-сток/золото/attitude/haggle/aiPriceMultiplier.
- `GameSnapshot.trade.recentTransactions` — последние 20 для UI.
- `trade_ledger` — полный append-only журнал; `events` — событийный след.
- Renderer считает только display-котировку той же чистой функцией; commit всегда пересчитывает.
- AI не пишет в state; P1 `priceAdjust` меняет только ограниченный множитель, который клемпит движок.

### 3.4 Тестовый поток без AI

```
Настройки (только FEATURE_FLAGS.testTools)
  → «Тестирование» → «Открыть тестовую торговлю»
  → App: snapshot clone → testTradeStore (baseline)
  → TradeWindow(merchantId='merchant-mirta', sandbox=true)
  → core: buildTradeWindow + quoteTrade (контент, 6 товаров)
  → корзина/чек работают
  → commit идёт в sandbox-reducer, не в GameService/SQLite
  → «Сбросить тестовую сцену» → baseline clone
  → закрытие → основной save не менялся
```

Если trade-intent ещё не готов, тот же вход открывает окно в `preview`: без commit и без записи, только каталог/цены/корзина.

## 4. UI-компоновка

### 4.1 1366×768

- Backdrop: затемнение `rgba(38,32,26,.48)`, окно по центру.
- Окно: `760×560`, вертикальные поля 104 px, горизонтальные 303 px.
- Шапка 64 px: eyebrow, shopName (serif 22), «Торговец: Мирта», бейдж качества (`Редкий`), AI-бейдж, кошелёк, close.
- Полоса вкладок/поиска/фильтров 44 px.
- Основная область 388 px: каталог `1fr` + gap 12 + корзина 236 px; padding 12.
- Футер 64 px: подпись «Цены и наличие проверяет движок…», «Вернуться в историю».
- В корзине — row «Торг» с кнопкой «Выпросить скидку (СЛ 21)», результатом и `aria-live`.
- 6 товаров: 2 колонки × 3 ряда, карточка ~96 px, внутреннего скролла нет.
- 20–30 товаров: скроллится только каталог; поиск/фильтры/корзина/футер закреплены; 2 колонки, без виртуализации.

### 4.2 1280×720

- То же окно `760×560`, вертикальные поля 80 px, горизонтальные 260 px.
- Никаких изменений внутренней сетки: 760 px достаточно для 2 колонок + корзина.
- При 125% масштабе ОС CSS-viewport может стать ~1024×576: окно уходит в `height: calc(100dvh - 16px)`, каталог — одна колонка, корзина — нижний лист. Это деградация, не основной target.
- Проверка: ни `body`, ни `.trade-window` не дают вертикальный scroll страницы; скролл только у каталога/корзины.

### 4.3 6 товаров

- Все 6 видны сразу, без скролла; tier `rare` для generated — 9–12, но Мирта authored и имеет 6 позиций по исключению.
- Порядок: consumable, затем equipment, внутри — порядок каталога.
- Иконка каждой карточки — один и тот же SVG в `RarityFrame`; рамка не меняет 40 px/форму, редкость дублируется текстом в tooltip/aria-label.
- Пустое место под сеткой не заполняется декоративными блоками.
- Featured-товары получают бейдж «Совет Мирты», но не меняют порядок.
- Бейдж качества `Редкий` и счётчик «6 товаров (authored)»; если generated вернул меньше нижней границы — ошибка контента, не пустая полка.

### 4.4 20–30 товаров

- Tier `legendary` даёт 17–20 позиций; 30 — тестовый fixture выше потолка, чтобы проверить scroll.
- Сетка 2×15, высота карточки фиксирована, текст обрезается 2 строками.
- Поиск/фильтры sticky сверху каталога; счётчик «20 товаров» и tier.
- Корзина не скроллится вместе с каталогом; её строки — свой scroll.
- Виртуализация не нужна до 60 товаров; если появится 100+, это отдельная задача.
- Фильтр «Все/Расходники/Снаряжение» + tier-категории + поиск комбинируются; пустой результат — empty state.

### 4.5 Пустые состояния и ошибки

| Ситуация | Текст | Действие |
|---|---|---|
| Поиск ничего не нашёл | «Ничего не найдено» | «Сбросить фильтры» |
| Весь сток 0 | «Полки опустели. Мирта разводит руками.» | «Вернуться в историю» |
| Корзина покупки пуста | «Корзина пуста. Выберите товары слева.» | CTA disabled |
| Корзина продажи пуста | «Выберите, что продать.» | CTA disabled |
| Нет sellable | «Мирта не берёт ничего из вашего рюкзака.» | «К покупкам» |
| Не хватает золота | «Не хватает 25 зм. Продайте что-нибудь или уменьшите количество.» | «Перейти к продаже» |
| Нет золота у торговца | «У Мирты не хватает золота: она может заплатить X зм.» | уменьшить qty |
| Товар кончился | «Последний товар только что купили.» | «Обновить» |
| Цена изменилась | «Цена изменилась: 48 → 50 зм. Подтвердите новую цену.» | re-quote |
| Скидка уже просили | «Мирта уже назвала окончательную цену.» | кнопка disabled |
| Haggle crit | «Критический успех: −50%» | цены пересчитаны |
| Haggle fail | «Провал: 0%» или «Провал: +10%» | цены пересчитаны |
| Пул tier пуст | «Торговец не смог собрать ассортимент.» | ошибка контента/close |
| AI изменил цену | «Мирта смягчилась» / «Мирта насторожилась» | re-quote |
| Мирта hostile | «Мирта больше не хочет торговать.» | close |
| AI недоступен | чек + «Мирта молча кивает.» | close/continue |
| Бой начался | «Сейчас не до торговли.» | close |

Ошибки показываются inline в корзине/на карточке, не только toast. CTA всегда объясняет, почему disabled.

### 4.6 Тестовый вход в «Настройках»

- Секция «Тестирование» находится внизу «Настроек», после AI-полей, перед футером; рендерится только при `FEATURE_FLAGS.testTools`.
- Заголовок «Тестирование», подпись «Локальная проверка окна торговли без AI. Изменения не попадают в сохранение».
- Кнопка «Открыть тестовую торговлю» (primary/secondary, не danger).
- Рядом — статус `Sandbox` или `Preview` и кнопка «Сбросить тестовую сцену» (disabled, если сессии нет).
- В самом окне торговли — тонкая полоса сверху или под шапкой: «Тестовая торговля · изменения не сохраняются» + «Сбросить» + «Закрыть».
- В production-сборке с выключенным флагом секции нет; прямой навигации к ней нет. Это не «скрытая кнопка в основном UI», а отдельный тестовый инструмент.

## 5. Минимальная версия за 2 недели

### 5.1 Что входит

- Один authored-торговец Мирта, 6 товаров, id/иконки из макета, **официальные цены и источники из T-prices-01**.
- Контракты, `trade` slice, ленивый MerchantState, `qualityTier: rare` и tier-поля.
- Цена: markup × attitude × AI-множитель (1.0 в MVP) × haggle; caps, целые cp, финальный пол 0.40.
- Покупка и продажа, корзина на два направления, qty, лимиты.
- Сток, золото торговца, кошелёк, inventory merge.
- Атомарный commit: snapshot + event + `offerId`-идемпотентность; ledger-таблица — упрощённо или P1.
- `T-haggle-01`: «Выпросить скидку», один d20 + d10, DC из greed/attitude/resistance, crit 0.5, success 0.8–0.98, fail 1.0/1.1, одна попытка.
- Кража: один товар, один бросок, успех/провал, hostile при провале; без стражи/боя.
- AI: `trade.open` + featured 3–6 товаров в одном ответе; без диалога внутри окна; без `priceAdjust`.
- Tier-модель и матрица — в MVP; **seeded-генератор и AI priceAdjust — P1, не в MVP**.
- UI 760×560: шапка с tier, вкладки, поиск, фильтры, сетка, корзина, кошелёк, продажа, чек, ошибки, кнопка скидки.
- Чек + system-сообщение; AI-нарратив после сделки — если успевает, иначе fallback.
- `T-test-hook`: Settings → «Тестирование» → «Открыть тестовую торговлю»; sandbox без записи в основной save; reset. Preview-режим доступен сразу после каркаса окна.
- Unit + integration тесты; ручной E2E на 1366×768 и 1280×720; sandbox E2E без AI.

### 5.2 Что отложить

- Второй authored-торговец, реестр, scene allowlist.
- Seeded-генератор по tier/theme (T-rarity-02) и пул на 20 legendary-позиций.
- AI `priceAdjust` / `merchant.adjustPrice` (T-ai-pricing-01).
- 30 товаров как production-контент (лейаут проверить на фикстуре, но не наполнять).
- Полная ledger-таблица/history IPC/export (если не влезает — события + recentTransactions).
- Restock/игровые дни.
- Смешанная корзина, «продать всё», пресеты.
- Репутация, стража, бой после кражи, проверка через Кая.
- Диалог «Спросить Мирту» внутри окна.
- История-вкладка, журнал, метрики.
- A11y-полировка, анимации, i18n-извлечение, price breakdown.
- Playwright/E2E-каркас.

### 5.3 План на 10 рабочих дней (2 разработчика)

| День | Dev A (core/storage) | Dev B (UI/AI) |
|---|---|---|
| 1–2 | T0-01…03, T-prices-01 | T6-01, каркас окна, токены |
| 3–4 | T1-01…03, T-rarity-01 | T6-02…03, каталог; T-test-hook (preview) |
| 5–6 | T2-01…04, T3-01…02 | T6-04…05, корзина/продажа |
| 7 | T-haggle-01, T4-02 | T5-01…02, prompt/provider |
| 8 | T3-03, T7-01 | T5-03…04, мост и чек; T-test-hook (sandbox commit) |
| 9 | интеграция, rollback/идемпотентность | T6-06, 1366/1280, empty states |
| 10 | тесты, фиксы | ручной QA, фиксы |

Оценка MVP: 24–28 dev-days. Если к концу дня 7 интеграция красная, порядок сокращения: (1) featured offers, (2) AI-нарратив после сделки → шаблон, (3) кража → только успех/провал без hostile, (4) ledger → events. Не сокращать: атомарность, идемпотентность, host-цену, allowlist, официальные цены/источники, формулу haggle, ошибки нехватки золота/стока, sandbox-изоляцию `T-test-hook` (иначе QA загрязняет save).

## 6. Тесты

### 6.1 Unit

- **Цена:** 11 attitude × 4 haggle-состояния × 3 AI-множителя × 6 товаров; точные cp; clamp; min 1; `finalBuy ≥ 0.40 × markedBase`; buy > sell; округление.
- **Официальные цены:** 6 товаров, точные `priceCp`, `priceSource`, `priceNote`, `edition`; scroll — homebrew, не SRD/PHB; никаких «цен макета как официальных».
- **Tier:** каждый из 5 tier → count/pool/maxRarity/stock/markup/greed/resistance bounds; unknown tier; Mirta rare + authored exception 6<9–12.
- **Rarity frame:** `ItemRarity` → token/label; common default; `rare+` accessible label; registry count 6 (no 5 asset copies); generated rarity ≤ tier max; AI `rarity` rejected.
- **Генератор:** 1000 seed × 5 tier; deterministic same seed; count/category/rarity/stock; no duplicates; AI itemIds rejected.
- **Валюта:** 0…1 000 000 cp roundtrip; отрицательные/float reject; формат.
- **Корзина:** qty 1/99/0/100, 12/13 строк, дубли, stock, wallet, merchant gold, equipped, unknown id.
- **Покупка:** новый item, merge `explorers-pack`, qty>1, несколько строк.
- **Продажа:** partial, last item, equipped, non-catalog, qty>owned.
- **Haggle:** `100→80` success d10=10, `100→98` d10=1, `100→50` nat20, `100→100` fail margin −1, `100→110` fail margin ≤−5; nat1 fail; one attempt/repeat; no transaction row.
- **AI pricing:** clamp 0.85–1.15 / cumulative 0.8–1.2; tone sign; one per exchange/2 per visit; idempotency; cart reprice; accepted offer unchanged.
- **Theft:** success/failure, last item, repeat, hostile, no gold.
- **Destructive:** break equipped weapon/armor → unequip + AC/attack recalc; destroyed removes row; broken not equippable/attackable; confiscate partial/full/equipped/recipient; gold ==balance/over-balance; policy auto/confirm/decline/disabled; one per scene; reason/commandId.
- **История:** cap 20, facts, reload.

### 6.2 Integration

- `GameService.dispatch` + real `:memory:` SQLite: buy/sell updates wallet, inventory, stock, merchant gold, ledger, event, snapshot.
- Rollback: throw after ledger insert / after event append / before snapshot save; reload shows old state; counts unchanged.
- Idempotency: sequential double, `Promise.all` double, retry after restart; exactly one ledger row/event.
- Stale: quote → haggle → commit; quote → AI priceAdjust → commit; quote → stock change → commit; all rejected without mutation.
- Migration v1→v2 twice; `trade_ledger` unique; old snapshot without trade parses.
- Destructive integration: `inventory_ledger` unique `command_id`; break/confiscate/currency.take + snapshot/event in one transaction; rollback on injected failure; inventory/AC/currency unchanged on reject.
- 10 000 randomized buy/sell/haggle/AI-price/theft sequences seeded: no negative money/stock/qty, no duplicate offer, finalBuy > sell, total conservation (player+merchant+ledger).

### 6.3 AI/contract

- Valid `trade.open`/`trade.offer`; unknown merchant/good; unknown `merchantRarity`/`theme`; generated open with itemIds; extra `priceCp`/`stock`/`gold`; qty 0/100; 9 lines; 3 directives; offer before open; HTML/script/injection; oversized greeting.
- `trade.priceAdjust`: valid multiplier/attitude; out-of-range; tone/sign mismatch; duplicate/expired key; AI item/price fields; prompt-injection in reason.
- Destructive: only `inventory.break`/`inventory.confiscate`/`currency.take`; unknown destructive intent, missing reason, amount > balance, qty > stack, HP/stat/position fields, second command in scene, duplicate commandId, policy disabled/decline.
- Invalid directive → narration survives, state hash unchanged.
- Prompt contains allowlist names/ids/tiers/themes, no prices/stock/gold; generated prompt has no itemIds.
- Provider parses directives; mock emits open on trigger.
- 30 scripted prompts: ≥90% valid directives, 0 state writes.

### 6.4 E2E (после T6-09)

1. AI stub → `trade.open` → окно → 2 факела → quote 2 мм (1 cp × 2) → buy → wallet/stock/inventory/receipt → chat narration.
2. Двойной клик buy → один commit, второй отказ, ledger одна строка.
3. Зелье 49 зм при кошельке 25 зм → CTA disabled, «Не хватает 24 зм».
4. Stock 0 → карточка disabled.
5. Haggle success на верёвке (base 100 cp) с d10=10 → 80 cp; повторная попытка disabled; старый quote stale.
6. Haggle crit nat 20 → 50 cp; fail margin ≤−5 → 110 cp; fail margin −1 → 100 cp.
7. Theft failure → hostile, окно закрыто, item не появился.
8. 20/30 goods fixture → каталог скроллится, страница нет; 1280×720.
9. AI invalid directive / unknown tier / generated itemIds → окно не открылось, narration есть, state не изменён.
10. P1 AI `priceAdjust`: friendly multiplier 0.9 → цены ниже, корзина пересчитана; rude 1.1 → выше; повторный key отклонён; base/stock не изменились.
11. P1 destructive: AI `inventory.break` equipped armor → confirm card → accept → unequip + AC recalculated; decline → state unchanged; `currency.take` > balance → reject; duplicate commandId → one audit row.
12. `T-test-hook`, флаг включён: Settings → «Тестирование» → открыть; 6 карточек и официальные цены/источники; купить 2 факела; sandbox-кошелёк 25 зм → 24 зм 9 см 8 мм, stock 12 → 10; «Сбросить тестовую сцену» → 25 зм/12; закрыть; основной save, events и ledger не изменились.
13. `T-test-hook`, флаг выключен: секции «Тестирование» нет; прямого входа в тестовую торговлю нет.
14. `T-test-hook`, preview-режим (trade-intent ещё не готов): окно открывается, каталог/цены/корзина работают, CTA disabled, `ai.narrate` не вызывается.

E2E-каркас требует `@playwright/test` и Electron launch; нативных ABI два — unit и E2E запускаются разными script после соответствующего rebuild. Для sandbox-сценариев тестовая сборка включает `FEATURE_FLAGS.testTools`; production-сборка — нет.

## 7. Риски, эксплойты, kill criteria

### 7.1 Риски и эксплойты

| Риск/вектор | Как проявляется | Защита | Проверка |
|---|---|---|---|
| Двойной commit | double click/retry | `offerId` + unique ledger + очередь GameService | integration double |
| Подмена цены | renderer/AI присылает `priceCp`/`totalCp` | strict schema, commit пересчитывает | contract test |
| AI задаёт сток/золото | лишние поля в directive | `.strict()`, allowlist, drop whole | AI test |
| AI задаёт финальную цену | `priceAdjust` вне коридора | только ограниченный множитель/attitude, engine clamp, floor/ceiling | AI/integration |
| AI выбирает предметы generated | itemIds в `trade.open` | generated принимает только tier/theme; itemIds reject | AI test |
| Официальная цена выдумана | «SRD» без источника | `priceSource`/`priceNote`; нет цены → homebrew + note | content test |
| Отрицательный qty/overflow | qty −1/1e9 | int 1…99, safe integer, max lines | unit |
| Валюта/округление | 0.1+0.2, обмен pp/ep | всё в cp, canonical fromCp | roundtrip |
| Продажа надетого | снять броню и продать | reject `item-equipped` | unit/UI |
| Дюп продажи | stale UI, qty > owned | revalidate qty на commit | integration |
| Арбитраж buy→sell | crit/AI-скидка ниже выкупа | finalBuy ≥0.40 × markedBase > sell max 0.35 | price matrix |
| Реролл haggle | закрыть/открыть | `haggle` в MerchantState, один на сессию | integration |
| Tier-пул пуст/дубли | generator недобрал | bounds check, deterministic seed, content error | generator test |
| Редкость только цветом | дальтоник не видит | badge/tooltip/aria-label + контраст | a11y/manual |
| 5 копий иконок на редкость | раздувание ассетов | один SVG + `RarityFrame`, registry count test | asset test |
| Merchant tier = item rarity | common-факел стал rare | tier только cap/пул; item rarity отдельно | UI/data test |
| Silent destructive removal | предмет исчез без карточки | policy + confirm + audit, UI card | E2E |
| AI destructive overreach | HP/статы/позиции | только три интента, strict schema, allowlist | AI test |
| Broken armor AC desync | AC остался прежним | unequip + recompute + ignore broken в AC/attack | unit |
| Confiscate partial stack | qty/equipped рассинхрон | atomic qty, unequip, ledger snapshot | integration |
| Gold negative | take > balance | `amountCp ≤ balance`, canonical fromCp | unit |
| Confirm bypass/duplicate | повторный commandId | unique inventory_ledger, pending expiry | integration |
| Спам кражи | повторные попытки | theftAttempts, hostile | integration |
| Устаревший сток | второе окно | revalidate + stale/out-of-stock | integration |
| Раздувание snapshot | 1000 сделок | cap 20, ledger отдельно | cap test |
| SQLite lock | долгая транзакция | busy_timeout 5s, один queue, короткая tx | stress |
| Переполнение UI | 30 товаров/720p | внутренний scroll, fixed footer | screenshots |
| AI открывает не там | нет location-модели | P0 один merchant; P1 scene allowlist | prompt test |
| AI врёт о цене в тексте | narration «за 50 зм» | UI-цена авторитетна; P1 regex-guard | manual/AI test |
| Кража в бою | окно во время combat | reject по `combat.status` | integration |
| Потеря чека | AI timeout | system-чек сразу, narration отдельно | E2E |
| Тестовая торговля пишет в save | sandbox вызывает `game.dispatch` | `testTradeStore` + pure reducer, `game.dispatch` запрещён; deep-equal save | E2E/unit spy |
| Тестовый флаг в production | `testTools` включён в сборке | build-time flag, false by default, отдельная E2E-сборка | build/UI test |
| Preview принят за сделку | игрок ждёт покупку | баннер `Preview`, CTA disabled, явный текст | E2E |

### 7.2 Kill criteria

| Метрика | Порог | Действие |
|---|---|---|
| Дюпы/отрицательные суммы в 10 000 random sequences | >0 | стоп, фикс; до фикса только фиксированные цены без продажи |
| Повторные `offerId` в 50 ручных сделках | >1% | упростить до одного товара за сделку |
| `stale-quote` в ручном QA | >5% | убрать AI priceAdjust, оставить haggle |
| Haggle вызывает спор/непонимание | >20% тестеров | упростить до success 0.8 / fail 1.1 без d10 |
| Валидность AI-директив на 30 промптах | <90% | menu-entry вместо AI-open |
| Tier-генератор недобирает count | >1% seed | P1 не включать, authored-only |
| p95 commit на 10k ledger | >150 мс | убрать history-join, оставить ledger append |
| 30 товаров, scroll FPS | <50 | cap 24 товара в MVP |
| 760×560 при 1280×720 | page scroll/обрезка CTA | уменьшить до 720×520 или cart в нижний лист |
| E2E-каркас | >3 дней | ручной checklist + unit/integration |
| Загрязнение save тестовой торговлей | >0 изменений | отключить sandbox-commit, оставить preview-only |
| P0 | >36 dev-days | резать P1 и theft-последствия, не атомарность |

## 8. Блокеры и решения

1. **Нет AI-directive слоя.** В коде отсутствуют `AiDirective`, `directiveId`, `seq`; `AiNarrationResponse` не имеет директив. T5 нельзя начать без решения: делать trade-only расширение сейчас или ждать общий Phase 6 P0. Рекомендация: trade-only `directives` в `AiNarrationResponse`, позже слить с общим конвертом. Это больше не блокирует проверку окна: `T-test-hook` открывает Мирту без AI.
2. **Нет UI/E2E-каркаса.** Vitest работает в `node`, нет jsdom/RTL/Playwright. E2E — отдельная задача с новыми dev-deps. Это блокер для T6-09, не для MVP. `T-test-hook` даёт ручной вход до появления Playwright.
3. **Конфликт ABI better-sqlite3.** `npm test` делает `rebuild:node`, Electron — `rebuild:electron`. Unit и E2E нельзя гонять одной командой без rebuild. Нужны раздельные scripts.
4. **Нет игровых часов.** «Один раз за визит» в MVP = одна сессия/снапшот. Иначе реролл haggle/кражи. Нужно решение до T4.
5. **Нет цены для произвольного лута.** P0 продаёт только 6 catalog goods. Если игрок ждёт продажу любого предмета — нужен `Item.properties.sellPriceCp` или категорийные ставки, это отдельный контент-таск.
6. **Баланс стартового золота.** У Лиэль 25 зм. По официальным ценам зелье лечения 50 зм, противоядие 50 зм, свиток 2,500 зм (homebrew-оценка), факел 1 мм, верёвка 1 зм, набор 10 зм. Заголовочный товар недоступен; это нормально, но QA идёт на факеле/верёвке/наборе. Не менять rules и не подгонять официальные цены под макет.
7. **Смена `GameSnapshot`.** Новый `trade` slice затрагивает seed, mock, storage-фикстуры и `GameService`. Нужен тест старого snapshot JSON до начала UI.
8. **Нет scene/location allowlist.** AI может открыть Мирту где угодно. P0 допускает одного торговца; P1 — `sceneMerchantIds`.
9. **Мирта не в NPC-карточках.** Нет портрета/отношения; репутация из T4-03 некуда писать, кроме `MerchantState.attitude`. P1 решает.
10. **Ошибки `GameService` — строки, не коды.** UI различает «не хватает золота/сток/устарело» по сообщению. P0 терпимо, P1 — типизированный `TradeErrorCode` в IPC.
11. **Флаг `testTools` и сборки.** Нужна явная матрица: production — `false`; dev/test — `true`; E2E — отдельная сборка. Если флаг включается в общем `features.ts` без build-time разделения, тестовая кнопка уедет игроку. Решение до T-test-hook.
12. **Провенанс цен.** Для `Scroll of Protection` нет точной печатной цены: DMG даёт только rarity band `rare` 501–5,000 gp. 2,500 gp — homebrew-конвенция, не SRD/PHB. Нужно подтверждение владельца продукта; нельзя писать «SRD 5.1» без строки-источника.
13. **Пул для legendary.** Tier `legendary` требует 17–20 позиций, а в текущем контенте 6. Для generated-торговцев нужен пул минимум 20 предметов с rarity/theme; это отдельная контент-задача внутри T-rarity-02.
14. **AI priceAdjust — новый trust boundary.** Даже ограниченный множитель требует security-ревью: prompt injection, sign enforcement, cumulative cap, idempotency. Поэтому P1, не P0.
15. **Item instance model для condition.** Сейчас инвентарь — стопки по `id`; `condition` на строке означает «сломан весь стак». Для частичной поломки/конфиската одной единицы нужен `instanceId` или split-rule; в P1 `inventory.break` работает со строкой/стаком, partial — отдельная задача.
16. **Нет sceneId.** «Один destructive за сцену» в P1 = один за AI-exchange/`sceneKey`; полноценная сцена появится с combat/scene model. Нужно решение до T-destructive-01.
17. **Destructive confirm storage.** Pending-подтверждение должно пережить перезапуск или явно истекать; иначе AI-директива может «потеряться» или примениться дважды. Решить вместе с `inventory_ledger`.

## 9. Definition of Done

- Все P0-задачи закрыты; P1 явно перечислены как отложенные.
- `npm run typecheck`, `npm test`, `npm run build` зелёные.
- Старый снапшот без `trade` открывается; миграция v2 идемпотентна.
- 10 000 случайных операций: 0 дюпов, 0 отрицательных сумм/стоков, conservation сходится.
- 50 ручных сделок: 0 дублей, 0 «золото ушло, товар не пришёл».
- 6 товаров имеют официальные `priceCp/priceSource/priceNote/edition`; `scroll-of-protection` помечен homebrew, а не SRD/PHB; цены макета не выданы за официальные.
- Редкость показывается `RarityFrame`: common серый, uncommon зелёный, rare синий, very-rare фиолетовый, legendary оранжевый; один ассет на все редкости, без 5 копий; `aria-label`/tooltip с названием, контраст ≥3:1; merchant tier не равен item rarity.
- Если включён `T-destructive-01`: только `inventory.break`, `inventory.confiscate`, `currency.take`; broken снимается с экипировки и не даёт AC/атак; destroyed удалён; confiscate/currency атомарны с audit; политика auto/confirm/disabled, крупные потери требуют подтверждения; нет silent removal и нет HP/статов/позиций от AI.
- Haggle: `100→80` success d10=10, `100→98` d10=1, `100→50` nat20, `100→100` fail margin −1, `100→110` fail margin ≤−5; повторная попытка блокируется; корзина/итог/остаток пересчитаны; старый offer не изменён.
- Tier-модель: Mirta `rare` и 6 authored-позиций (исключение из generated 9–12); counts/pool/maxRarity/stock/markup/greed/resistance проверены; seeded-генератор — P1, если включён, детерминирован и не принимает itemIds от AI.
- AI: 30 промптов, ≥90% валидных директив, 0 записей в state из AI; AI не задаёт финальную цену; P1 priceAdjust клемпится 0.85–1.15 за adjustment и 0.8–1.2 cumulative.
- 1366×768 и 1280×720: окно 760×560, страница не скроллится, 6/20/30 товаров проверены.
- Нехватка золота, отсутствие стока, hostile, stale и AI-ошибка имеют явный UI-текст и не оставляют полусделки.
- Ledger/event/snapshot совпадают по количеству и суммам после рестарта.
- `T-test-hook`: при включённом `FEATURE_FLAGS.testTools` окно с Миртой и 6 товарами открывается без AI; sandbox-покупка/продажа не меняет основной save; «Сбросить тестовую сцену» возвращает baseline; при выключенном флаге секции «Тестирование» нет.
- `docs/ui-reference.md` обновлён фактическими размерами окна и поведением 6/20/30.
