import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { MapTemplateSchema } from '../../src/shared/map'
import { WorldConfigDraftSchema } from '../../src/shared/world'
import { createCampaignService } from '../../src/main/services/campaignService'
import { createMapBootstrapService } from '../../src/main/services/mapBootstrapService'
import { createStorage, type Storage } from '../../src/storage'

const root = resolve(__dirname, '../..')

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

function campaignsFor(storage: Storage) {
  return createCampaignService({
    storage,
    mapBootstrap: createMapBootstrapService({ maps: storage.maps })
  })
}

function regionTemplate() {
  return MapTemplateSchema.parse(
    JSON.parse(
      readFileSync(resolve(root, 'src/content/maps/valcaia-region.template.json'), 'utf8')
    ) as unknown
  )
}

function cityTemplate(id: string) {
  return MapTemplateSchema.parse(
    JSON.parse(
      readFileSync(resolve(root, `src/content/maps/${id}.template.json`), 'utf8')
    ) as unknown
  )
}

describe('map bootstrap on world creation', () => {
  it('creates the region and starting city copies', async () => {
    const storage = createStorage(':memory:')
    try {
      const campaigns = campaignsFor(storage)
      const world = await campaigns.createWorld(draft('Map World A'))
      const maps = storage.maps.listWorldMaps(world.world.id)

      expect(maps).toHaveLength(2)
      const region = maps.find((map) => map.level === 'region')
      const city = maps.find((map) => map.level === 'city')
      expect(region).toBeDefined()
      expect(city).toBeDefined()
      if (region === undefined || city === undefined) return

      expect(city.parentMapId).toBe(region.id)
      expect(region.partyNodeId).not.toBeNull()
      expect(city.partyNodeId).not.toBeNull()

      const regionVisible = storage.maps.listNodes(world.world.id, region.id)
      expect(regionVisible).toHaveLength(10)
      expect(
        regionVisible.find((node) => node.templateNodeId === 'n-burg-1')?.visibility
      ).toBe('discovered')

      const cityVisible = storage.maps.listNodes(world.world.id, city.id)
      expect(cityVisible).toHaveLength(7)
      expect(cityVisible.some((node) => node.templateNodeId === 'entrance')).toBe(true)
      expect(cityVisible.some((node) => node.templateNodeId === 'hidden-cellar')).toBe(false)

      const cityAll = storage.maps.listNodes(world.world.id, city.id, {
        includeHidden: true
      })
      expect(cityAll.length).toBeGreaterThan(cityVisible.length)
    } finally {
      storage.close()
    }
  })

  it('keeps worlds isolated and never mutates old copies', async () => {
    const storage = createStorage(':memory:')
    try {
      const campaigns = campaignsFor(storage)
      const first = await campaigns.createWorld(draft('Map World A'))
      const second = await campaigns.createWorld(draft('Map World B'))

      const firstMaps = storage.maps.listWorldMaps(first.world.id)
      const secondMaps = storage.maps.listWorldMaps(second.world.id)
      expect(firstMaps).toHaveLength(2)
      expect(secondMaps).toHaveLength(2)
      expect(firstMaps[0]?.id).not.toBe(secondMaps[0]?.id)

      const region = regionTemplate()
      storage.maps.upsertTemplate({
        ...region,
        data: {
          ...region.data,
          nodes: region.data.nodes.map((node) =>
            node.id === 'n-burg-1' ? { ...node, nameRu: 'Изменённый Сариз' } : node
          )
        }
      })

      const firstRegion = firstMaps.find((map) => map.level === 'region')
      const oldNode = storage.maps
        .listNodes(first.world.id, firstRegion!.id, { includeHidden: true })
        .find((node) => node.templateNodeId === 'n-burg-1')
      expect(oldNode?.nameRu).toBe('Сариз')
    } finally {
      storage.close()
    }
  })

  it('bootstraps the western region and village start when selected', async () => {
    const storage = createStorage(':memory:')
    try {
      const campaigns = campaignsFor(storage)
      const world = await campaigns.createWorld(draft('Western World'), {
        mapTemplateId: 'valcaia-west'
      })
      const maps = storage.maps.listWorldMaps(world.world.id)
      const region = maps.find((map) => map.level === 'region')!
      const city = maps.find((map) => map.level === 'city')!
      expect(region.templateId).toBe('valcaia-west')
      expect(city.templateId).toBe('valcaia-village')
      expect(city.parentMapId).toBe(region.id)
      const visible = storage.maps.listNodes(world.world.id, region.id)
      expect(visible).toHaveLength(10)
      expect(visible.some((node) => node.templateNodeId === 'n-burg-59')).toBe(true)
    } finally {
      storage.close()
    }
  })

  it('copies one map per linked city ref and reuses it for several nodes', async () => {
    const storage = createStorage(':memory:')
    try {
      const region = regionTemplate()
      const withRefs = MapTemplateSchema.parse({
        ...region,
        data: {
          ...region.data,
          nodes: region.data.nodes.map((node) => {
            if (node.id === 'n-burg-1') {
              return {
                ...node,
                cityTemplateId: 'valcaia-port',
                cityEntranceId: 'entrance'
              }
            }
            if (node.id === 'n-burg-2') {
              return {
                ...node,
                cityTemplateId: 'valcaia-village',
                cityEntranceId: 'entrance'
              }
            }
            if (node.id === 'n-burg-3') {
              return {
                ...node,
                cityTemplateId: 'valcaia-village',
                cityEntranceId: 'entrance'
              }
            }
            return node
          })
        }
      })
      const campaigns = createCampaignService({
        storage,
        mapBootstrap: createMapBootstrapService({
          maps: storage.maps,
          templates: [
            withRefs,
            cityTemplate('valcaia-port'),
            cityTemplate('valcaia-village')
          ]
        })
      })
      const world = await campaigns.createWorld(draft('Ref World'))
      const maps = storage.maps.listWorldMaps(world.world.id)
      expect(maps).toHaveLength(3)
      expect(maps.filter((map) => map.level === 'city')).toHaveLength(2)
    } finally {
      storage.close()
    }
  })

  it('bootstraps the emerald pack with one map per city ref', async () => {
    const storage = createStorage(':memory:')
    try {
      const campaigns = campaignsFor(storage)
      const world = await campaigns.createWorld(draft('Emerald World'), {
        mapTemplateId: 'emerald-archipelago'
      })
      const maps = storage.maps.listWorldMaps(world.world.id)
      const region = maps.find((map) => map.level === 'region')!
      expect(region.templateId).toBe('emerald-archipelago')
      expect(maps.filter((map) => map.level === 'city')).toHaveLength(4)
      expect(
        storage.maps.listNodes(world.world.id, region.id)
      ).toHaveLength(10)
    } finally {
      storage.close()
    }
  })

  it('bootstraps the Faerûn pack with all settlement points and shared refs', async () => {
    const storage = createStorage(':memory:')
    try {
      const campaigns = campaignsFor(storage)
      const world = await campaigns.createWorld(draft('Faerûn World'), {
        mapTemplateId: 'faerun-1560'
      })
      const maps = storage.maps.listWorldMaps(world.world.id)
      const region = maps.find((map) => map.level === 'region')!
      expect(region.templateId).toBe('faerun-1560')
      expect(region.partyNodeId).not.toBeNull()
      expect(maps.filter((map) => map.level === 'city')).toHaveLength(4)
      expect(storage.maps.listNodes(world.world.id, region.id)).toHaveLength(259)
    } finally {
      storage.close()
    }
  })

  it('persists maps across a storage reopen', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'phase9-map-'))
    const dbPath = join(dir, 'game.db')
    let storage: Storage | null = null
    try {
      storage = createStorage(dbPath)
      const campaigns = campaignsFor(storage)
      const world = await campaigns.createWorld(draft('Persistent Map'))
      storage.close()

      storage = createStorage(dbPath)
      expect(storage.maps.listWorldMaps(world.world.id)).toHaveLength(2)
    } finally {
      storage?.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
