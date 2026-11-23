# Phase 6 V0 — smoke gate

Дата: 2026-11-21. Область: W4 hardening, AI-only combat/trade, testTools,
release surface. Playwright **не установлен и не требуется**: V0-G5
принимает детерминированный mock-smoke + подписанный ручной Electron smoke
(`docs/phase-6-v0-plan.md` 10.3, `docs/phase-6-verification-policy.md`).

## 1. Автоматический детерминированный smoke (L0/L1, без Electron)

Моки не ходят в сеть: `fetch` подменён на функцию, которая роняет тест при
любой попытке сетевого вызова.

```powershell
npx vitest run tests/ai/mockProviderSmoke.test.ts tests/security/ipcAuthMatrix.test.ts tests/security/testToolsGate.test.ts tests/main/testSessionIpc.test.ts
```

Что доказывается:

| Проверка | Файл |
|---|---|
| AI offline → 0 боёв/торговли, ошибка провайдера | `tests/ai/mockProviderSmoke.test.ts` |
| Битый AI JSON → 0 применённых директив | `tests/ai/mockProviderSmoke.test.ts` |
| `encounter.start` → confirm → один `setup`-бой | `tests/ai/mockProviderSmoke.test.ts` |
| `trade.open` → confirm → окно Мирты ровно один раз | `tests/ai/mockProviderSmoke.test.ts` |
| `trade.open + trade.offer`: окно открыто, offer отклонён (known P1) | `tests/ai/mockProviderSmoke.test.ts` |
| Renderer не шлёт scene/party/facts/allow/policy/world/campaign | `tests/security/ipcAuthMatrix.test.ts` |
| Нет public `combat.start`/`campaign.end`/`world.delete`/secret-каналов | `tests/security/ipcAuthMatrix.test.ts` |
| `testTools=false` → нет `test:*` IPC; `true` → sandbox работает | `tests/main/testSessionIpc.test.ts` |
| `VITE_TEST_TOOLS` default false, opt-in только `1`/`true` | `tests/security/testToolsGate.test.ts` |

## 2. Ручной Electron smoke (обязательный V0-G5 gate)

### 2.1 Подготовка

```powershell
# dev/QA: testTools включён compile-time
$env:VITE_TEST_TOOLS = '1'
npm run dev

# release-like: testTools выключен (переменная не задана)
Remove-Item Env:VITE_TEST_TOOLS -ErrorAction SilentlyContinue
npm run dev
```

Не использовать `npm run build`/native в L0/L1. Если запускался `npm test`,
перед Electron нужен `npm run rebuild:electron` (L2 policy).

### 2.2 S5 — AI offline

1. Settings → AI: неверный base URL или отсутствующий ключ.
2. В игре попросить начать бой/засаду.
3. Ожидаемо: бой **не** начался, показана ошибка и ссылка «Настройки AI».
4. В topbar и `CombatPanel` нет кнопки ручного старта боя.

### 2.3 S1 — AI combat (важно: только при настроенном AI)

1. Настроить рабочий AI provider и ключ.
2. Попросить Director начать засаду.
3. Появляется карточка подтверждения; нажать «Подтвердить».
4. Ожидаемо: `CombatWindow` в `setup`, auto-placement, кнопка «Начать бой».
5. Begin → 3 раунда move/attack/next-turn → result card.
6. Victory/defeat/retreat/enemies-fled: return в игру; кампания не удалена и
   не завершена.
7. Повторный confirm той же карточки не создаёт второй бой.

> В production Electron mock-provider не выбирается через UI. Детерминированный
> encounter/trade прогон — раздел 1; ручной S1 проверяет реальный provider.

### 2.4 S2 — AI trade

1. Попросить Director открыть лавку Мирты.
2. Confirm → `TradeWindow` 760×560, stock Мирты, wallet.
3. Собрать корзину buy ± sell, quote → commit.
4. Повторный commit того же `offerId` → duplicate, одна транзакция.
5. Stale quote/stock → re-quote, без записи.
6. Если AI вернул `trade.open + trade.offer` одним ответом: окно **открывается**,
   `trade.offer` получает receipt `rejected` — это known P1, не блокер V0 UI.
7. `trade.offer` следующим ходом (follow-up) в V0 не реализован; не считать
   регрессией.

### 2.5 testTools on/off

`testTools=on`:

1. Settings → «Тестирование» виден.
2. Combat sandbox: start → begin → 3 раунда → reset/close.
3. Trade preview Мирты: stock и цены видны, commit недоступен
   (`engineReady=false`).
4. В DevTools `window.dnd.test` существует; вызовы идут в `test:*`.
5. Save не меняется: после закрытия sandbox продолжить игру — снапшот,
   журнал, NPC и кошелёк прежние.

`testTools=off`:

1. Секции «Тестирование» нет.
2. `window.dnd.test === undefined`.
3. `window.dnd` не содержит `test`.
4. Прямой `ipcRenderer.invoke('test:start-combat', ...)` недоступен; в main
   обработчик не зарегистрирован (см. `tests/main/testSessionIpc.test.ts`).

### 2.6 Manual start и release surface

```powershell
# Только после свежего `npm run build` без VITE_TEST_TOOLS.
# Stale out/ ожидаемо падает: в нём могут остаться старые ai:narrate/manual-start.
node scripts/check-release-surface.mjs
```

Плюс визуально: в topbar нет «Начать бой», в `CombatPanel` нет «Начать засаду
гоблинов»; бой начинается только из AI-карточки.

### 2.7 1366×768 и 1280×720

1. Отресайзить окно до 1366×768 и 1280×720.
2. `CombatWindow` и `TradeWindow`: нет горизонтального скролла, все цели
   ≥44 px, focus-visible читается, 200% zoom не обрезает текст.
3. `prefers-reduced-motion: reduce` отключает анимации.

## 3. Release L2 checklist (V0-G5)

- [ ] `npm test` (полный suite + `rebuild:node`) зелёный.
- [ ] `npm run build` зелёный.
- [ ] `node scripts/check-secrets.mjs` PASS (snapshot/IPC/prompt/logs/renderer).
- [ ] `node scripts/check-release-surface.mjs` PASS (нет `test:*`/public
      `combat.start` в release preload/renderer).
- [ ] `npm run verify:native` PASS.
- [ ] `VITE_TEST_TOOLS` не задан; Settings без секции «Тестирование».
- [ ] AI offline → 0 боёв; ошибка + «Настройки AI».
- [ ] AI encounter confirm → setup → begin → result.
- [ ] AI trade confirm → TradeWindow → quote/commit.
- [ ] `SECRET_MARKER`/`CANARY_NPC_SECRET_DO_NOT_SHIP` отсутствует в snapshot,
      IPC, prompt, логах, renderer fixture.
- [ ] Snapshot p95 ≤512 КБ (hard limit 1 МБ).
- [ ] 1366×768 и 1280×720 без горизонтального скролла.
- [ ] Подписанный ручной smoke (QA + ARCH).

## 4. Known P1

| ID | Что | Статус |
|---|---|---|
| `trade.offer` follow-up | `trade.offer` receipt отклоняется (`policy-denied`/`unknown-item`), окно открыто | P1, задокументировано, не реализуется в W4 |
| `priceAdjust` | V1/P1, `disabled` в V0 | вне V0 |
| Playwright | не установлен; E2E заменён mock-smoke + ручным gate | P1, без установки |

## 5. Подпись

| Роль | Имя | Дата | Результат |
|---|---|---|---|
| QA | | | [ ] PASS / [ ] BLOCK |
| ARCH | | | [ ] PASS / [ ] BLOCK |
| Owner | | | [ ] release approved |
