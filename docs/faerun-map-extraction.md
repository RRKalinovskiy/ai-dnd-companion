# Faerûn 1560 map — settlement extraction

Status: done (best-effort OCR + manual review).
Date: 2026-12-01.
Map: <https://mrachnyfaerun.ru/atlas> (original 4096×3072 JPEG, ~16.3 MiB).
Dataset: `src/content/maps/faerun-1560.settlements.json`.

## Result

- **259 settlements** with map coordinates in the 4096×3072 system.
- 268 candidates survived OCR grouping; **9 were filtered out**:
  - 3 obvious regions/seas that slipped through the white-text filter;
  - 6 points whose 45 px water fraction stayed above 0.6 after snapping to
    the nearest dry pixel.
- Confidence (OCR + visual review):
  - **94** entries at ≥ 0.80 (clear label, confident name/position);
  - **155** at 0.60–0.79 (label read, minor OCR corrections or approximate
    position);
  - **10** below 0.60 (obscure proper noun, partially occluded label, or
    marker placed by hand).
- English name filled for 37 well-known places; the rest are `""`.

### Kind distribution

| kind | count |
|---|---:|
| capital | 4 |
| city | 20 |
| town | 28 |
| village | 207 |
| hamlet | 0 |

Capitals: Глубоководье (Waterdeep), Серебристая Луна (Silverymoon),
Иммилмар (Immilmar), Ордулин (Ordulin).

### Ref distribution

| ref | count |
|---|---:|
| ref-port | 37 |
| ref-town | 31 |
| ref-walled-city | 3 |
| ref-village | 188 |
| ref-hamlet | 0 |

Rule used for this pass (coordinator instruction): `capital → ref-walled-city`,
`city/town → ref-town`, `village → ref-village`, `hamlet → ref-hamlet`;
known large ports (Waterdeep, Baldur's Gate, Neverwinter, Luskan, Mintarn,
Selgaunt, Saerloon, Mulsantir, Mulmaster, Murann, Memnon, Phlan, Melvaunt,
Hillsfar, etc.) and coastal towns with a high water fraction → `ref-port`.
Waterdeep is a capital but is tagged `ref-port` because it is the iconic port.

### Regional spread

| band (y) | count |
|---|---:|
| north 0–768 | 98 |
| central 768–1536 | 89 |
| south 1536–2304 | 50 |
| far south 2304–3072 | 22 |

## How it was extracted

1. Downloaded the original JPEG to `%TEMP%\faerun\faerun-1560.jpg`
   (`C:\Users\1\AppData\Local\Temp\faerun\faerun-1560.jpg`) for OCR. A local
   copy also exists at `src/content/maps/faerun-1560.jpg` (17.1 MiB) because
   the map-pack workflow needs it at runtime; it is covered by
   `.gitignore` (line 20) and is **not tracked or committed**.
2. Built 20 review tiles (820×768 at 2×) with 100 px coordinate rulers on the
   margins. Every tile was inspected visually against the source labels.
3. Ran two local OCR engines on overlapping tiles:
   - Windows.Media.Ocr (Russian language pack) — 419 + 458 raw line boxes;
   - EasyOCR `ru+en` (CPU) — 1435 detections, grouped into 471 candidate
     text labels by position.
4. Kept only white/cream settlement labels: EasyOCR boxes were filtered by
   median saturation of bright pixels; red region names, blue sea names and
   green forest names were rejected.
5. Merged multi-line labels (`Дом` + `Камня`, `Палец` + `Слушателя`, etc.),
   corrected OCR spellings against the visual tiles, removed ruins, castles,
   towers, bridges, mines, monasteries, lairs, seas, mountains and roads.
6. Assigned a portal/gate coordinate: either the label-box centre or, for
   merged boxes, a hand-placed point near the settlement icon. Points that
   landed in water were snapped to the nearest dry pixel within 30 px.
7. Validated the JSON with Node and checked that ids are unique.

## Areas that recognised poorly

- **Northern glacier / Icewind Dale** (y < 250): large white snowfields produce
  white-pixel noise, so several labels were found only by visual review.
- **Moonsea cluster** (x ≈ 2100–2600, y ≈ 300–700): dense labels and many
  multi-line names; OCR merged neighbouring labels (`Гелиогабал` + `Конец
  троп` + `Прака` arrived as one box).
- **Shaar / desert south** (y > 1900): low-contrast labels on sand; a few
  obscure names are approximated.
- **Small islands** (Moonsea, Sea of Fallen Stars, Nelanther): labels sit
  offshore, so the marker is often on the label rather than on the icon.
- **Stylised serif proper nouns**: Windows OCR guesses dictionary words
  (`Секомбер` → `Секомбер/Эёсембра`); EasyOCR was better, but names still
  required manual correction.
- **Settlement type is heuristic.** The map has no settlement legend (the only
  legend lists dragons), so `kind` is based on known FR lore, icon appearance
  and size. Villages are probably over-represented (207); some should be
  towns/hamlets.

## Blockers / risks

- The map is an unofficial fan project; rights are not cleared. The image is
  ignored by Git and must not be published in a build without permission.
- `sourceLabel` is the raw OCR provenance string and can contain recognition
  artifacts; it is not a display name.
- 10 entries below 0.6 confidence should be checked by a human before being
  treated as canon.
- Coordinates are label/icon positions, not surveyed geography; expect
  ±10–20 px. Markers for coastal/island sites can sit on the shoreline.
- `hamlet` is unused because the map does not distinguish tiny hamlets from
  villages reliably.

## Files

- `src/content/maps/faerun-1560.settlements.json` — dataset + meta.
- `scripts/fetch-faerun-map.mjs` — local-only downloader (already present in
  the workspace; verified: downloads only when the JPEG is missing, prints the
  rights warning, does not run automatically).
- `src/content/maps/FAERUN-NOTICE.txt` — rights/attribution notice.
- `docs/faerun-map-extraction.md` — this report.
- Local source image: `%TEMP%\faerun\faerun-1560.jpg` (not in Git).
