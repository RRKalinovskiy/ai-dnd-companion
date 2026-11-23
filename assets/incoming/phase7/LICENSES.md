# Phase 7 — incoming art: sources and licences

Collected: **2026-11-21**. Scope: 2 map underlays, 4 hero tokens, 8 additional shop
goods. Only the selected files are stored here; the source packs/archives are not
copied into the repository. Machine-readable list: `manifest.json`.

Quick summary:

| Asset | File | Author / publisher | Licence | Commercial use | Attribution |
|---|---|---|---|---|---|
| Forest road map | `map/forest-road.jpg` | TerrainTale | CC BY 4.0 | yes | required |
| Tavern map | `map/tavern.jpg` | TerrainTale | CC BY 4.0 | yes | required |
| Forest elf bard | `tokens/elf-bard.png` | Battle for Wesnoth (Kitty) | CC BY-SA 4.0 | yes | required, share-alike |
| Dwarf cleric | `tokens/dwarf-cleric.png` | Jake Fade / SummerEngine | CC0 1.0 | yes | not required |
| Human rogue | `tokens/human-rogue.png` | Battle for Wesnoth (Thrawn) | CC BY-SA 4.0 | yes | required, share-alike |
| Crown Guard boss | `tokens/boss-crown-guard.png` | Battle for Wesnoth (LordBob) | CC BY-SA 4.0 | yes | required, share-alike |
| 8 shop goods | `shop/*.png` | Colorless Lab | Colorless Lab Free Asset License 1.0 | yes | not required |

> **Strict extension (§6–§7):** 10 maps (4 TerrainTale CC BY 4.0, 1 OGA CC0,
> 1 OGA CC BY 4.0, 4 Dyson Logos commercial) and **8 strict race tokens**
> (7 Ravenmore CC BY 3.0, 1 OGA CC BY 4.0). No active CC BY-SA race token and
> no cross-race fallback; 4 races are still missing (§7.5).

> **Read the CC BY-SA note before shipping the three original Wesnoth hero
> tokens in `tokens/`.** They are commercial-friendly, but those token files (and
> any edits of them) must stay under CC BY-SA 4.0 and must carry the attribution
> below. The strict `races/` set contains no CC BY-SA files. The rest of the
> application is not forced to change licence just because it bundles them, but
> the token files themselves are share-alike.
>
> This document is a practical summary of the published licences, not legal
> advice; the linked licence texts are authoritative.

---

## 1. Maps — TerrainTale

### 1.1 What was taken

| Project file | Original | Original size | Delivered |
|---|---|---|---|
| `map/forest-road.jpg` | “Ambush on the Forest Road” free flat map | 3500 × 3010 | 1920 × 1080 JPG |
| `map/tavern.jpg` | “The Weary Traveller” free flat map | 3080 × 2520 | 1920 × 1080 JPG |

Source pages:

- <https://terraintale.com/scenes/forest-road>
- <https://terraintale.com/site/maps/forest-road.jpg>
- <https://terraintale.com/scenes/tavern>
- <https://terraintale.com/site/maps/tavern.jpg>
- Credits: <https://terraintale.com/about>

### 1.2 Licence

**Creative Commons Attribution 4.0 International (CC BY 4.0)** —
<https://creativecommons.org/licenses/by/4.0/>

The source page says: “Free under CC BY 4.0: use it, share it and change it, in
paid work too, as long as you credit TerrainTale.”

Attribution line to use in the game / credits screen:

> Battle maps “Ambush on the Forest Road” and “The Weary Traveller” by
> **TerrainTale**, licensed under **CC BY 4.0**. Grids removed, images cropped
> and resized. <https://terraintale.com/>

### 1.3 Changes made

- Removed the baked-in 70 px square grid by interpolating the 1 px grid lines.
- Cropped the forest map to the playable terrain (removed the grey export margin).
- Cropped both maps to 16:9 and downscaled to 1920 × 1080 for the 1366 × 768 UI.
- No text, labels or miniatures were present in the source maps; none were added.

CC BY 4.0 allows these changes; the attribution above notes that changes were made.

### 1.4 Third-party CC BY 4.0 models inside the maps

The map page says: “Some buildings in it are other artists' CC BY models,
credited on the About page.” The About page lists the following Sketchfab
authors and models. Not every item appears in these two maps, but the list is
reproduced so the attribution is not lost:

