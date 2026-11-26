# Character and item artwork

The set mixes two deliberately local sources:

- **Portraits** — hand-drawn-looking SVG in the warm parchment palette.
- **Items** — painted PNG icons from the Colorless Lab *Fantasy RPG Item Icons
  400* pack, cropped to the object on a transparent background.

Both are shown at working sizes in
[docs/icon-preview.html](../../../docs/icon-preview.html). Style rules and the QA
checklist live in [docs/icon-style-guide.md](../../../docs/icon-style-guide.md);
the source, licence and selected files are listed in
[docs/asset-sources.md](../../../docs/asset-sources.md).

## Layout

```
assets/
  portraits/          character, companion and enemy busts (128×128 SVG)
  items/              six shop goods (256×256 PNG)
  items/equipment/    armor and weapons (256×256 PNG, file name = catalog id)
  spells/             47 combat spell icons (128×128 PNG, C23–C25)
  registry.ts         id → asset map + name aliases + fallback helpers
```

## Portraits

- `128×128` SVG. Circular medallion: cream outer ring, muted background disc,
  bust clipped to the inner circle; warm ink outline `2.2–2.6`.
- Adult proportions. Keep the face inside the circle with a safe margin so the
  portrait survives cropping to a 32 px initiative token.
- File name: `<slug>.svg`, for example `liel-vetrokrylaya.svg`.
- Register under a stable content id (`pc-liyel`, `comp-dorna`, ...) in
  `characterPortraits`, and add Russian/English display-name aliases to
  `portraitAliases`.
- Missing portrait: `Portrait` renders initials on the asset accent colour, so
  adding a new companion does not require new art to ship.

## Shop goods

- Six stable ids in `itemIcons`: `potion-of-healing`, `scroll-of-protection`,
  `antitoxin`, `torch`, `hempen-rope`, `explorers-pack`.
- `256×256` PNG, RGBA, transparent background. Object centred with a small safe
  margin; readable at 32 px.
- File name follows the existing id, for example `potion-of-healing.png`. Do not
  rename these files: the shop and inventory already reference the ids.
- Aliases in `itemAliases` cover the Russian and English display names used by
  content.

## Equipment

- 18 armor entries and 37 weapon entries from
  `src/content/srd/armor.normalized.json` and `weapons.normalized.json`.
- File name is the **stable catalog id**: `breastplate.png`, `chain-mail.png`,
  `longsword.png`, `crossbow-hand.png`, and so on.
- `256×256` PNG, RGBA, transparent background. The painted source is centred by
  the pack; the UI only scales it down (64/48/32 px).
- Register in `equipmentIcons`; `getItemIcon` resolves both shop goods and
  equipment by id, English display name and Russian name.
- `fallback: true` means the pack has no one-to-one icon for that catalog item.
  The nearest thematic icon is used instead; the preview labels it. Fallbacks
  are still real assets and render through the normal `ItemIcon` path.
- Some catalog families share one source image because the pack contains a
  single icon for the family. This is intentional and documented per file in
  `docs/asset-sources.md`; do not duplicate files to create fake variants.

## Adding art

1. Pick **only the icons you need** from the source pack. Never commit the whole
   archive, preview sheets or RPG Maker iconsets.
2. Copy the 256 px PNG into `items/` (shop goods) or `items/equipment/` (a
   catalog id). Use 128 px only if 256 px is unavailable.
3. Register the file in `registry.ts`:
   - goods → `itemIcons` + `itemAliases`;
   - equipment → `equipmentIcons` (+ `equipmentAliases` if the display name
     differs from the id).
4. Set `fallback: true` and keep the original `source` file name when the match
   is approximate.
5. Update [docs/asset-sources.md](../../../docs/asset-sources.md) and
   [docs/icon-preview.html](../../../docs/icon-preview.html).
6. Check the new icon at 64/48/32 px next to the rest of the set.

## Spell icons

- Only the 47 PNGs referenced by `assets/incoming/spell-icons/spell-icon-map.json`
  are copied to `spells/`; `C25_09_freeze.png` is unused and stays out.
- `src/renderer/components/spellIcons.ts` maps the 319 SRD spell ids to those
  files and returns `null` for homebrew ids, which render a neutral rune.
- Do not add the whole Colorless Lab archive, contact sheets or preview images.

## Licensing

Colorless Lab permits commercial and non-commercial use, editing, and
distribution inside a finished product; credit is not required. The asset files
themselves may **not** be redistributed, resold or shared as an asset pack. Keep
the source archive out of the repository and publish only the selected icons as
part of the game. Full text: [docs/asset-sources.md](../../../docs/asset-sources.md).
