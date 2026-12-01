import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { WorldConfigDraftSchema } from '../../src/shared/world'
import { createCampaignService } from '../../src/main/services/campaignService'
import { createMapBootstrapService } from '../../src/main/services/mapBootstrapService'
import { createMapService, MapServiceError, type MapDiscoveryEvent, type MapService } from '../../src/main/services/mapService'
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

describe('map service', () => {
  let storage: Storage
  let service: MapService
  let worldId: string
  let regionId: string
  let cityId: string
  let discoveryEvents: MapDiscoveryEvent[]

  beforeEach(async () => {
    storage = createStorage(':memory:')
    const campaigns = createCampaignService({
      storage,
      mapBootstrap: createMapBootstrapService({ maps: storage.maps })
    })
    const world = await campaigns.createWorld(draft('Map Service World'))
    worldId = world.world.id
    const maps = storage.maps.listWorldMaps(worldId)
    regionId = maps.find((map) => map.level === 'region')!.id
    cityId = maps.find((map) => map.level === 'city')!.id
    service = createMapService({
      maps: storage.maps,
      now: () => new Date(NOW),
      onDiscover: (event) => discoveryEvents.push(event)
    })
    discoveryEvents = []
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

  it('separates player and GM projections', () => {
    const player = service.playerView(worldId, regionId)
    const gm = service.gmView(worldId, regionId)

    expect(player.nodes).toHaveLength(10)
    expect(player.nodes.some((node) => node.templateNodeId === 'n-burg-1')).toBe(true)
    expect(
      player.nodes.find((node) => node.templateNodeId === 'n-burg-1')?.cityMapId
    ).toBe(cityId)
    expect(
      player.nodes.find((node) => node.templateNodeId === 'n-burg-2')?.cityMapId
    ).toBeNull()
    expect(player.merchants).toHaveLength(5)
    expect(player.edges).toHaveLength(12)

    expect(gm.nodes).toHaveLength(30)
    expect(gm.merchants).toHaveLength(5)
    expect(gm.edges).toHaveLength(12)
  })

  it('computes the shortest path and travel time', () => {
    const from = nodeId('n-burg-1')
    const to = nodeId('n-burg-10')
    const path = service.shortestPath(worldId, regionId, from, to)

    expect(path.nodeIds).toEqual([from, to])
    expect(path.distanceKm).toBe(95)
    expect(path.travelHours).toBe(22)
    expect(service.travelTime(worldId, regionId, from, to)).toEqual(path)
  })

  it('moves the party and the linked city entrance together', () => {
    const sariz = nodeId('n-burg-1')
    const asaytepe = nodeId('n-burg-10')

    const outbound = service.travelTo(worldId, regionId, asaytepe)
    expect(outbound.region.map.partyNodeId).toBe(asaytepe)
    expect(outbound.path.distanceKm).toBe(95)
    expect(outbound.cityMapId).toBeNull()

    const inbound = service.travelTo(worldId, regionId, sariz)
    expect(inbound.cityMapId).toBe(cityId)
    expect(inbound.region.map.partyNodeId).toBe(sariz)
    expect(service.playerView(worldId, cityId).map.partyNodeId).toBe(
      nodeId('entrance', cityId)
    )
  })

  it('rejects travel to a hidden or non-settlement node', () => {
    const poi = nodeId('poi-sariz-port')
    expect(() => service.travelTo(worldId, regionId, poi)).toThrow(MapServiceError)
    expect(() => service.travelTo(worldId, cityId, nodeId('entrance', cityId))).toThrow(
      MapServiceError
    )
  })

  it('discovers a nearby region point and rejects a distant one', () => {
    const nearby = nodeId('poi-sariz-port')
    const distant = nodeId('poi-kir-tower')

    expect(() => service.discoverNode(worldId, regionId, distant, 'ai')).toThrow(
      MapServiceError
    )

    const first = service.discoverNode(worldId, regionId, nearby, 'ai')
    expect(first.alreadyDiscovered).toBe(false)
    expect(first.node.visibility).toBe('discovered')
    expect(first.node.source).toBe('ai')
    expect(first.node.discoveredAt).toBe(NOW)
    expect(discoveryEvents).toHaveLength(1)
    expect(discoveryEvents[0]?.source).toBe('ai')
    expect(service.playerView(worldId, regionId).nodes).toHaveLength(11)

    const second = service.discoverNode(worldId, regionId, nearby, 'player', NOW)
    expect(second.alreadyDiscovered).toBe(true)
    expect(second.node.source).toBe('ai')
    expect(second.node.discoveredAt).toBe(NOW)
  })

  it('allows any point inside the city when the party is there', () => {
    const entrance = nodeId('entrance', cityId)
    const cellar = nodeId('hidden-cellar', cityId)
    expect(entrance).toBeTruthy()

    const result = service.discoverNode(worldId, cityId, cellar, 'engine')
    expect(result.node.visibility).toBe('discovered')
    // Bootstrap exposes the seven public city locations; the cellar is the eighth.
    expect(service.playerView(worldId, cityId).nodes).toHaveLength(8)
  })

  it('rejects template as a discovery source and unknown ids', () => {
    const nearby = nodeId('poi-sariz-port')
    expect(() => service.discoverNode(worldId, regionId, nearby, 'template')).toThrow(
      MapServiceError
    )
    expect(() => service.getMap(worldId, 'missing')).toThrow(MapServiceError)
    expect(() => service.getNode(worldId, regionId, 'missing')).toThrow(MapServiceError)
  })
})