- 🌴𝓜𝓪𝓻𝓽𝓪𝓻𝓴🌴 — Robot heavy yellow
- abhayexe — Asian shop row
- Andrei Milin — Steampunk robot
- Andy Woodhead — Timber house balcony
- Annielighta — Timber town house, Town house row
- ART_LOLL — Scifi soldier
- City Museum Berlin — Thatched house
- Comrade1280 — Mech m6k, Mech tl22
- Daniel.Orlando.Tapia — Cyberpunk bus stop
- Den — Round tower
- Doaa Sheha — Mech military
- DoniTodorov — Medieval house small
- eexaw — Wooden windmill
- Elizabeth Watts — Old wooden barn
- exiS7-Gs — Market awning
- Jonas Prunskus — Drone walker
- landout — Tavern table with food
- LucasPresoto — Castle wall with towers
- Opus Poly — Viking longboat
- Peter Nox — Medieval cart
- rakutin — Canvas tent, Merchant tent
- re1monsen — Robotic arm
- Repka788rus — Robot rk11
- Rud_H — Arched wooden door
- Samuel F. Angrick-Johanns (Oneironauticus) — Gothic arches
- Shalmon — Neon signs
- Siamak Tavakoli — Scifi monitor, Scifi wall console
- somni — Scifi pipes
- SpatialNeglect — Food stall
- Thangzy — Grindstone
- Thomas Andris — Stone church
- Uğur Yakışık — Castle complete
- Vanuartw — Medieval house tower
- Viktor_ — Beer bar counter
- vmatthew — Market stall
- Willy Decarpentrie — Robot biped
- Zeps3D — Robot sweeper

The same About page states: “Surfaces and props are CC0 from ambientCG and Poly
Haven; the D&D minis and set pieces were made by TerrainTale in Meshy.” The free
flat maps contain no miniatures.

---

## 2. Hero tokens

### 2.1 Forest elf bard — `tokens/elf-bard.png`

| Field | Value |
|---|---|
| Source | *The Battle for Wesnoth*, `data/core/images/portraits/elves/lady.webp` |
| Original URL | <https://github.com/wesnoth/wesnoth/blob/master/data/core/images/portraits/elves/lady.webp> |
| Author / project | Battle for Wesnoth contributors; elvish portrait direction: **Kathrin Polikeit (Kitty)** |
| Licence | **CC BY-SA 4.0** (dual-licensed GPL v2+; used here under CC BY-SA 4.0) |
| Licence URL | <https://creativecommons.org/licenses/by-sa/4.0/> |
| Project licence page | <https://wiki.wesnoth.org/Wesnoth:Copyrights> |
| Original size | 400 × 400, RGBA |
| Delivered | 512 × 512 PNG, bust crop, transparent background |

Attribution line:

> Elf portrait from **The Battle for Wesnoth** by Battle for Wesnoth
> contributors (elvish portraits directed by Kathrin “Kitty” Polikeit),
> licensed under **CC BY-SA 4.0**. Cropped and resized.

### 2.2 Dwarf cleric — `tokens/dwarf-cleric.png`

| Field | Value |
|---|---|
| Asset | “Dwarf Cleric Female” |
| Author | **Jake Fade** / SummerEngine |
| Source | <https://www.summerengine.com/asset-store/dwarf-cleric-female-dec8ae77> |
| Licence | **CC0 1.0 Universal** (public domain dedication) |
| Licence URL | <https://creativecommons.org/publicdomain/zero/1.0/> |
| Original size | 1024 × 1024, PNG |
| Delivered | 512 × 512 PNG, square portrait, dark background |

The asset page says: “License 🌍CC0. Use, share, and remix the model freely with
no restrictions and no attribution needed.” The page also discloses that it was
made with Grok Imagine (AI). Credit is not required; it is given here as a
courtesy.

Changes: cropped to the face/shoulders, brightened slightly, resized to 512.

### 2.3 Human rogue — `tokens/human-rogue.png`

