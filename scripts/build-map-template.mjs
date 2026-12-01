#!/usr/bin/env node
/**
 * Build one validated region template from the committed Azgaar export plus
 * the authored Valcaia overrides (names, POIs, roads, merchants, lore).
 *
 * Usage: node scripts/build-map-template.mjs
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const overridesPath = process.argv[2] ?? 'src/content/maps/valcaia-region.overrides.mjs'
const { regionOverrides: overrides } = await import(
  pathToFileURL(resolve(root, overridesPath)).href
)
const sourcePath = resolve(root, overrides.source)
const outputPath = resolve(
  root,
  overrides.output ?? `src/content/maps/${overrides.id}.template.json`
)
const svgPath = resolve(root, overrides.svgAsset)

const source = JSON.parse(readFileSync(sourcePath, 'utf8'))
const byBurg = new Map(source.settlements.map((settlement) => [settlement.id, settlement]))
const { crop, width, height } = overrides

function localX(x) {
  return Math.round(((x - crop.x) / crop.width) * width * 100) / 100
}

function localY(y) {
  return Math.round(((y - crop.y) / crop.height) * height * 100) / 100
}

function clampX(value) {
  return Math.max(0, Math.min(width, value))
}

function clampY(value) {
  return Math.max(0, Math.min(height, value))
}

const settlements = overrides.settlements.map((entry) => {
  const sourceSettlement = byBurg.get(entry.burgId)
  if (sourceSettlement === undefined) {
    throw new Error(`Unknown source settlement ${entry.burgId}`)
  }
  const x =
    entry.x === undefined ? clampX(localX(sourceSettlement.x)) : clampX(entry.x)
  const y =
    entry.y === undefined ? clampY(localY(sourceSettlement.y)) : clampY(entry.y)
  return {
    id: `n-${entry.burgId}`,
    kind: 'settlement',
    x,
    y,
    nameRu: entry.nameRu,
    nameEn: entry.nameEn,
    description: entry.description,
    rarity: sourceSettlement.capital ? 'uncommon' : 'common',
    ...(entry.cityTemplateId === undefined
      ? {}
      : { cityTemplateId: entry.cityTemplateId }),
    ...(entry.cityEntranceId === undefined
      ? {}
      : { cityEntranceId: entry.cityEntranceId })
  }
})

const settlementById = new Map(
  overrides.settlements.map((entry, index) => [entry.burgId, settlements[index]])
)

const pois = overrides.pois.map((entry) => {
  const settlement = settlementById.get(entry.burgId)
  if (settlement === undefined) {
    throw new Error(`POI ${entry.id} references unknown settlement ${entry.burgId}`)
  }
  return {
    id: entry.id,
    kind: entry.kind,
    x: clampX(settlement.x + entry.dx),
    y: clampY(settlement.y + entry.dy),
    nameRu: entry.nameRu,
    nameEn: entry.nameEn,
    description: '',
    rarity: entry.rarity,
    parentNodeId: settlement.id
  }
})

const nodes = [...settlements, ...pois]
const nodeIds = new Set(nodes.map((node) => node.id))
if (nodeIds.size !== nodes.length) {
  throw new Error('Duplicate template node ids')
}

const edges = overrides.edges.map((edge) => {
  const fromNodeId = `n-${edge.from}`
  const toNodeId = `n-${edge.to}`
  if (!nodeIds.has(fromNodeId) || !nodeIds.has(toNodeId)) {
    throw new Error(`Edge ${edge.id} references an unknown node`)
  }
  return {
    id: edge.id,
    fromNodeId,
    toNodeId,
    distanceKm: edge.distanceKm,
    travelHours: edge.travelHours,
    mode: edge.mode
  }
})

const merchants = overrides.merchants.map((merchant) => {
  const nodeId = `n-${merchant.burgId}`
  if (!nodeIds.has(nodeId)) {
    throw new Error(`Merchant ${merchant.slotId} references an unknown node`)
  }
  return {
    slotId: merchant.slotId,
    nodeId,
    nameRu: merchant.nameRu,
    nameEn: merchant.nameEn,
    tier: merchant.tier,
    rarity: merchant.rarity,
    ...(merchant.tradeMerchantId === undefined
      ? {}
      : { tradeMerchantId: merchant.tradeMerchantId })
  }
})

// The road graph must connect every settlement; POIs are leaves.
const adjacency = new Map(settlements.map((settlement) => [settlement.id, []]))
for (const edge of edges) {
  adjacency.get(edge.fromNodeId)?.push(edge.toNodeId)
  adjacency.get(edge.toNodeId)?.push(edge.fromNodeId)
}
const visited = new Set()
const queue = [settlements[0].id]
while (queue.length > 0) {
  const current = queue.shift()
  if (visited.has(current)) continue
  visited.add(current)
  for (const next of adjacency.get(current) ?? []) queue.push(next)
}
if (visited.size !== settlements.length) {
  throw new Error('Road graph is not connected')
}

if (settlements.length < 10 || settlements.length > 15) {
  throw new Error(`Expected 10-15 settlements, got ${settlements.length}`)
}
if (pois.length < 20 || pois.length > 30) {
  throw new Error(`Expected 20-30 POIs, got ${pois.length}`)
}
if (merchants.length !== 5) {
  throw new Error(`Expected 5 merchants, got ${merchants.length}`)
}
if (!existsSync(svgPath)) {
  throw new Error(`Missing SVG asset ${overrides.svgAsset}`)
}

const template = {
  id: overrides.id,
  version: overrides.version,
  level: 'region',
  width,
  height,
  svgAsset: overrides.svgAsset,
  biome: overrides.biome,
  nameRu: overrides.nameRu,
  nameEn: overrides.nameEn,
  data: {
    nodes,
    edges,
    merchants,
    lore: overrides.lore
  },
  createdAt: '2026-11-30T12:00:00.000Z'
}

writeFileSync(outputPath, `${JSON.stringify(template, null, 2)}\n`, 'utf8')
console.log(
  `Wrote ${outputPath}: ${settlements.length} settlements, ${pois.length} POIs, ` +
    `${merchants.length} merchants, ${edges.length} edges`
)
