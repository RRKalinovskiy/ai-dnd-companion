# Phase 9 — progress

Updated: 2026-12-01.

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
  discovered-only markers, RU/EN labels, vector backgrounds, and a region
  choice in the world wizard. Region art is now label-free SVG exported from
  Perilous Shores; the port uses MFCG Vivid and the village a 2x Sand render.
- M9 — compact AI map brief: party, known places, merchants, precomputed
  distances, lore; wired through `DirectorTurnContextOptions.mapBrief`.
- M10 — validated map directives: reveal, create near a parent, merchant upsert,
  node description update; host-owned coordinates and ids.
- M11 — map merchant → NPC link; `slot-mirta` maps to `merchant-mirta`.
  Template slots may carry `tradeMerchantId`; the map panel shows a Trade
  button that opens the existing trade window.
- City bootstrap now reveals public city locations (entrance, square, docks,
  market, tavern, warehouse, chapel, smithy, inn, well, shrine); cellars and
  encounters stay hidden.
- M12 — end-to-end acceptance: create → region → city → reveal → merchant →
  brief → restart.
- Five selectable packs are bundled: Valcaia (eastern coast, port), Western
  Marches (cold west, village), Emerald Archipelago (warm islands), Frostfang
  Reach (fjords) and Faerûn 1560. Region backgrounds use Perilous Shores SVG;
  city refs use MFCG/Village Generator art.
- Region settlements carry `cityTemplateId`/`cityEntranceId`. Bootstrap copies
  each distinct ref once per world; the read model derives `MapNode.cityMapId`.
  Five neutral refs (`ref-port`, `ref-walled-city`, `ref-town`, `ref-village`,
  `ref-hamlet`) keep entrances at authored gates/roads.
- Map markers were redesigned as large gold-edged pins with glyphs and dark
  label pills; dense maps declutter to major settlements until 45% zoom.
- `map:travel` moves the party along the shortest path and moves the linked
  city party marker to its entrance; the UI has a **Отправить** button and
  shows travel distance/time.
- The Faerûn 1560 pack holds 259 extracted settlements linked to shared refs.
  Its atlas image is local-only (`npm run fetch:faerun`), and baked Russian
  labels are used as-is; app marker labels are suppressed for that pack.
  Pins are centered under their label boxes (218 verified OCR boxes, 41 visual
  points), and city-map titles keep the selected settlement name.

## Verification snapshot

- `mapRepository` 7/7.
- migrations 32/32 (v2/v3/v4).
- content templates 6/6 + city templates 4/4.
- `mapBootstrap` 7/7; `mapService` 7/7; `mapContextService` 3/3.
- `mapDirective` 6/6; `mapMerchantService` 4/4; `mapE2E` 1/1.
- content packs 2/2; city refs 3/3; Faerûn template 2/2.
- renderer map model 10/10; i18n 21/21.
- node/web `tsc` green; 187 targeted tests pass; build and native ABI green.
- Live Electron: five packs, aligned ref entrances, travel to a new city,
  redesigned pins, Faerûn 259-point atlas.

## Notes

- `better-sqlite3` ABI is switched by `rebuild:node` / `verify:native`; run the
  matching rebuild before tests or Electron.
- Existing worlds created before M5 have no map rows; only new worlds get the
  bootstrapped region/city copy. Worlds created before the 2026-12-01 visual
  pass keep their copied city nodes and region coordinates; recreate the world
  to see the new colored city art with aligned markers.
- Trade prices/stock remain engine-owned; map merchants are linked, not price
  authorities.
- `map_templates` display names currently fall back to `src/content/mapCatalog.ts`
  because the v4 table has no name columns; a future migration can persist them.
- Faerûn atlas art is unofficial fan content, downloaded locally and ignored by
  Git. Do not publish a build containing it without permission; see
  `src/content/maps/FAERUN-NOTICE.txt`.
- The local database was cleaned of all test worlds created during the map
  work after a backup; `docs/mock-data-audit.json` records what was removed.
