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
    expect(port.width).toBe(800)
    expect(port.height).toBe(600)
    expect(village.width).toBe(800)
    expect(village.height).toBe(600)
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

  it('uses label-free SVG backgrounds of the right size', () => {
    for (const template of [port, village]) {
      const svgPath = resolve(root, template.svgAsset)
      expect(existsSync(svgPath), template.svgAsset).toBe(true)
      const svg = readFileSync(svgPath, 'utf8')
      expect(svg).toContain('viewBox="0 0 800 600"')
      expect(svg).not.toContain('<text')
      expect(svg).not.toContain('<image')
      expect(svg).not.toContain('<script')
    }
  })
})
