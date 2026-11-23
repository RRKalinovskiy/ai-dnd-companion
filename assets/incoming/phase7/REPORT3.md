# Phase 7 — strict replacement report (REPORT3)

Date: 2026-11-21. Strict pass requested after review. **No code, registry or UI
changes.** This report supersedes the extension status in `REPORT2.md`.

## Result in one line

**10 / 10 maps** now use exact scene types (6 replaced); **8 / 18 race tokens**
are strict (CC0/CC BY/commercial, class-neutral, no CC BY-SA, no cross-race
fallback). **4 races have no strict token yet** — listed below with candidates.

## Maps2 — 10 exact-scene maps

The six approximations were removed and replaced. The four already-strong
TerrainTale maps remain (dungeon, ruins, swamp, forest camp).

| File | Scene | Source | Licence | Size |
|---|---|---|---|---|
| `dungeon-hollowdeep-cells.jpg` | dungeon | TerrainTale | CC BY 4.0 | 2312×1978 |
| `ruins-crypt-pale-knight.jpg` | ruins | TerrainTale | CC BY 4.0 | 2560×2337 |
| `swamp-witchs-bog.jpg` | swamp | TerrainTale | CC BY 4.0 | 2560×2327 |
| `forest-camp-bandit-camp.jpg` | forest camp | TerrainTale | CC BY 4.0 | 2560×2545 |
| `cave-cavern-battlemap.jpg` | cave | Ferrin / OGA | CC0 1.0 | 1920×1920 |
| `temple-sanctum.jpg` | temple | bellow / OGA | CC BY 4.0 | 1920×3028 |
| `tavern-yard-four-javelins.jpg` | tavern yard | Dyson Logos | commercial | 2010×1120 |
| `castle-hall-windsong.jpg` | castle hall | Dyson Logos | commercial | 2041×2560 |
| `mountain-pass-the-cut.jpg` | mountain pass | Dyson Logos | commercial | 1920×1080 |
| `boss-chamber-valgrenas-vault.jpg` | boss chamber | Dyson Logos | commercial | 2560×1969 |

**Style:** 6 colour maps (4 TerrainTale + OGA cave/temple) and 4 **B&W line-art**
Dyson maps. The Dyson maps were chosen because they are the exact scene types
with a clean commercial licence. They are not painted/realistic; if painted is a
hard requirement, those four remain a gap. The licence allows removing the
Patreon/dysonlogos notations, which was done.

**Removed approximations:** smugglers-cove (cave), ashgrave-cemetery (temple),
millbrook-market (tavern yard), castle-gate (castle hall), frostfall-hamlet
(mountain pass), drowned-tower (boss chamber).

**Exactness caveat:** `castle-hall-windsong` is a fortified hall/antechamber
complex, not a throne room. If a literal throne room is required, it is still a
gap.

## Races — 8 strict tokens

Active files are head-only/class-neutral, 512×512 PNG, no weapons, armour, holy
symbols or class props. No active CC BY-SA.

| Race | Files | Source | Licence |
|---|---|---|---|
| Dwarf | `dwarf-a.png`, `dwarf-b.png` | Ravenmore dwarf_m/f | CC BY 3.0 |
| Elf | `elf-a.png`, `elf-b.png` | Ravenmore elf_m/f | CC BY 3.0 |
| Human | `human-a.png`, `human-b.png` | Ravenmore human_m/f | CC BY 3.0 |
| Gnome | `gnome-a.png` | Ravenmore gnome_m | CC BY 3.0 |
| Dragonborn | `dragonborn-a.png` | hcjrArt head crop | CC BY 4.0 |
| Half-elf | — | — | — |
| Half-orc | — | — | — |
| Tiefling | — | — | — |
| Halfling | — | — | — |

**Strict coverage: 8/18 tokens.** Fully covered: dwarf, elf, human (2 each).
Partial: gnome (1), dragonborn (1). Missing entirely: half-elf, half-orc,
tiefling, halfling.

### Rejected and moved out of the active folder

`races/_rejected/` contains 12 files with `REJECTED.md`:

