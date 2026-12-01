import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { MapTemplateSchema } from '../../src/shared/map'

const root = resolve(__dirname, '../..')

function readTemplate(file: string) {
  return MapTemplateSchema.parse(
    JSON.parse(readFileSync(resolve(root, file), 'utf8')) as unknown
  )
}

const port = readTemplate('src/content/maps/valcaia-port.template.json')
const village = readTemplate('src/content/maps/valcaia-village.template.json')

describe('city templates', () => {
  it('ships a port and a village at the city level', () => {
    expect(port.level).toBe('city')
    expect(village.level).toBe('city')
    expect(port.width).toBe(712)
    expect(port.height).toBe(805)
    expect(village.width).toBe(692)
    expect(village.height).toBe(894)
  })

  it('links each entrance to the parent region node', () => {
    const portEntrance = port.data.nodes.find((node) => node.id === 'entrance')
    const villageEntrance = village.data.nodes.find((node) => node.id === 'entrance')
    expect(portEntrance?.kind).toBe('entrance')
    expect(portEntrance?.parentNodeId).toBe('n-burg-1')
    expect(villageEntrance?.kind).toBe('entrance')
    expect(villageEntrance?.parentNodeId).toBe('n-burg-59')
  })

  it('keeps merchant slots unique and linked to nodes', () => {
    for (const template of [port, village]) {
      const nodeIds = new Set(template.data.nodes.map((node) => node.id))
      const slots = new Set<string>()
      for (const merchant of template.data.merchants) {
        expect(nodeIds.has(merchant.nodeId), merchant.slotId).toBe(true)
        expect(slots.has(merchant.slotId), merchant.slotId).toBe(false)
        slots.add(merchant.slotId)
      }
    }
  })

  it('uses label-free backgrounds of the right size', () => {
    for (const template of [port, village]) {
      const assetPath = resolve(root, template.svgAsset)
      expect(existsSync(assetPath), template.svgAsset).toBe(true)

      if (template.svgAsset.endsWith('.svg')) {
        const svg = readFileSync(assetPath, 'utf8')
        expect(svg).toMatch(/<svg[^>]*width="(712|692)/)
        expect(svg).not.toContain('<text')
        expect(svg).not.toContain('<image')
        expect(svg).not.toContain('<script')
        continue
      }

      const png = readFileSync(assetPath)
      expect(png.subarray(0, 8)).toEqual(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
      )
      expect(png.readUInt32BE(16)).toBe(1384)
      expect(png.readUInt32BE(20)).toBe(1788)
    }
  })
})
