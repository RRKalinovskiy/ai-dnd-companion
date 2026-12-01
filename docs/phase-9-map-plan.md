# Phase 9 — Map templates and world state

Status: M0–M12 done; 2026-12-01 five-pack pass, travel, marker redesign and
Faerûn atlas extraction.
Baseline: `0d482c2` (Azgaar demo screen, raster map).
Goal: replace the demo raster with authored vector map templates, add per-world
map state, city maps, discovery, travel distances and validated AI editing.

## 0. Progress

- 2026-11-30: M0 decisions (`docs/phase-9-map-decisions.md`), M1 storage v4 and
  map repository, M2 template importer, M3 Valcaia region pack (10 settlements,
  20 POIs, 5 merchants, 12 edges) are done.
- 2026-11-30: M4 port/village city templates, M5 world-creation bootstrap
  (region + starting city copy) are done.
- 2026-11-30: M6 map service (Dijkstra, player/GM projections), M7 discovery
  rules (radius/city, source guard, host hook) are done.
- 2026-11-30: M8 vector map UI and `map:*` IPC, M9 compact AI map brief,
  M10 validated map directives, M11 merchant/NPC link, M12 E2E are done.
- Five packs are selectable in the world wizard: Valcaia east, Western Marches,
  Emerald Archipelago, Frostfang Reach and Faerûn 1560. The first four use
  label-free SVG terrain exported from Watabou Perilous Shores; Faerûn uses a
  local-only atlas image with baked labels.
- Region settlements link to shared `ref-*` city/village templates. Each ref
  entrance is authored at a gate/road; bootstrap copies each ref once per world.
- `map:travel` moves the party and the linked city marker; the map has a
  dedicated **Отправить** action and shows distance/time.
- The port uses a colored MFCG export (Vivid); the village uses a 2x PNG render
  of the Sand palette. Both are label-free and aligned to city nodes.
- Settlements are known geography at bootstrap; public city locations are also
  revealed when the party enters the city, while cellars and encounters stay
  hidden until discovered.
- Map merchant slots may carry `tradeMerchantId`; `slot-mirta` opens the
  existing trade window from the map panel.

## 1. What we build

- Azgaar is an **authoring tool only**. It produces base geometry/data; the game
  owns names, POIs, merchants, distances and runtime state.
- **Template + copy per world**:
  - `map_templates` — read-only, versioned content;
  - `world_maps`, `map_nodes`, `map_edges`, `map_merchants` — per-world state.
- **Three levels**: world/region → settlement/city → point panel.
- **Discovery**: template points start hidden; the engine reveals them when the
  party is there (AI may propose, the engine validates).
- **AI context**: a compact region brief, never the whole table.
- **AI edits**: typed directives, not raw SQL and not free coordinates.

Non-goals for Phase 9:

- runtime world generation;
- embedding the whole Azgaar app;
- unique city art for every settlement;
- procedural terrain editing;
- multiplayer.

## 2. Budget rules (hard)

Let `R` be the **remaining monthly Go quota** at the start of the day, in
tokens or credits. The hard daily cap is `0.025 × R`.

- Task budgets below are **% of the monthly quota**, not % of the daily cap.
- A day contains at most two tasks, and their sum must stay **≤ 2.5% of R**.
  Example: if `R = 98.6%` of the monthly quota, the cap is `2.465%` of the
  original monthly quota.
- After spending `S` today, tomorrow's cap is `0.025 × (R − S)`.
- Track and report at the end of every block:
  - remaining monthly quota `R` at the start of the day;
  - spent today;
  - remaining today before the cap;
  - remaining monthly quota after the day;
  - total Phase 9 spend and remaining.
- The cap is a ceiling, not a target. Leave at least 0.2–0.3% of `R` unspent for
  retries and test reruns.
- A task stops immediately when any limit is hit:
  - 120% of its token budget;
  - its tool-call cap;
  - two failed edit/test cycles;
  - one failed acceptance check after the second fix.
- Overruns are reported with `git diff --stat`, the failing command and the
  blocker. Do not start the next task in the same session.
