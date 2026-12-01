import { findMapPack, DEFAULT_MAP_PACK_ID } from '@content/mapPacks'
import { bundledMapTemplates } from '@content/mapTemplates'
import type { MapTemplate } from '@shared/map'
import { WorldIdSchema, type WorldId } from '@shared/world'
import type { MapRepository } from '@storage/mapRepository'

/**
 * Creates the region and linked city/village maps when a world is created.
 *
 * Templates are content, not runtime generation. A city ref is copied once per
 * distinct template and shared by every settlement that points at it; the node
 * -> map link is derived at read time from `cityTemplateId`. Copying is
 * idempotent, so a retry after a partial failure does not duplicate rows.
 */
export interface MapBootstrapPort {
  initializeWorld(worldId: WorldId, mapTemplateId?: string): void
}

export interface MapBootstrapServiceOptions {
  readonly maps: MapRepository
  /** Test/content override; defaults to the bundled templates. */
  readonly templates?: readonly MapTemplate[]
}

const DEFAULT_TEMPLATES: readonly MapTemplate[] = bundledMapTemplates

export const DEFAULT_MAP_TEMPLATE_ID = DEFAULT_MAP_PACK_ID

export class MapBootstrapService implements MapBootstrapPort {
  private readonly maps: MapRepository
  private readonly templates: readonly MapTemplate[]

  constructor(options: MapBootstrapServiceOptions) {
    this.maps = options.maps
    this.templates = options.templates ?? DEFAULT_TEMPLATES
  }

  initializeWorld(worldId: WorldId, mapTemplateId = DEFAULT_MAP_TEMPLATE_ID): void {
    const campaignId = WorldIdSchema.parse(worldId)
    const pack =
      findMapPack(mapTemplateId) ?? findMapPack(DEFAULT_MAP_PACK_ID)!
    const region = this.requireTemplate(pack.regionTemplateId)
    this.maps.upsertTemplate(region)

    const partyTemplateNodeId = this.resolvePartyNode(region, pack.startNodeId)
    const regionMap = this.maps.copyTemplate({
      campaignId,
      templateId: region.id,
      templateVersion: region.version,
      variantSeed: `${campaignId}:${region.id}`,
      partyTemplateNodeId
    })

    // Settlements are known geography; POIs, resources and encounters remain
    // hidden until the party actually discovers them.
    const regionNodes = this.maps.listNodes(campaignId, regionMap.id, {
      includeHidden: true
    })
    for (const node of regionNodes) {
      if (node.kind === 'settlement' && node.visibility === 'hidden') {
        this.maps.discoverNode(campaignId, regionMap.id, node.id, 'template')
      }
    }

    const cityRefs = this.collectCityRefs(region)
    if (cityRefs.size === 0) {
      cityRefs.set(pack.fallbackCityTemplateId, pack.fallbackCityEntranceId)
    }

    for (const [cityTemplateId, entranceId] of cityRefs) {
      const city = this.requireTemplate(cityTemplateId)
      this.maps.upsertTemplate(city)
      const cityMap = this.maps.copyTemplate({
        campaignId,
        templateId: city.id,
        templateVersion: city.version,
        variantSeed: `${campaignId}:${city.id}`,
        parentMapId: regionMap.id,
        partyTemplateNodeId: entranceId
      })
      this.discoverPublicCityNodes(campaignId, cityMap.id)
    }
  }

  private resolvePartyNode(region: MapTemplate, preferred: string): string {
    const settlements = region.data.nodes.filter((node) => node.kind === 'settlement')
    if (settlements.some((node) => node.id === preferred)) return preferred
    return settlements[0]?.id ?? preferred
  }

  private collectCityRefs(region: MapTemplate): Map<string, string> {
    const refs = new Map<string, string>()
    for (const node of region.data.nodes) {
      if (node.kind !== 'settlement' || node.cityTemplateId === undefined) continue
      if (!refs.has(node.cityTemplateId)) {
        refs.set(node.cityTemplateId, node.cityEntranceId ?? 'entrance')
      }
    }
    return refs
  }

  private discoverPublicCityNodes(campaignId: WorldId, cityMapId: string): void {
    // Public city locations are common knowledge once the party is inside.
    // Secret cellars and encounters stay hidden until play reveals them.
    const cityNodes = this.maps.listNodes(campaignId, cityMapId, { includeHidden: true })
    for (const node of cityNodes) {
      const templateNodeId = node.templateNodeId ?? ''
      if (
        node.visibility === 'hidden' &&
        node.kind !== 'encounter' &&
        !templateNodeId.startsWith('hidden-')
      ) {
        this.maps.discoverNode(campaignId, cityMapId, node.id, 'template')
      }
    }
  }

  private requireTemplate(id: string): MapTemplate {
    const template = this.templates.find((entry) => entry.id === id)
    if (template === undefined) {
      throw new Error(`Missing bundled map template ${id}.`)
    }
    return template
  }
}

export function createMapBootstrapService(
  options: MapBootstrapServiceOptions
): MapBootstrapService {
  return new MapBootstrapService(options)
}
