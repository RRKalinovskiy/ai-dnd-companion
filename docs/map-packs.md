# Map packs

Five region packs are bundled. Each pack is one region template plus one or
more reusable city/village refs linked from its settlements.

| Pack | Region | Start | City refs |
|---|---|---|---|
| `valcaia-region` | Eastern Coast | Sariz | `valcaia-port` |
| `valcaia-west` | Western Marches | Shale | `valcaia-village` |
| `emerald-archipelago` | Emerald Archipelago | Talmara | `ref-port`, `ref-town`, `ref-village`, `ref-hamlet` |
| `frostfang-reach` | Frostfang Reach | Veirstrand | `ref-walled-city`, `ref-town`, `ref-village`, `ref-hamlet`, `ref-port` |
| `faerun-1560` | Faerûn, 1560 DR | Waterdeep | `ref-port`, `ref-town`, `ref-walled-city`, `ref-village` |

## Link model

- A region settlement carries `cityTemplateId` and optional `cityEntranceId`.
- Bootstrap copies each distinct city template once per world and links all
  settlements that reference it.
- The read model derives `MapNode.cityMapId`; no renderer-supplied geometry or
  foreign map id is trusted.
- A city ref's `entrance` node is authored at a gate/road, never at the map
  centre. Public POIs are revealed at bootstrap; hidden cellars/encounters stay
  hidden.

## Travel

Select a region settlement and press **Отправить**. Main:
1. validates that the target is a discovered settlement;
2. computes the shortest path over region edges;
3. moves the region party node;
4. moves the linked city map's party node to its `entrance`;
5. returns the refreshed region view, path and city map id.

The UI shows the distance/travel time and opens the linked city map when one
exists. The party's current city still has **Открыть город**.

## Marker design

Settlement pins are larger gold-edged markers with a glyph; the party has a
green pulsing marker. Labels are dark pills with light text so they remain
readable over terrain. On dense maps (>24 settlements), only major settlements
are shown at fit zoom; every settlement appears from 45% zoom. City POIs are
visible from 55% zoom and labelled from 80%.

## Faerûn

The Faerûn pack uses the unofficial «Мрачный Фаэрун» atlas image. It is
downloaded locally by `npm run fetch:faerun`, ignored by Git and **not**
redistributed. See `src/content/maps/FAERUN-NOTICE.txt` and
`docs/faerun-map-extraction.md`. The 259 extracted settlements are linked to
the shared refs above; coords are label positions on the 4096×3072 atlas.

The atlas has its own baked Russian labels, and no clean label-free source is
available. To avoid duplicate names, the map suppresses the app's marker
labels for `faerun-1560`; pins, the party badge and the side panel still show
the interactive layer. Other packs keep app-rendered labels.

Faerûn pins are anchored at the **bottom-centre of their OCR label box**
(`scripts/position-faerun-markers.mjs`, +12 px below the text), so each pin
sits under its own baked name. 218 labels have a verified OCR box; 41 points
were placed visually by the extraction pass. Opening a linked city map from a
Faerûn settlement keeps that settlement's name as the city title.