| Field | Value |
|---|---|
| Source | *The Battle for Wesnoth*, `data/core/images/portraits/humans/thief.webp` |
| Original URL | <https://github.com/wesnoth/wesnoth/blob/master/data/core/images/portraits/humans/thief.webp> |
| Author | **Nicholas Kerpan (Thrawn)** — “human thief portrait” |
| Licence | **CC BY-SA 4.0** (dual-licensed GPL v2+; used here under CC BY-SA 4.0) |
| Licence URL | <https://creativecommons.org/licenses/by-sa/4.0/> |
| Original size | 400 × 400, RGBA |
| Delivered | 512 × 512 PNG, bust crop, transparent background |

Attribution line:

> Human thief portrait by **Nicholas Kerpan (Thrawn)**, from *The Battle for
> Wesnoth*, licensed under **CC BY-SA 4.0**. Cropped and resized.

### 2.4 Crown Guard boss — `tokens/boss-crown-guard.png`

| Field | Value |
|---|---|
| Source | *The Battle for Wesnoth*, `data/core/images/portraits/humans/royal-guard.webp` |
| Original URL | <https://github.com/wesnoth/wesnoth/blob/master/data/core/images/portraits/humans/royal-guard.webp> |
| Author / project | Battle for Wesnoth contributors; loyalist portrait direction: **Emilien Rotival (LordBob)** |
| Licence | **CC BY-SA 4.0** (dual-licensed GPL v2+; used here under CC BY-SA 4.0) |
| Licence URL | <https://creativecommons.org/licenses/by-sa/4.0/> |
| Original size | 400 × 400, RGBA |
| Delivered | 512 × 512 PNG, bust crop, transparent background |

Attribution line:

> Royal Guard portrait from **The Battle for Wesnoth** by Battle for Wesnoth
> contributors (loyalist portraits directed by Emilien “LordBob” Rotival),
> licensed under **CC BY-SA 4.0**. Cropped and resized.

### 2.5 CC BY-SA obligations for the three Wesnoth tokens

- Keep the attribution lines above in the game's credits / about screen.
- If you modify and distribute the token files, release the modified token files
  under CC BY-SA 4.0 (or a compatible licence).
- The source project is dual-licensed GPL v2+ / CC BY-SA 4.0. This collection
  uses the CC BY-SA 4.0 option. The GPL option was not used.
- The three token files are separate art assets. Bundling them with the game does
  not relicense the game code, but the token files themselves remain CC BY-SA.

If the project needs a stricter “no share-alike” policy, replace these three
tokens with CC0/CC BY alternatives. The only clean CC0 substitute found in this
pass was the SummerEngine dwarf; the Wesnoth portraits were chosen because they
are painted, consistent and readable at 64 px.

---

## 3. Shop goods — Colorless Lab

### 3.1 Pack

