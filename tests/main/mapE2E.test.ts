import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { WorldConfigDraftSchema } from '../../src/shared/world'
import { createCampaignService } from '../../src/main/services/campaignService'
import { createMapBootstrapService } from '../../src/main/services/mapBootstrapService'
import { createMapContextService } from '../../src/main/services/mapContextService'
import { createMapDirectiveService } from '../../src/main/services/mapDirectiveService'
import { createMapMerchantService } from '../../src/main/services/mapMerchantService'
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

describe('Phase 9 map acceptance', () => {
  it('runs create -> reveal -> merchant -> AI brief -> restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'phase9-e2e-'))
    const dbPath = join(dir, 'game.db')
    let storage: Storage | null = null
    try {
      storage = createStorage(dbPath)
      const campaigns = createCampaignService({
        storage,
        mapBootstrap: createMapBootstrapService({ maps: storage.maps })
      })
      const world = await campaigns.createWorld(draft('Phase 9 E2E'))
      const worldId = world.world.id
      const maps = createMapService({ maps: storage.maps })
      const directives = createMapDirectiveService({
        maps,
        mapRepo: storage.maps
      })
      const merchants = createMapMerchantService({
        maps,
        mapRepo: storage.maps,
        npcs: storage.npcs
      })
      const context = createMapContextService({ maps })

      const region = storage.maps
        .listWorldMaps(worldId)
        .find((map) => map.level === 'region')!
      const city = storage.maps
        .listWorldMaps(worldId)
        .find((map) => map.level === 'city')!
      expect(region).toBeDefined()
      expect(city.parentMapId).toBe(region.id)

      const initial = maps.playerView(worldId, region.id)
      expect(initial.nodes).toHaveLength(10)
      expect(initial.nodes.some((node) => node.templateNodeId === 'n-burg-1')).toBe(true)

      const poi = storage.maps
        .listNodes(worldId, region.id, { includeHidden: true })
        .find((node) => node.templateNodeId === 'poi-sariz-port')!
      directives.apply(worldId, {
        type: 'map.point.reveal',
        mapId: region.id,
        nodeId: poi.id,
        reason: 'Party enters the port office.'
      })
      expect(maps.playerView(worldId, region.id).nodes).toHaveLength(11)

      const merchant = maps
        .playerView(worldId, region.id)
        .merchants.find((entry) => entry.templateSlotId === 'slot-mirta')!
      const linked = merchants.ensureNpc(worldId, region.id, merchant.id)
      expect(linked.npcId.length).toBeGreaterThan(0)
      expect(linked.tradeMerchantId).toBe('merchant-mirta')
      const again = merchants.ensureNpc(worldId, region.id, merchant.id)
      expect(again.npcId).toBe(linked.npcId)

      const brief = context.brief(worldId)
      expect(brief).not.toBeNull()
      expect(brief!.text).toContain('Портовая контора')
      expect(brief!.text).toContain('slot-mirta')
      expect(brief!.estimatedTokens).toBeLessThanOrEqual(1200)

      storage.close()
      storage = createStorage(dbPath)
      expect(storage.maps.listWorldMaps(worldId)).toHaveLength(2)
      const persisted = storage.maps
        .listMerchants(worldId, region.id)
        .find((entry) => entry.id === merchant.id)
      expect(persisted?.npcId).toBe(linked.npcId)
    } finally {
      storage?.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
