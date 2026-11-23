# Phase 5 review fixes (P0/P1)

## P0: NPC secrets no longer cross the main/renderer boundary

**Chosen variant:** public `NpcCard` without `secrets`; GM-only secrets are
removed from the Phase 5 seed. No main-only secret store was added in this
phase — Phase 6 introduces the `npc_secrets` table and a main-only API.

Changes:

- `src/shared/contracts.ts`
  - `NpcCardSchema` has no `secrets` field. Because it remains a plain Zod
    object, parsing strips unknown keys, so legacy snapshots containing
    `secrets` are accepted and sanitized instead of failing.
  - `NpcCardInputSchema` therefore no longer accepts `secrets` through
    `npc.upsert`.
- `src/content/npcs.ts`, `src/content/seed.ts`
  - The initial snapshot contains only player-visible NPC data.
- `src/core/engine.ts`
  - `npc.upsert` no longer copies secrets into the authoritative snapshot.
- `src/storage/repositories.ts`
  - NPC reads never select `secrets_json`.
  - Inserts use the column default and upserts clear the legacy column.
  - Existing rows may still physically contain old values until touched, but
    they are never loaded, serialized, or returned.
- `src/renderer/mock/mockApi.ts`
  - Removed secrets from mock NPCs and intent handling.
- `src/renderer/components/NpcCard.tsx`
  - Removed the secret block. The component is currently unreferenced; it was
    kept as a public-card component rather than deleted.
- `src/main/services/gameService.ts`
  - No code change was required: snapshots are validated through
    `GameSnapshotSchema` on construction, dispatch, and persistence, which
    strips legacy secret keys. NPC event payloads use the sanitized intent and
    snapshot.
- AI narration already sends only scene/party/facts; NPC cards were never part
  of `AiNarrationRequest`.

Canary coverage (`tests/security/npc-secrets.test.ts`):

- synthetic marker only (`CANARY_NPC_SECRET_DO_NOT_SHIP`), no story spoilers;
- seed and mock snapshots do not contain it;
- a legacy snapshot and an `npc.upsert` intent carrying it are parsed and
  stripped before reaching state;
- `src/**` contains no canary.

Storage tests use the same synthetic marker for legacy `npcs.secrets_json` and
old snapshot rows. A separate `scripts/check-secrets.mjs` scans `src/**` and
`out/**` after a build for the canary and for the legacy `secrets: [...]`
field. Run it with `npm run check:secrets`.

## P1: OpenCode key origin binding

`src/main/services/settingsService.ts`:

- **Single encrypted record:** `ai-key.bin` now contains
  `{ format: "dnd-api-key", version: 1, key, origin }` encrypted by
  `safeStorage`. Key and origin are written and read as one atomic rename, so a
  concurrent write cannot pair one operation's key with another origin.
- Legacy `raw key` ciphertext + `ai-key-host.txt` is still readable once; a
  missing/empty legacy host means mismatch and requires re-entry. A successful
  new write removes the stale host file.
- `importOpenCodeKey()` validates before reading the OpenCode database:
  - `providerId` must be `opencode-go`;
  - `baseUrl` origin must be exactly `https://opencode.ai`;
  - credential `metadata.server`, when present, must have the same origin.
  - Failures return `opencode-provider-mismatch` or `opencode-origin-mismatch`
    and no key is written.
- Import binds the token to the validated origin directly, so a concurrent
  settings change cannot rebind it to another host.
- OpenCode DB selection now requires a regular non-symlink file resolved with
  `lstat`/`realpath` inside an `opencode` directory, orders credentials by
  `time_updated DESC`, and skips a foreign `metadata.server` credential when
  another valid active credential exists.
- Manual key entry is unchanged; the key is never returned, logged, or included
  in errors.

Tests added to `tests/storage/import-opencode-key.test.ts`: provider mismatch,
base-URL origin mismatch, credential-server mismatch, missing
`metadata.server` (accepted), newest-credential ordering, skipping one foreign
credential in favor of a valid one, non-regular DB candidate, legacy key format,
missing legacy host, stale host preference, and a concurrent key/origin
consistency test.

## P2: SettingsPanel loading

`SettingsPanel.tsx` loads settings and key presence with `Promise.allSettled`.
A failing `hasApiKey()` no longer discards successfully loaded settings; the
form still populates and only the key-status message reports the error.

## Verification

Run successfully:

- `npx tsc --noEmit -p tsconfig.node.json`
- `npx tsc --noEmit -p tsconfig.web.json`
- `npx vitest run tests/content/seed.test.ts tests/security/npc-secrets.test.ts`
- `npx vitest run tests/core/engine.test.ts`
- `node scripts/check-secrets.mjs src`

`node scripts/check-secrets.mjs out` intentionally fails on the current stale
`out/`: it still contains the legacy NPC secrets field. The build step must
delete `out/` before running `electron-vite build`, then run
`npm run check:secrets` on the fresh output.

Not run, per Phase 5 instructions: storage/import tests that load the native
SQLite ABI, `npm test`, `npm run build`, native rebuild, and Electron.

## Remaining / Phase 6 follow-up

- **Do not package the current `out/`.** It predates these fixes and contains
  legacy NPC secret data. Build must start with removing `out/`.
- Existing databases may still contain legacy values in `npcs.secrets_json`
  and `events.payload_json`. They are no longer read or exposed, but the
  Phase 6 `npc_secrets` migration should move or scrub them.
- `NpcCard.tsx` is currently dead code. Keep it public-only or delete it once
  the owner confirms no screen will use it.
