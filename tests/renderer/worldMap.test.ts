import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { WorldMap } from '../../src/renderer/components/WorldMap'
import {
  clampTransform,
  fitMap,
  isNodeLabelVisible,
  isNodeVisible,
  nodeKindKey,
  nodeScreenPoint,
  panBy,
  pickName,
  zoomAt
} from '../../src/renderer/components/worldMapModel'

const viewport = { width: 1000, height: 640 }
const map = { width: 1000, height: 800 }

describe('world map geometry', () => {
  it('fits a map into the viewport', () => {
    const view = fitMap(viewport, map)
    expect(map.width * view.zoom).toBeLessThanOrEqual(viewport.width + 0.001)
    expect(map.height * view.zoom).toBeLessThanOrEqual(viewport.height + 0.001)
    expect(view.zoom).toBeGreaterThan(0.5)
  })

  it('keeps the map point under the cursor while zooming', () => {
    const view = fitMap(viewport, map)
    const anchor = { x: 430, y: 260 }
    const mapX = (anchor.x - view.x) / view.zoom
    const mapY = (anchor.y - view.y) / view.zoom
    const next = zoomAt(view, viewport, map, view.zoom * 1.6, anchor)
    expect(next.x + mapX * next.zoom).toBeCloseTo(anchor.x, 5)
    expect(next.y + mapY * next.zoom).toBeCloseTo(anchor.y, 5)
  })

  it('clamps and centers the map', () => {
    const view = fitMap(viewport, map)
    const centered = clampTransform({ ...view, x: 900, y: -900 }, viewport, map)
    expect(centered.x).toBeCloseTo(view.x, 5)
    expect(centered.y).toBeCloseTo(view.y, 5)

    const panned = panBy({ zoom: 1.3, x: 0, y: 0 }, viewport, map, 500, 500)
    expect(panned.x).toBeLessThanOrEqual(0)
    expect(panned.y).toBeLessThanOrEqual(0)
  })

  it('converts node coordinates to screen coordinates', () => {
    expect(nodeScreenPoint({ x: 400, y: 300 }, { zoom: 0.5, x: -100, y: -50 })).toEqual({
      left: 100,
      top: 100
    })
  })
})

describe('world map markers', () => {
  const settlement = { id: 's1', kind: 'settlement' as const }
  const poi = { id: 'p1', kind: 'poi' as const }

  it('keeps settlements visible and reveals POIs at closer zoom', () => {
    expect(isNodeVisible(settlement, 0.3)).toBe(true)
    expect(isNodeVisible(poi, 0.3)).toBe(false)
    expect(isNodeVisible(poi, 1)).toBe(true)
    expect(isNodeVisible(poi, 0.3, 'p1')).toBe(true)
  })

  it('declutters dense region maps to major settlements until zoomed in', () => {
    const common = { ...settlement, rarity: 'common' as const }
    const major = { ...settlement, rarity: 'uncommon' as const }
    expect(isNodeVisible(common, 0.3, null, null, true)).toBe(false)
    expect(isNodeVisible(major, 0.3, null, null, true)).toBe(true)
    expect(isNodeVisible(common, 0.5, null, null, true)).toBe(true)
  })

  it('shows labels by zoom, density and selection', () => {
    expect(isNodeLabelVisible(settlement, 0.4)).toBe(false)
    expect(isNodeLabelVisible(settlement, 0.5)).toBe(true)
    expect(isNodeLabelVisible(settlement, 0.5, null, null, true)).toBe(false)
    expect(isNodeLabelVisible(settlement, 1.1, null, null, true)).toBe(true)
    expect(isNodeLabelVisible(poi, 0.5)).toBe(false)
    expect(isNodeLabelVisible(poi, 1.2)).toBe(true)
    expect(isNodeLabelVisible(poi, 0.5, 'p1')).toBe(true)
  })

  it('maps kinds and localizes names', () => {
    expect(nodeKindKey('settlement')).toBe('worldMap.type.settlement')
    expect(nodeKindKey('resource')).toBe('worldMap.type.resource')
    expect(nodeKindKey('merchant')).toBe('worldMap.type.merchant')
    expect(pickName({ nameRu: 'Сариз', nameEn: 'Sariz' }, 'ru')).toBe('Сариз')
    expect(pickName({ nameRu: 'Сариз', nameEn: 'Sariz' }, 'en')).toBe('Sariz')
  })
})

describe('WorldMap markup', () => {
  it('renders the dialog shell even before data arrives', () => {
    const html = renderToStaticMarkup(
      createElement(WorldMap, { open: true, onClose: () => undefined })
    )
    expect(html).toContain('role="dialog"')
    expect(html).toContain('Карта мира')
    expect(html).toContain('У этого мира пока нет карты')
  })

  it('renders nothing when closed', () => {
    expect(
      renderToStaticMarkup(
        createElement(WorldMap, { open: false, onClose: () => undefined })
      )
    ).toBe('')
  })
})