- Token usage is checked after each task from the session accounting. If exact
  tokens are unavailable, use tool calls and wall-clock as the proxy and keep
  the same caps.

### Anti-loop rules

- One task = one scope = one commit. No "while I am here" changes.
- Do not touch files outside the task's allowlist.
- Targeted tests only. No full suite, no full build, no native rebuild unless
  the task explicitly says so.
- At most two edit/test rounds per task. The third failure stops the task.
- At most one Electron launch and one screenshot per UI task.
- No cosmetic polish after acceptance. Cosmetic notes go to `IDEAS.txt`.
- No subagents by default. A content-only task may use one subagent; code tasks
  stay in one session.
- Read with `grep` and bounded `read`; never dump whole large files.
- If a schema or product decision is ambiguous, stop and ask. Do not guess.

## 3. Task board

| ID | Task | Depends | pd | Budget | Tool calls | Output |
|---|---|---|---:|---:|---:|---|
| M0 | Freeze map contracts and decisions | — | 0.5 | 0.5% | 12 | decision record |
| M1 | Storage v4: templates, maps, nodes, edges, merchants | M0 | 2–3 | 0.9% | 22 | migration + repos |
| M2 | Template import and validation | M1 | 2–3 | 0.9% | 22 | one region template |
| M3 | Region content pack v1 | M2 | 2–4 | 0.8% | 15 | names, POIs, roads, lore |
| M4 | City template pack v1 (2 types) | M2 | 1–2 | 0.7% | 12 | two city templates |
| M5 | World creation instantiates the map | M1, M2 | 1–2 | 0.7% | 18 | per-world copy |
| M6 | Map service and travel graph | M5 | 2–3 | 0.9% | 22 | distances, projections |
| M7 | Discovery rules | M6 | 1–2 | 0.6% | 15 | hidden → discovered |
| M8 | Map UI: world/region/city | M4, M6, M7 | 3–4 | 1.1% | 30 | vector map screens |
| M9 | AI region brief and distance context | M6 | 2–3 | 0.8% | 18 | compact prompt |
| M10 | AI map directives and validator | M6, M9 | 2–3 | 0.9% | 22 | safe AI edits |
| M11 | Merchant/NPC/trade integration | M1, M5 | 1–2 | 0.7% | 16 | linked merchants |
| M12 | E2E acceptance and docs | all | 2–3 | 0.8% | 20 | proof + release note |

Total: ~21–35 pd of work, ~10.3% of the monthly quota. At the 2.5% daily
cap this needs at least 5 working days; the 7–8 day schedule deliberately uses
less than the cap.

If the monthly quota is known, convert: `0.9%` is 9k tokens at `1M`, or 90k at
`10M`. A single task must never be scheduled above 1.2% of the monthly quota.

### Start protocol for every task

1. Read only this task card and the files in its allowlist.
2. Run `git status --short` once.
3. Run the task's targeted baseline command once.
4. Implement only inside the allowlist.
5. Run the acceptance check; at most two fix cycles.
6. Commit once, then report `git diff --stat`, the check result and the budget
   used. Do not start the next task.

## 4. Daily schedule

| Day | Tasks | Budget (% of monthly quota) |
|---|---|---:|
| 1 | M0 + M1 | 1.4% |
| 2 | M2 + M3 | 1.7% |
| 3 | M4 + M5 | 1.4% |
| 4 | M6 + M7 | 1.5% |
| 5 | M8 | 1.1% |
| 6 | M9 + M11 | 1.5% |
| 7 | M10 + M12 | 1.7% |
| 8 | buffer / only failed acceptance | ≤0.8% |

Before starting a batch, compute `2.5% × R`. If the planned batch is larger,
split it. If the cap is below the smallest remaining task, stop for the day.

## 5. Task cards

### M0 — Freeze map contracts and decisions

- **Goal:** write the decisions that everything else depends on; no code.
- **Deliverable:** `docs/phase-9-map-decisions.md` with:
  - template vs copy semantics;
  - discovery scope: world-level geography, hero-level NPC knowledge;
  - city coverage: templates by settlement type, not per city;
  - AI authority: propose/reveal via directives, engine owns coordinates,
    visibility, prices and time;
  - travel model: road graph, `distance_km`, `travel_hours`, mode;
  - template versioning and migration policy;
  - token budget interpretation (2.5% of `D` per day).
