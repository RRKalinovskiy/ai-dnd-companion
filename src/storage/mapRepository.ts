import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'

import { MapEdgeSchema, MapMerchantSchema, MapNodeSchema, MapTemplateSchema, WorldMapSchema, type MapEdge, type MapLevel, type MapMerchant, type MapNode, type MapNodeKind, type MapRarity, type MapSource, type MapTemplate, type MapVisibility, type WorldMap } from '../shared/map'
import { WorldIdSchema, type WorldId } from '../shared/world'

export class MapStorageError extends Error {
  readonly code: 'validation' | 'not-found' | 'scope' | 'corruption'

  constructor(code: MapStorageError['code'], message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'MapStorageError'
    this.code = code
  }
}

export interface CopyMapTemplateInput {
  readonly campaignId: WorldId
  readonly templateId: string
  readonly templateVersion: number
  readonly variantSeed: string
  readonly parentMapId?: string | null
  readonly partyTemplateNodeId?: string | null
  readonly now?: string
}

export interface MapNodeListOptions {
  /** GM projection includes hidden rows; player projection must omit them. */
  readonly includeHidden?: boolean
}

/** Host-authored node; ids and geometry are assigned by the service, not a model. */
export interface CreateMapNodeInput {
  readonly campaignId: WorldId
  readonly mapId: string
  readonly id: string
  readonly kind: MapNodeKind
  readonly x: number
  readonly y: number
  readonly nameRu: string
  readonly nameEn: string
  readonly description?: string
  readonly visibility?: MapVisibility
  readonly discoveredAt?: string | null
  readonly source?: MapSource
  readonly rarity?: MapRarity
  readonly templateNodeId?: string | null
  readonly slotId?: string | null
}

/**
 * Upsert by `(mapId, templateSlotId)`. Omitted `npcId`, `tradeMerchantId` and
 * `lastVisitAt` keep the stored link; an explicit `null` clears it.
 */
export interface UpsertMapMerchantInput {
  readonly campaignId: WorldId
  readonly mapId: string
  readonly nodeId: string
  readonly templateSlotId: string
  readonly tier: MapRarity
  readonly rarity: MapRarity
  readonly npcId?: string | null
  readonly tradeMerchantId?: string | null
  readonly lastVisitAt?: string | null
}

export interface MapRepository {
  upsertTemplate(template: MapTemplate): MapTemplate
  getTemplate(id: string, version: number): MapTemplate | null
  listTemplates(level?: MapLevel): MapTemplate[]
  copyTemplate(input: CopyMapTemplateInput): WorldMap
  getWorldMap(campaignId: WorldId, mapId: string): WorldMap | null
  listWorldMaps(campaignId: WorldId): WorldMap[]
  /** Moves the party marker; the node must belong to the same map/campaign. */
  setPartyNode(campaignId: WorldId, mapId: string, nodeId: string): WorldMap
  /** Runs several repository writes atomically; nested calls use savepoints. */
  transaction<T>(fn: () => T): T
  listNodes(campaignId: WorldId, mapId: string, options?: MapNodeListOptions): MapNode[]
  getNode(campaignId: WorldId, mapId: string, nodeId: string): MapNode | null
  createNode(input: CreateMapNodeInput): MapNode
  updateNodeDescription(
    campaignId: WorldId,
    mapId: string,
    nodeId: string,
    description: string
  ): MapNode
  listEdges(campaignId: WorldId, mapId: string): MapEdge[]
  listMerchants(campaignId: WorldId, mapId: string): MapMerchant[]
  getMerchant(campaignId: WorldId, mapId: string, merchantId: string): MapMerchant | null
  upsertMerchant(input: UpsertMapMerchantInput): MapMerchant
  discoverNode(
    campaignId: WorldId,
    mapId: string,
    nodeId: string,
    source: MapSource,
    at?: string
  ): MapNode
}

interface TemplateRow {
  id: string
  version: number
  level: string
  width: number
  height: number
  svg_asset: string
  biome: string
  data_json: string
  created_at: string
}

