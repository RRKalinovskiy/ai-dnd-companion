# Phase 7 assets — generated race and hero set (REPORT5)

Date: 2026-11-21. Code, registry, UI and map assets were **not** changed.

## Decision

Free AI generation was chosen after two paid image providers returned
`Insufficient balance` and the WarheadDnC free pack turned out to be unsuitable.
The demo now has a complete painted set in one style with no share-alike
obligations.

## What was produced

| Set | Files | Size | Location |
|---|---|---|---|
| Race tokens | 18 | 512×512 PNG | `races/` (active) |
| Hero tokens | 3 | 512×512 PNG | `tokens/` (active) |
| Raw generations | 18 + 3 | 512×512 JPEG | `races2/`, `tokens2/` |
| Finished copies | 18 + 3 | 512×512 PNG | `races-generated/`, `tokens-generated/` |

Every SRD race has two variants: dwarf, elf, halfling, human, dragonborn, gnome,
half-elf, half-orc, tiefling. Hero replacements: `elf-bard`, `human-rogue`,
`boss-crown-guard`. `dwarf-cleric` (CC0) is unchanged.

## Source and licence

- Model: **Sana** through the **Pollinations classic free image API**
  (`https://image.pollinations.ai`, terms `https://pollinations.ai/terms`).
- No API key, no payment, one request per ~50 s.
- The free tier puts a small `pollinations.ai` logo in the corner. It is kept as
  the free-tier condition and sits outside the gold ring; at 64 px it is not
  readable.
- Processing: centre crop, resize to 512×512, vignette, 4 px gold ring, PNG.
- Details and the full provenance note: `LICENSES.md` section 9.

## Superseded sets

- `races/_old-ccby/` — Ravenmore CC BY 3.0 (7 files) and hcjrArt CC BY 4.0
  (1 file).
- `tokens/_old-ccbysa/` — Wesnoth CC BY-SA 4.0 (3 files).

They remain on disk for provenance but are no longer referenced as the active
set. `manifest.json` now has `activeSet: "generatedAssets"`.

## Discarded

WarheadDnC — 385 Free Fantasy Portraits (free commercial, 187 MB) was downloaded
through a signed CDN link and fully extracted. Inspection showed dark
demon/drow/orc/witch art, sexualised female portraits, no gnome/halfling/
dragonborn variants and no class-neutral options. The archive and extraction
were deleted.

## Known limits

- `gnome-b` and `dwarf-b` read close to elf/human.
- Several busts keep shoulder armour despite the prompt.
- `half-orc-a` reads as a full orc rather than a half-orc.
- Style is consistent within the generated set but differs from the existing SVG
  hero portraits used by the app.

## Next step

Wire the active `races/` set into the asset registry when the D1 world/hero UI
work starts. Until then the files are data only and the app continues to use its
current registrations.
