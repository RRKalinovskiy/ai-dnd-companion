import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import Layout from '../../src/renderer/components/Layout'
import { WorldMap } from '../../src/renderer/components/WorldMap'
import {
  clampView,
  DEFAULT_REGION,
  DEMO_PARTY_SETTLEMENT_ID,
  demoPinsAt,
  demoWorldMap,
  findSettlement,
  fitMap,
  fitRegion,
  isSettlementLabelVisible,
  isSettlementVisible,
  markerScreenPoint,
  settlementTypeKey,
  totalPopulation,
  zoomAt
} from '../../src/renderer/components/worldMapModel'

const noop = (): void => undefined
const viewport = { width: 1000, height: 640 }

describe('world map view geometry', () => {
  it('fits the demo region and centers it in the viewport', () => {
    const view = fitRegion(viewport, demoWorldMap)
    const centerX = DEFAULT_REGION.x + DEFAULT_REGION.width / 2
    const centerY = DEFAULT_REGION.y + DEFAULT_REGION.height / 2
    expect(view.zoom).toBeGreaterThan(0.2)
    expect(view.zoom).toBeLessThan(1)
    expect(view.x + centerX * view.zoom).toBeCloseTo(viewport.width / 2, 5)
    expect(view.y + centerY * view.zoom).toBeCloseTo(viewport.height / 2, 5)
  })

  it('fits the whole map inside the viewport', () => {
    const view = fitMap(viewport, demoWorldMap)
    expect(demoWorldMap.width * view.zoom).toBeLessThanOrEqual(viewport.width + 0.001)
    expect(demoWorldMap.height * view.zoom).toBeLessThanOrEqual(viewport.height + 0.001)
  })

  it('keeps the map point under the cursor when zooming', () => {
    const view = fitRegion(viewport, demoWorldMap)
    const anchor = { x: 420, y: 260 }
    const mapX = (anchor.x - view.x) / view.zoom
    const mapY = (anchor.y - view.y) / view.zoom
    const next = zoomAt(view, viewport, demoWorldMap, view.zoom * 1.8, anchor)
    expect(next.x + mapX * next.zoom).toBeCloseTo(anchor.x, 5)
    expect(next.y + mapY * next.zoom).toBeCloseTo(anchor.y, 5)
  })

  it('clamps the map to the viewport and centers it when smaller', () => {
    const zoomedOut = fitMap(viewport, demoWorldMap)
    const clamped = clampView({ ...zoomedOut, x: 5000, y: -5000 }, viewport, demoWorldMap)
    expect(clamped.x).toBeCloseTo(zoomedOut.x, 5)
    expect(clamped.y).toBeCloseTo(zoomedOut.y, 5)

    const zoomedIn = { zoom: 1.5, x: 0, y: 0 }
    const clampedIn = clampView({ ...zoomedIn, x: 500, y: 500 }, viewport, demoWorldMap)
    expect(clampedIn.x).toBeLessThanOrEqual(0)
    expect(clampedIn.y).toBeLessThanOrEqual(0)
  })

  it('converts map coordinates to screen coordinates', () => {
    const view = { zoom: 0.5, x: -100, y: -50 }
    expect(markerScreenPoint({ x: 400, y: 300 }, view)).toEqual({ left: 100, top: 100 })
  })
})

describe('world map marker rules', () => {
  const capital = { capital: true, port: false, population: 60_000 }
  const town = { capital: false, port: false, population: 2_000 }
  const port = { capital: false, port: true, population: 6_000 }

  it('shows capitals at world scale and reveals towns on zoom', () => {
    expect(isSettlementVisible(town, 0.15)).toBe(false)
    expect(isSettlementVisible(capital, 0.15)).toBe(true)
    expect(isSettlementVisible(port, 0.3)).toBe(true)
    expect(isSettlementVisible(town, 0.9)).toBe(true)
  })

  it('shows labels only for important places at each zoom level', () => {
    expect(isSettlementLabelVisible(capital, 0.35)).toBe(true)
    expect(isSettlementLabelVisible(town, 0.35)).toBe(false)
    expect(isSettlementLabelVisible({ capital: false, population: 20_000 }, 0.9)).toBe(true)
    expect(isSettlementLabelVisible(town, 0.9)).toBe(false)
  })

  it('prioritizes capital, port, city and town labels', () => {
    expect(settlementTypeKey({ capital: true, port: true, group: 'city' })).toBe(
      'worldMap.type.capital'
    )
    expect(settlementTypeKey({ capital: false, port: true, group: 'city' })).toBe(
      'worldMap.type.port'
    )
    expect(settlementTypeKey({ capital: false, port: false, group: 'city' })).toBe(
      'worldMap.type.city'
    )
    expect(settlementTypeKey({ capital: false, port: false, group: 'town' })).toBe(
      'worldMap.type.town'
    )
  })
})

describe('world map demo data', () => {
  it('contains Azgaar states and settlements', () => {
    expect(demoWorldMap.states.length).toBeGreaterThan(50)
    expect(demoWorldMap.settlements.length).toBeGreaterThan(300)
    expect(demoWorldMap.width).toBe(8430)
    expect(demoWorldMap.height).toBe(4000)
    expect(totalPopulation(demoWorldMap)).toBeGreaterThan(1_000_000)
  })

  it('places the merchant, guild and party pins', () => {
    expect(demoPinsAt('burg-1')).toHaveLength(1)
    expect(demoPinsAt('burg-2')).toHaveLength(1)
    expect(demoPinsAt('burg-3')).toHaveLength(0)
    expect(DEMO_PARTY_SETTLEMENT_ID).toBe('burg-3')
    expect(findSettlement(demoWorldMap, 'burg-1')?.name).toBe('Sariz')
  })
})

describe('WorldMap markup', () => {
  it('renders the map dialog, settlements and overview', () => {
    const html = renderToStaticMarkup(
      createElement(WorldMap, { open: true, onClose: noop })
    )
    expect(html).toContain('role="dialog"')
    expect(html).toContain('Valcaia')
    expect(html).toContain('Демо · Azgaar')
    expect(html).toContain('Sariz')
    expect(html).toContain('Известные места')
    expect(html).toContain('Мирта')
    expect(html).toContain('data-map-marker')
  })

  it('renders the selected settlement details', () => {
    const html = renderToStaticMarkup(
      createElement(WorldMap, { open: true, onClose: noop, initialSelectedId: 'burg-1' })
    )
    expect(html).toContain('Pichamia')
    expect(html).toContain('Известные NPC')
    expect(html).toContain('Последний ассортимент')
  })

  it('renders nothing when closed', () => {
    expect(renderToStaticMarkup(createElement(WorldMap, { open: false, onClose: noop }))).toBe(
      ''
    )
  })
})

describe('Layout map action', () => {
  it('offers the map when a hero is selected', () => {
    const html = renderToStaticMarkup(
      createElement(Layout, {
        campaignName: 'Test world',
        sessionLabel: 'Session',
        activeView: 'adventure',
        rightCollapsed: false,
        center: null,
        right: null,
        overlays: null,
        onNavigate: noop,
        onToggleRight: noop,
        onCloseRight: noop,
        onOpenSettings: noop,
        onCreateCharacter: noop,
        worldMapVisible: true,
        onOpenWorldMap: noop
      })
    )
    expect(html).toContain('Карта')
  })
})
