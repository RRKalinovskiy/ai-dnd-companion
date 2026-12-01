import {
  MapPathSchema,
  MapSummarySchema,
  MapViewSchema,
  type MapEdge,
  type MapMerchant,
  type MapNode,
  type MapPath,
  type MapSource,
  type MapSummary,
  type MapTemplate,
  type MapView,
  type WorldMap
} from '@shared/map'
import type { WorldId } from '@shared/world'
import type { MapRepository } from '@storage/mapRepository'
import { mapCatalog } from '@content/mapCatalog'

/**
 * Read/travel/discovery facade over per-world map rows.
 *
 * The service never trusts a renderer or a model for geometry: it loads nodes
 * and edges from storage, computes paths in the host and returns separate
 * player and GM projections. Hidden nodes are filtered before crossing IPC.
 */
export type MapServiceErrorCode =
  | 'map-not-found'
  | 'node-not-found'
  | 'party-not-in-map'
  | 'out-of-range'
  | 'invalid-source'
  | 'unreachable-node'
  | 'storage-failed'

export class MapServiceError extends Error {
  readonly code: MapServiceErrorCode

  constructor(code: MapServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'MapServiceError'
    this.code = code
  }
}

export interface MapServiceOptions {
  readonly maps: MapRepository
  readonly now?: () => Date
  /** Optional host hook; chat/journal listeners can record a discovery. */
  readonly onDiscover?: (event: MapDiscoveryEvent) => void
}

export interface MapDiscoveryEvent {
  readonly worldId: WorldId
  readonly mapId: string
  readonly nodeId: string
  readonly source: Exclude<MapSource, 'template'>
  readonly at: string
}

export interface DiscoverNodeResult {
  readonly node: MapNode
  readonly alreadyDiscovered: boolean
}

/** Region POIs within this radius of the party are discoverable on foot. */
export const REGION_DISCOVERY_RADIUS = 60

interface PathState {
  readonly nodeId: string
  readonly distanceKm: number
  readonly travelHours: number
  readonly path: readonly string[]
}

export class MapService {
  private readonly maps: MapRepository
  private readonly now: () => Date
  private readonly onDiscover: ((event: MapDiscoveryEvent) => void) | undefined

  constructor(options: MapServiceOptions) {
    this.maps = options.maps
    this.now = options.now ?? (() => new Date())
    this.onDiscover = options.onDiscover
  }

  listWorldMaps(worldId: WorldId): WorldMap[] {
    return this.maps.listWorldMaps(worldId)
  }

  /** Renderer-safe map list with template display names and dimensions. */
  summaries(worldId: WorldId): MapSummary[] {
    return this.maps.listWorldMaps(worldId).map((map) => {
      const template = this.maps.getTemplate(map.templateId, map.templateVersion)
      const catalog =
        mapCatalog[map.templateId as keyof typeof mapCatalog] ?? undefined
      return MapSummarySchema.parse({
        id: map.id,
        templateId: map.templateId,
        templateVersion: map.templateVersion,
        level: map.level,
        parentMapId: map.parentMapId,
        partyNodeId: map.partyNodeId,
        width: template?.width ?? catalog?.width ?? 1000,
        height: template?.height ?? catalog?.height ?? 800,
        nameRu: template?.nameRu || catalog?.nameRu || map.templateId,
        nameEn: template?.nameEn || catalog?.nameEn || map.templateId
      })
    })
  }

  getTemplateForMap(worldId: WorldId, mapId: string): MapTemplate | null {
    const map = this.getMap(worldId, mapId)
    return this.maps.getTemplate(map.templateId, map.templateVersion)
  }

  getMap(worldId: WorldId, mapId: string): WorldMap {
    const map = this.maps.getWorldMap(worldId, mapId)
    if (map === null) {
      throw new MapServiceError('map-not-found', `Unknown map ${mapId}.`)
    }
    return map
  }

  getNode(worldId: WorldId, mapId: string, nodeId: string): MapNode {
    const node = this.maps.getNode(worldId, mapId, nodeId)
    if (node === null) {
      throw new MapServiceError('node-not-found', `Unknown map node ${nodeId}.`)
    }
    return node
  }

  /** Player projection: discovered nodes, roads between them, visible merchants. */
  playerView(worldId: WorldId, mapId: string): MapView {
    const map = this.getMap(worldId, mapId)
    const nodes = this.maps.listNodes(worldId, mapId)
    const visible = new Set(nodes.map((node) => node.id))
    const edges = this.maps
      .listEdges(worldId, mapId)
      .filter(
        (edge) =>
          edge.discovered ||
          (visible.has(edge.fromNodeId) && visible.has(edge.toNodeId))
      )
    const merchants = this.enrichMerchants(
      worldId,
      mapId,
      this.maps.listMerchants(worldId, mapId).filter((merchant) => visible.has(merchant.nodeId))
    )
    return MapViewSchema.parse({ map, nodes, edges, merchants })
  }

  /** GM projection: every node, edge and merchant. Never send to the renderer. */
  gmView(worldId: WorldId, mapId: string): MapView {
    const map = this.getMap(worldId, mapId)
    return MapViewSchema.parse({
      map,
      nodes: this.maps.listNodes(worldId, mapId, { includeHidden: true }),
      edges: this.maps.listEdges(worldId, mapId),
      merchants: this.enrichMerchants(worldId, mapId, this.maps.listMerchants(worldId, mapId))
    })
  }

