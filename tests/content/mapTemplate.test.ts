import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { MapTemplateSchema } from '../../src/shared/map'

const root = resolve(__dirname, '../..')
const templatePath = resolve(root, 'src/content/maps/valcaia-region.template.json')
const template = MapTemplateSchema.parse(
  JSON.parse(readFileSync(templatePath, 'utf8')) as unknown
)
const settlements = template.data.nodes.filter((node) => node.kind === 'settlement')
const pois = template.data.nodes.filter((node) => node.kind !== 'settlement')

describe('Valcaia region template', () => {
  it('has the expected vertical slice size', () => {
    expect(template.id).toBe('valcaia-region')
    expect(template.level).toBe('region')
    expect(template.width).toBe(1000)
    expect(template.height).toBe(800)
    expect(settlements).toHaveLength(10)
    expect(pois.length).toBeGreaterThanOrEqual(20)
    expect(pois.length).toBeLessThanOrEqual(30)
    expect(template.data.merchants).toHaveLength(5)
    expect(template.data.edges).toHaveLength(12)
    expect(template.data.lore.length).toBeGreaterThan(100)
  })

  it('localizes every place and merchant into RU and EN', () => {
    for (const node of template.data.nodes) {
      expect(node.nameRu.trim().length, `${node.id} ru`).toBeGreaterThan(0)
      expect(node.nameEn.trim().length, `${node.id} en`).toBeGreaterThan(0)
    }
    for (const merchant of template.data.merchants) {
      expect(merchant.nameRu.trim().length).toBeGreaterThan(0)
      expect(merchant.nameEn.trim().length).toBeGreaterThan(0)
    }
  })

  it('keeps all points inside the template bounds', () => {
    for (const node of template.data.nodes) {
      expect(node.x, node.id).toBeGreaterThanOrEqual(0)
      expect(node.y, node.id).toBeGreaterThanOrEqual(0)
      expect(node.x, node.id).toBeLessThanOrEqual(template.width)
      expect(node.y, node.id).toBeLessThanOrEqual(template.height)
    }
  })

  it('connects every settlement through the road graph', () => {
    const settlementIds = new Set(settlements.map((node) => node.id))
    const adjacency = new Map<string, string[]>()
    for (const id of settlementIds) adjacency.set(id, [])
    for (const edge of template.data.edges) {
      expect(settlementIds.has(edge.fromNodeId), edge.id).toBe(true)
      expect(settlementIds.has(edge.toNodeId), edge.id).toBe(true)
      adjacency.get(edge.fromNodeId)?.push(edge.toNodeId)
      adjacency.get(edge.toNodeId)?.push(edge.fromNodeId)
    }

    const visited = new Set<string>()
    const queue = [settlements[0]!.id]
    while (queue.length > 0) {
      const current = queue.shift()
      if (current === undefined || visited.has(current)) continue
      visited.add(current)
      for (const next of adjacency.get(current) ?? []) queue.push(next)
    }
    expect(visited.size).toBe(settlements.length)
  })

  it('links merchants to existing nodes and unique slots', () => {
    const nodeIds = new Set(template.data.nodes.map((node) => node.id))
    const slots = new Set<string>()
    for (const merchant of template.data.merchants) {
      expect(nodeIds.has(merchant.nodeId), merchant.slotId).toBe(true)
      expect(slots.has(merchant.slotId)).toBe(false)
      slots.add(merchant.slotId)
    }
  })

  it('uses a label-free SVG background with the matching bounds', () => {
    const svgPath = resolve(root, template.svgAsset)
    expect(existsSync(svgPath)).toBe(true)
    const svg = readFileSync(svgPath, 'utf8')
    expect(svg).toContain('viewBox="0 0 1000 800"')
    expect(svg).not.toContain('<text')
    expect(svg).not.toContain('<image')
    expect(svg).not.toContain('<script')
  })
})
