# Phase 6 V0 E2E

Playwright **не установлен** в этом репозитории и не добавляется без
отдельного одобрения зависимости. V0-G5 заменяет browser E2E на:

1. детерминированный mock-AI smoke в `tests/ai/mockProviderSmoke.test.ts`;
2. IPC/security matrix в `tests/security/ipcAuthMatrix.test.ts` и
   `tests/security/testToolsGate.test.ts`;
3. подписанный ручной Electron smoke: `scripts/smoke/README.md`.

Автоматические прокси для обязательных E2E-сценариев V0:

| E2E-сценарий | Автоматическая проверка |
|---|---|
| `ai-combat` | `tests/ai/mockProviderSmoke.test.ts`, `tests/main/directorCombatIntegration.test.ts` |
| `trade` | `tests/ai/mockProviderSmoke.test.ts`, `tests/main/directorTradeIntegration.test.ts` |
| `test-tools` | `tests/main/testSessionIpc.test.ts`, `tests/security/testToolsGate.test.ts` |
| `rarity-frame` | `tests/renderer/tradeWindowModel.test.ts`, `tests/content/merchantTiers.test.ts` |
| `manual-start` | `tests/renderer/manualStartCleanup.test.ts`, `tests/security/ipcAuthMatrix.test.ts` |
| no-save / sandbox | `tests/main/testSessionService.test.ts` |
| secrets canary | `tests/security/npc-secrets.test.ts` |

Если Playwright будет одобрен позже, сценарии переносятся в `tests/e2e/*.spec.ts`
без изменения контрактов; текущий ручной gate остаётся fallback.
