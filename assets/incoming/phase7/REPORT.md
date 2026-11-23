# Phase 7 — art sourcing report

Date: 2026-11-21. Working folder: `assets/incoming/phase7/`.
Code was **not** changed. Nothing was added to `registry.ts`, `tradeGoods.ts` or
the renderer.

## Delivered

| Group | Files | Format / size | Source | Licence |
|---|---|---|---|---|
| Map | `map/forest-road.jpg` | 1920 × 1080 JPG | TerrainTale, “Ambush on the Forest Road” | CC BY 4.0 |
| Map | `map/tavern.jpg` | 1920 × 1080 JPG | TerrainTale, “The Weary Traveller” | CC BY 4.0 |
| Token | `tokens/elf-bard.png` | 512 × 512 PNG, RGBA | Wesnoth `elves/lady` | CC BY-SA 4.0 |
| Token | `tokens/dwarf-cleric.png` | 512 × 512 PNG, RGB | SummerEngine “Dwarf Cleric Female” | CC0 1.0 |
| Token | `tokens/human-rogue.png` | 512 × 512 PNG, RGBA | Wesnoth `humans/thief` | CC BY-SA 4.0 |
| Token | `tokens/boss-crown-guard.png` | 512 × 512 PNG, RGBA | Wesnoth `humans/royal-guard` | CC BY-SA 4.0 |
| Shop | `shop/rations.png` | 256 × 256 PNG, RGBA | Colorless Lab `C13_13_dried_meat` | Colorless Lab Free Asset License |
| Shop | `shop/waterskin.png` | 256 × 256 PNG, RGBA | Colorless Lab `C20_10_waterskin` | same |
| Shop | `shop/lantern.png` | 256 × 256 PNG, RGBA | Colorless Lab `C20_02_lantern` | same |
| Shop | `shop/oil-flask.png` | 256 × 256 PNG, RGBA | Colorless Lab `C14_13_wine_bottle` (fallback) | same |
| Shop | `shop/bedroll.png` | 256 × 256 PNG, RGBA | Colorless Lab `C20_08_bedroll` | same |
| Shop | `shop/tinderbox.png` | 256 × 256 PNG, RGBA | Colorless Lab `C19_12_small_box` (fallback) | same |
| Shop | `shop/potion-of-healing-greater.png` | 256 × 256 PNG, RGBA | Colorless Lab `C11_03_large_healing_potion` | same |
| Shop | `shop/scroll-of-identify.png` | 256 × 256 PNG, RGBA | Colorless Lab `C12_07_identify_scroll` | same |

Support files: `LICENSES.md` (full attribution and restrictions),
`manifest.json` (machine-readable list), `contact-sheet.png` (visual QA sheet),
`contact-sheet.html` (browsable version).

## Style

- **Maps** — realistic top-down 3D-render battle maps: forest river/ford with a
  woodcutter’s cottage and camp, and a timber tavern with a yard, well, cart and
  river. Warm greens, browns and teal water; no UI text or grid. They match the
  parchment UI better than a flat vector dungeon because the token layer reads
  clearly on the muted ground.
- **Tokens** — painted fantasy busts in the same general register as the mockup:
  a pale forest elf with a flower crown, a stern braided dwarf in chainmail, a
  grey-haired human rogue in leather, and a silver Crown Guard in gold-trimmed
  armour with a sword and shield. Three are transparent PNGs; the dwarf is a
  square portrait with a dark engraved background.
- **Shop** — the existing Colorless Lab painted 256 px icons. The eight additions
  keep the same warm metal/leather/glass palette and transparent background.

The three Wesnoth tokens are the only share-alike files. If the project wants a
strict CC0/CC BY-only set, replace them; the licence section explains the
obligation. They were chosen because they are painted, consistent and still
readable at 64 px, which the CC0 alternatives found in this pass were not.

The Crown Guard’s crown is heraldic — gold crown/lion motifs on the helmet and
armour — rather than a literal circlet. If a literal crown on the head is
required, the same Wesnoth set has `elves/high-lord.webp` (an elven king with a
gold crown), also CC BY-SA 4.0; it is an elf rather than a human guard, so it is
a thematic alternative, not a drop-in replacement.

## QA performed

- **Grid** — both TerrainTale sources ship with a baked 70 px grid. It was removed
  by interpolating the 1 px grid lines before cropping/downscaling. A periodicity
  check on the delivered maps shows no systematic darkening at the resized grid
  interval (mean −0.02 for the forest map and +0.41 for the tavern map; the
  largest deviations, up to 2.6, fall on natural edges). No visible grid at 100 %
  detail crop.
