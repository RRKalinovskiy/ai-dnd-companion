# Phase 9 — progress

Updated: 2026-11-30.

## Done

- M0 — decisions: `docs/phase-9-map-decisions.md`.
- M1 — storage v4, map repository, migration tests.
- M2 — template importer (`scripts/build-map-template.mjs`).
- M3 — Valcaia region: 10 settlements, 20 POIs, 5 merchants, 12 roads.
- M4 — port and village city templates.
- M5 — world creation copies region + starting city; settlements known.
- M6 — `MapService`: Dijkstra, travel time, player/GM projections.
- M7 — discovery: region radius 60, any city point while in the city.
- M8 — `map:*` IPC/preload, data-driven map UI, region → city navigation,
  discovered-only markers, RU/EN labels, vector/terrain backgrounds, and a
  region choice in the world wizard.
- M9 — compact AI map brief: party, known places, merchants, precomputed
  distances, lore; wired through `DirectorTurnContextOptions.mapBrief`.
- M10 — validated map directives: reveal, create near a parent, merchant upsert,
  node description update; host-owned coordinates and ids.
- M11 — map merchant → NPC link; `slot-mirta` maps to `merchant-mirta`.
- M12 — end-to-end acceptance: create → region → city → reveal → merchant →
  brief → restart.
- Two region templates are bundled: Valcaia (eastern coast, port start) and
  Western Marches (cold west, village start). Their terrain backgrounds were
  generated with Watabou Perilous Shores; data remains authored/Azgaar-derived.

## Verification snapshot

- `mapRepository` 7/7.
- migrations 32/32 (v2/v3/v4).
- content templates 6/6 + city templates 4/4.
- `mapBootstrap` 3/3; `mapService` 5/5; `mapContextService` 3/3.
- `mapDirective` 6/6; `mapMerchantService` 4/4; `mapE2E` 1/1.
- renderer map model 9/9; i18n 21/21.
- node/web `tsc` green.
- Live Electron: region map with 10 discovered settlements, city navigation,
  Sariz marker, panel and controls.

## Notes

- `better-sqlite3` ABI is switched by `rebuild:node` / `verify:native`; run the
  matching rebuild before tests or Electron.
- Existing worlds created before M5 have no map rows; only new worlds get the
  bootstrapped region/city copy.
- Trade prices/stock remain engine-owned; map merchants are linked, not price
  authorities.
- `map_templates` display names currently fall back to `src/content/mapCatalog.ts`
  because the v4 table has no name columns; a future migration can persist them.
