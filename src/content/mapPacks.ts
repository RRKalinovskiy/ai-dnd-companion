/**
 * Bundled world/map packs.
 *
 * A pack is one region template plus the city/village refs linked from its
 * settlements. The wizard only needs the summary; bootstrap uses the template
 * refs and the fallback start city for legacy region templates.
 */
export interface MapPackDefinition {
  readonly id: string
  readonly nameRu: string
  readonly nameEn: string
  readonly descriptionRu: string
  readonly descriptionEn: string
  readonly regionTemplateId: string
  /** Preferred starting settlement; bootstrap falls back to the first one. */
  readonly startNodeId: string
  /** Used when the region template has no `cityTemplateId` on any node. */
  readonly fallbackCityTemplateId: string
  readonly fallbackCityEntranceId: string
}

export const mapPacks: readonly MapPackDefinition[] = [
  {
    id: 'valcaia-region',
    nameRu: 'Восточное побережье',
    nameEn: 'Eastern Coast',
    descriptionRu:
      'Портовые города, речные тракты и старая столица на берегу Валкайи.',
    descriptionEn:
      'Port cities, river roads and an old capital on the Valcaian coast.',
    regionTemplateId: 'valcaia-region',
    startNodeId: 'n-burg-1',
    fallbackCityTemplateId: 'valcaia-port',
    fallbackCityEntranceId: 'entrance'
  },
  {
    id: 'valcaia-west',
    nameRu: 'Западные пределы',
    nameEn: 'Western Marches',
    descriptionRu:
      'Холодный островной край, деревни у тракта и маяки на скалах.',
    descriptionEn:
      'A cold island march of roadside villages and lighthouse cliffs.',
    regionTemplateId: 'valcaia-west',
    startNodeId: 'n-burg-59',
    fallbackCityTemplateId: 'valcaia-village',
    fallbackCityEntranceId: 'entrance'
  },
  {
    id: 'emerald-archipelago',
    nameRu: 'Изумрудный архипелаг',
    nameEn: 'Emerald Archipelago',
    descriptionRu:
      'Тёплые острова, зелёные бухты и торговые города под пальмами.',
    descriptionEn:
      'Warm islands, green bays and trading towns beneath the palms.',
    regionTemplateId: 'emerald-archipelago',
    startNodeId: 'n-burg-1',
    fallbackCityTemplateId: 'ref-port',
    fallbackCityEntranceId: 'entrance'
  },
  {
    id: 'frostfang-reach',
    nameRu: 'Морозный Предел',
    nameEn: 'Frostfang Reach',
    descriptionRu:
      'Фьорды, хвойные леса и крепости, переживающие долгую зиму.',
    descriptionEn:
      'Fjords, pine forests and keeps that endure the long winter.',
    regionTemplateId: 'frostfang-reach',
    startNodeId: 'n-burg-1',
    fallbackCityTemplateId: 'ref-village',
    fallbackCityEntranceId: 'entrance'
  },
  {
    id: 'faerun-1560',
    nameRu: 'Фаэрун, 1560 DR',
    nameEn: 'Faerûn, 1560 DR',
    descriptionRu:
      'Локализованный атлас Фаэруна с городами и посёлками; города открываются через общие ref-карты.',
    descriptionEn:
      'The localized Faerûn atlas with cities and towns linked to shared city refs.',
    regionTemplateId: 'faerun-1560',
    startNodeId: 'n-faerun-glubokovode',
    fallbackCityTemplateId: 'ref-walled-city',
    fallbackCityEntranceId: 'entrance'
  }
] as const

export const DEFAULT_MAP_PACK_ID = 'valcaia-region'

export function findMapPack(id: string): MapPackDefinition | undefined {
  return mapPacks.find((pack) => pack.id === id)
}
