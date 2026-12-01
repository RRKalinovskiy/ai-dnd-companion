import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { WorldConfigDraftSchema } from '../../src/shared/world'
import { createCampaignService } from '../../src/main/services/campaignService'
import { createMapBootstrapService } from '../../src/main/services/mapBootstrapService'
import {
  createMapMerchantService,
  MapMerchantError,
  type MapMerchantService
} from '../../src/main/services/mapMerchantService'
import { createMapService, type MapService } from '../../src/main/services/mapService'
import { createStorage, type Storage } from '../../src/storage'

const NOW = '2026-11-30T12:00:00.000Z'

function draft(name: string) {
  return WorldConfigDraftSchema.parse({
    name,
    genreId: 'dark-fantasy',
    toneId: 'grim',
    setting: { region: 'Valcaia', description: 'Eastern coast' },
    sessionLength: 'campaign',
    goal: { kind: 'preset', presetId: 'return-the-sun-disc' },
    difficulty: 'balanced',
    hardcore: false,
    contentBoundaries: { lines: [], veils: [] }
  })
}

describe('map merchant service', () => {
  let storage: Storage
  let maps: MapService
  let merchants: MapMerchantService
  let worldId: string
  let regionId: string

  beforeEach(async () => {
    storage = createStorage(':memory:')
    const campaigns = createCampaignService({
      storage,
      mapBootstrap: createMapBootstrapService({ maps: storage.maps })
    })
    const world = await campaigns.createWorld(draft('Merchant World'))
    worldId = world.world.id
    regionId = storage.maps
      .listWorldMaps(worldId)
      .find((map) => map.level === 'region')!.id

    maps = createMapService({ maps: storage.maps, now: () => new Date(NOW) })
    merchants = createMapMerchantService({
      maps,
      mapRepo: storage.maps,
      npcs: storage.npcs,
      now: () => new Date(NOW)
    })
  })

  afterEach(() => {
    storage.close()
  })

  function merchantBySlot(slotId: string) {
    const merchant = storage.maps
      .listMerchants(worldId, regionId)
      .find((entry) => entry.templateSlotId === slotId)
    if (merchant === undefined) throw new Error(`Missing merchant ${slotId}`)
    return merchant
  }

  it('lists only merchants on discovered map nodes', () => {
    const visible = merchants.list(worldId, regionId)
    expect(visible).toHaveLength(5)
    expect(visible.some((entry) => entry.templateSlotId === 'slot-mirta')).toBe(true)
    expect(visible.find((entry) => entry.templateSlotId === 'slot-mirta')?.npcId).toBeNull()
    expect(
      visible.find((entry) => entry.templateSlotId === 'slot-mirta')?.tradeMerchantId
    ).toBe('merchant-mirta')

    const all = storage.maps.listMerchants(worldId, regionId)
    expect(all).toHaveLength(5)
    expect(all.some((merchant) => merchant.templateSlotId === 'slot-guild-factor')).toBe(true)
  })

  it('creates and links an NPC for a map merchant idempotently', () => {
    const mirta = merchantBySlot('slot-mirta')
    const first = merchants.ensureNpc(worldId, regionId, mirta.id)

    expect(first.npcId).not.toBe('')
    expect(first.tradeMerchantId).toBe('merchant-mirta')
    expect(first.merchant.npcId).toBe(first.npcId)
    expect(first.merchant.tradeMerchantId).toBe('merchant-mirta')
    expect(first.merchant.lastVisitAt).toBe(NOW)

    const card = storage.npcs.list().find((npc) => npc.id === first.npcId)
    expect(card).toBeDefined()
    expect(card?.name).toBe('Мирта')
    expect(card?.role).toBe('Торговец')
    expect(card?.location).toBe('Сариз')
    expect(card?.notes).toContain('slot-mirta')

    const repeat = merchants.ensureNpc(worldId, regionId, mirta.id)
    expect(repeat.npcId).toBe(first.npcId)
    expect(repeat.tradeMerchantId).toBe('merchant-mirta')
    expect(storage.npcs.list().filter((npc) => npc.name === 'Мирта')).toHaveLength(1)
  })

  it('links a second merchant without a trade definition and does not duplicate it', () => {
    const guild = merchantBySlot('slot-guild-factor')
    const first = merchants.ensureNpc(worldId, regionId, guild.id)

    expect(first.tradeMerchantId).toBeNull()
    expect(first.merchant.npcId).toBe(first.npcId)
    expect(first.merchant.tradeMerchantId).toBeNull()

    const card = storage.npcs.list().find((npc) => npc.id === first.npcId)
    expect(card?.name).toBe('Гильдейский фактор')
    expect(card?.role).toBe('Торговец')
    expect(card?.location).toBe('Харгу')

    const repeat = merchants.ensureNpc(worldId, regionId, guild.id)
    expect(repeat.npcId).toBe(first.npcId)
    expect(storage.npcs.list().filter((npc) => npc.id === first.npcId)).toHaveLength(1)
  })

  it('rejects an unknown merchant id', () => {
    expect(() => merchants.ensureNpc(worldId, regionId, 'missing-merchant')).toThrow(
      MapMerchantError
    )
    try {
      merchants.ensureNpc(worldId, regionId, 'missing-merchant')
    } catch (error: unknown) {
      expect((error as MapMerchantError).code).toBe('merchant-not-found')
    }
  })
})