- **Acceptance:** every question above has one answer; no "TBD" in the seven
  decisions.
- **Stop:** more than three unresolved questions → ask the coordinator.

### M1 — Storage v4

- **Goal:** persist templates and per-world map state.
- **Tables:**
  - `map_templates(id, version, level, width, height, svg_asset, data_json,
    biome, created_at)`, unique `(id, version)`;
  - `world_maps(id, campaign_id, parent_map_id, template_id, template_version,
    level, variant_seed, party_node_id, created_at, updated_at)`;
  - `map_nodes(id, map_id, template_node_id, kind, x, y, name_ru, name_en,
    description, visibility, discovered_at, source, rarity, slot_id)`;
  - `map_edges(id, map_id, from_node_id, to_node_id, distance_km, travel_hours,
    mode, discovered)`;
  - `map_merchants(id, map_id, node_id, npc_id, template_slot_id, tier,
    rarity, trade_merchant_id, last_visit_at)`.
- **Rules:** all rows are campaign-scoped with `ON DELETE CASCADE`; indexes on
  `map_id`, `visibility`, `kind`; template rows are read-only to the renderer.
- **Verification:** migration from v3, two-world isolation, delete world
  cascades, template copy does not mutate the template.
- **Stop:** if the migration needs a rewrite of existing tables, stop and
  propose an additive plan instead.

### M2 — Template import and validation

- **Goal:** turn one Azgaar export + authored overrides into a template.
- **Scope:** extend `scripts/import-azgaar-map.mjs` or add
  `scripts/build-map-template.mjs`; output validated JSON + SVG asset.
- **Rules:** no labels or burg icons in the SVG; names are `ru`/`en` pairs;
  coordinates inside bounds; road graph connected; merchant slots reference
  existing nodes; stable IDs.
- **Verification:** schema validation, duplicate ID rejection, out-of-bounds
  rejection, disconnected-road warning.
- **Stop:** do not invent a second map format; one schema, one importer.

### M3 — Region content pack v1

- **Goal:** one playable region: 10–15 settlements, 20–30 POIs, 5 merchants,
  roads, distances, 3–5 lines of lore, RU/EN names.
- **Scope:** content files only; no renderer or AI code.
- **Acceptance:** every node has both names, every edge has distance and time,
  every merchant has tier/rarity and a valid slot; no English-only labels.
- **Stop:** content is not polished endlessly; this is a vertical slice.

### M4 — City template pack v1

- **Goal:** two city templates (village and town/port) with entrances linked to
  the region node, POI slots, shop slots and hidden points.
- **Acceptance:** entrance/exit anchors match the region node; slots are unique;
  hidden points are not visible in the player projection.
- **Stop:** no unique city per settlement.

### M5 — World creation instantiates the map

- **Goal:** when a world is created, pick a template/variant and copy it.
- **Rules:** `variant_seed = hash(world.seed, template.id)`; party node set;
  copy is idempotent; template version stored; existing worlds never mutate.
- **Verification:** create two worlds, edit one, the other is unchanged;
  restart preserves the map; template update does not affect old worlds.

### M6 — Map service and travel graph

- **Goal:** load a world map, compute distances and expose safe projections.
- **API:** `getMap(worldId)`, `getNode(nodeId)`, `shortestPath(from, to)`,
  `travelTime(from, to)`, `playerView(mapId)`, `gmView(mapId)`.
- **Rules:** Dijkstra over `map_edges`; unreachable nodes return a typed error;
  player view filters `visibility = hidden`; no hidden fields in the public DTO.
- **Verification:** shortest path, unreachable pair, hidden point absent from
  player view, GM view contains it.

### M7 — Discovery rules

- **Goal:** engine-owned `hidden → discovered`.
- **Rules:** reveal only when the party is at the node or in its region, or a
  quest/perception condition is met; write `discovered_at` and `source`;
  idempotent; add a journal/chat hook.
