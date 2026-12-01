import { describe, expect, it } from 'vitest'

import { mapPacks, findMapPack, DEFAULT_MAP_PACK_ID } from '../../src/content/mapPacks'

describe('bundled map packs', () => {
  it('ships five selectable packs with unique ids', () => {
    expect(mapPacks).toHaveLength(5)
    const ids = new Set(mapPacks.map((pack) => pack.id))
    expect(ids.size).toBe(5)
    expect(DEFAULT_MAP_PACK_ID).toBe('valcaia-region')
    expect(findMapPack('faerun-1560')?.nameRu).toContain('Фаэрун')
  })

  it('gives every pack a region, a start node and a fallback city', () => {
    for (const pack of mapPacks) {
      expect(pack.regionTemplateId.length).toBeGreaterThan(0)
      expect(pack.startNodeId.length).toBeGreaterThan(0)
      expect(pack.fallbackCityTemplateId.length).toBeGreaterThan(0)
      expect(pack.fallbackCityEntranceId).toBe('entrance')
    }
  })
})