- **Text** — no labels, titles, watermarks or UI text in the maps or tokens.
  The map exporter margin was cropped from the forest map.
- **Size** — maps are 1920 × 1080, enough for a 1366 × 768 window and for a
  2× display crop; tokens are 512 × 512; shop icons are 256 × 256.
- **Alpha** — shop icons and the three Wesnoth tokens have alpha = 0 in the
  corners; the dwarf is intentionally an opaque square portrait.
- **Readability** — the four tokens were checked at 128 px and 64 px. After
  cropping to the bust, the faces remain readable at 64 px. The elf is the
  palest of the set; on a light map she needs the token ring/border that the
  existing `Portrait` component already draws.
- **Metadata** — no EXIF/XMP/comment payloads in the delivered files.

## What remains

1. **Integration** — the files are intentionally not registered. To use them:
   - add the four tokens to the portrait registry / token model;
   - add the eight shop ids to `tradeGoods.ts` and `itemIcons`;
   - add the two maps to the combat-map asset map.
2. **Credits screen** — paste the exact credit block from `LICENSES.md` §5.
   TerrainTale and the three Wesnoth tokens require visible attribution.
3. **CC BY-SA decision** — confirm that share-alike on the three token files is
   acceptable. If not, replace them with CC0/CC BY art; the dwarf is already CC0.
4. **More tokens** — the current combat seed also has goblin, hobgoblin and
   bugbear. They were out of scope for this pass. Wesnoth has painted goblin/orc
   portraits under the same CC BY-SA terms, or SummerEngine/CC0 alternatives can
   be sourced.
5. **Dungeon map** — the brief allowed a dungeon instead of one of the two maps.
   The delivered pair covers forest road + tavern. If the Phase 7 mockup needs a
   stone dungeon, a third map is still open; Gozzys’ CC BY 4.0 generator is the
   cleanest gridless option but its export has a corner watermark that would need
   cropping or a paid/clean export.
6. **Map retouch** — both maps still show a faint rectangular water-texture tile
   seam in the river from the 3D source. It is subtle at 1920 px; a local blur or
   clone pass can remove it if the maps are shown at full-bleed.
7. **Audio** — no music/SFX were sourced; not part of this brief.

## Rejected / candidate links (not downloaded)

These are plausible next candidates, but they were not used because of licence,
size, or access:

- **Axebane — Dungeon Maps! Fantasy Stock Art** (CC BY 4.0, hand-drawn dungeon
  maps with gridless versions): <https://axebane.itch.io/dungeon-maps-fantasy-stock-art>.
  Good fallback for a dungeon; itch.io was rate-limiting this session.
- **Seedling — Map Pack 1: Town, City and Forest** (CC BY 4.0, town/forest/tavern
  maps): <https://seedling.itch.io/map-pack-1-town-city-forest>. Good for a
  second town/tavern variant; same itch.io access issue.
- **Corax Digital Art — 300 Elf / 300 Dwarf / 500 Human Hero portraits**
  (commercial use allowed, credit required, no redistribution): e.g.
  <https://coraxdigitalart.itch.io/300-free-realistic-elf-hero-fantasy-character-portrait>.
  The most style-consistent painted token source found, but the elf pack alone
  is a 166 MB ZIP of 300 images; not downloaded under the “no giant packs”
  rule.
- **TerrainTale — other starter scenes** (CC BY 4.0, same grid-removal workflow):
  “Hollowdeep Cells” (dungeon), “Crypt of the Pale Knight” (graveyard/crypt),
  “Market Day at Millbrook” (town). <https://terraintale.com/scenes/dungeon>.

## Why these and not the obvious alternatives

- **2-Minute Tabletop** — CC BY-NC 4.0; not commercial.
- **Map Doctor, Karasu Workshops, most itch battle-map packs** — free for
  private play only, or no explicit commercial grant.
- **Dyson Logos** — excellent and commercial-friendly, but only the maps on the
  “Commercial Maps” page; most blog maps are non-commercial. His style is also
  B&W line art rather than the painted look requested.
- **Gozzys** — CC BY 4.0 and gridless, but the exported image contains a baked-in
  attribution line in the corner (“Map #… By www.gozzys.com — CC BY 4.0”), which
  conflicts with the “no text” requirement.
- **Pinterest / WallpaperAccess / official D&D art** — excluded by the brief;
  no licence chain to verify.