| Field | Value |
|---|---|
| Pack | *Fantasy RPG Item Icons — 400 icons* |
| Version | 1.0 (`ColorlessLab_FantasyRPG_ItemIcons400_v1.0.zip`) |
| Author / publisher | Colorless Lab |
| Site | <https://colorlesslab.com/> |
| itch.io | <https://colorlesslab.itch.io/> |
| Licence | Colorless Lab — Free Asset License, v1.0 (2026-10-26) |
| Local archive | `C:\Users\1\Downloads\ColorlessLab_FantasyRPG_ItemIcons400_v1.0.zip` |
| Local extracted pack | `C:\Users\1\AppData\Local\Temp\opencode\colorlesslab\256px\` |
| Local licence text | `C:\Users\1\AppData\Local\Temp\opencode\colorlesslab\LICENSE_EN_v1.0.txt` |

The eight shop PNGs were **copied from the local pack**; no new Colorless Lab
files were downloaded. The archive is not part of the repository.

### 3.2 Selected files

| Proposed id | Delivered file | Source PNG | Match |
|---|---|---|---|
| `rations` | `shop/rations.png` | `C13_13_dried_meat.png` | thematic: dried meat is a standard ration |
| `waterskin` | `shop/waterskin.png` | `C20_10_waterskin.png` | exact |
| `lantern` | `shop/lantern.png` | `C20_02_lantern.png` | exact |
| `oil-flask` | `shop/oil-flask.png` | `C14_13_wine_bottle.png` | fallback: corked bottle, no separate lamp-oil icon |
| `bedroll` | `shop/bedroll.png` | `C20_08_bedroll.png` | exact |
| `tinderbox` | `shop/tinderbox.png` | `C19_12_small_box.png` | fallback: small chest, no tinderbox icon |
| `potion-of-healing-greater` | `shop/potion-of-healing-greater.png` | `C11_03_large_healing_potion.png` | exact |
| `scroll-of-identify` | `shop/scroll-of-identify.png` | `C12_07_identify_scroll.png` | exact |

All eight are **256 × 256 PNG, RGBA, transparent corners**. They are deliberately
not renamed to the existing six shop ids; the ids above are suggestions for the
Phase 7 catalogue.

### 3.3 Licence summary

Allowed:

- commercial and non-commercial use in games, apps, videos, streams, tabletop
  sessions, printed matter, websites and promo;
- editing, cropping, recolouring, resizing and compositing;
- selling/distributing a **finished product** that includes the assets;
- use in paid client work;
- no attribution required (optional credit: “Assets: Colorless Lab”).

Not allowed:

- redistributing, reselling or sharing the asset files themselves, as-is or
  edited, including as an asset pack, template, free/stock asset;
- distributing material whose main purpose is to let others extract the assets;
- claiming exclusive rights or registering the assets as trademarks;
- illegal use or infringement of others' rights.

Full text: `LICENSE_EN_v1.0.txt` in the extracted pack. The project already
summarises the same licence in `docs/asset-sources.md`.

---

## 4. Verification log

Checked on 2026-11-21:

- Map files: JPEG, 1920 × 1080, no embedded text/EXIF/XMP, no visible grid
  (70 px grid removed before downscaling), no miniatures or labels.
- Tokens: PNG, 512 × 512. Elf/rogue/boss are RGBA with transparent corners;
  the dwarf is RGB (square portrait with dark background). No text or watermark.
- Shop: PNG, 256 × 256, RGBA, alpha = 0 in all four corners.
- Rejected sources:
  - 2-Minute Tabletop — CC BY-NC 4.0, non-commercial.
  - Map Doctor / Karasu Workshops / most itch battle-map packs — personal-use
    only or unclear commercial terms.
  - Dyson Logos — only the maps listed on the “Commercial Maps” page are
    commercial; most blog maps are non-commercial. Not used here.
  - Gozzys generators — CC BY 4.0 and gridless, but the exported maps carry a
    baked-in “Map #… By www.gozzys.com — CC BY 4.0” text; not used because the
    brief asks for no text.
  - Corax Digital Art — commercial use allowed, but the elf pack alone is a
    166 MB ZIP of 300 images (the dwarf/human packs are similarly large); not
    downloaded under the “no giant packs” rule.
  - Pinterest, WallpaperAccess, official D&D/Wizards art, random reposts — not
    used.

No Pinterest, WallpaperAccess, official D&D art or licence-unclear source was
used for the delivered files.

---

## 5. Exact credit block (copy into the game)

```text
Battle maps: “Ambush on the Forest Road” and “The Weary Traveller” by
TerrainTale, CC BY 4.0. Grids removed, images cropped and resized.
https://terraintale.com/

Character portraits:
- Elf: Battle for Wesnoth contributors (elvish portraits directed by
  Kathrin “Kitty” Polikeit), CC BY-SA 4.0. Cropped and resized.
- Human thief: Nicholas Kerpan (Thrawn), The Battle for Wesnoth,
  CC BY-SA 4.0. Cropped and resized.
- Royal Guard: Battle for Wesnoth contributors (loyalist portraits directed
  by Emilien “LordBob” Rotival), CC BY-SA 4.0. Cropped and resized.
- Dwarf cleric: “Dwarf Cleric Female” by Jake Fade / SummerEngine, CC0 1.0.
  Cropped, brightened and resized.

