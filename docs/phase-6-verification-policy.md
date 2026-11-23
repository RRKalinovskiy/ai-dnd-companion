# Phase 6 — Verification Policy (V0)

Дата: 2026-11-21. Статус: обязательна для всех 28 задач V0, волновых и release gates, а также для ревью. Задачи, оценки и scope не меняются; источник истины по объёму — `docs/phase-6-v0-plan.md`.

**Главное правило.** Проверяется только сделанное. Файл, который не менялся и не является прямой зависимостью изменения, не тестируется. «На всякий случай» — запрещённая причина запуска.

## 1. Уровни проверки

| Уровень | Когда | Обязательно | Запрещено |
|---|---|---|---|
| **L0** | после каждой задачи, до ревью | typecheck затронутых tsconfig; 1–3 targeted test files, ≤~50 тестов; команда ≤60 c | build, native, Electron, full suite, suites всей волны |
| **L1** | конец волны, V0-G1…V0-G4 | typecheck node + web; только impacted suites по матрице; smoke/SSR/secret scan — если затронуты | full suite, build, native |
| **L2** | V0-G5/release или явная просьба | `npm test`, build, `check:secrets`, `verify:native`, smoke | — |

**L0 — команды.**

```powershell
npx tsc --noEmit -p tsconfig.node.json
npx tsc --noEmit -p tsconfig.web.json
npx vitest run tests/<area>/<file>.test.ts tests/<area>/<file2>.test.ts
```

Обычно проверяются оба tsconfig — это быстро. Один допустим, только если изменённых файлов нет в include второго. Targeted tests выбираются из строки матрицы по diff; не весь эпик. Перед L0 не нужен `npm test`: он делает `rebuild:node`.

**L1.** Оба typecheck и impacted suites из матрицы (2–5 файлов). Smoke/SSR — только при изменении renderer-оболочки/SSR-пути. `node scripts/check-secrets.mjs src` — только для security/secrets/prompt. Полный suite и build на волне не запускаются.

**L2.** `npm test` (внутри `rebuild:node` + полный vitest), `npm run build`, `npm run check:secrets`, `npm run verify:native`, canary, smoke. `npm test` переключает native ABI на Node; перед Electron/`verify:native` обязателен `npm run rebuild:electron`.

## 2. Матрица: area → typecheck → targeted tests

Для L0 из строки берутся 1–3 файла; вся строка — для L1. Имена — префиксы: запускаются только файлы, пересекающиеся с diff. Cross-area изменение — union строк, но L0 всё равно ≤3 файлов; больше — L1. При сомнении запускать меньше, а не больше.

| Area | Typecheck | Targeted tests (только затронутые) | Дополнительно |
|---|---|---|---|
| contracts/world | node + web | `tests/contracts/worldCampaign.test.ts`; `tests/security/rendererTrust.test.ts` при изменении границы renderer/IPC | `tests/contracts/directorEnvelope.test.ts` при shared envelope |
| AI | node; web — только если shared-тип виден renderer | `tests/ai/directorValidator.test.ts`, `proposalStore`, `directorService`, `directorContext`, `worldPrompt`; `tests/security/rendererTrust.test.ts` | prompt/secrets → `check-secrets src` |
| storage/migration | node | `tests/storage/migrations-v2.test.ts`, `tests/storage/migrations.test.ts` | не запускать весь `tests/storage` |
| loadout | node + web | `tests/content/loadouts.test.ts`, `tests/core/startingLoadout.test.ts`; `tests/core/characterBuilder.test.ts` только если тронут builder | — |
| combat | node + web | `tests/core/combatMachine`, `combatAi`, `combatResult`, `combatEngine`, `tests/content/combatContent`, `tests/main/gameServiceCombat`, `tests/renderer/combatHost` | `tests/core/combat.test.ts` — только если тронут legacy-путь |
| trade | node + web | `tests/content/merchantTiers`, `tests/core/tradePricing`, `tradeStock`, `tradeQuote`, `tests/main/tradeService` | `tests/content/tradeGoods` при изменении цен |
| UI | web | `tests/renderer/<model>` и `combatHost`; component test изменённого компонента; SSR/smoke — только при изменении SSR/оболочки | node-only suites не гонять |
| security/secrets | node | `tests/security/npc-secrets.test.ts`, `rendererTrust.test.ts` + `node scripts/check-secrets.mjs src` | — |
| release | node + web | full suite; build; canary; native; smoke | L2 |

## 3. Reviewer scope

- Читать только файлы задачи и прямые зависимости (один hop). Не читать всю репу, не ревьюить несвязанный код.
- Запускать L0 для задачи и L1 для волны. Full suite — не reviewer-инструмент; только L2 release.
- Findings — только по изменённым файлам/строкам. Старый долг вне diff идёт в трекер и не блокирует задачу, если она его не касается.
- Вердикт **PASS/BLOCK** по изменённым файлам. BLOCK допустим только с воспроизводимой командой/ошибкой или нарушением контракта/security. «Нужен full suite» — не основание для BLOCK.
- Повторно запускать уже зелёную команду без изменения кода нельзя. Один flaky-повтор одиночного теста разрешён с пометкой в отчёте.

## 4. Бюджеты и эскалация

| Уровень | Бюджет |
|---|---:|
| L0 | ≤5 минут |
| L1 | ≤15 минут |
| L2 | ≤30 минут |

Любая одиночная команда >60 c — остановить и сообщить: команда, фактическое время, вероятная причина. Не заменять её полным suite. Полный suite не повторяется в одной волне без изменения кода. Общий shared-контракт или >3 затронутых test files — это L1, а не L0.

## 5. Build, native и DoD

Build, Electron, native и `verify:native` — только L2 release или явная просьба. После `npm test` active ABI — Node; перед запуском Electron — `npm run rebuild:electron`. L0/L1 не требуют ни того, ни другого.

**DoD задачи:** targeted tests + typecheck + 1-line risk note (что не запускалось и остаточный риск). Полный suite не нужен. **DoD волны:** L1 impacted suites. **DoD release:** L2. Ревьюер подтверждает PASS/BLOCK по diff, без требования full suite.

**Ожидаемый эффект.** L0 укладывается в ≤60 c вместо полного прогона с rebuild; L1 — 5–15 минут на волну. Экономия ~2–3 часа на 28 задачах и ~30–60 минут на волнах; L2 не меняется. Основной выигрыш — отсутствие повторных `rebuild:node`, build/native и чтения всей репы.
