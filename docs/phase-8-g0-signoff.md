# Phase 8 — G0 sign-off

Дата: 2026-11-21. Статус: **G0 active**. Owner: orchestrator. Scope: `phase-6-contract-freeze.md` + `phase-8-freeze-amendment.md` + `phase-8-demo-plan.md`; код начинается только после этой подписи.

**Defaults:**
- Legacy: v2→v3 migration с backup/rollback; clean-install shortcut не используется.
- Death: demo — упрощённый engine trigger (0 HP → death saves → `character-death`; all PCs dead → `tpk`); полные death-save правила/UI — P1.
- Localization: C-15/C-18 — P0; UI-01…05 — P0; имена переводятся таблицами, ids стабильны; исключение — только proper names.
- Art: TerrainTale — CC BY + credits; Wesnoth — CC BY-SA с attribution; заменить, если strict-совместимость обязательна.
- Hardcore: backup + soft delete + purge 24h; undo 10 минут.
- Gender: DB `male|female` или NULL; NULL отображается как `unspecified`; третий persisted enum не вводится.
- Assets: license manifest покрывает все используемые карты и иконки; PNG-пак не публикуется.

Подпись: orchestrator. Next: D1 стартует только после commit этого файла, amendment и плана.
