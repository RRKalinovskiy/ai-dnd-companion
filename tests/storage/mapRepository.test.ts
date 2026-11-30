import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  createLegacyWorldConfig,
  WorldConfigSchema,
  type WorldConfig,
  type WorldId
} from '../../src/shared/world'
import { MapTemplateSchema, type MapTemplate } from '../../src/shared/map'
import { createStorage, MapStorageError, type Storage } from '../../src/storage'

const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1'
const TEMPLATE_ID = 'region-valcaia'
const CREATED_AT = '2026-11-30T10:00:00.000Z'

function worldConfig(id: WorldId, name: string): WorldConfig {
  return WorldConfigSchema.parse({
    ...createLegacyWorldConfig(),
    id,
    name
  })
}

function makeTemplate(overrides: Partial<MapTemplate> = {}): MapTemplate {
  return MapTemplateSchema.parse({
    id: TEMPLATE_ID,
    version: 1,
    level: 'region',
    width: 1000,
    height: 800,
    svgAsset: 'assets/valcaia.svg',
    biome: 'temperate-coast',
    createdAt: CREATED_AT,
    data: {
      lore: 'A coastal borderland.',
      nodes: [
        {
          id: 'n-sariz',
          kind: 'settlement',
          x: 780,
          y: 250,
          nameRu: 'Сариз',
          nameEn: 'Sariz',
          description: 'Port capital',
          rarity: 'common'
        },
        {
          id: 'n-khargu',
          kind: 'settlement',
          x: 700,
          y: 320,
          nameRu: 'Харгу',
          nameEn: 'Khargu',
          description: 'River town'
        },
        {
          id: 'n-kir',
          kind: 'settlement',
          x: 620,
          y: 220,
          nameRu: 'Кир',
          nameEn: 'Kir',
          description: 'Road town'
        },
        {
          id: 'poi-ruin',
          kind: 'poi',
          x: 640,
          y: 260,
          nameRu: 'Старая башня',
          nameEn: 'Old tower',
          rarity: 'uncommon'
        }
      ],
      edges: [
        {
          id: 'e-sariz-khargu',
          fromNodeId: 'n-sariz',
          toNodeId: 'n-khargu',
          distanceKm: 42,
          travelHours: 10,
          mode: 'road'
        },
        {
          id: 'e-khargu-kir',
          fromNodeId: 'n-khargu',
          toNodeId: 'n-kir',
          distanceKm: 30,
          travelHours: 8,
          mode: 'trail'
        }
      ],
      merchants: [
        {
          slotId: 'slot-mirta',
          nodeId: 'n-sariz',
          nameRu: 'Мирта',
          nameEn: 'Mirta',
          tier: 'uncommon',
          rarity: 'uncommon'
        }
      ]
    },
    ...overrides
  })
}

