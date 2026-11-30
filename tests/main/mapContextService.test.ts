import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { WorldConfigDraftSchema } from '../../src/shared/world'
import { createCampaignService } from '../../src/main/services/campaignService'
import { createMapBootstrapService } from '../../src/main/services/mapBootstrapService'
import { createMapContextService } from '../../src/main/services/mapContextService'
import { createMapService } from '../../src/main/services/mapService'
import { createStorage, type Storage } from '../../src/storage'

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

describe('map context service', () => {
  let storage: Storage
  let worldId: string
  let regionId: string
  let maps: ReturnType<typeof createMapService>
  let context: ReturnType<typeof createMapContextService>

  beforeEach(async () => {
    storage = createStorage(':memory:')
    const campaigns = createCampaignService({
      storage,
      mapBootstrap: createMapBootstrapService({ maps: storage.maps })
    })
    const world = await campaigns.createWorld(draft('Map Context World'))
    worldId = world.world.id
    regionId = storage.maps.listWorldMaps(worldId).find((map) => map.level === 'region')!.id
    maps = createMapService({ maps: storage.maps })
    context = createMapContextService({ maps })
  })

  afterEach(() => {
    storage.close()
  })

  function nodeId(templateNodeId: string): string {
    return storage.maps
      .listNodes(worldId, regionId, { includeHidden: true })
      .find((node) => node.templateNodeId === templateNodeId)!.id
  }

  it('builds a compact brief from discovered rows only', () => {
    const brief = context.brief(worldId)
    expect(brief).not.toBeNull()
    expect(brief!.text).toContain('Валкайя')
    expect(brief!.text).toContain('Сариз')
    expect(brief!.text).toContain('slot-mirta')
    expect(brief!.text).not.toContain('Старая башня')
    expect(brief!.estimatedTokens).toBeLessThanOrEqual(1200)
  })

  it('adds a discovered POI and a computed distance', () => {
    maps.discoverNode(worldId, regionId, nodeId('poi-sariz-port'), 'player')
    storage.maps.discoverNode(worldId, regionId, nodeId('n-burg-2'), 'engine')

    const brief = context.brief(worldId)
    expect(brief!.text).toContain('Портовая контора')
    expect(brief!.text).toContain('Khargu')
    expect(brief!.text).toMatch(/42 км/)
    expect(brief!.text).toMatch(/10 ч/)
  })

  it('returns null when the world has no map', () => {
    expect(context.brief('3f2504e0-4f89-41d3-9a0c-0305e82c3399')).toBeNull()
  })
})
