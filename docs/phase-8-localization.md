# Phase 8 — Localization runtime and audit

Date: 2026-11-21. Scope: locale switch, locale-aware content API, C-00 clean
English spell overrides, names policy, renderer inventory and coverage. C-01…14
translation batches were deliberately not started; their files remain empty.

## 1. Locale switch

- `src/i18n/locale.ts` — `LocaleStorage` abstraction, `LOCALE_STORAGE_KEY =
  ai-dnd.locale`, `readStoredLocale` / `writeStoredLocale`, `isLocale`, and the
  active-locale bridge for pure content helpers (default `ru`).
- `src/renderer/Root.tsx` — owns the app locale, initializes it from storage,
  persists every change, sets `document.documentElement.lang`, and renders a
  controlled `LocalizationProvider` with `onLocaleChange`. No hardcoded locale
  remains in `main.tsx`.
- `src/i18n/provider.tsx` — controlled `locale` + `onLocaleChange`; uncontrolled
  use still works. `setLocale` notifies the owner and updates internal state.
  Missing keys fall back active locale → English → key. In Vite dev only, the
  key is rendered as `⟦key⟧` and logged once per key; production renders the raw
  key. `LocalizationProvider` also calls `setActiveLocale` before children
  render, so `localizedName`, description helpers and spell metadata helpers
  follow the switch without rewriting every component.
- `SettingsPanel.tsx` — "Язык интерфейса / Interface language" fieldset with a
  `segmented` RU/EN control (`aria-pressed`), using `settings.language*` keys.
  Switch is immediate, no reload. New key `settings.languageHint` documents it.
- Persistence: `localStorage` (`ai-dnd.locale`); unreadable or invalid values
  fall back to `ru`. Storage errors are non-fatal.

## 2. Content API

`src/i18n/content/`:

- `types.ts` — `ContentDescriptionKind = spell | feature | item | npc | world`,
  `ContentTextTable` (`id -> long text`), `ContentTextTables` (RU batches plus EN
  spell overrides and EN homebrew), `LocalizedDescriptionResult`,
  `ContentBatchDefinition`, and the name-table types (`ContentNameKind`,
  `ContentNameTableKey`, `ContentNameTables`, `PartialContentNameTables`).
- `batches.ts` — deterministic boundaries over source pack order:
  `SPELL_BATCHES` (8 × 40, last 39), `FEATURE_BATCHES` (6 × 45, last 44),
  `CONTENT_BATCHES`, `SINGLE_CONTENT_FILES`, `SINGLE_NAME_FILES`.
- `index.ts` — aggregates `ru-*.json` with `import.meta.glob`, merges in file
  order, and exposes `localizedDescription`, `resolveLocalizedDescription`,
  `hasLocalizedDescription`, `mergeBatchModules`, `duplicateBatchIds`,
  `isProperName`.
- `properNames.ts` + `proper-names.json` — the no-translate whitelist for brand
  and licensed terms (`D&D`, `SRD 5.1`, `PHB`, `OpenAI`, `OpenCode`, …).
- `README.md` — description and name schemas, priority and authoring rules.

Priority, as implemented:

1. Active `ru` descriptions: RU batch table → source text.
2. Active `en` spells: `en-spell-overrides` → source text.
3. Active `en` other content: `en-homebrew` → source text.
4. Empty source → content id. A missing translation never blanks a description.
5. `translated` reports whether a table supplied the text, not the language of
   the source.

Names come from separate tables, never from description batches:
`contentRu.items` (92 ids), `contentEn.items` (6 Russian-origin trade goods),
`contentEn.npcs` (3), `contentEn.world` (6). `localizedName(kind, id, fallback,
locale?)` accepts `item`, `npc` and `world` in addition to the SRD kinds. It
returns curated RU names for `ru`, English overrides for `en`, and the source
name otherwise. Brand terms from the whitelist always keep their source
spelling. `spellMetaRu.ts` accepts the same optional locale and returns source
strings for `en`.

## 3. Batch scheme

| File | Contents | Rule |
|---|---|---|
| `ru-spells-01..08.json` | 319 SRD spells | pack order, 40/batch |
| `ru-features-01..06.json` | 269 SRD features | pack order, 45/batch |
| `ru-items.json` | item descriptions | single id map |
| `ru-npcs.json` | NPC descriptions | single id map |
| `ru-world.json` | traveler's notes | single id map |
| `en-homebrew.json` | English for Russian-origin homebrew | single id map |
| `en-spell-overrides.json` | C-00 clean English for 233 labelled SRD spells | single id map |

Files are plain `{ "stable-id": "full text" }`. Empty `{}` means "not translated
yet". Tests enforce contiguous ranges, keys inside their declared id ranges,
Cyrillic in RU tables, Latin in the EN tables, and no duplicate ids.