describe('map repository', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createStorage(':memory:')
    storage.worlds.create({ config: worldConfig(WORLD_A, 'Мир А'), activate: true })
    storage.worlds.create({ config: worldConfig(WORLD_B, 'Мир Б') })
  })

  afterEach(() => {
    storage.close()
  })

  it('stores and reads a versioned template', () => {
    const template = makeTemplate()
    storage.maps.upsertTemplate(template)

    expect(storage.maps.getTemplate(TEMPLATE_ID, 1)).toEqual(template)
    expect(storage.maps.listTemplates('region')).toHaveLength(1)
    expect(storage.maps.listTemplates('city')).toHaveLength(0)
  })

  it('rejects duplicate nodes and out-of-bounds nodes', () => {
    const base = makeTemplate()
    const duplicate = {
      ...base,
      data: {
        ...base.data,
        nodes: [base.data.nodes[0]!, { ...base.data.nodes[1]!, id: 'n-sariz' }],
        edges: [],
        merchants: []
      }
    }
    expect(() => MapTemplateSchema.parse(duplicate)).toThrow()

    const out = {
      ...base,
      data: {
        ...base.data,
        nodes: base.data.nodes.map((node, index) =>
          index === 0 ? { ...node, x: 1001 } : node
        )
      }
    }
    expect(() => storage.maps.upsertTemplate(out)).toThrow(MapStorageError)
  })

  it('copies a template once per campaign and keeps the party node visible', () => {
    storage.maps.upsertTemplate(makeTemplate())

    const copy = storage.maps.copyTemplate({
      campaignId: WORLD_A,
      templateId: TEMPLATE_ID,
      templateVersion: 1,
      variantSeed: 'seed-a',
      partyTemplateNodeId: 'n-sariz'
    })

    expect(copy.campaignId).toBe(WORLD_A)
    expect(copy.level).toBe('region')
    expect(copy.partyNodeId).not.toBeNull()

    const visible = storage.maps.listNodes(WORLD_A, copy.id)
    expect(visible).toHaveLength(1)
    expect(visible[0]?.nameEn).toBe('Sariz')
    expect(visible[0]?.visibility).toBe('discovered')

    const all = storage.maps.listNodes(WORLD_A, copy.id, { includeHidden: true })
    expect(all).toHaveLength(4)
    expect(storage.maps.listEdges(WORLD_A, copy.id)).toHaveLength(2)
    expect(storage.maps.listMerchants(WORLD_A, copy.id)).toHaveLength(1)

    const again = storage.maps.copyTemplate({
      campaignId: WORLD_A,
      templateId: TEMPLATE_ID,
      templateVersion: 1,
      variantSeed: 'seed-a',
      partyTemplateNodeId: 'n-sariz'
    })
    expect(again.id).toBe(copy.id)
    expect(storage.maps.listWorldMaps(WORLD_A)).toHaveLength(1)
  })

  it('isolates copies between worlds and scopes reads by campaign', () => {
    storage.maps.upsertTemplate(makeTemplate())
    const copyA = storage.maps.copyTemplate({
      campaignId: WORLD_A,
      templateId: TEMPLATE_ID,
      templateVersion: 1,
      variantSeed: 'seed-a',
      partyTemplateNodeId: 'n-sariz'
    })
    const copyB = storage.maps.copyTemplate({
      campaignId: WORLD_B,
      templateId: TEMPLATE_ID,
      templateVersion: 1,
      variantSeed: 'seed-b',
      partyTemplateNodeId: 'n-khargu'
    })

    expect(copyA.id).not.toBe(copyB.id)
    expect(storage.maps.getWorldMap(WORLD_B, copyA.id)).toBeNull()
    expect(storage.maps.listNodes(WORLD_B, copyA.id)).toEqual([])

    const nodeA = storage.maps
      .listNodes(WORLD_A, copyA.id, { includeHidden: true })
      .find((node) => node.templateNodeId === 'n-sariz')!
    storage.db.prepare('UPDATE map_nodes SET name_en = ? WHERE id = ?').run('Changed', nodeA.id)
    const nodeB = storage.maps
      .listNodes(WORLD_B, copyB.id, { includeHidden: true })
      .find((node) => node.templateNodeId === nodeA.templateNodeId)
    expect(nodeB?.nameEn).toBe('Sariz')
  })

  it('cascades map rows when the world is deleted', () => {
    storage.maps.upsertTemplate(makeTemplate())
    const copyA = storage.maps.copyTemplate({
      campaignId: WORLD_A,
      templateId: TEMPLATE_ID,
      templateVersion: 1,
      variantSeed: 'seed-a'
    })
    const copyB = storage.maps.copyTemplate({
      campaignId: WORLD_B,
      templateId: TEMPLATE_ID,
      templateVersion: 1,
      variantSeed: 'seed-b'
    })

    storage.db.prepare('DELETE FROM campaigns WHERE id = ?').run(WORLD_A)

    expect(storage.maps.getWorldMap(WORLD_A, copyA.id)).toBeNull()
    expect(storage.maps.listWorldMaps(WORLD_B).map((map) => map.id)).toEqual([copyB.id])
    const count = storage.db
      .prepare('SELECT COUNT(*) AS count FROM map_nodes WHERE map_id = ?')
      .get(copyA.id) as { count: number }
    expect(count.count).toBe(0)
  })

  it('discovers a hidden node once and keeps the first source', () => {
    storage.maps.upsertTemplate(makeTemplate())
    const copy = storage.maps.copyTemplate({
      campaignId: WORLD_A,
      templateId: TEMPLATE_ID,
      templateVersion: 1,
      variantSeed: 'seed-a',
      partyTemplateNodeId: 'n-sariz'
    })
    const hidden = storage.maps
      .listNodes(WORLD_A, copy.id, { includeHidden: true })
      .find((node) => node.nameEn === 'Khargu')!

    const first = storage.maps.discoverNode(
      WORLD_A,
      copy.id,
      hidden.id,
      'ai',
      '2026-11-30T12:00:00.000Z'
    )
    expect(first.visibility).toBe('discovered')
    expect(first.source).toBe('ai')
    expect(first.discoveredAt).toBe('2026-11-30T12:00:00.000Z')

    const second = storage.maps.discoverNode(
      WORLD_A,
      copy.id,
      hidden.id,
      'player',
      '2026-11-30T13:00:00.000Z'
    )
    expect(second.source).toBe('ai')
    expect(second.discoveredAt).toBe('2026-11-30T12:00:00.000Z')
    expect(() => storage.maps.discoverNode(WORLD_B, copy.id, hidden.id, 'ai')).toThrow(
      MapStorageError
    )
  })

  it('rejects unknown templates and party nodes', () => {
    expect(() =>
      storage.maps.copyTemplate({
        campaignId: WORLD_A,
        templateId: 'missing',
        templateVersion: 1,
        variantSeed: 'seed'
      })
    ).toThrow(MapStorageError)

    storage.maps.upsertTemplate(makeTemplate())
    expect(() =>
      storage.maps.copyTemplate({
        campaignId: WORLD_A,
        templateId: TEMPLATE_ID,
        templateVersion: 1,
        variantSeed: 'seed',
        partyTemplateNodeId: 'missing'
      })
    ).toThrow(MapStorageError)
  })
})
