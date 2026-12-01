import { travelingMerchant } from '@content/tradeGoods'
import type { MapMerchant, MapNode } from '@shared/map'
import type { WorldId } from '@shared/world'
import type { MapRepository } from '@storage/mapRepository'
import type { NpcRepository } from '@storage/types'

import { MapServiceError, type MapService } from './mapService'

/**
 * Links map merchant slots to NPC cards and the existing trade engine.
 *
 * The map owns placement, tier and rarity; the NPC card owns the person; stock
 * and prices stay in the trade engine. A repeated call returns the same NPC and
 * never creates a second card for the same merchant slot.
 */
export type MapMerchantErrorCode =
  | 'map-not-found'
  | 'merchant-not-found'
  | 'node-not-found'
  | 'storage-failed'

export class MapMerchantError extends Error {
  readonly code: MapMerchantErrorCode

  constructor(code: MapMerchantErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'MapMerchantError'
    this.code = code
  }
}

export interface MapMerchantServiceOptions {
  readonly maps: MapService
  readonly mapRepo: MapRepository
  readonly npcs: NpcRepository
  readonly now?: () => Date
}

export interface EnsureMerchantNpcResult {
  readonly merchant: MapMerchant
  readonly npcId: string
  readonly tradeMerchantId: string | null
}

/** Authored slots that already have a trade-engine merchant definition. */
const SLOT_TRADE_MERCHANT_IDS: Readonly<Record<string, string>> = {
  'slot-mirta': travelingMerchant.id
}

export class MapMerchantService {
  private readonly maps: MapService
  private readonly mapRepo: MapRepository
  private readonly npcs: NpcRepository
  private readonly now: () => Date

  constructor(options: MapMerchantServiceOptions) {
    this.maps = options.maps
    this.mapRepo = options.mapRepo
    this.npcs = options.npcs
    this.now = options.now ?? (() => new Date())
  }

  /** Player projection only: hidden merchant nodes are not listed. */
  list(worldId: WorldId, mapId: string): MapMerchant[] {
    try {
      return this.maps.playerView(worldId, mapId).merchants
    } catch (error: unknown) {
      if (error instanceof MapServiceError && error.code === 'map-not-found') {
        throw new MapMerchantError('map-not-found', error.message, { cause: error })
      }
      throw new MapMerchantError('storage-failed', 'Could not read map merchants.', {
        cause: error
      })
    }
  }

  ensureNpc(worldId: WorldId, mapId: string, merchantId: string): EnsureMerchantNpcResult {
    const merchant = this.mapRepo.getMerchant(worldId, mapId, merchantId)
    if (merchant === null) {
      throw new MapMerchantError('merchant-not-found', `Unknown map merchant ${merchantId}.`)
    }
    if (merchant.npcId !== null) {
      return {
        merchant,
        npcId: merchant.npcId,
        tradeMerchantId: merchant.tradeMerchantId
      }
    }

    const node = this.requireNode(worldId, mapId, merchant.nodeId)
    const template = this.maps.getTemplateForMap(worldId, mapId)
    const slot = template?.data.merchants.find(
      (entry) => entry.slotId === merchant.templateSlotId
    )
    const nameRu = slot?.nameRu ?? merchant.templateSlotId
    const nameEn = slot?.nameEn ?? merchant.templateSlotId
    const tradeMerchantId =
      slot?.tradeMerchantId ?? SLOT_TRADE_MERCHANT_IDS[merchant.templateSlotId] ?? null
    const lastVisitAt = this.now().toISOString()

    try {
      return this.mapRepo.transaction(() => {
        const npc = this.npcs.upsert({
          /* Deterministic per copied merchant row, so a lost link still cannot duplicate. */
          id: `npc-${merchant.id}`,
          name: nameRu,
          role: 'Торговец',
          faction: '',
          location: node.nameRu,
          goals: [],
          fears: [],
          notes: `Торговец на карте «${node.nameRu}» (${nameEn}). Слот: ${merchant.templateSlotId}. Качество: ${merchant.tier}, редкость: ${merchant.rarity}.`
        })
        const linked = this.mapRepo.upsertMerchant({
          campaignId: worldId,
          mapId,
          nodeId: merchant.nodeId,
          templateSlotId: merchant.templateSlotId,
          tier: merchant.tier,
          rarity: merchant.rarity,
          npcId: npc.id,
          tradeMerchantId,
          lastVisitAt
        })
        return {
          merchant: linked,
          npcId: npc.id,
          tradeMerchantId: linked.tradeMerchantId
        }
      })
    } catch (error: unknown) {
      if (error instanceof MapMerchantError) throw error
      throw new MapMerchantError('storage-failed', 'Could not link merchant to an NPC.', {
        cause: error
      })
    }
  }

  private requireNode(worldId: WorldId, mapId: string, nodeId: string): MapNode {
    try {
      return this.maps.getNode(worldId, mapId, nodeId)
    } catch (error: unknown) {
      if (error instanceof MapServiceError) {
        if (error.code === 'map-not-found') {
          throw new MapMerchantError('map-not-found', error.message, { cause: error })
        }
        if (error.code === 'node-not-found') {
          throw new MapMerchantError('node-not-found', error.message, { cause: error })
        }
      }
      throw new MapMerchantError('storage-failed', 'Could not read the merchant node.', {
        cause: error
      })
    }
  }
}

export function createMapMerchantService(
  options: MapMerchantServiceOptions
): MapMerchantService {
  return new MapMerchantService(options)
}
