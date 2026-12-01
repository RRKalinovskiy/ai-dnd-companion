import type { MapNode, MapSummary } from '@shared/map'

/** Screen-space transform for the map image. */
export interface MapTransform {
  zoom: number
  x: number
  y: number
}

export interface ViewportSize {
  width: number
  height: number
}

export interface MapSize {
  width: number
  height: number
}

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 2
const SETTLEMENT_LABEL_ZOOM = 0.45
const DENSE_SETTLEMENT_LABEL_ZOOM = 1
const POI_REVEAL_ZOOM = 0.55
const POI_LABEL_ZOOM = 0.8

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function clampTransform(
  transform: MapTransform,
  viewport: ViewportSize,
  map: MapSize
): MapTransform {
  const zoom = clamp(transform.zoom, MIN_ZOOM, MAX_ZOOM)
  const scaledWidth = map.width * zoom
  const scaledHeight = map.height * zoom
  return {
    zoom,
    x:
      scaledWidth <= viewport.width
        ? (viewport.width - scaledWidth) / 2
        : clamp(transform.x, viewport.width - scaledWidth, 0),
    y:
      scaledHeight <= viewport.height
        ? (viewport.height - scaledHeight) / 2
        : clamp(transform.y, viewport.height - scaledHeight, 0)
  }
}

export function fitMap(
  viewport: ViewportSize,
  map: MapSize,
  padding = 0.96
): MapTransform {
  const zoom = clamp(
    Math.min(viewport.width / map.width, viewport.height / map.height) * padding,
    MIN_ZOOM,
    MAX_ZOOM
  )
  return clampTransform(
    {
      zoom,
      x: (viewport.width - map.width * zoom) / 2,
      y: (viewport.height - map.height * zoom) / 2
    },
    viewport,
    map
  )
}

export function zoomAt(
  transform: MapTransform,
  viewport: ViewportSize,
  map: MapSize,
  nextZoom: number,
  anchor: { x: number; y: number }
): MapTransform {
  const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM)
  const mapX = (anchor.x - transform.x) / transform.zoom
  const mapY = (anchor.y - transform.y) / transform.zoom
  return clampTransform(
    { zoom, x: anchor.x - mapX * zoom, y: anchor.y - mapY * zoom },
    viewport,
    map
  )
}

export function panBy(
  transform: MapTransform,
  viewport: ViewportSize,
  map: MapSize,
  dx: number,
  dy: number
): MapTransform {
  return clampTransform(
    { ...transform, x: transform.x + dx, y: transform.y + dy },
    viewport,
    map
  )
}

export function nodeScreenPoint(
  node: Pick<MapNode, 'x' | 'y'>,
  transform: MapTransform
): { left: number; top: number } {
  return {
    left: node.x * transform.zoom + transform.x,
    top: node.y * transform.zoom + transform.y
  }
}

/**
 * Settlements and the party are always visible. POIs/resources/encounters
 * appear when the map is close enough; the selected node is always visible.
 */
export function isNodeVisible(
  node: Pick<MapNode, 'kind' | 'id'> & { rarity?: MapNode['rarity'] },
  zoom: number,
  selectedId: string | null = null,
  partyNodeId: string | null = null,
  dense = false
): boolean {
  if (node.id === selectedId || node.id === partyNodeId) return true
  if (node.kind === 'settlement') {
    // Large region maps start with capitals/cities only; every town and
    // village appears once the user zooms in.
    return !dense || zoom >= 0.45 || node.rarity !== 'common'
  }
  if (node.kind === 'entrance') return true
  return zoom >= POI_REVEAL_ZOOM
}

export function isNodeLabelVisible(
  node: Pick<MapNode, 'kind' | 'id'>,
  zoom: number,
  selectedId: string | null = null,
  partyNodeId: string | null = null,
  dense = false
): boolean {
  if (node.id === selectedId || node.id === partyNodeId) return true
  if (node.kind === 'settlement' || node.kind === 'entrance') {
    return zoom >= (dense ? DENSE_SETTLEMENT_LABEL_ZOOM : SETTLEMENT_LABEL_ZOOM)
  }
  return zoom >= POI_LABEL_ZOOM
}

export function pickName(
  node: Pick<MapNode, 'nameRu' | 'nameEn'>,
  locale: 'ru' | 'en'
): string {
  return locale === 'en' ? node.nameEn : node.nameRu
}

export function pickSummaryName(
  summary: Pick<MapSummary, 'nameRu' | 'nameEn'>,
  locale: 'ru' | 'en'
): string {
  return locale === 'en' ? summary.nameEn : summary.nameRu
}

export function nodeKindKey(
  kind: MapNode['kind']
): 'worldMap.type.settlement' | 'worldMap.type.poi' | 'worldMap.type.resource' | 'worldMap.type.encounter' | 'worldMap.type.entrance' | 'worldMap.type.merchant' {
  switch (kind) {
    case 'settlement':
      return 'worldMap.type.settlement'
    case 'resource':
      return 'worldMap.type.resource'
    case 'encounter':
      return 'worldMap.type.encounter'
    case 'entrance':
      return 'worldMap.type.entrance'
    case 'merchant':
      return 'worldMap.type.merchant'
    default:
      return 'worldMap.type.poi'
  }
}