  shortestPath(worldId: WorldId, mapId: string, fromNodeId: string, toNodeId: string): MapPath {
    this.getMap(worldId, mapId)
    const nodes = this.maps.listNodes(worldId, mapId, { includeHidden: true })
    const nodeIds = new Set(nodes.map((node) => node.id))
    if (!nodeIds.has(fromNodeId)) {
      throw new MapServiceError('node-not-found', `Unknown map node ${fromNodeId}.`)
    }
    if (!nodeIds.has(toNodeId)) {
      throw new MapServiceError('node-not-found', `Unknown map node ${toNodeId}.`)
    }
    if (fromNodeId === toNodeId) {
      return MapPathSchema.parse({
        fromNodeId,
        toNodeId,
        nodeIds: [fromNodeId],
        distanceKm: 0,
        travelHours: 0
      })
    }

    const adjacency = new Map<string, MapEdge[]>()
    for (const node of nodes) adjacency.set(node.id, [])
    for (const edge of this.maps.listEdges(worldId, mapId)) {
      adjacency.get(edge.fromNodeId)?.push(edge)
      adjacency.get(edge.toNodeId)?.push(edge)
    }

    const best = new Map<string, PathState>()
    best.set(fromNodeId, {
      nodeId: fromNodeId,
      distanceKm: 0,
      travelHours: 0,
      path: [fromNodeId]
    })
    const unvisited = new Set(nodeIds)
    while (unvisited.size > 0) {
      let current: PathState | null = null
      for (const nodeId of unvisited) {
        const candidate = best.get(nodeId)
        if (candidate === undefined) continue
        if (
          current === null ||
          candidate.distanceKm < current.distanceKm ||
          (candidate.distanceKm === current.distanceKm &&
            candidate.travelHours < current.travelHours)
        ) {
          current = candidate
        }
      }
      if (current === null) break
      unvisited.delete(current.nodeId)
      if (current.nodeId === toNodeId) break

      for (const edge of adjacency.get(current.nodeId) ?? []) {
        const nextId =
          edge.fromNodeId === current.nodeId ? edge.toNodeId : edge.fromNodeId
        if (unvisited.has(nextId) === false) continue
        const nextDistance = current.distanceKm + edge.distanceKm
        const nextHours = current.travelHours + edge.travelHours
        const existing = best.get(nextId)
        if (
          existing === undefined ||
          nextDistance < existing.distanceKm ||
          (nextDistance === existing.distanceKm && nextHours < existing.travelHours)
        ) {
          best.set(nextId, {
            nodeId: nextId,
            distanceKm: nextDistance,
            travelHours: nextHours,
            path: [...current.path, nextId]
          })
        }
      }
    }

    const result = best.get(toNodeId)
    if (result === undefined) {
      throw new MapServiceError(
        'unreachable-node',
        `No road from ${fromNodeId} to ${toNodeId}.`
      )
    }
    return MapPathSchema.parse({
      fromNodeId,
      toNodeId,
      nodeIds: result.path,
      distanceKm: Math.round(result.distanceKm * 100) / 100,
      travelHours: Math.round(result.travelHours * 100) / 100
    })
  }

  travelTime(worldId: WorldId, mapId: string, fromNodeId: string, toNodeId: string): MapPath {
    return this.shortestPath(worldId, mapId, fromNodeId, toNodeId)
  }

  /**
   * Engine-owned discovery. A city node is reachable when the party is in that
   * city; a region node must be within `REGION_DISCOVERY_RADIUS` of the party.
   */
  discoverNode(
    worldId: WorldId,
    mapId: string,
    nodeId: string,
    source: MapSource,
    at = this.now().toISOString()
  ): DiscoverNodeResult {
    const parsedSource = source
    if (parsedSource !== 'ai' && parsedSource !== 'player' && parsedSource !== 'engine') {
      throw new MapServiceError('invalid-source', 'Discovery source must be ai, player or engine.')
    }

    const map = this.getMap(worldId, mapId)
    const node = this.getNode(worldId, mapId, nodeId)
    if (node.visibility === 'discovered') {
      return { node, alreadyDiscovered: true }
    }
    if (map.partyNodeId === null) {
      throw new MapServiceError('party-not-in-map', 'The party has no map marker.')
    }
    const party = this.getNode(worldId, mapId, map.partyNodeId)

    if (map.level !== 'city') {
      const distance = Math.hypot(party.x - node.x, party.y - node.y)
      if (distance > REGION_DISCOVERY_RADIUS) {
        throw new MapServiceError(
          'out-of-range',
          `Node ${nodeId} is outside the discovery radius.`
        )
      }
    }

    try {
      const updated = this.maps.discoverNode(worldId, mapId, nodeId, parsedSource, at)
      this.onDiscover?.({
        worldId,
        mapId,
        nodeId: updated.id,
        source: parsedSource,
        at
      })
      return { node: updated, alreadyDiscovered: false }
    } catch (error: unknown) {
      throw new MapServiceError('storage-failed', 'Could not persist discovery.', {
        cause: error
      })
    }
  }

  private enrichMerchants(
    worldId: WorldId,
    mapId: string,
    merchants: readonly MapMerchant[]
  ): MapMerchant[] {
    const map = this.getMap(worldId, mapId)
    const template = this.maps.getTemplate(map.templateId, map.templateVersion)
    return merchants.map((merchant) => {
      const slot = template?.data.merchants.find(
        (entry) => entry.slotId === merchant.templateSlotId
      )
      return {
        ...merchant,
        tradeMerchantId: merchant.tradeMerchantId ?? slot?.tradeMerchantId ?? null,
        nameRu: slot?.nameRu || merchant.templateSlotId,
        nameEn: slot?.nameEn || merchant.templateSlotId
      }
    })
  }
}

export function createMapService(options: MapServiceOptions): MapService {
  return new MapService(options)
}
