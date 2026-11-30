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
    width: 800,
    height: 600
  },
  'valcaia-village': {
    nameRu: 'Шейл',
    nameEn: 'Shale',
    width: 800,
    height: 600
  }
} as const

export type BuiltInMapTemplateId = keyof typeof mapCatalog
