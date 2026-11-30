import type { MapNode } from '@shared/map'
import type { WorldId } from '@shared/world'

import { MapServiceError, type MapService } from './mapService'

/**
 * Builds the compact map brief for the AI master.
 *
 * Only the player projection is used: hidden nodes never enter the prompt.
 * Distances are precomputed by `MapService`, so the model receives facts and
 * never does travel arithmetic itself.
 */
export interface MapBrief {
  readonly mapId: string
  readonly partyNodeId: string | null
  readonly text: string
  readonly estimatedTokens: number
}

export interface MapContextServiceOptions {
  readonly maps: MapService
  /** Hard cap for the map section; the default leaves room for the rest. */
  readonly maxTokens?: number
}

const DEFAULT_MAX_TOKENS = 1_200
const MAX_SETTLEMENTS = 5
const MAX_POIS = 6
const MAX_MERCHANTS = 4
const MAX_ROUTES = 4
const MAX_LORE_CHARS = 600

function clip(value: string, limit: number): string {
  const normalized = value.replace(/\s+/g, ' ').trim()
  return normalized.length <= limit ? normalized : `${normalized.slice(0, limit - 1)}…`
}

function nodeLabel(node: MapNode): string {
  return `${node.nameRu} (${node.nameEn})`
}

export class MapContextService {
  private readonly maps: MapService
  private readonly maxTokens: number

  constructor(options: MapContextServiceOptions) {
    this.maps = options.maps
    this.maxTokens = options.maxTokens ?? DEFAULT_MAX_TOKENS
  }

  brief(worldId: WorldId): MapBrief | null {
    const summaries = this.maps.summaries(worldId)
    const region = summaries.find((summary) => summary.level === 'region')
    if (region === undefined) return null
    const view = this.maps.playerView(worldId, region.id)
    const template = this.maps.getTemplateForMap(worldId, region.id)
    const party = view.nodes.find((node) => node.id === view.map.partyNodeId) ?? null

    const allSettlements = view.nodes.filter((node) => node.kind === 'settlement')
    const ranked = allSettlements
      .filter((node) => node.id !== party?.id)
      .map((node) => {
        try {
          return { node, path: this.maps.shortestPath(worldId, region.id, party?.id ?? node.id, node.id) }
        } catch (error: unknown) {
          if (error instanceof MapServiceError) return { node, path: null }
          throw error
        }
      })
      .sort((left, right) => {
        const leftDistance = left.path?.distanceKm ?? Number.POSITIVE_INFINITY
        const rightDistance = right.path?.distanceKm ?? Number.POSITIVE_INFINITY
        return leftDistance - rightDistance
      })
    const settlements = [
      ...(party === null ? [] : [party]),
      ...ranked.slice(0, party === null ? MAX_SETTLEMENTS : MAX_SETTLEMENTS - 1).map((entry) => entry.node)
    ]
    const pois = view.nodes
      .filter((node) => node.kind !== 'settlement' && node.kind !== 'entrance')
      .slice(0, MAX_POIS)
    const merchants = view.merchants.slice(0, MAX_MERCHANTS)

    const lines: string[] = []
    lines.push(`КАРТА РЕГИОНА: ${region.nameRu} (${region.nameEn}), id=${region.id}.`)
    if (template !== null && template.data.lore.length > 0) {
      lines.push(`ЛОР: ${clip(template.data.lore, MAX_LORE_CHARS)}`)
    }
    lines.push(
      party === null
        ? 'ОТРЯД: маркер на карте не выставлен.'
        : `ОТРЯД: ${nodeLabel(party)}, id=${party.id}.`
    )

    if (settlements.length > 0) {
      lines.push(
        `ИЗВЕСТНЫЕ ПОСЕЛЕНИЯ: ${settlements
          .map((node) => `${nodeLabel(node)} id=${node.id}`)
          .join('; ')}.`
      )
    } else {
      lines.push('ИЗВЕСТНЫЕ ПОСЕЛЕНИЯ: пока нет.')
    }

    if (pois.length > 0) {
      lines.push(
        `ОТКРЫТЫЕ МЕСТА: ${pois
          .map((node) => `${nodeLabel(node)} [${node.kind}] id=${node.id}`)
          .join('; ')}.`
      )
    }

    if (merchants.length > 0) {
      lines.push(
        `ТОРГОВЦЫ: ${merchants
          .map((merchant) => `${merchant.templateSlotId} (${merchant.rarity}) node=${merchant.nodeId}`)
          .join('; ')}.`
      )
    }

    if (party !== null) {
      const routes: string[] = []
      for (const settlement of settlements) {
        if (settlement.id === party.id) continue
        try {
          const path = this.maps.shortestPath(worldId, region.id, party.id, settlement.id)
          routes.push(
            `${settlement.nameEn}: ${path.distanceKm} км, ${path.travelHours} ч`
          )
        } catch (error: unknown) {
          if (error instanceof MapServiceError) continue
          throw error
        }
        if (routes.length >= MAX_ROUTES) break
      }
      if (routes.length > 0) lines.push(`РАССТОЯНИЯ: ${routes.join('; ')}.`)
    }

    lines.push('ПРАВИЛО: не открывай скрытые точки и не придумывай расстояния.')
    let text = lines.join('\n')
    while (Math.ceil(text.length / 3) > this.maxTokens && text.length > 200) {
      text = `${text.slice(0, Math.max(200, text.length - 120)).trimEnd()}…`
    }

    return {
      mapId: region.id,
      partyNodeId: party?.id ?? null,
      text,
      estimatedTokens: Math.ceil(text.length / 3)
    }
  }
}

export function createMapContextService(
  options: MapContextServiceOptions
): MapContextService {
  return new MapContextService(options)
}