- 7 Wesnoth CC BY-SA tokens (dwarf-b, elf A/B were removed; half-orc A/B,
  dragonborn A/B) — licence and class cues.
- gnome-b (dwarf fallback), half-elf A/B (elf fallback), tiefling A/B (demon
  fallback) — cross-race fallbacks.
- halfling-a — line art with a sword; not class-neutral.

The active `races/` folder contains only the 8 strict files.

### Gaps and candidates

| Missing | Why it is empty | Candidate |
|---|---|---|
| Gnome B | Ravenmore has only one gnome | dedicated gnome female with CC0/CC BY/commercial |
| Half-elf A/B | no dedicated free exact portrait found | paid/PWYW stock art; WarheadDnC previews after licence check |
| Half-orc A/B | OGA “HalfOrc Character illustration” is CC BY-SA 4.0 | paid/PWYW half-orc portrait pack |
| Tiefling A/B | OGA “Demon Portrait” is a demon, not a tiefling | paid/PWYW tiefling portrait pack |
| Halfling A/B | OGA “4 characters” is line art with a sword | painted halfling portrait pack |

Candidate sources, **not downloaded**:

- **WarheadDnC — 385 Free Fantasy Portraits** — free personal & commercial, 358
  portraits, 512×768, humans/elves/dwarves/orcs/tieflings “and more”:
  <https://warheaddnc.itch.io/385-fantasy-portraits>. The download is a 187 MB
  RAR; not downloaded under the “no giant packs” rule. Check per-image licence
  before use.
- **SummerEngine race portrait sheets** — painted, class-neutral, visually good,
  but `licenseType: "free"` in the asset metadata, not an explicit CC0/CC BY/
  commercial grant. Excluded under the strict rule.
- **Corax Digital Art** — explicit commercial use with credit; 300 elf / 300
  dwarf / 500 human / 200 orc, but no half-elf/halfling/gnome/dragonborn/
  tiefling sets and large ZIPs.
- **DriveThruRPG / ArtStation stock art** — paid or PWYW commercial licences for
  the missing races; requires an account/purchase.

## Licences summary

| Source | Files | Licence | Obligation |
|---|---|---|---|
| TerrainTale | 4 maps | CC BY 4.0 | attribution + third-party model credits (§1.4) |
| Ferrin / OGA | cave | CC0 1.0 | none |
| bellow / OGA | temple | CC BY 4.0 | attribution |
| Dyson Logos | 4 maps | free commercial (custom) | “Maps by Dyson Logos” |
| Ravenmore | 7 tokens | CC BY 3.0 | attribution |
| hcjrArt / OGA | dragonborn | CC BY 4.0 | attribution |

**No active CC BY-SA file in `maps2/` or `races/`.** The only CC BY-SA files
left in those folders are under `races/_rejected/` and are explicitly
non-shippable. The original four hero tokens in `tokens/` are outside this
strict race pass; three of them are still Wesnoth CC BY-SA (see LICENSES §2).

## QA

- Maps: JPG, all ≥1920×1080 (one portrait temple 1920×3028); no grid/text/
  watermark. Cave grid removed; Dyson promo/patron text cropped.
- Race tokens: 8 × 512×512 PNG, head-only, no class props, readable at 64 px.
- Contact sheets: `contact-sheet-extension.png` (10 maps + 8 tokens + gaps),
  `contact-sheet-maps2.png`, `contact-sheet-races.png`.
- Manifest: `manifest.json` `maps2` (10), `races` (8), `racesRejected` (12).

## What remains

1. **4 races / 10 variants** — half-elf, half-orc, tiefling and halfling have no
   strict token; gnome B and dragonborn B are also missing. Purchase or
   commission strict class-neutral portraits, or approve a specific paid pack.
   Do not reintroduce Wesnoth CC BY-SA or cross-race fallbacks.
2. **Castle throne room** — if Windsong Hall is not literal enough, source a
   dedicated throne-room map.
3. **Painted/colour alternatives** for the four Dyson B&W maps, if the B&W
   compromise is not acceptable.
4. **Integration** — still intentionally not registered in code.