- **Verification:** reveal from another region is rejected; repeated reveal is
  idempotent; successor still sees world-level discoveries.
- **Stop:** do not let the AI set `visibility` directly.

### M8 — Map UI: world/region/city

- **Goal:** replace the demo raster with vector screens and three levels.
- **Scope:** current `WorldMap` component and CSS; new map IPC/store hook.
- **Rules:** SVG background without baked labels; own label layer; breadcrumbs;
  city window; only discovered points; language switch re-renders labels; 1366×768
  without horizontal scroll.
- **Verification:** one smoke launch, one screenshot, hidden point absent,
  region → city → back works, RU/EN switch works.
- **Stop:** one screenshot; no visual polish loop.

### M9 — AI region brief and distance context

- **Goal:** build a compact prompt from the DB, not from a static file.
- **Content:** current region, 5–10 known settlements, discovered POIs, 2–3
  merchants, nearest distances, 3–5 lines of lore.
- **Rules:** ≤1200 tokens estimated; no hidden points in the player-facing
  projection; distances are precomputed facts; no full map dump.
- **Verification:** token estimate, hidden secret absent, prompt stable across
  restarts, two regions produce different briefs.

### M10 — AI map directives and validator

- **Goal:** allow safe AI edits.
- **Directives:** `map.point.reveal`, `map.point.create` (slot/parent anchored),
  `map.merchant.upsert` (pool/slot only), `map.node.update` (notes only),
  `travel.move` (adjacent edge only).
- **Rules:** host assigns IDs and coordinates; reject duplicates, out-of-bounds,
  unauthorized reveals, unknown merchants, non-adjacent travel; apply in one
  transaction; return a typed receipt.
- **Verification:** each rejection path has a test; valid reveal/merchant
  persists after restart; AI cannot set price or stock.
- **Stop:** no free-form SQL, no arbitrary x/y from the model.

### M11 — Merchant/NPC/trade integration

- **Goal:** connect map merchants to existing NPC/trade systems.
- **Rules:** `map_merchants` links `npc_id` and `trade_merchant_id`; tier and
  rarity come from content; stock/prices from the trade engine; last visit
  timestamp; no duplicate merchant per slot.
- **Verification:** merchant visible on map → NPC card → trade window; price is
  engine-owned; second visit reuses the same instance.

### M12 — E2E acceptance and docs

- **Goal:** prove the loop and document it.
- **Scenario:** create world → map opens → region → city → hidden point reveal →
  AI adds a merchant → trade → restart → state persists; RU/EN switch.
- **Verification:** targeted E2E only; no full suite; update
  `docs/phase-9-progress.md` and the decision record.
- **Stop:** one run of the scenario; failures produce a report, not a refactor.

## 6. Definition of done

A task is done only when:

1. The allowlisted files are the only changed files.
2. The acceptance check passes once.
3. Targeted tests/typecheck pass (if the task has code).
4. `git diff --stat` is attached to the report.
5. One commit exists; no amend loop.
6. No TODO left in the changed files unless the task explicitly allows it.

## 7. Open decisions (resolved by M0)

- Is discovery world-scoped or hero-scoped? Proposed: world-scoped geography,
  hero-scoped NPC knowledge.
- Are city maps per settlement or per type? Proposed: per type + slots.
- Does the AI reveal points or only propose? Proposed: propose; engine validates.
- Copy template or overlay? Proposed: copy on world creation.
- Keep 3–5 maps or start with one? Proposed: one region + two city templates.
- How strict is the 2.5% cap? Proposed: daily cap, per-task budgets as above.

## 8. Risks

- **Repetition:** 3–5 templates are recognizable; mitigate with variants and
  more templates later.
- **Content cost:** localization, POIs, merchants and distances are the hidden
  half of the work.
- **Prompt bloat:** the region brief must stay ≤1200 tokens.
- **AI consistency:** slots, stable keys and validation are mandatory.
- **Spoilers:** two projections, player and GM; renderer never receives hidden
  rows.
- **Migrations:** template versions must not rewrite existing worlds.
