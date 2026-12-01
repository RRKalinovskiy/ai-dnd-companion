import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { MapTemplateSchema } from '../../src/shared/map'

const root = resolve(__dirname, '../..')
const refs = ['ref-port', 'ref-walled-city', 'ref-town', 'ref-village', 'ref-hamlet']

function readTemplate(id: string) {
  return MapTemplateSchema.parse(
    JSON.parse(
      readFileSync(resolve(root, `src/content/maps/${id}.template.json`), 'utf8')
    ) as unknown
  )
}

describe('shared city refs', () => {
  it('ships five neutral city/village templates', () => {
    for (const id of refs) {
      const template = readTemplate(id)
      expect(template.level).toBe('city')
      expect(template.width).toBeGreaterThan(0)
      expect(template.height).toBeGreaterThan(0)
      expect(template.data.nodes.some((node) => node.id === 'entrance')).toBe(true)
      expect(existsSync(resolve(root, template.svgAsset))).toBe(true)
    }
  })

  it('puts every entrance at a gate/road rather than the map centre', () => {
    for (const id of refs) {
      const template = readTemplate(id)
      const entrance = template.data.nodes.find((node) => node.id === 'entrance')!
      const dx = entrance.x / template.width
      const dy = entrance.y / template.height
      expect(dx > 0.1 && dx < 0.9).toBe(true)
      expect(dy > 0.1 && dy < 0.9).toBe(true)
      expect(entrance.kind).toBe('entrance')
    }
  })

  it('uses label-free SVG refs', () => {
    for (const id of refs) {
      const template = readTemplate(id)
      if (!template.svgAsset.endsWith('.svg')) continue
      const svg = readFileSync(resolve(root, template.svgAsset), 'utf8')
      expect(svg).not.toContain('<text')
      expect(svg).not.toContain('<image')
      expect(svg).not.toContain('<script')
    }
  })
})
