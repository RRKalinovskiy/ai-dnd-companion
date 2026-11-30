import { randomUUID } from 'node:crypto'

import type { MapMerchant, MapNode, MapTemplate } from '@shared/map'
import { MapDirectiveSchema, type MapDirective } from '@shared/mapDirective'
import type { WorldId } from '@shared/world'
import type { MapRepository } from '@storage/mapRepository'

import { MapServiceError, type MapService } from './mapService'

/**
 * Applies typed AI map directives.
 *
 * The model never supplies geometry, ids, visibility or timestamps. This service
 * validates the directive, checks map/node/parent scope, derives coordinates
 * from the parent plus a deterministic id offset, clamps them to the template
 * and writes through the repository inside one transaction.
 */
export type MapDirectiveErrorCode =
  | 'invalid-directive'
  | 'map-not-found'
  | 'node-not-found'
  | 'parent-not-found'
  | 'template-not-found'
  | 'out-of-bounds'
  | 'reveal-rejected'
  | 'storage-failed'

export class MapDirectiveError extends Error {
  readonly code: MapDirectiveErrorCode

  constructor(code: MapDirectiveErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'MapDirectiveError'
    this.code = code
  }
}

export interface MapPointRevealReceipt {
  readonly type: 'map.point.reveal'
  readonly mapId: string
  readonly node: MapNode
  readonly alreadyDiscovered: boolean
}

export interface MapPointCreateReceipt {
  readonly type: 'map.point.create'
  readonly mapId: string
  readonly node: MapNode
}

export interface MapMerchantUpsertReceipt {
  readonly type: 'map.merchant.upsert'
  readonly mapId: string
  readonly merchant: MapMerchant
}

export interface MapNodeUpdateReceipt {
  readonly type: 'map.node.update'
  readonly mapId: string
  readonly node: MapNode
}

export type MapDirectiveReceipt =
  | MapPointRevealReceipt
  | MapPointCreateReceipt
  | MapMerchantUpsertReceipt
  | MapNodeUpdateReceipt

export interface MapDirectiveServiceOptions {
  readonly maps: MapService
  readonly mapRepo: MapRepository
  readonly now?: () => Date
}

const POINT_MARGIN = 8
const MIN_OFFSET = 12
const MAX_OFFSET = 36

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.min(Math.max(value, min), max)
}

/** Keeps a derived coordinate inside a template of any positive size. */
function clampCoordinate(value: number, size: number): number {
  const margin = Math.min(POINT_MARGIN, size / 2)
  return clamp(value, margin, size - margin)
}

/** Stable host-side jitter so two points with the same parent do not overlap. */
function offsetFromId(id: string): { readonly dx: number; readonly dy: number } {
  let hash = 0
  for (const char of id) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  }
  return {
    dx: MIN_OFFSET + (hash % (MAX_OFFSET - MIN_OFFSET + 1)),
    dy: MIN_OFFSET + ((hash >>> 8) % (MAX_OFFSET - MIN_OFFSET + 1))
  }
}

export class MapDirectiveService {
  private readonly maps: MapService
  private readonly mapRepo: MapRepository
  private readonly now: () => Date

  constructor(options: MapDirectiveServiceOptions) {
    this.maps = options.maps
    this.mapRepo = options.mapRepo
    this.now = options.now ?? (() => new Date())
  }

  apply(worldId: WorldId, directive: MapDirective): MapDirectiveReceipt {
    const parsed = MapDirectiveSchema.safeParse(directive)
    if (!parsed.success) {
      throw new MapDirectiveError('invalid-directive', 'Invalid map directive.', {
        cause: parsed.error
      })
    }

    try {
      return this.mapRepo.transaction(() => this.applyParsed(worldId, parsed.data))
    } catch (error: unknown) {
      if (error instanceof MapDirectiveError) throw error
      throw new MapDirectiveError('storage-failed', 'Could not apply map directive.', {
        cause: error
      })
    }
  }

  private applyParsed(worldId: WorldId, directive: MapDirective): MapDirectiveReceipt {
    switch (directive.type) {
      case 'map.point.reveal':
        return this.reveal(worldId, directive)
      case 'map.point.create':
        return this.create(worldId, directive)
      case 'map.merchant.upsert':
        return this.upsertMerchant(worldId, directive)
      case 'map.node.update':
        return this.updateNode(worldId, directive)
    }
  }