interface WorldMapRow {
  id: string
  campaign_id: string
  parent_map_id: string | null
  template_id: string
  template_version: number
  level: string
  variant_seed: string
  party_node_id: string | null
  created_at: string
  updated_at: string
}

interface MapNodeRow {
  id: string
  map_id: string
  template_node_id: string | null
  kind: string
  x: number
  y: number
  name_ru: string
  name_en: string
  description: string
  visibility: string
  discovered_at: string | null
  source: string
  rarity: string
  slot_id: string | null
}

interface MapEdgeRow {
  id: string
  map_id: string
  from_node_id: string
  to_node_id: string
  distance_km: number
  travel_hours: number
  mode: string
  discovered: number
}

interface MapMerchantRow {
  id: string
  map_id: string
  node_id: string
  npc_id: string | null
  template_slot_id: string
  tier: string
  rarity: string
  trade_merchant_id: string | null
  last_visit_at: string | null
}

function parseData(row: TemplateRow): MapTemplate {
  try {
    return MapTemplateSchema.parse({
      id: row.id,
      version: row.version,
      level: row.level,
      width: row.width,
      height: row.height,
      svgAsset: row.svg_asset,
      biome: row.biome,
      data: JSON.parse(row.data_json) as unknown,
      createdAt: row.created_at
    })
  } catch (error) {
    throw new MapStorageError('corruption', `Invalid map template ${row.id}@${row.version}.`, {
      cause: error
    })
  }
}

function toWorldMap(row: WorldMapRow): WorldMap {
  return WorldMapSchema.parse({
    id: row.id,
    campaignId: row.campaign_id,
    parentMapId: row.parent_map_id,
    templateId: row.template_id,
    templateVersion: row.template_version,
    level: row.level,
    variantSeed: row.variant_seed,
    partyNodeId: row.party_node_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  })
}

function toMapNode(row: MapNodeRow): MapNode {
  return MapNodeSchema.parse({
    id: row.id,
    mapId: row.map_id,
    templateNodeId: row.template_node_id,
    kind: row.kind,
    x: row.x,
    y: row.y,
    nameRu: row.name_ru,
    nameEn: row.name_en,
    description: row.description,
    visibility: row.visibility,
    discoveredAt: row.discovered_at,
    source: row.source,
    rarity: row.rarity,
    slotId: row.slot_id
  })
}

function toMapEdge(row: MapEdgeRow): MapEdge {
  return MapEdgeSchema.parse({
    id: row.id,
    mapId: row.map_id,
    fromNodeId: row.from_node_id,
    toNodeId: row.to_node_id,
    distanceKm: row.distance_km,
    travelHours: row.travel_hours,
    mode: row.mode,
    discovered: row.discovered === 1
  })
}

function toMapMerchant(row: MapMerchantRow): MapMerchant {
  return MapMerchantSchema.parse({
    id: row.id,
    mapId: row.map_id,
    nodeId: row.node_id,
    npcId: row.npc_id,
    templateSlotId: row.template_slot_id,
    tier: row.tier,
    rarity: row.rarity,
    tradeMerchantId: row.trade_merchant_id,
    lastVisitAt: row.last_visit_at
  })
}

function validateTemplateGeometry(template: MapTemplate): void {
  for (const node of template.data.nodes) {
    if (node.x > template.width || node.y > template.height) {
      throw new MapStorageError(
        'validation',
        `Node ${node.id} is outside template ${template.id} bounds.`
      )
    }
  }
}

