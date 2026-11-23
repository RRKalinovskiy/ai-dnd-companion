# Content translation batches

Long content text is stored here, separate from curated names. Batch files are
plain `id -> text` maps: no names, no metadata, no duplicate of the source
record.

## Priority

- **SRD spell, English** — `en-spell-overrides.json` (clean C-00 text) → source.
- **SRD spell/feature, Russian** — `ru-*` table → source (English).
- **Other homebrew, English** — `en-homebrew.json` → source (Russian).
- **Other homebrew, Russian** — `ru-*` table → source (Russian).
- **Fallback** — source text, then the content id. A missing translation must
  never blank a description.

## Description files

| File | Content | Batch rule |
|---|---|---|
| `ru-spells-01.json` … `ru-spells-08.json` | 319 SRD spells | source order, 40 per batch (last 39) |
| `ru-features-01.json` … `ru-features-06.json` | 269 class/subclass features | source order, 45 per batch (last 44) |
| `ru-items.json` | item descriptions | single id map |
| `ru-npcs.json` | NPC descriptions | single id map |
| `ru-world.json` | traveler's notes | single id map |
| `en-homebrew.json` | English text for Russian-origin homebrew | single id map |
| `en-spell-overrides.json` | C-00 clean English for 233 labelled SRD spells | single id map |

The authoritative boundary list is `batches.ts`.

## Name files

Names never go into description batches. Item, NPC and world names live in
separate tables so an id has exactly one name per locale.

| File | Content |
|---|---|
| `ru-item-names.json` | 92 unique equipment/gear/trade-good ids in Russian |
| `en-item-names.json` | 6 English names for Russian-origin trade goods |
| `en-npc-names.json` | NPC/merchant English names |
| `en-world-names.json` | traveler's-note English titles |
| `proper-names.json` | brand/licensed terms that always stay Latin |

Rules:

- Keys are stable content ids; ids are never translated.
- One id has at most one entry per table.
- `contentRu.items` and `contentEn.items/npcs/world` are the runtime tables.
- `proper-names.json` is not a content table: it is the no-translate whitelist
  used by `isProperName`.

## Entry shape

```json
{
  "fireball": "Яркая полоса света…"
}
```

Empty files are valid and mean "not translated yet". `ru-*` values contain
Cyrillic, English tables contain Latin text.