  private reveal(
    worldId: WorldId,
    directive: Extract<MapDirective, { type: 'map.point.reveal' }>
  ): MapPointRevealReceipt {
    try {
      const result = this.maps.discoverNode(
        worldId,
        directive.mapId,
        directive.nodeId,
        'ai',
        this.now().toISOString()
      )
      return {
        type: directive.type,
        mapId: directive.mapId,
        node: result.node,
        alreadyDiscovered: result.alreadyDiscovered
      }
    } catch (error: unknown) {
      throw this.translate(error, 'reveal-rejected')
    }
  }

  private create(
    worldId: WorldId,
    directive: Extract<MapDirective, { type: 'map.point.create' }>
  ): MapPointCreateReceipt {
    const parent = this.requireNode(
      worldId,
      directive.mapId,
      directive.parentNodeId,
      'parent-not-found'
    )
    const template = this.requireTemplate(worldId, directive.mapId)
    if (parent.x > template.width || parent.y > template.height) {
      throw new MapDirectiveError(
        'out-of-bounds',
        `Parent node ${parent.id} is outside template ${template.id} bounds.`
      )
    }

    const id = randomUUID()
    const offset = offsetFromId(id)
    const node = this.mapRepo.createNode({
      campaignId: worldId,
      mapId: directive.mapId,
      id,
      kind: directive.kind,
      x: clampCoordinate(parent.x + offset.dx, template.width),
      y: clampCoordinate(parent.y + offset.dy, template.height),
      nameRu: directive.nameRu,
      nameEn: directive.nameEn,
      description: directive.description ?? '',
      visibility: 'discovered',
      discoveredAt: this.now().toISOString(),
      source: 'ai',
      rarity: directive.rarity ?? 'common',
      templateNodeId: null,
      slotId: null
    })
    return { type: directive.type, mapId: directive.mapId, node }
  }

  private upsertMerchant(
    worldId: WorldId,
    directive: Extract<MapDirective, { type: 'map.merchant.upsert' }>
  ): MapMerchantUpsertReceipt {
    this.requireNode(worldId, directive.mapId, directive.nodeId, 'node-not-found')
    const merchant = this.mapRepo.upsertMerchant({
      campaignId: worldId,
      mapId: directive.mapId,
      nodeId: directive.nodeId,
      templateSlotId: directive.slotId,
      tier: directive.tier,
      rarity: directive.rarity
    })
    return { type: directive.type, mapId: directive.mapId, merchant }
  }

  private updateNode(
    worldId: WorldId,
    directive: Extract<MapDirective, { type: 'map.node.update' }>
  ): MapNodeUpdateReceipt {
    this.requireNode(worldId, directive.mapId, directive.nodeId, 'node-not-found')
    const node = this.mapRepo.updateNodeDescription(
      worldId,
      directive.mapId,
      directive.nodeId,
      directive.description
    )
    return { type: directive.type, mapId: directive.mapId, node }
  }

  private requireTemplate(worldId: WorldId, mapId: string): MapTemplate {
    try {
      const template = this.maps.getTemplateForMap(worldId, mapId)
      if (template === null) {
        throw new MapDirectiveError(
          'template-not-found',
          `Map ${mapId} has no template copy.`
        )
      }
      return template
    } catch (error: unknown) {
      throw this.translate(error, 'template-not-found')
    }
  }

  private requireNode(
    worldId: WorldId,
    mapId: string,
    nodeId: string,
    missingCode: 'node-not-found' | 'parent-not-found'
  ): MapNode {
    try {
      return this.maps.getNode(worldId, mapId, nodeId)
    } catch (error: unknown) {
      if (error instanceof MapServiceError) {
        if (error.code === 'map-not-found') {
          throw new MapDirectiveError('map-not-found', error.message, { cause: error })
        }
        if (error.code === 'node-not-found') {
          throw new MapDirectiveError(missingCode, error.message, { cause: error })
        }
      }
      throw this.translate(error, 'storage-failed')
    }
  }

  private translate(error: unknown, fallback: MapDirectiveErrorCode): MapDirectiveError {
    if (error instanceof MapDirectiveError) return error
    if (error instanceof MapServiceError) {
      switch (error.code) {
        case 'map-not-found':
          return new MapDirectiveError('map-not-found', error.message, { cause: error })
        case 'node-not-found':
          return new MapDirectiveError('node-not-found', error.message, { cause: error })
        case 'party-not-in-map':
        case 'out-of-range':
          return new MapDirectiveError('reveal-rejected', error.message, { cause: error })
        default:
          return new MapDirectiveError(fallback, error.message, { cause: error })
      }
    }
    return new MapDirectiveError(fallback, 'Map directive failed.', { cause: error })
  }
}

export function createMapDirectiveService(
  options: MapDirectiveServiceOptions
): MapDirectiveService {
  return new MapDirectiveService(options)
}