export class SqliteMapRepository implements MapRepository {
  constructor(private readonly db: Database.Database) {}

  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)()
  }

  upsertTemplate(template: MapTemplate): MapTemplate {
    const parsed = MapTemplateSchema.parse(template)
    validateTemplateGeometry(parsed)
    this.db
      .prepare(
        `INSERT INTO map_templates
           (id, version, level, width, height, svg_asset, biome, data_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id, version) DO UPDATE SET
           level = excluded.level,
           width = excluded.width,
           height = excluded.height,
           svg_asset = excluded.svg_asset,
           biome = excluded.biome,
           data_json = excluded.data_json`
      )
      .run(
        parsed.id,
        parsed.version,
        parsed.level,
        parsed.width,
        parsed.height,
        parsed.svgAsset,
        parsed.biome,
        JSON.stringify(parsed.data),
        parsed.createdAt
      )
    return this.getTemplate(parsed.id, parsed.version) ?? parsed
  }

  getTemplate(id: string, version: number): MapTemplate | null {
    const row = this.db
      .prepare('SELECT * FROM map_templates WHERE id = ? AND version = ?')
      .get(id, version) as TemplateRow | undefined
    return row === undefined ? null : parseData(row)
  }

  listTemplates(level?: MapLevel): MapTemplate[] {
    const rows = (
      level === undefined
        ? this.db.prepare('SELECT * FROM map_templates ORDER BY id, version').all()
        : this.db
            .prepare('SELECT * FROM map_templates WHERE level = ? ORDER BY id, version')
            .all(level)
    ) as TemplateRow[]
    return rows.map(parseData)
  }

  copyTemplate(input: CopyMapTemplateInput): WorldMap {
    const campaignId = WorldIdSchema.parse(input.campaignId)
    const template = this.getTemplate(input.templateId, input.templateVersion)
    if (template === null) {
      throw new MapStorageError(
        'not-found',
        `Unknown map template ${input.templateId}@${input.templateVersion}.`
      )
    }
    if (input.variantSeed.trim().length === 0) {
      throw new MapStorageError('validation', 'variantSeed must not be empty.')
    }
    if (input.parentMapId !== undefined && input.parentMapId !== null) {
      const parent = this.getWorldMap(campaignId, input.parentMapId)
      if (parent === null) {
        throw new MapStorageError('scope', 'Parent map belongs to another campaign.')
      }
    }

    const existing = this.findExistingCopy(
      campaignId,
      template.id,
      template.version,
      input.parentMapId ?? null
    )
    if (existing !== null) {
      return existing
    }

    const partyTemplateNode =
      input.partyTemplateNodeId === undefined || input.partyTemplateNodeId === null
        ? null
        : (template.data.nodes.find((node) => node.id === input.partyTemplateNodeId) ?? null)
    if (
      input.partyTemplateNodeId !== undefined &&
      input.partyTemplateNodeId !== null &&
      partyTemplateNode === null
    ) {
      throw new MapStorageError(
        'validation',
        `Unknown party template node ${input.partyTemplateNodeId}.`
      )
    }

    const now = input.now ?? new Date().toISOString()
    const mapId = randomUUID()
    const nodeIds = new Map<string, string>()

    const copy = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO world_maps
             (id, campaign_id, parent_map_id, template_id, template_version, level,
              variant_seed, party_node_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
        )
        .run(
          mapId,
          campaignId,
          input.parentMapId ?? null,
          template.id,
          template.version,
          template.level,
          input.variantSeed,
          now,
          now
        )

      const insertNode = this.db.prepare(
        `INSERT INTO map_nodes
           (id, map_id, template_node_id, kind, x, y, name_ru, name_en, description,
            visibility, discovered_at, source, rarity, slot_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'template', ?, ?)`
      )

      for (const node of template.data.nodes) {
        const nodeId = randomUUID()
        nodeIds.set(node.id, nodeId)
        const discovered = partyTemplateNode?.id === node.id
        insertNode.run(
          nodeId,
          mapId,
          node.id,
          node.kind,
          node.x,
          node.y,
          node.nameRu,
          node.nameEn,
          node.description,
          discovered ? 'discovered' : 'hidden',
          discovered ? now : null,
          node.rarity,
          node.slotId ?? null
        )
      }

      const insertEdge = this.db.prepare(
        `INSERT INTO map_edges
           (id, map_id, from_node_id, to_node_id, distance_km, travel_hours, mode, discovered)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
      )
      for (const edge of template.data.edges) {
        const from = nodeIds.get(edge.fromNodeId)
        const to = nodeIds.get(edge.toNodeId)
        if (from === undefined || to === undefined) {
          throw new MapStorageError('corruption', `Edge ${edge.id} has no copied nodes.`)
        }
        insertEdge.run(
          randomUUID(),
          mapId,
          from,
          to,
          edge.distanceKm,
          edge.travelHours,
          edge.mode
        )
      }

      const insertMerchant = this.db.prepare(
        `INSERT INTO map_merchants
           (id, map_id, node_id, npc_id, template_slot_id, tier, rarity,
            trade_merchant_id, last_visit_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, NULL, NULL)`
      )
      for (const merchant of template.data.merchants) {
        const nodeId = nodeIds.get(merchant.nodeId)
        if (nodeId === undefined) {
          throw new MapStorageError(
            'corruption',
            `Merchant ${merchant.slotId} has no copied node.`
          )
        }
        insertMerchant.run(
          randomUUID(),
          mapId,
          nodeId,
          merchant.slotId,
          merchant.tier,
          merchant.rarity
        )
      }

      if (partyTemplateNode !== null) {
        const partyNodeId = nodeIds.get(partyTemplateNode.id)
        if (partyNodeId === undefined) {
          throw new MapStorageError('corruption', 'Party node was not copied.')
        }
        this.db
          .prepare('UPDATE world_maps SET party_node_id = ? WHERE id = ?')
          .run(partyNodeId, mapId)
      }

      const created = this.getWorldMap(campaignId, mapId)
      if (created === null) {
        throw new MapStorageError('corruption', 'Copied map could not be read back.')
      }
      return created
    })

    return copy()
  }

  getWorldMap(campaignId: WorldId, mapId: string): WorldMap | null {
    const row = this.db
      .prepare('SELECT * FROM world_maps WHERE id = ? AND campaign_id = ?')
      .get(mapId, WorldIdSchema.parse(campaignId)) as WorldMapRow | undefined
    return row === undefined ? null : toWorldMap(row)
  }

  listWorldMaps(campaignId: WorldId): WorldMap[] {
    const rows = this.db
      .prepare('SELECT * FROM world_maps WHERE campaign_id = ? ORDER BY created_at, id')
      .all(WorldIdSchema.parse(campaignId)) as WorldMapRow[]
    return rows.map(toWorldMap)
  }

  setPartyNode(campaignId: WorldId, mapId: string, nodeId: string): WorldMap {
    if (this.getWorldMap(campaignId, mapId) === null) {
      throw new MapStorageError('not-found', `Unknown map ${mapId}.`)
    }
    if (this.getNode(campaignId, mapId, nodeId) === null) {
      throw new MapStorageError('not-found', `Unknown map node ${nodeId}.`)
    }
    this.db
      .prepare('UPDATE world_maps SET party_node_id = ?, updated_at = ? WHERE id = ?')
      .run(nodeId, new Date().toISOString(), mapId)
    const updated = this.getWorldMap(campaignId, mapId)
    if (updated === null) {
      throw new MapStorageError('corruption', 'Party node update could not be read back.')
    }
    return updated
  }

  listNodes(
    campaignId: WorldId,
    mapId: string,
    options: MapNodeListOptions = {}
  ): MapNode[] {
    const rows = this.db
      .prepare(
        `SELECT n.* FROM map_nodes n
           JOIN world_maps m ON m.id = n.map_id
          WHERE n.map_id = ? AND m.campaign_id = ?
            ${options.includeHidden === true ? '' : "AND n.visibility = 'discovered'"}
          ORDER BY n.name_ru, n.id`
      )
      .all(mapId, WorldIdSchema.parse(campaignId)) as MapNodeRow[]
    return rows.map(toMapNode)
  }

  getNode(campaignId: WorldId, mapId: string, nodeId: string): MapNode | null {
    const row = this.db
      .prepare(
        `SELECT n.* FROM map_nodes n
           JOIN world_maps m ON m.id = n.map_id
          WHERE n.map_id = ? AND n.id = ? AND m.campaign_id = ?`
      )
      .get(mapId, nodeId, WorldIdSchema.parse(campaignId)) as MapNodeRow | undefined
    return row === undefined ? null : toMapNode(row)
  }

  createNode(input: CreateMapNodeInput): MapNode {
    const campaignId = WorldIdSchema.parse(input.campaignId)
    if (this.getWorldMap(campaignId, input.mapId) === null) {
      throw new MapStorageError('not-found', `Unknown map ${input.mapId}.`)
    }
    const node = MapNodeSchema.parse({
      id: input.id,
      mapId: input.mapId,
      templateNodeId: input.templateNodeId ?? null,
      kind: input.kind,
      x: input.x,
      y: input.y,
      nameRu: input.nameRu,
      nameEn: input.nameEn,
      description: input.description ?? '',
      visibility: input.visibility ?? 'hidden',
      discoveredAt: input.discoveredAt ?? null,
      source: input.source ?? 'template',
      rarity: input.rarity ?? 'common',
      slotId: input.slotId ?? null
    })

    try {
      this.db
        .prepare(
          `INSERT INTO map_nodes
             (id, map_id, template_node_id, kind, x, y, name_ru, name_en, description,
              visibility, discovered_at, source, rarity, slot_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          node.id,
          node.mapId,
          node.templateNodeId,
          node.kind,
          node.x,
          node.y,
          node.nameRu,
          node.nameEn,
          node.description,
          node.visibility,
          node.discoveredAt,
          node.source,
          node.rarity,
          node.slotId
        )
    } catch (error: unknown) {
      throw new MapStorageError('validation', `Could not create map node ${node.id}.`, {
        cause: error
      })
    }

    const created = this.getNode(campaignId, node.mapId, node.id)
    if (created === null) {
      throw new MapStorageError('corruption', 'Created map node could not be read back.')
    }
    return created
  }

  updateNodeDescription(
    campaignId: WorldId,
    mapId: string,
    nodeId: string,
    description: string
  ): MapNode {
    const parsed = MapNodeSchema.shape.description.parse(description)
    if (this.getNode(campaignId, mapId, nodeId) === null) {
      throw new MapStorageError('not-found', `Unknown map node ${nodeId}.`)
    }
    this.db
      .prepare('UPDATE map_nodes SET description = ? WHERE id = ? AND map_id = ?')
      .run(parsed, nodeId, mapId)
    const updated = this.getNode(campaignId, mapId, nodeId)
    if (updated === null) {
      throw new MapStorageError('corruption', 'Updated map node could not be read back.')
    }
    return updated
  }

  listEdges(campaignId: WorldId, mapId: string): MapEdge[] {
    const rows = this.db
      .prepare(
        `SELECT e.* FROM map_edges e
           JOIN world_maps m ON m.id = e.map_id
          WHERE e.map_id = ? AND m.campaign_id = ?
          ORDER BY e.id`
      )
      .all(mapId, WorldIdSchema.parse(campaignId)) as MapEdgeRow[]
    return rows.map(toMapEdge)
  }

  listMerchants(campaignId: WorldId, mapId: string): MapMerchant[] {
    const rows = this.db
      .prepare(
        `SELECT mm.* FROM map_merchants mm
           JOIN world_maps m ON m.id = mm.map_id
          WHERE mm.map_id = ? AND m.campaign_id = ?
          ORDER BY mm.template_slot_id`
      )
      .all(mapId, WorldIdSchema.parse(campaignId)) as MapMerchantRow[]
    return rows.map(toMapMerchant)
  }

  getMerchant(campaignId: WorldId, mapId: string, merchantId: string): MapMerchant | null {
    const row = this.db
      .prepare(
        `SELECT mm.* FROM map_merchants mm
           JOIN world_maps m ON m.id = mm.map_id
          WHERE mm.map_id = ? AND mm.id = ? AND m.campaign_id = ?`
      )
      .get(mapId, merchantId, WorldIdSchema.parse(campaignId)) as MapMerchantRow | undefined
    return row === undefined ? null : toMapMerchant(row)
  }

  upsertMerchant(input: UpsertMapMerchantInput): MapMerchant {
    const campaignId = WorldIdSchema.parse(input.campaignId)
    if (this.getWorldMap(campaignId, input.mapId) === null) {
      throw new MapStorageError('not-found', `Unknown map ${input.mapId}.`)
    }
    if (this.getNode(campaignId, input.mapId, input.nodeId) === null) {
      throw new MapStorageError('not-found', `Unknown map node ${input.nodeId}.`)
    }

    const existing = this.findMerchantBySlot(campaignId, input.mapId, input.templateSlotId)
    const npcId = input.npcId === undefined ? existing?.npcId ?? null : input.npcId
    const tradeMerchantId =
      input.tradeMerchantId === undefined
        ? existing?.tradeMerchantId ?? null
        : input.tradeMerchantId
    const lastVisitAt =
      input.lastVisitAt === undefined ? existing?.lastVisitAt ?? null : input.lastVisitAt

    if (existing === null) {
      this.db
        .prepare(
          `INSERT INTO map_merchants
             (id, map_id, node_id, npc_id, template_slot_id, tier, rarity,
              trade_merchant_id, last_visit_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          randomUUID(),
          input.mapId,
          input.nodeId,
          npcId,
          input.templateSlotId,
          input.tier,
          input.rarity,
          tradeMerchantId,
          lastVisitAt
        )
    } else {
      this.db
        .prepare(
          `UPDATE map_merchants
              SET node_id = ?, npc_id = ?, tier = ?, rarity = ?,
                  trade_merchant_id = ?, last_visit_at = ?
            WHERE id = ? AND map_id = ?`
        )
        .run(
          input.nodeId,
          npcId,
          input.tier,
          input.rarity,
          tradeMerchantId,
          lastVisitAt,
          existing.id,
          input.mapId
        )
    }

    const saved = this.findMerchantBySlot(campaignId, input.mapId, input.templateSlotId)
    if (saved === null) {
      throw new MapStorageError('corruption', 'Upserted merchant could not be read back.')
    }
    return saved
  }

  discoverNode(
    campaignId: WorldId,
    mapId: string,
    nodeId: string,
    source: MapSource,
    at = new Date().toISOString()
  ): MapNode {
    const node = this.getNode(campaignId, mapId, nodeId)
    if (node === null) {
      throw new MapStorageError('not-found', `Unknown map node ${nodeId}.`)
    }
    if (node.visibility === 'discovered') {
      return node
    }
    this.db
      .prepare(
        `UPDATE map_nodes
            SET visibility = 'discovered', discovered_at = ?, source = ?
          WHERE id = ? AND map_id = ?`
      )
      .run(at, source, nodeId, mapId)
    const updated = this.getNode(campaignId, mapId, nodeId)
    if (updated === null) {
      throw new MapStorageError('corruption', 'Discovered node could not be read back.')
    }
    return updated
  }

  private findMerchantBySlot(
    campaignId: WorldId,
    mapId: string,
    templateSlotId: string
  ): MapMerchant | null {
    const row = this.db
      .prepare(
        `SELECT mm.* FROM map_merchants mm
           JOIN world_maps m ON m.id = mm.map_id
          WHERE mm.map_id = ? AND mm.template_slot_id = ? AND m.campaign_id = ?`
      )
      .get(mapId, templateSlotId, campaignId) as MapMerchantRow | undefined
    return row === undefined ? null : toMapMerchant(row)
  }

  private findExistingCopy(
    campaignId: WorldId,
    templateId: string,
    templateVersion: number,
    parentMapId: string | null
  ): WorldMap | null {
    const row = this.db
      .prepare(
        `SELECT * FROM world_maps
          WHERE campaign_id = ? AND template_id = ? AND template_version = ?
            AND parent_map_id IS ? LIMIT 1`
      )
      .get(campaignId, templateId, templateVersion, parentMapId) as WorldMapRow | undefined
    return row === undefined ? null : toWorldMap(row)
  }
}
