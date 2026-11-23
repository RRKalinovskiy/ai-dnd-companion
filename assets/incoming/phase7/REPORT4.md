# Phase 7 — free-commercial pack status (REPORT4)

Date: 2026-11-21. **Stopped before downloading any large pack.** No code, registry,
UI or active assets were changed in this pass.

## What was attempted

- **WarheadDnC — 385 Free Fantasy Portraits** (358 PNG, 512×768, 187 MB RAR):
  licence page confirmed **free for personal & commercial use**, no attribution
  required. Itch.io returns **HTTP 429** for the download page/file endpoint, so
  the RAR was **not downloaded**. Seven public preview JPGs were fetched to
  `%TEMP%` for inspection only; none were added to the repository.
- **WarheadDnC — 700 DnD/RPG/Champion Portraits** (700 PNG, 430 MB RAR): same
  free-commercial terms; not downloaded.
- No other large packs were started.

`races2/` and `tokens2/` were **not created** because no new pack was processed.
`races/_rejected/` was not touched.

## Current active assets

### Maps — `maps2/` (10, unchanged from strict pass)

| File | Scene | Licence |
|---|---|---|
| `dungeon-hollowdeep-cells.jpg` | dungeon | TerrainTale CC BY 4.0 |
| `ruins-crypt-pale-knight.jpg` | ruins | TerrainTale CC BY 4.0 |
| `swamp-witchs-bog.jpg` | swamp | TerrainTale CC BY 4.0 |
| `forest-camp-bandit-camp.jpg` | forest camp | TerrainTale CC BY 4.0 |
| `cave-cavern-battlemap.jpg` | cave | Ferrin / OGA CC0 1.0 |
| `temple-sanctum.jpg` | temple | bellow / OGA CC BY 4.0 |
| `tavern-yard-four-javelins.jpg` | tavern yard | Dyson Logos commercial |
| `castle-hall-windsong.jpg` | castle hall | Dyson Logos commercial |
| `mountain-pass-the-cut.jpg` | mountain pass | Dyson Logos commercial |
| `boss-chamber-valgrenas-vault.jpg` | boss chamber | Dyson Logos commercial |

All ≥1920×1080, top-down, no grid/text/watermark. Dyson maps are B&W line art;
attribution: “Maps by Dyson Logos”.

### Races — `races/` (8 strict, no CC BY-SA)

| Race | Files | Licence |
|---|---|---|
| Dwarf | `dwarf-a.png`, `dwarf-b.png` | Ravenmore CC BY 3.0 |
| Elf | `elf-a.png`, `elf-b.png` | Ravenmore CC BY 3.0 |
| Human | `human-a.png`, `human-b.png` | Ravenmore CC BY 3.0 |
| Gnome | `gnome-a.png` | Ravenmore CC BY 3.0 |
| Dragonborn | `dragonborn-a.png` | hcjrArt / OGA CC BY 4.0 |
| Half-elf | — | — |
| Half-orc | — | — |
| Tiefling | — | — |
| Halfling | — | — |

All 512×512 PNG, head-only/class-neutral, readable at 64 px. No active CC BY-SA
or NC in `races/`.

### Original hero tokens — `tokens/` (unchanged)

- `elf-bard.png`, `human-rogue.png`, `boss-crown-guard.png` — **CC BY-SA 4.0**
  (Wesnoth), still active and registered in code.
- `dwarf-cleric.png` — CC0 1.0.
- **Hero replacements were not made.** `tokens2/` does not exist.

## Coverage

- Maps: **10 / 10** exact-scene.
- Races: **8 / 18** strict tokens. 5 races have at least one variant; 4 races
  are missing entirely: half-elf, half-orc, tiefling, halfling. Gnome B and
  dragonborn B are also missing.

## Gaps / candidates (no further download)

| Gap | Candidate |
|---|---|
| 10 missing race variants | **WarheadDnC 385** (free commercial, 187 MB RAR) — blocked by itch 429; needs manual download or a mirror. **WarheadDnC 700** (430 MB) is larger and has the same access problem. |
| Half-elf, half-orc, tiefling, halfling | Paid/PWYW stock-art packs on DriveThruRPG/ArtStation, or a commissioned set. |
| Gnome B / Dragonborn B | Dedicated free-commercial portraits; do not substitute another race. |
| 3 hero replacements | Need free-commercial bard / rogue / crowned boss portraits; `tokens2/` intentionally empty. |

SummerEngine race sheets were **not used**: their metadata says
`licenseType: "free"`, not an explicit CC0/CC BY/commercial grant. Corax packs are
commercial but large and lack half-elf/halfling/gnome/dragonborn/tiefling.

## Next safe step

Download the **WarheadDnC 385** RAR manually (or provide a mirror), then select
18 race heads + 3 hero busts. Until then, the active set remains 10 maps,
8 strict race tokens and the original 4 hero tokens. No code changes.
