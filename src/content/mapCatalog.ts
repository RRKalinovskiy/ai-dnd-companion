/**
 * Display metadata for bundled map templates.
 *
 * Names live here as a renderer/main-safe fallback while legacy worlds may
 * still have `map_templates` rows created before the name columns existed.
 * New content should also carry `nameRu`/`nameEn` in the template JSON.
 */
export const mapCatalog = {
  'valcaia-region': {
    nameRu: 'Валкайя',
    nameEn: 'Valcaia',
    width: 1000,
    height: 800
  },
  'valcaia-west': {
    nameRu: 'Западные пределы',
    nameEn: 'Western Marches',
    width: 1000,
    height: 800
  },
  'valcaia-port': {
    nameRu: 'Сариз',
    nameEn: 'Sariz',
    width: 712,
    height: 805
  },
  'valcaia-village': {
    nameRu: 'Шейл',
    nameEn: 'Shale',
    width: 692,
    height: 894
  },
  'emerald-archipelago': {
    nameRu: 'Изумрудный архипелаг',
    nameEn: 'Emerald Archipelago',
    width: 1000,
    height: 800
  },
  'frostfang-reach': {
    nameRu: 'Морозный Предел',
    nameEn: 'Frostfang Reach',
    width: 1000,
    height: 800
  },
  'faerun-1560': {
    nameRu: 'Фаэрун, 1560 DR',
    nameEn: 'Faerûn, 1560 DR',
    width: 4096,
    height: 3072
  },
  'ref-port': {
    nameRu: 'Порт',
    nameEn: 'Port',
    width: 699,
    height: 805
  },
  'ref-walled-city': {
    nameRu: 'Город',
    nameEn: 'Walled City',
    width: 707,
    height: 800
  },
  'ref-town': {
    nameRu: 'Городок',
    nameEn: 'Town',
    width: 606,
    height: 700
  },
  'ref-village': {
    nameRu: 'Деревня',
    nameEn: 'Village',
    width: 692,
    height: 894
  },
  'ref-hamlet': {
    nameRu: 'Хутор',
    nameEn: 'Hamlet',
    width: 500,
    height: 500
  }
} as const

export type BuiltInMapTemplateId = keyof typeof mapCatalog