Name tables are separate: `ru-item-names.json` (92), `en-item-names.json` (6),
`en-npc-names.json` (3), `en-world-names.json` (6), `proper-names.json` (10).
Ids are stable and untranslated; one id has at most one name per locale table;
item names contain no duplicate values.

## 4. Renderer inventory

Generated with `node scripts/i18n-audit.mjs` (TypeScript AST; counts are
heuristic and include inline label/data constants). `Strings` = Cyrillic string
literals; `JSX` = Cyrillic JSX text nodes; `Latin` = Latin JSX text plus
`aria-label`/`title`/`placeholder`/`alt` literals.

> **Post-batch status (2026-11-23):** UI-01…UI-05 are done. A fresh audit reports
> **0 Cyrillic strings/JSX in the `ui` category and 0 in `model`**; the remaining
> 318 Cyrillic literals are `mock/mockApi.ts` and `assets/registry.ts` data, not
> UI copy. The table below is the pre-batch baseline kept for history.

| File / component | Strings | JSX | Latin | UI batch |
|---|---:|---:|---:|---|
| `components/CharacterBuilder.tsx` | 124 | 70 | 4 | UI-02 |
| `components/CharacterSheet.tsx` | 124 | 9 | 1 | UI-02 |
| `components/HeroSummary.tsx` | 97 | 30 | 0 | UI-02 |
| `components/EquipmentPanel.tsx` | 75 | 14 | 0 | UI-03 |
| `components/SpellPanel.tsx` | 71 | 8 | 1 | UI-03 |
| `components/TravelerNotes.tsx` | 67 | 24 | 1 | UI-04 |
| `components/ClassBrowser.tsx` | 64 | 5 | 1 | UI-03 |
| `components/SettingsPanel.tsx` | 42 | 10 | 2+2 | UI-01 |
| `components/CombatWindow.tsx` | 39 | 51 | 3 | UI-05 |
| `components/CompanionCard.tsx` | 35 | 7 | 0 | UI-03 |
| `components/DiceTray.tsx` | 29 | 17 | 0 | UI-05 |
| `components/ChatPanel.tsx` | 29 | 15 | 0 | UI-05 |
| `components/TradeWindow.tsx` | 27 | 20 | 0 | UI-05 |
| `App.tsx` | 18 | 6 | 1 | UI-01 |
| `components/Layout.tsx` | 16 | 3 | 0 | UI-01 |
| `components/CombatSetup.tsx` | 14 | 12 | 1 | UI-05 |
| `components/JournalPanel.tsx` | 13 | 9 | 0 | UI-04 |
| `components/TestToolsSection.tsx` | 12 | 13 | 1 | UI-01 |
| `components/CompanionPanel.tsx` | 10 | 9 | 2 | UI-03 |
| `components/NpcCard.tsx` | 9 | 3 | 0 | UI-04 |
| `components/CombatResultCard.tsx` | 9 | 18 | 0 | UI-05 |

UI totals: 924 Cyrillic strings + 353 Cyrillic JSX nodes in 21 files; 20 visible
Latin literals (proper-name whitelist excluded). Models add 111 Cyrillic strings
(`tradeWindowModel.ts` 41, `combatWindowModel.ts` 40, `combatResultModel.ts` 22,
`gameStore.ts` 8). Data modules add 318 (`mock/mockApi.ts` 186,
`assets/registry.ts` 132) and are not UI strings, although mock mode can surface
them.

Files already importing `useI18n`: `CharacterSheet`, `CharacterBuilder`,
`SpellPanel`, `EquipmentPanel`, `ClassBrowser` (partial) and `SettingsPanel`
(chrome, language block and footer controls; detailed hints/status errors still
hardcoded). Remaining hardcoded text is still untranslated, so the EN switch
currently changes wired keys and content helpers only.

## 5. Coverage

Scope: 319 SRD spells, 269 SRD features, 92 unique items (55 armor/weapons + 33
adventuring gear + 6 trade goods, minus 2 shared ids), 2 NPCs, 6 world notes.

| Content | Total | RU source | RU table | EN source | EN table | Missing RU | Missing EN |
|---|---:|---:|---:|---:|---:|---:|---:|
| Spells | 319 | 0 | 319 | 319 | 233 | 0 | 0 |
| Features | 269 | 0 | 269 | 269 | 0 | 0 | 0 |
| Items | 92 | 37 | 55 | 55 | 37 | 0 | 0 |
| NPCs | 2 | 2 | 0 | 0 | 2 | 0 | 0 |
| World notes | 6 | 6 | 0 | 0 | 6 | 0 | 0 |
| **Total** | **688** | **45** | **643** | **643** | **278** | **0** | **0** |

