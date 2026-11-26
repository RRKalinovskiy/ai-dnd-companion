# Spell icons

47 painted PNG icons (128×128, RGBA) used by the combat spell bar. They are the
only files copied from the research pack; the rest of the archive stays in
`assets/incoming/` and is not shipped.

- Set: **Colorless Lab — Fantasy RPG Item Icons 400**, categories C23–C25.
- Source: <https://colorlesslab.com/> · <https://colorlesslab.itch.io/>
- Licence: Colorless Lab Free Asset License v1.0. Commercial use and editing are
  allowed; credit is optional. The PNG files themselves must not be
  redistributed as a standalone asset pack.
- Attribution shown in the product can stay: `Assets: Colorless Lab`.
- Mapping: `assets/incoming/spell-icons/spell-icon-map.json` (spell id → file,
  plus the `exact | strong | weak | gap` fit). The runtime registry is
  `src/renderer/components/spellIcons.ts`.
- `C25_09_freeze.png` is intentionally **not** copied: the 319 mapped SRD spells
  do not use it.

See `docs/asset-sources.md` and `assets/incoming/spell-icons/LICENSES.md` for
the full licence notes.