Shop icons: Colorless Lab, Fantasy RPG Item Icons 400, Colorless Lab Free
Asset License v1.0. Selected icons used in a finished product; the raw pack is
not redistributed.
```

---

---

# Strict extension — maps2 and races

This section **supersedes** the previous “Extension — maps2 and race tokens”
section. It records the strict replacement requested after review: exact scenes,
no CC BY-SA, no cross-race fallbacks, class-neutral race portraits.

Scope: **10 maps** in `maps2/` and **8 race tokens** in `races/`. The previously
delivered approximate maps and all CC BY-SA / fallback tokens are removed from
the active folders. Rejected files are kept under `races/_rejected/` with
`REJECTED.md` so the reason is auditable.

Quick summary:

| Group | Files | Source | Licence |
|---|---|---|---|
| 4 maps | `maps2/dungeon-*`, `ruins-*`, `swamp-*`, `forest-camp-*` | TerrainTale | CC BY 4.0 |
| 1 map | `maps2/cave-cavern-battlemap.jpg` | Ferrin / OpenGameArt | CC0 1.0 |
| 1 map | `maps2/temple-sanctum.jpg` | bellow / OpenGameArt | CC BY 4.0 |
| 4 maps | `maps2/tavern-yard-*`, `castle-hall-*`, `mountain-pass-*`, `boss-chamber-*` | Dyson Logos | free commercial licence (not CC) |
| 7 tokens | `races/dwarf-a/b`, `elf-a/b`, `human-a/b`, `gnome-a` | Ravenmore | CC BY 3.0 |
| 1 token | `races/dragonborn-a` | hcjrArt / OpenGameArt | CC BY 4.0 |

No active file in `maps2/` or `races/` is CC BY-SA.

---

## 6. Maps2 — exact-scene replacement

### 6.1 Active maps

| File | Target scene | Source | Size | Licence |
|---|---|---|---|---|
| `dungeon-hollowdeep-cells.jpg` | dungeon | TerrainTale — Hollowdeep Cells | 2312 × 1978 | CC BY 4.0 |
| `ruins-crypt-pale-knight.jpg` | ruins | TerrainTale — Crypt of the Pale Knight | 2560 × 2337 | CC BY 4.0 |
| `swamp-witchs-bog.jpg` | swamp | TerrainTale — The Witch of Blackfen | 2560 × 2327 | CC BY 4.0 |
| `forest-camp-bandit-camp.jpg` | forest camp | TerrainTale — Wolf’s Tooth Bandit Camp | 2560 × 2545 | CC BY 4.0 |
| `cave-cavern-battlemap.jpg` | cave | Ferrin — Cavern Battlemap | 1920 × 1920 | CC0 1.0 |
| `temple-sanctum.jpg` | temple | bellow — Temple | 1920 × 3028 | CC BY 4.0 |
| `tavern-yard-four-javelins.jpg` | tavern yard | Dyson Logos — Four Javelins Coaching Inn, ground level | 2010 × 1120 | Dyson commercial |
| `castle-hall-windsong.jpg` | castle hall | Dyson Logos — Windsong Hall | 2041 × 2560 | Dyson commercial |
| `mountain-pass-the-cut.jpg` | mountain pass | Dyson Logos — The Cut, Ground Level | 1920 × 1080 | Dyson commercial |
| `boss-chamber-valgrenas-vault.jpg` | boss chamber | Dyson Logos — Valgrena’s Vault, central chamber | 2560 × 1969 | Dyson commercial |

Removed approximations:

- `cave-smugglers-cove.jpg` — beach/sea cave, not a cave system.
- `temple-ashgrave-cemetery.jpg` — cemetery/ritual site, not a temple.
- `tavern-yard-millbrook-market.jpg` — market yard, not a tavern yard.
- `castle-hall-castle-gate.jpg` — gatehouse/bailey, not a hall.
- `mountain-pass-frostfall-hamlet.jpg` — snowbound hamlet, not a pass.
- `boss-chamber-drowned-tower.jpg` — exterior island tower, not a chamber.

### 6.2 TerrainTale — CC BY 4.0

Four maps remain from TerrainTale: dungeon, ruins, swamp, forest camp. Terms are
the same as §1.2–§1.4. Attribution:

> Dungeon, ruins, swamp and forest-camp maps by **TerrainTale**, licensed under
> **CC BY 4.0**. Grids removed, images cropped and resized.
> <https://terraintale.com/>

The full third-party CC BY 4.0 model credit list is in §1.4.

### 6.3 OpenGameArt — cave and temple

| File | Asset | Author | Source | Licence |
|---|---|---|---|---|
| `cave-cavern-battlemap.jpg` | Cavern Battlemap | **Ferrin** | <https://opengameart.org/content/cavern-battlemap> | **CC0 1.0** |
| `temple-sanctum.jpg` | Temple | **bellow** | <https://opengameart.org/content/temple-0> | **CC BY 4.0** |

Changes: the cavern’s 50 px grid was removed and its outer border cropped; the
temple’s black export border was cropped and the image resized to 1920 px wide.
No text or watermark was present.

Attribution for the temple (CC BY 4.0 requires it):

> Temple map by **bellow**, licensed under **CC BY 4.0**.
> <https://opengameart.org/content/temple-0>. Cropped and resized.

The cavern is CC0; credit is a courtesy.

### 6.4 Dyson Logos — four exact-scene maps, commercial licence

| File | Dyson map | Source post |
|---|---|---|
| `tavern-yard-four-javelins.jpg` | Four Javelins Coaching Inn, ground level | <https://dysonlogos.blog/2017/08/28/release-the-kraken-on-the-four-javelins-coaching-inn/> |
| `castle-hall-windsong.jpg` | Windsong Hall | <https://dysonlogos.blog/2023/07/14/windsong-hall/> |
| `mountain-pass-the-cut.jpg` | The Cut — Ground Level | <https://dysonlogos.blog/2026/05/12/the-cut-ground-level/> |
| `boss-chamber-valgrenas-vault.jpg` | Valgrena’s Vault, central chamber | <https://dysonlogos.blog/2026/01/09/valgrenas-vault/> |

Licence: **Dyson Logos free commercial licence** (royalty-free, attribution
required). This is a custom commercial licence, **not CC BY / CC0**. Terms:
<https://dysonlogos.blog/about/copyright/>.

Attribution:

> Maps by **Dyson Logos**, used under his free commercial licence.
> <https://dysonlogos.blog/>. Cropped, resized, promotional/patron text removed.

Changes: the no-grid versions were used where available; the Four Javelins
ground-level plan was cropped to the stable + inn courtyard; the Windsong and
Valgrena promotional banners were cropped away; The Cut was cropped to the
central walled pass and resized to 1920 × 1080. The licence explicitly allows
removing the Patreon / dysonlogos.com notations.

Style note: these four are **B&W line art**, not painted/realistic. They were
chosen because they are exact scene types with a clean commercial licence; the
colour alternatives found were either CC BY-SA, non-commercial, or a different
scene.

### 6.5 Exactness notes

- **Cave** — a natural cavern with a lake and river; exact cave.
- **Temple** — a temple interior with pews, altar and red carpet; exact temple.
- **Tavern yard** — a coaching inn’s enclosed courtyard, stable and outbuildings;
  exact tavern yard (not a generic market).
- **Castle hall** — Windsong Hall is a fortified hall / antechamber complex, not a
  throne room. If a literal throne room is required, it remains a gap; candidates
  are Dyson’s other hall maps and “Castle Gate at Dusk” (TerrainTale, exterior
  castle, not a hall).
- **Mountain pass** — The Cut is a walled cut/gorge through rock; exact pass.
- **Boss chamber** — Valgrena’s Vault central cross-shaped chamber; exact boss
  chamber.

### 6.6 Remaining map gaps / candidates

- Literal **castle throne room** — no free exact map found. Candidates:
  Dyson Logos “The Halls of Lost Heroes” / “Brethen’s Hall” (commercial, B&W),
  or a commissioned/purchased painted throne room.
- A colour painted alternative for the B&W Dyson maps — no CC0/CC BY/commercial
  exact scene found in this pass. Do not substitute the removed approximations.

---

## 7. Race tokens — strict 8 of 18

### 7.1 Active tokens

All active tokens are **head-only, class-neutral**, 512 × 512 PNG with the same
gold-ring token treatment. No weapons, armour, holy symbols, spellbooks or class
props.

| Race | Files | Source | Licence |
|---|---|---|---|
| Dwarf | `dwarf-a.png`, `dwarf-b.png` | Ravenmore `dwarf_m`, `dwarf_f` | CC BY 3.0 |
| Elf | `elf-a.png`, `elf-b.png` | Ravenmore `elf_m`, `elf_f` | CC BY 3.0 |
| Human | `human-a.png`, `human-b.png` | Ravenmore `human_m`, `human_f` | CC BY 3.0 |
| Gnome | `gnome-a.png` | Ravenmore `gnome_m` | CC BY 3.0 |
| Dragonborn | `dragonborn-a.png` | hcjrArt — “Dragon like character design”, head crop | CC BY 4.0 |
| Half-elf | — | — | — |
| Half-orc | — | — | — |
| Tiefling | — | — | — |
| Halfling | — | — | — |

**Strict coverage: 8 / 18 tokens; 5 races have at least one variant; 4 races are
missing entirely.** No cross-race fallback is used.

### 7.2 Ravenmore — CC BY 3.0

| Field | Value |
|---|---|
| Pack | *Fantasy Portrait Pack* by Ravenmore |
| Source | <https://opengameart.org/content/fantasy-portrait-pack-by-ravenmore> |
| Author | **Ravenmore** |
| Licence | **CC BY 3.0** — <https://creativecommons.org/licenses/by/3.0/> |
| Used files | `dwarf_m`, `dwarf_f`, `elf_m`, `elf_f`, `human_m`, `human_f`, `gnome_m` |
| Changes | head crops, 512 px token ring; no repaint |

Attribution:

> Fantasy Portrait Pack by **Ravenmore**, licensed under **CC BY 3.0**.
> <https://opengameart.org/content/fantasy-portrait-pack-by-ravenmore>.
> Cropped and composed into tokens.

The pack has only one gnome (male); no gnome female was available. No other race
was substituted for it.

### 7.3 hcjrArt — dragonborn head, CC BY 4.0

| Field | Value |
|---|---|
| Asset | “Dragon like character design” |
| Author | **hcjrArt** |
| Source | <https://opengameart.org/content/dragon-like-character-design> |
| Licence | **CC BY 4.0** — <https://creativecommons.org/licenses/by/4.0/> |
| Used file | head crop only, grey background removed, 512 px token |
| Changes | cropped to the head/horns; background keyed out; resized |

Attribution:

> “Dragon like character design” by **hcjrArt**, licensed under **CC BY 4.0**.
> <https://opengameart.org/content/dragon-like-character-design>. Head cropped,
> background removed and resized.

This is one dragonborn variant; no second dedicated dragonborn portrait with a
strict licence was found.

### 7.4 Rejected files — `races/_rejected/`

| File | Reason |
|---|---|
| `dwarf-b-wesnoth-cc-by-sa.png` | CC BY-SA 4.0 (not allowed) + armour/hammer |
| `half-orc-a/b-wesnoth-cc-by-sa.png` | CC BY-SA 4.0 (not allowed) |
| `dragonborn-a/b-wesnoth-drake-cc-by-sa.png` | CC BY-SA 4.0 (not allowed) + drakes, not dragonborn |
| `gnome-b-dwarf-fallback.png` | cross-race fallback (dwarf used as gnome) |
| `half-elf-a/b-elf-fallback.png` | cross-race fallback (elf used as half-elf) |
| `tiefling-a/b-demon-fallback.png` | cross-race fallback (demon used as tiefling) |
| `halfling-a-lineart-class-cue.png` | line art + sword; not class-neutral |

The active `races/` folder contains only the 8 strict files above. See
`races/_rejected/REJECTED.md`.

### 7.5 Gaps and candidates

| Missing | Current state | Candidate |
|---|---|---|
| Gnome B | none | Ravenmore has only one gnome; dedicated gnome female needed |
| Half-elf A/B | none | dedicated half-elf portraits with CC0/CC BY/commercial |
| Half-orc A/B | none | dedicated half-orc portraits; OGA “HalfOrc Character illustration” is CC BY-SA 4.0, so excluded |
| Tiefling A/B | none | dedicated tiefling portraits; OGA “Demon Portrait” is a demon, not a tiefling, so excluded |
| Halfling A/B | none | dedicated painted halfling; OGA “4 characters” halfling is line art with a sword |

Candidate sources, not downloaded:

- **WarheadDnC — 385 Free Fantasy Portraits** — free personal & commercial,
  358 portraits, 512×768, includes humans/elves/dwarves/orcs/tieflings “and
  more”: <https://warheaddnc.itch.io/385-fantasy-portraits>. The download is a
  187 MB RAR; not downloaded under the “no giant packs” rule. Individual preview
  images may be usable if the page’s licence is confirmed per image.
- **SummerEngine race portrait sheets** — strong painted, class-neutral heads,
  but the asset metadata exposes `licenseType: "free"`, not an explicit
  CC0/CC BY/commercial grant; **not used** under the strict rule. Example:
  <https://www.summerengine.com/asset-store/high-elf-portraits-218605fc>.
- **Corax Digital Art** — 300 elf / 300 dwarf / 500 human / 200 orc portraits,
  explicit commercial use with credit, but large ZIPs and no
  halfling/gnome/dragonborn/tiefling/half-elf sets:
  <https://coraxdigitalart.itch.io/>.
- **DriveThruRPG / ArtStation stock art** — paid or PWYW commercial licences for
  the missing races; requires an account/purchase, so not downloaded.

### 7.6 Strict credit block

```text
Maps2:
- Dungeon, ruins, swamp and forest-camp maps by TerrainTale, CC BY 4.0.
  Grids removed, cropped and resized. https://terraintale.com/