Fully bilingual descriptions: 688/688. Description-table coverage: 319/319 RU
spells, 269/269 RU features, 55/55 RU items, 2/2 EN NPCs, 6/6 EN world notes;
233/319 EN spells have an explicit clean override and the other 86 use their
already-clean English source. Outside this table, 27 companion inventory
descriptions and 2 seed journal entries are RU-only.

C-00 changed no source rows: `pack-2014.json` still has 233 descriptions with
Russian labels (287 label occurrences: 183 material components, 100 higher-level
sections, 4 triggers). `en-spell-overrides.json` contains the 233 clean English
bodies, checked against the source by an exact label-only transformation test.
`SpellPanel` and `CharacterSheet` now read spell text through
`localizedDescription`, so EN mode displays the clean overrides.

Names are complete for the covered entities: RU item names 92/92, EN item names
92/92 (55 English sources + 33 gear sources + 6 trade-good overrides), NPC names
3/3 RU and EN, world titles 6/6 RU and EN. Ten brand terms are whitelisted as
never-translate. Item name displays are wired in `EquipmentPanel`,
`CharacterSheet`, `CharacterBuilder` and `TradeWindow`; NPC/world names are wired
in `NpcCard` and `TravelerNotes`. Trade-pack content fragments have no ids and
keep their source names.

## 6. Batch plan

| Batch | Work | Size | Status / priority |
|---|---|---:|---|
| C-00 | Clean English labels for 233 SRD spells | 233 | **done** |
| Names | 92 RU item names, 6 EN goods, 3 NPC + 6 world EN names, 10 whitelisted terms | 107 | **done** |
| UI-01 | Shell, nav, settings, test tools (`App`, `Layout`, `SettingsPanel`, `TestToolsSection`) | 4 files | **done** |
| UI-02 | Sheet and builder (`CharacterSheet`, `CharacterBuilder`, `HeroSummary`) | 3 files | **done** |
| C-18 | `en-homebrew.json`: RU-origin items, NPCs, world, homebrew features | 52 | **done** |
| C-01…08 | `ru-spells-01..08.json` | 319 | **done** |
| C-09…14 | `ru-features-01..06.json` | 269 | **done** |
| UI-03 | Spells, equipment, companions (`SpellPanel`, `EquipmentPanel`, `ClassBrowser`, companion cards/panel) | 5 files | **done** |
| UI-04 | Journal, notes, NPC (`TravelerNotes`, `JournalPanel`, `NpcCard`) | 3 files | **done** |
| UI-05 | Combat, trade, dice, chat (+ 3 model files) | 8 files | **done** |
| C-15 | `ru-items.json`: 55 English armor/weapon descriptions | 55 | **done** |
| C-16/C-17 | `ru-npcs.json`, `ru-world.json` description overrides; RU source exists | 0 needed | P3 |

Rule for every content batch: fill ids only, keep the source file untouched,
run the batch test, and never place names in the table.

## 7. Verification (L0)

```powershell
npx tsc --noEmit -p tsconfig.web.json
npx tsc --noEmit -p tsconfig.node.json
npx vitest run tests/i18n/i18n.test.ts tests/i18n/contentRu.test.ts `
  tests/i18n/spellMetaRu.test.ts tests/i18n/localeRuntime.test.ts `
  tests/i18n/contentBatches.test.ts
```

Result: both typechecks clean; all 5 i18n suites / 78 tests passed in ~1 s. No
full suite, build, native or Electron run. Audit command:
`node scripts/i18n-audit.mjs` (add `--json` for raw rows). `--check` gates the
`ui`/`model` categories at **0** Cyrillic strings and exits non-zero on a
violation; `mock`/`assets` data is excluded.

## 8. Blockers and risks

1. **Russian spell text** — resolved: C-01…08 supply Russian bodies for all 319
   spells; EN keeps the 233 clean overrides plus 86 already-clean sources.
2. **Homebrew descriptions** — resolved: `en-homebrew.json` covers 52 entries
   (37 items, 2 NPCs, 6 world notes, 7 homebrew features).
3. **Partial UI chrome** — descriptions for spells, items, features, NPCs and
   world notes are wired. UI labels are still hardcoded in `CharacterBuilder`
   (in progress), `CharacterSheet`, `HeroSummary` and the remaining UI batches;
   1,277 occurrences were the starting point.
4. **Active-locale bridge** — `setActiveLocale` runs during provider render so
   pure helpers see the new locale. It is idempotent and covered by tests, but
   main-process code that emits user-visible text must pass `locale` explicitly.
5. **Persistence scope** — locale lives in renderer `localStorage`; it is not
   shared with main-process settings or additional windows. Fine for the current
   single-window app, needs revisiting if multi-window returns.
6. **Mock/data strings** — `mockApi` and `assets/registry` contain 318 Russian
   strings; mock mode can expose them despite not being UI copy.
