import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { MapTemplateSchema } from '../../src/shared/map'

const root = resolve(__dirname, '../..')
const template = MapTemplateSchema.parse(
  JSON.parse(
    readFileSync(resolve(root, 'src/content/maps/faerun-1560.template.json'), 'utf8')
  ) as unknown
)

describe('Faerûn atlas template', () => {
  it('covers the extracted settlements on the 4096x3072 atlas', () => {
    expect(template.id).toBe('faerun-1560')
    expect(template.width).toBe(4096)
    expect(template.height).toBe(3072)
    const settlements = template.data.nodes.filter((node) => node.kind === 'settlement')
    expect(settlements.length).toBeGreaterThan(200)
    for (const node of settlements) {
      expect(node.x).toBeGreaterThanOrEqual(0)
      expect(node.x).toBeLessThanOrEqual(4096)
      expect(node.y).toBeGreaterThanOrEqual(0)
      expect(node.y).toBeLessThanOrEqual(3072)
      expect(node.cityTemplateId).toMatch(/^ref-/)
    }
  })

  it('has a connected road graph and unique settlement ids', () => {
    const ids = new Set(template.data.nodes.map((node) => node.id))
    expect(ids.size).toBe(template.data.nodes.length)
    const adjacency = new Map<string, string[]>()
    for (const node of template.data.nodes) adjacency.set(node.id, [])
    for (const edge of template.data.edges) {
      adjacency.get(edge.fromNodeId)?.push(edge.toNodeId)
      adjacency.get(edge.toNodeId)?.push(edge.fromNodeId)
    }
    const settlements = template.data.nodes.filter((node) => node.kind === 'settlement')
    const seen = new Set<string>()
    const queue = [settlements[0]!.id]
    while (queue.length > 0) {
      const id = queue.shift()!
      if (seen.has(id)) continue
      seen.add(id)
      for (const next of adjacency.get(id) ?? []) queue.push(next)
    }
    expect(seen.size).toBe(settlements.length)
  })
})
