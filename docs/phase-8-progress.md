# Phase 8 — progress checkpoint

Date: 2026-11-23. Status: **paused after a verified L1 pass**. G0 is active; no
release build was produced in this wave.

## Verification

| Check | Result |
|---|---|
| `tsc --noEmit -p tsconfig.node.json` | clean |
| `tsc --noEmit -p tsconfig.web.json` | clean |
| targeted vitest (`main`, `renderer`, `i18n`, `core`, `storage`, `contracts`, `ai`) | **104 files / 1317 tests passed** |
| `node scripts/i18n-audit.mjs --check` | exit 0 — `ui` 0, `model` 0 Cyrillic |
| `mock`/`assets` data Cyrillic | 328 literals, not UI copy |

The Electron app is closed. `out/` predates this wave; the native module is on
the Node ABI. Before launching again run `npm run build`, `npm run verify:native`,
then `npx electron .`.

## Completed in this wave

- **Storage**: contracts v3, migration `user_version=3`, scoped repositories
  (worlds/heroes/companies/companions/journal/quests/facts/memory/NPC
  knowledge/chat/recaps), successor copy, hardcore soft-delete/purge.
- **Services**: `CampaignService` (renamed from the temporary `WorldService` per
  G0 canon), `HeroService`, `CompanyService`, `SuccessorService`, `DeathService`,
  `ChatService` + `RecapBuilder`, `HardcoreService`.
- **AI**: scoped context builder with 1800/800/400 budgets and cross-world
  guards; `companion.add` schema/validator/apply with template allowlist and
  TOCTOU checks; personal knowledge read model.
- **Chat**: world-scoped IPC/preload/store, hydrate on boot, stable-id append,
  paging, recap; world id is taken from main, never from renderer.
- **Combat**: simplified death saves (3 successes/failures, nat 20/nat 1, damage
  at 0 HP, TPK/character-death) feeding the death lifecycle.
- **UI flows built but not mounted**: WorldWizard (4 steps), hardcore step +
  preview/create, WorldSwitcher, HeroSelect, HeroCreate, SuccessorDialog.
- **Localization**: 319 spells, 269 features, 55 items RU, 52 homebrew EN — all
  688 descriptions bilingual; UI-01…UI-05 done, **0 Cyrillic in UI/model**.
- **Assets**: 18 generated race tokens + 3 hero tokens, 10 maps, manifests and
  licences updated.

## Not done / next wave

1. **W7.1 routing and session binding** — mount Worlds → Wizard → HeroSelect →
   Game, bind `GameService` to the active world/hero sheet, reload chat on
   switch, block switching during combat, empty states, 1366 layout.
2. **AI context wiring** — feed the W4.1 scoped builder (chat recent, recap,
   hero/company, personal knowledge) into the director turn instead of the
   legacy snapshot-only context.
3. **Companion proposal UI** — `CompanionProposal` card and confirm/decline
   rendering; the backend already applies confirmed additions.
4. **W7.2 hardening** — v2→v3 stress, isolation/successor atomicity, release
   suite.
5. **W9 notifications** and **W4.2 storage gaps** (`npcSecrets.listRevealed`,
   `npcs.listByWorld`).
6. **Release pass** — build, `check:secrets`, `check-release-surface`,
   `verify:native`, launch, manual demo.

## Known risks

- New screens are not reachable from `App.tsx` until W7.1.
- `hero:create` persists the hero/profile but does not yet persist the full
  combat sheet; that belongs to the active game flow.
- Legacy v2 snapshots have no `worldId`/`heroId`; companion confirm and scoped
  context fail closed until the v3 projection is active.
- `gameService` still owns one session and does not switch to the successor
  sheet automatically.
