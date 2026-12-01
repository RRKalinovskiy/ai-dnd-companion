import portTemplateJson from '@content/maps/valcaia-port.template.json'
import regionTemplateJson from '@content/maps/valcaia-region.template.json'
import villageTemplateJson from '@content/maps/valcaia-village.template.json'
import westTemplateJson from '@content/maps/valcaia-west.template.json'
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
  initializeWorld(worldId: WorldId, mapTemplateId?: string): void
}

export interface MapBootstrapServiceOptions {
  readonly maps: MapRepository
  /** Test/content override; defaults to the bundled Valcaia templates. */
  readonly templates?: readonly MapTemplate[]
}

const DEFAULT_TEMPLATES: readonly MapTemplate[] = [
  MapTemplateSchema.parse(regionTemplateJson),
  MapTemplateSchema.parse(westTemplateJson),
  MapTemplateSchema.parse(portTemplateJson),
  MapTemplateSchema.parse(villageTemplateJson)
]

interface MapStart {
  readonly regionTemplate: string
  readonly partyNode: string
  readonly cityTemplate: string
  readonly cityEntrance: string
}

const MAP_STARTS: Readonly<Record<string, MapStart>> = {
  'valcaia-region': {
    regionTemplate: 'valcaia-region',
    partyNode: 'n-burg-1',
    cityTemplate: 'valcaia-port',
    cityEntrance: 'entrance'
  },
  'valcaia-west': {
    regionTemplate: 'valcaia-west',
    partyNode: 'n-burg-59',
    cityTemplate: 'valcaia-village',
    cityEntrance: 'entrance'
  }
}

export const DEFAULT_MAP_TEMPLATE_ID = 'valcaia-region'

export class MapBootstrapService implements MapBootstrapPort {
  private readonly maps: MapRepository
  private readonly templates: readonly MapTemplate[]

  constructor(options: MapBootstrapServiceOptions) {
    this.maps = options.maps
    this.templates = options.templates ?? DEFAULT_TEMPLATES
  }

  initializeWorld(worldId: WorldId, mapTemplateId = DEFAULT_MAP_TEMPLATE_ID): void {
    const campaignId = WorldIdSchema.parse(worldId)
    const start = MAP_STARTS[mapTemplateId] ?? MAP_STARTS[DEFAULT_MAP_TEMPLATE_ID]!
    const region = this.requireTemplate(start.regionTemplate)
    this.maps.upsertTemplate(region)
    const regionMap = this.maps.copyTemplate({
      campaignId,
      templateId: region.id,
      templateVersion: region.version,
      variantSeed: `${campaignId}:${region.id}`,
      partyTemplateNodeId: start.partyNode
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

    const city = this.requireTemplate(start.cityTemplate)
    this.maps.upsertTemplate(city)
    const cityMap = this.maps.copyTemplate({
      campaignId,
      templateId: city.id,
      templateVersion: city.version,
      variantSeed: `${campaignId}:${city.id}`,
      parentMapId: regionMap.id,
      partyTemplateNodeId: start.cityEntrance
    })

    // Public city locations are common knowledge once the party is inside.
    // Secret cellars and encounters stay hidden until play reveals them.
    const cityNodes = this.maps.listNodes(campaignId, cityMap.id, { includeHidden: true })
    for (const node of cityNodes) {
      const templateNodeId = node.templateNodeId ?? ''
      if (
        node.visibility === 'hidden' &&
        node.kind !== 'encounter' &&
        !templateNodeId.startsWith('hidden-')
      ) {
        this.maps.discoverNode(campaignId, cityMap.id, node.id, 'template')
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
