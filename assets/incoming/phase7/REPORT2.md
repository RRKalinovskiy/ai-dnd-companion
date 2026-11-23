# Phase 7 extension — sourcing report 2

> **Superseded by `REPORT3.md`.** This file records the earlier exploratory pass
> (17 race tokens, 6 approximate maps). The active delivery is the strict set in
> `REPORT3.md`; the counts below are historical and must not be used for the
> current build.

Date: 2026-11-21. Folders: `assets/incoming/phase7/maps2/` and
`assets/incoming/phase7/races/`. Code, `registry.ts`, `tradeGoods.ts` and the
renderer were **not** changed.

## Counts

| Group | Added | Format | Licence |
|---|---|---|---|
| Maps2 | **10** | JPG, 2312–2560 px long side | TerrainTale CC BY 4.0 |
| Race tokens | **17** | 512 × 512 PNG, opaque token treatment | Ravenmore CC BY 3.0 / Wesnoth CC BY-SA 4.0 / OGA CC0 |

Total maps in the incoming library now: **12** (the original forest-road and
tavern plus these ten). Total race tokens: **17 of 18** — one halfling variant is
missing (see gaps).

Support files: `LICENSES.md` §6–§7, `manifest.json` (`maps2`, `races`),
`contact-sheet-extension.png`, plus the per-group sheets
`contact-sheet-maps2.png` and `contact-sheet-races.png`.

## Maps2 — 10 scenes

All ten are TerrainTale free flat maps, grid removed, export margins cropped
where present, resized to max 2560 px, JPG quality 93. No text, labels or
miniatures.

| File | Target | TerrainTale scene | Size | Match |
|---|---|---|---|---|
| `dungeon-hollowdeep-cells.jpg` | dungeon | Hollowdeep Cells | 2312 × 1978 | close |
| `ruins-crypt-pale-knight.jpg` | ruins | Crypt of the Pale Knight | 2560 × 2337 | close |
| `castle-hall-castle-gate.jpg` | castle hall | Castle Gate at Dusk | 2150 × 2560 | approximate |
| `cave-smugglers-cove.jpg` | cave | Smugglers’ Cove | 2560 × 2006 | approximate (sea cave/beach) |
| `swamp-witchs-bog.jpg` | swamp | The Witch of Blackfen | 2560 × 2327 | close |
| `forest-camp-bandit-camp.jpg` | forest camp | Wolf’s Tooth Bandit Camp | 2560 × 2545 | close |
| `tavern-yard-millbrook-market.jpg` | tavern yard | Market Day at Millbrook | 2560 × 2080 | approximate (market yard) |
| `mountain-pass-frostfall-hamlet.jpg` | mountain pass | Frostfall Hamlet | 2560 × 2304 | approximate (hamlet) |
| `boss-chamber-drowned-tower.jpg` | boss chamber | The Drowned Tower | 2560 × 2472 | approximate (tower/island) |
| `temple-ashgrave-cemetery.jpg` | temple | Ashgrave Cemetery | 2560 × 1725 | approximate (ritual site) |

**Style:** realistic top-down 3D render, warm greens/browns/teal water. The six
approximate scenes are the closest TerrainTale starter scenes; they are labelled
as approximations in `manifest.json` and `LICENSES.md` §6.1. Exact replacements
are listed below.

## Race tokens — 17 of 18

All are 512 × 512 PNG with the same token treatment: dark radial background,
thin gold ring, portrait masked to a circle. They are opaque square portraits,
not transparent PNGs. Faces are readable at 64 px; the halfling is the weakest.

| Race | Variants | Source | Licence |
|---|---|---|---|
| Dwarf | A: Ravenmore dwarf_m; B: Wesnoth runemaster | Ravenmore / Wesnoth | CC BY 3.0 / CC BY-SA 4.0 |
| Elf | A: Wesnoth elf lord; B: Wesnoth elf lady | Wesnoth | CC BY-SA 4.0 |
| Human | A/B: Ravenmore human_m/f | Ravenmore | CC BY 3.0 |
| Gnome | A: Ravenmore gnome_m; B: Ravenmore dwarf_f (fallback) | Ravenmore | CC BY 3.0 |
| Half-orc | A: Wesnoth orc grunt; B: Wesnoth orc warrior | Wesnoth | CC BY-SA 4.0 |
| Dragonborn | A: Wesnoth drake burner; B: Wesnoth drake clasher | Wesnoth | CC BY-SA 4.0 |
| Half-elf | A/B: Ravenmore elf_m/f (fallback) | Ravenmore | CC BY 3.0 |
| Tiefling | A/B: OGA Demon Portrait red/purple heads | OpenGameArt / pauliuw | CC0 1.0 |
| Halfling | A only: OGA 4 characters halfling tile | OpenGameArt / Blarumyrran | CC0 1.0 |

### Style notes

The set is intentionally a **library, not one painting style**: Ravenmore is
painted cartoon heads, Wesnoth is painted realistic busts, the two tieflings are
flat cartoon demon heads and the halfling is line art. The uniform gold-ring
token treatment makes them usable together, but they are not a single-artist
set. If the UI needs a uniform painted look, the fallback files below should be
replaced.

