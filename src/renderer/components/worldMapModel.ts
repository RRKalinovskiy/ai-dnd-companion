/**
 * Demo world map model.
 *
 * The data comes from an Azgaar Fantasy Map Generator export: one static
 * background image plus a compact JSON of states and burgs. Nothing here is
 * persisted; the screen is a visual spike for the future world map feature.
 */
import mapJson from '../assets/azgaar-valcaia.json'

export interface WorldMapState {
  id: string
  name: string
  color: string
}

export interface WorldMapSettlement {
  id: string
  name: string
  x: number
  y: number
  stateId: string
  population: number
  capital: boolean
  port: boolean
  group: 'city' | 'town'
}

export interface WorldMapData {
  id: string
  name: string
  width: number
  height: number
  seed: string
  year: number | null
  states: WorldMapState[]
  settlements: WorldMapSettlement[]
}

export type DemoPinKind = 'merchant' | 'guild'

export interface DemoPin {
  settlementId: string
  kind: DemoPinKind
}

export interface ViewportSize {
  width: number
  height: number
}

/** Screen-space translation of the map's top-left corner plus its scale. */
export interface MapView {
  zoom: number
  x: number
  y: number
}

export interface MapRegion {
  x: number
  y: number
  width: number
  height: number
}

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 1.6

/** The demo starts on the eastern coast with Sariz, Khargu and Kir. */
export const DEFAULT_REGION: MapRegion = {
  x: 5700,
  y: 1550,
  width: 2580,
  height: 1500
}

export const DEMO_PARTY_SETTLEMENT_ID = 'burg-3'

export const DEMO_PINS: readonly DemoPin[] = [
  { settlementId: 'burg-1', kind: 'merchant' },
  { settlementId: 'burg-2', kind: 'guild' }
]

export const demoWorldMap = mapJson as unknown as WorldMapData

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Keeps the map inside the viewport: when the scaled image is smaller than the
 * stage it is centered, otherwise its edges cannot be dragged past the stage.
 */
export function clampView(
  view: MapView,
  viewport: ViewportSize,
  map: Pick<WorldMapData, 'width' | 'height'>
): MapView {
  const zoom = clamp(view.zoom, MIN_ZOOM, MAX_ZOOM)
  const scaledWidth = map.width * zoom
  const scaledHeight = map.height * zoom
  const x =
    scaledWidth <= viewport.width
      ? (viewport.width - scaledWidth) / 2
      : clamp(view.x, viewport.width - scaledWidth, 0)
  const y =
    scaledHeight <= viewport.height
      ? (viewport.height - scaledHeight) / 2
      : clamp(view.y, viewport.height - scaledHeight, 0)
  return { zoom, x, y }
}

export function fitMap(
  viewport: ViewportSize,
  map: Pick<WorldMapData, 'width' | 'height'>,
  padding = 0.98
): MapView {
  const zoom = clamp(
    Math.min(viewport.width / map.width, viewport.height / map.height) * padding,
    MIN_ZOOM,
    MAX_ZOOM
  )
  return clampView(
    {
      zoom,
      x: (viewport.width - map.width * zoom) / 2,
      y: (viewport.height - map.height * zoom) / 2
    },
    viewport,
    map
  )
}

export function fitRegion(
  viewport: ViewportSize,
  map: Pick<WorldMapData, 'width' | 'height'>,
  region: MapRegion = DEFAULT_REGION,
  padding = 0.94
): MapView {
  const zoom = clamp(
    Math.min(viewport.width / region.width, viewport.height / region.height) * padding,
    MIN_ZOOM,
    MAX_ZOOM
  )
  const centerX = region.x + region.width / 2
  const centerY = region.y + region.height / 2
  return clampView(
    {
      zoom,
      x: viewport.width / 2 - centerX * zoom,
      y: viewport.height / 2 - centerY * zoom
    },
    viewport,
    map
  )
}

/**
 * Zooms around a screen-space anchor so the map point under the cursor stays
 * under the cursor.
 */
export function zoomAt(
  view: MapView,
  viewport: ViewportSize,
  map: Pick<WorldMapData, 'width' | 'height'>,
  nextZoom: number,
  anchor: { x: number; y: number }
): MapView {
  const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM)
  const mapX = (anchor.x - view.x) / view.zoom
  const mapY = (anchor.y - view.y) / view.zoom
  return clampView(
    { zoom, x: anchor.x - mapX * zoom, y: anchor.y - mapY * zoom },
    viewport,
    map
  )
}

export function panBy(
  view: MapView,
  viewport: ViewportSize,
  map: Pick<WorldMapData, 'width' | 'height'>,
  dx: number,
  dy: number
): MapView {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, viewport, map)
}

export function markerScreenPoint(
  settlement: Pick<WorldMapSettlement, 'x' | 'y'>,
  view: MapView
): { left: number; top: number } {
  return {
    left: settlement.x * view.zoom + view.x,
    top: settlement.y * view.zoom + view.y
  }
}

/**
 * Progressive disclosure: at world scale only large capitals are shown; the
 * regional view shows ports and larger towns; a close view shows everything.
 */
export function isSettlementVisible(
  settlement: Pick<WorldMapSettlement, 'capital' | 'port' | 'population'>,
  zoom: number
): boolean {
  if (zoom >= 0.8) return true
  if (zoom >= 0.45) {
    return settlement.capital || settlement.port || settlement.population >= 5_000
  }
  if (zoom >= 0.22) {
    return settlement.capital || settlement.port || settlement.population >= 15_000
  }
  return settlement.capital && settlement.population >= 20_000
}

export function isSettlementLabelVisible(
  settlement: Pick<WorldMapSettlement, 'capital' | 'population'>,
  zoom: number
): boolean {
  if (zoom >= 0.85) return settlement.capital || settlement.population >= 15_000
  if (zoom >= 0.5) return settlement.capital || settlement.population >= 40_000
  if (zoom >= 0.3) return settlement.capital && settlement.population >= 40_000
  return false
}

export function settlementTypeKey(
  settlement: Pick<WorldMapSettlement, 'capital' | 'port' | 'group'>
): 'worldMap.type.capital' | 'worldMap.type.port' | 'worldMap.type.city' | 'worldMap.type.town' {
  if (settlement.capital) return 'worldMap.type.capital'
  if (settlement.port) return 'worldMap.type.port'
  if (settlement.group === 'city') return 'worldMap.type.city'
  return 'worldMap.type.town'
}

export function findSettlement(
  data: WorldMapData,
  id: string | null
): WorldMapSettlement | undefined {
  if (id === null) return undefined
  return data.settlements.find((settlement) => settlement.id === id)
}

export function findState(
  data: WorldMapData,
  id: string | undefined
): WorldMapState | undefined {
  return id === undefined ? undefined : data.states.find((state) => state.id === id)
}

export function demoPinsAt(settlementId: string | null): readonly DemoPin[] {
  if (settlementId === null) return []
  return DEMO_PINS.filter((pin) => pin.settlementId === settlementId)
}

export function totalPopulation(data: Pick<WorldMapData, 'settlements'>): number {
  return data.settlements.reduce((sum, settlement) => sum + settlement.population, 0)
}
