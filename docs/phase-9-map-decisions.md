# Phase 9 — map decisions (M0)

Status: accepted 2026-11-30.
Scope: the seven decisions that block storage and API work. No code here.

## D1 — Template vs per-world state

Accepted: **copy on world creation**.

- `map_templates` is read-only, versioned content shared by all worlds.
- A new world copies the template into `world_maps`, `map_nodes`,
  `map_edges` and `map_merchants`.
- The copy stores `template_id` and `template_version`; later template edits
  never mutate existing worlds.
- Copying is idempotent per `(campaign_id, template_id, level)`.

Why not overlay: AI edits, discovery and deletions are sparse but frequent;
copying keeps every runtime query world-scoped and simple.

## D2 — Discovery scope

Accepted: **world-level geography, hero-level personal knowledge**.

- A discovered settlement, road or POI stays discovered for the world, across
  successors and party changes.
- NPC attitude, notes and relationships remain personal and follow
  `hero_npc_knowledge` / `hero_npc_revelations`.
- A successor inherits the discovered map but not personal NPC opinions.

## D3 — City map coverage

Accepted: **templates by settlement type, not unique art per settlement**.

- Initial types: `village`, `town`, `port`, `capital`.
- A world copy picks a city template from the settlement type and fills slots
  with names, POIs and merchants.
- Phase 9 ships two city templates; more types are content, not schema.

## D4 — AI authority

Accepted: **AI proposes, the engine applies**.

- The AI may request `map.point.reveal`, `map.point.create`,
  `map.merchant.upsert`, `map.node.update` (notes only) and `travel.move`.
- The host assigns IDs, coordinates and timestamps.
- New points are anchored to a node or a template slot; arbitrary x/y from the
  model is rejected.
- The engine owns visibility, prices, stock, distance and time.
- Every directive is validated and applied in one transaction, with a typed
  receipt.

## D5 — Visibility model

Accepted: `hidden | discovered`, owned by the engine.

- Settlements are known geography and are discovered at bootstrap; POIs,
  resources, encounters and merchants start `hidden`. The party's starting
  node is `discovered`.
- Reveal is allowed only when the party is at the node/region, or a quest or
  perception condition is met.
- `discovered_at` and `source` (`template|ai|player|engine`) are stored.
- The renderer receives the **player projection** only. The AI may receive a
  GM projection for narration, but must not write hidden facts into player
  text before the reveal.

## D6 — Travel and distances

Accepted: **road graph, engine-computed**.

- `map_edges` stores `distance_km`, `travel_hours` and `mode`
  (`road|trail|river|sea`).
- The party marker is a node ID, never free coordinates.
- The engine computes shortest paths and travel time; the AI receives facts,
  not arithmetic.
- A move is valid only along a known edge or a new edge created by the host.

## D7 — Template versioning and migration

Accepted: **explicit versions, forward-only**.

- `map_templates(id, version)`; worlds pin `template_version`.
- Existing worlds keep their version until an explicit migration runs.
- Schema changes use the normal migration chain; no silent template rewrites.
- Content fixes are new template versions, not in-place edits.

## Additional fixed rules

- Names are stored as `name_ru` + `name_en`. No language is generated at
  runtime for existing places.
- Map SVG assets contain no baked labels and no burg icons; labels and markers
  are rendered by the app.
- AI context is a compact region brief, never the full table. Budget: 1200
  estimated tokens for map context.
- Daily implementation budget: 2.5% of the **remaining monthly Go quota** at
  the start of the day; task cards in `docs/phase-9-map-plan.md` size each day
  at 1.1–1.7% of the monthly quota.
- One task = one scope = one commit; two fix cycles maximum.

## Consequences for M1

Tables: `map_templates`, `world_maps`, `map_nodes`, `map_edges`,
`map_merchants`. `world_maps` references the campaign and itself for city
maps. `map_nodes`/`map_edges` cascade on world map deletion. `map_merchants`
links a node to the existing NPC/trade records by ID, without duplicating stock
or prices.