## Gaps / what requires replacement

| File | Problem | Replace with |
|---|---|---|
| `halfling-a.png` | line art, not painted; no second halfling found | painted halfling A/B |
| `gnome-b.png` | Ravenmore dwarf female used as gnome female | dedicated gnome female |
| `half-elf-a/b.png` | Ravenmore elf portraits used as half-elves | dedicated half-elf art |
| `tiefling-a/b.png` | flat cartoon demon heads | painted tiefling portraits |
| `dragonborn-a/b.png` | Wesnoth drakes, not literal dragonborn | true dragonborn busts |
| `dwarf-b.png` | male runemaster | female dwarf if gender balance matters |
| `half-orc-b.png` | male orc warrior | female half-orc if needed |
| `maps2/cave-smugglers-cove.jpg` | beach/sea cave, not cave system | Gozzys cave map |
| `maps2/temple-ashgrave-cemetery.jpg` | cemetery/ritual site, not temple | Dyson temple map |
| `maps2/mountain-pass-frostfall-hamlet.jpg` | snowbound hamlet, not pass | Gozzys wilderness map |
| `maps2/tavern-yard-millbrook-market.jpg` | market yard, not tavern yard | dedicated tavern-yard map |
| `maps2/castle-hall-castle-gate.jpg` | gatehouse/bailey, not great hall | Dyson hall map |
| `maps2/boss-chamber-drowned-tower.jpg` | tower/island, not interior chamber | Dyson vault/ziggurat map |
| `dwarf-b`, `elf-a`, `half-orc-a/b`, `dragonborn-a/b` | armour/weapons visible; not strictly class-neutral | head/shoulder portraits with plain clothing |
| `halfling-a` | line art with a sword; not class-neutral | painted class-neutral halfling |

## Candidate links (not downloaded)

**Exact map scenes**

- Gozzys Cave Map Generator — CC BY 4.0, gridless, 70 px tiles:
  <https://gozzys.com/battlemap/caves>. Small baked-in corner credit line; crop
  it before shipping.
- Gozzys Wilderness Map Generator — CC BY 4.0, Road/Ruin/Clearing:
  <https://gozzys.com/battlemap/wilderness>. Same corner line.
- Dyson Logos — Commercial Maps — custom royalty-free commercial licence, B&W,
  exact temple/castle/vault maps: <https://dysonlogos.blog/maps/commercial-maps/>.
  Licence allows removing the signature/scale notations.
- Axebane — Dungeon Maps! Fantasy Stock Art (CC BY 4.0):
  <https://axebane.itch.io/dungeon-maps-fantasy-stock-art>.
- Seedling — Map Pack 1: Town, City and Forest (CC BY 4.0):
  <https://seedling.itch.io/map-pack-1-town-city-forest>.

**Races**

- SummerEngine race portrait sheets (halfling, tiefling, gnome, high elf, etc.)
  are visually strong but expose `licenseType: "free"`, not an explicit
  CC0/CC BY grant; not used. Example:
  <https://www.summerengine.com/asset-store/high-elf-portraits-218605fc>.
- Corax Digital Art — 300 elf / 300 dwarf / 500 human / 200 orc portraits,
  commercial use with credit, but large ZIPs:
  <https://coraxdigitalart.itch.io/300-free-realistic-elf-hero-fantasy-character-portrait>.
- OpenGameArt “Fantasy Portrait Pack” by Ravenmore (used for the classic four
  races): <https://opengameart.org/content/fantasy-portrait-pack-by-ravenmore>.

## QA

- Maps: JPG, 2312–2560 px long side, at least 1725 px on the short side; no
  embedded text/EXIF/XMP; 70 px grid removed; no visible grid at 100 % detail
  crop. Some maps keep a dark/night border from the source render; it is part of
  the map, not a watermark.
- Tokens: 512 × 512 PNG, opaque; gold ring and dark background; faces readable
  at 64 px. No text/watermark in the token area. The halfling tile has a
  parchment background and line-art figure.
- No Pinterest, WallpaperAccess, official D&D art or licence-unclear source was
  used for the delivered files. SummerEngine assets without an explicit licence
  were excluded.

## Licence caution

- **Ravenmore (CC BY 3.0)** requires attribution; the credit block is in
  `LICENSES.md` §7.6.
- **Wesnoth (CC BY-SA 4.0)** requires attribution and share-alike on the token
  files. This applies to `dwarf-b`, `elf-a/b`, `half-orc-a/b`, `dragonborn-a/b`.
  If those files are modified and redistributed, the modified token files must
  stay under CC BY-SA 4.0.
- **TerrainTale (CC BY 4.0)** requires attribution plus the third-party CC BY
  4.0 model credits listed in `LICENSES.md` §1.4.
- **OpenGameArt CC0** (`tiefling-a/b`, `halfling-a`) requires nothing; credit is
  a courtesy.

The exact copy-paste credit block for this extension is `LICENSES.md` §7.6.
