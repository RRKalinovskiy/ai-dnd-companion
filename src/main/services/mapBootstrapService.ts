import portTemplateJson from '@content/maps/valcaia-port.template.json'
import regionTemplateJson from '@content/maps/valcaia-region.template.json'
import villageTemplateJson from '@content/maps/valcaia-village.template.json'
import { MapTemplateSchema, type MapTemplate } from '@shared/map'
import { WorldIdSchema, type WorldId } from '@shared/world'
import type { MapRepository } from '@storage/mapRepository'

/**
 * Creates the first region and city maps when a world is created.
 *
 * Templates are content, not runtime generation. Copying is idempotent, so a
 * retry after a partial failure does not duplicate rows. The party starts in
 * Sariz (region template `n-burg-1`) and in the port city entrance.
 */
export interface MapBootstrapPort {
  initializeWorld(worldId: WorldId): void
}

export interface MapBootstrapServiceOptions {
  readonly maps: MapRepository
  /** Test/content override; defaults to the bundled Valcaia templates. */
  readonly templates?: readonly MapTemplate[]
}

const DEFAULT_TEMPLATES: readonly MapTemplate[] = [
  MapTemplateSchema.parse(regionTemplateJson),
  MapTemplateSchema.parse(portTemplateJson),
  MapTemplateSchema.parse(villageTemplateJson)
]

const START_REGION_TEMPLATE = 'valcaia-region'
const START_REGION_NODE = 'n-burg-1'
const START_CITY_TEMPLATE = 'valcaia-port'
const START_CITY_ENTRANCE = 'entrance'

export class MapBootstrapService implements MapBootstrapPort {
  private readonly maps: MapRepository
  private readonly templates: readonly MapTemplate[]

  constructor(options: MapBootstrapServiceOptions) {
    this.maps = options.maps
    this.templates = options.templates ?? DEFAULT_TEMPLATES
  }

  initializeWorld(worldId: WorldId): void {
    const campaignId = WorldIdSchema.parse(worldId)
    const region = this.requireTemplate(START_REGION_TEMPLATE)
    this.maps.upsertTemplate(region)
    const regionMap = this.maps.copyTemplate({
      campaignId,
      templateId: region.id,
      templateVersion: region.version,
      variantSeed: `${campaignId}:${region.id}`,
      partyTemplateNodeId: START_REGION_NODE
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

    const city = this.requireTemplate(START_CITY_TEMPLATE)
    this.maps.upsertTemplate(city)
    this.maps.copyTemplate({
      campaignId,
      templateId: city.id,
      templateVersion: city.version,
      variantSeed: `${campaignId}:${city.id}`,
      parentMapId: regionMap.id,
      partyTemplateNodeId: START_CITY_ENTRANCE
    })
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