- “Cavern Battlemap” by Ferrin, CC0 1.0.
  https://opengameart.org/content/cavern-battlemap
- “Temple” by bellow, CC BY 4.0. Cropped and resized.
  https://opengameart.org/content/temple-0
- Four Javelins Coaching Inn, Windsong Hall, The Cut and Valgrena’s Vault by
  Dyson Logos, used under his free commercial licence. Cropped, resized,
  promotional/patron text removed. https://dysonlogos.blog/

Race tokens:
- Dwarf A/B, elf A/B, human A/B and gnome A: Fantasy Portrait Pack by
  Ravenmore, CC BY 3.0. Cropped and composed into tokens.
- Dragonborn A: “Dragon like character design” by hcjrArt, CC BY 4.0.
  Head cropped, background removed, resized.
```

---

## 8. Verification log — strict pass

- Active `maps2/`: 10 JPG, 1920 × 1080 minimum; no grid/text/watermark. Cave
  grid removed; Dyson promo banners cropped. Dyson maps are B&W line art.
- Active `races/` (strict pass): 8 PNG, 512 × 512, head-only/class-neutral, no
  CC BY-SA. Superseded by section 9 — those files now live in `races/_old-ccby/`.
- `races/_rejected/`: 12 files retained with reasons; not part of the active set.
- No Pinterest, WallpaperAccess, official D&D art or licence-unclear source used.
- SummerEngine “free” assets and CC BY-SA Wesnoth tokens were excluded by the
  strict licence rule.

---

## 9. Generated asset set — active (2026-11-21)

Decision: the demo uses a fully generated painted set so every race token shares
one style and the project carries no share-alike obligations.

- **Race tokens:** 18 PNG, 512 × 512, active `races/` — two variants for each SRD
  race: dwarf, elf, halfling, human, dragonborn, gnome, half-elf, half-orc,
  tiefling.
- **Hero tokens:** 3 PNG, 512 × 512, active `tokens/` — `elf-bard`,
  `human-rogue`, `boss-crown-guard`. `tokens/dwarf-cleric.png` is unchanged
  (CC0 1.0).
- **Source:** Sana via the Pollinations classic free image API
  (<https://image.pollinations.ai>, terms: <https://pollinations.ai/terms>).
  Generated 2026-11-21.
- **Licence:** project-generated assets; no third-party attribution is required
  by the service. The free tier adds a small **pollinations.ai** logo in the
  corner; it is retained (not cropped) as the free-tier condition. It sits
  outside the gold ring and is unreadable at 64 px.
- **Processing:** centre crop, resize to 512 × 512, vignette, 4 px gold ring,
  PNG. Raw 512 × 512 JPEG sources: `races2/`, `tokens2/`. Finished files:
  `races-generated/`, `tokens-generated/`.
- **Superseded third-party sets** (kept for provenance, no longer active):
  `races/_old-ccby/` — Ravenmore CC BY 3.0 (7 files) and hcjrArt CC BY 4.0
  (1 file); `tokens/_old-ccbysa/` — Wesnoth CC BY-SA 4.0 (3 files).
- **Known quality limits:** `gnome-b` and `dwarf-b` read close to elf/human;
  several busts keep armour despite the prompt; `half-orc-a` reads as a full
  orc. Acceptable for the demo, candidates for a paid regenerated pass later.
- **Not used:** WarheadDnC 385 (downloaded and inspected: dark demons/drow/orcs,
  sexualised female art, no gnome/halfling/dragonborn variants — discarded),
  WarheadDnC 700, SummerEngine, Pinterest, official D&D art.
