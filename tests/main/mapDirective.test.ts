import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { WorldConfigDraftSchema } from '../../src/shared/world'
import { createCampaignService } from '../../src/main/services/campaignService'
import { createMapBootstrapService } from '../../src/main/services/mapBootstrapService'
import {
  createMapDirectiveService,
  MapDirectiveError,
  type MapDirectiveService
} from '../../src/main/services/mapDirectiveService'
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

function expectCode(fn: () => unknown, code: MapDirectiveError['code']): void {
  try {
    fn()
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(MapDirectiveError)
    expect((error as MapDirectiveError).code).toBe(code)
    return
  }
  throw new Error(`Expected MapDirectiveError(${code}).`)
}

describe('map directive service', () => {
  let storage: Storage
  let maps: MapService
  let directives: MapDirectiveService
  let worldId: string
  let regionId: string
  let foreignRegionId: string

  beforeEach(async () => {
    storage = createStorage(':memory:')
    const campaigns = createCampaignService({
      storage,
      mapBootstrap: createMapBootstrapService({ maps: storage.maps })
    })
    const world = await campaigns.createWorld(draft('Directive World'))
    worldId = world.world.id
    const worldMaps = storage.maps.listWorldMaps(worldId)
    regionId = worldMaps.find((map) => map.level === 'region')!.id

    const foreign = await campaigns.createWorld(draft('Other Directive World'))
    foreignRegionId = storage.maps
      .listWorldMaps(foreign.world.id)
      .find((map) => map.level === 'region')!.id

    maps = createMapService({ maps: storage.maps, now: () => new Date(NOW) })
    directives = createMapDirectiveService({
      maps,
      mapRepo: storage.maps,
      now: () => new Date(NOW)
    })
  })

  afterEach(() => {
    storage.close()
  })

  function nodeId(templateNodeId: string, mapId = regionId): string {
    const node = storage.maps
      .listNodes(worldId, mapId, { includeHidden: true })
      .find((entry) => entry.templateNodeId === templateNodeId)
    if (node === undefined) throw new Error(`Missing node ${templateNodeId}`)
    return node.id
  }

  it('reveals a hidden point near the party idempotently', () => {
    const hidden = nodeId('poi-sariz-port')
    const receipt = directives.apply(worldId, {
      type: 'map.point.reveal',
      mapId: regionId,
      nodeId: hidden,
      reason: 'The party walks past the harbour office.'
    })

    expect(receipt.type).toBe('map.point.reveal')
    if (receipt.type !== 'map.point.reveal') return
    expect(receipt.alreadyDiscovered).toBe(false)
    expect(receipt.node.visibility).toBe('discovered')
    expect(receipt.node.source).toBe('ai')
    expect(receipt.node.discoveredAt).toBe(NOW)
    expect(maps.playerView(worldId, regionId).nodes).toHaveLength(11)

    const repeat = directives.apply(worldId, {
      type: 'map.point.reveal',
      mapId: regionId,
      nodeId: hidden
    })
    expect(repeat.type).toBe('map.point.reveal')
    if (repeat.type !== 'map.point.reveal') return
    expect(repeat.alreadyDiscovered).toBe(true)
    expect(repeat.node.source).toBe('ai')
    expect(repeat.node.discoveredAt).toBe(NOW)
  })

  it('creates a point next to its parent with host-owned coordinates', () => {
    const parent = maps.getNode(worldId, regionId, nodeId('n-burg-1'))
    const template = maps.getTemplateForMap(worldId, regionId)!

    const receipt = directives.apply(worldId, {
      type: 'map.point.create',
      mapId: regionId,
      parentNodeId: parent.id,
      kind: 'poi',
      nameRu: 'Старый причал',
      nameEn: 'Old pier',
      description: 'Half-rotten boards and a locked shed.',
      rarity: 'rare'
    })

    expect(receipt.type).toBe('map.point.create')
    if (receipt.type !== 'map.point.create') return
    const node = receipt.node
    expect(node.mapId).toBe(regionId)
    expect(node.kind).toBe('poi')
    expect(node.nameRu).toBe('Старый причал')
    expect(node.description).toBe('Half-rotten boards and a locked shed.')
    expect(node.rarity).toBe('rare')
    expect(node.templateNodeId).toBeNull()
    expect(node.visibility).toBe('discovered')
    expect(node.source).toBe('ai')
    expect(node.discoveredAt).toBe(NOW)
    expect(node.x).toBeGreaterThanOrEqual(0)
    expect(node.y).toBeGreaterThanOrEqual(0)
    expect(node.x).toBeLessThanOrEqual(template.width)
    expect(node.y).toBeLessThanOrEqual(template.height)
    expect(Math.hypot(node.x - parent.x, node.y - parent.y)).toBeGreaterThan(0)
    expect(maps.getNode(worldId, regionId, node.id).nameEn).toBe('Old pier')
  })

  it('upserts a merchant by slot without duplicating it', () => {
    const node = nodeId('n-burg-1')
    const first = directives.apply(worldId, {
      type: 'map.merchant.upsert',
      mapId: regionId,
      nodeId: node,
      slotId: 'slot-ai-trader',
      nameRu: 'Странствующий торговец',
      nameEn: 'Travelling trader',
      tier: 'uncommon',
      rarity: 'rare'
    })

    expect(first.type).toBe('map.merchant.upsert')
    if (first.type !== 'map.merchant.upsert') return
    expect(first.merchant.templateSlotId).toBe('slot-ai-trader')
    expect(first.merchant.nodeId).toBe(node)
    expect(first.merchant.npcId).toBeNull()

    const second = directives.apply(worldId, {
      type: 'map.merchant.upsert',
      mapId: regionId,
      nodeId: node,
      slotId: 'slot-ai-trader',
      nameRu: 'Странствующий торговец',
      nameEn: 'Travelling trader',
      tier: 'common',
      rarity: 'common'
    })

    expect(second.type).toBe('map.merchant.upsert')
    if (second.type !== 'map.merchant.upsert') return
    expect(second.merchant.id).toBe(first.merchant.id)
    expect(second.merchant.tier).toBe('common')
    expect(second.merchant.rarity).toBe('common')
    expect(
      storage.maps
        .listMerchants(worldId, regionId)
        .filter((merchant) => merchant.templateSlotId === 'slot-ai-trader')
    ).toHaveLength(1)
    expect(
      maps
        .playerView(worldId, regionId)
        .merchants.some((merchant) => merchant.templateSlotId === 'slot-ai-trader')
    ).toBe(true)
  })

  it('updates only the node description', () => {
    const target = nodeId('n-burg-1')
    const before = maps.getNode(worldId, regionId, target)

    const receipt = directives.apply(worldId, {
      type: 'map.node.update',
      mapId: regionId,
      nodeId: target,
      description: 'Дым над крышами и закрытый порт.'
    })

    expect(receipt.type).toBe('map.node.update')
    if (receipt.type !== 'map.node.update') return
    expect(receipt.node.description).toBe('Дым над крышами и закрытый порт.')
    expect(receipt.node.nameRu).toBe(before.nameRu)
    expect(receipt.node.nameEn).toBe(before.nameEn)
    expect(receipt.node.x).toBe(before.x)
    expect(receipt.node.y).toBe(before.y)
  })

  it('rejects foreign maps, unknown nodes and unknown parents', () => {
    const hidden = nodeId('poi-sariz-port')

    expectCode(
      () =>
        directives.apply(worldId, {
          type: 'map.point.reveal',
          mapId: foreignRegionId,
          nodeId: hidden
        }),
      'map-not-found'
    )
    expectCode(
      () =>
        directives.apply(worldId, {
          type: 'map.node.update',
          mapId: regionId,
          nodeId: 'missing-node',
          description: 'x'
        }),
      'node-not-found'
    )
    expectCode(
      () =>
        directives.apply(worldId, {
          type: 'map.point.create',
          mapId: regionId,
          parentNodeId: 'missing-parent',
          kind: 'poi',
          nameRu: 'Точка',
          nameEn: 'Point'
        }),
      'parent-not-found'
    )
    expectCode(
      () =>
        directives.apply(worldId, {
          type: 'map.merchant.upsert',
          mapId: regionId,
          nodeId: 'missing-node',
          slotId: 'slot-missing',
          nameRu: 'Торговец',
          nameEn: 'Trader',
          tier: 'common',
          rarity: 'common'
        }),
      'node-not-found'
    )
  })

  it('rejects an unauthorized reveal and malformed directives', () => {
    expectCode(
      () =>
        directives.apply(worldId, {
          type: 'map.point.reveal',
          mapId: regionId,
          nodeId: nodeId('poi-kir-tower')
        }),
      'reveal-rejected'
    )
    expectCode(
      () =>
        directives.apply(worldId, {
          type: 'map.node.update',
          mapId: regionId,
          nodeId: nodeId('n-burg-1'),
          description: 'x'.repeat(4_001)
        }),
      'invalid-directive'
    )
  })
})
