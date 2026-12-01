#!/usr/bin/env node
/**
 * Build the Faerûn region template from the locally extracted settlement
 * points. The atlas image itself is ignored by Git and is not required to
 * validate or emit the template.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const dataPath = resolve(root, 'src/content/maps/faerun-1560.settlements.json')
const outputPath = resolve(root, 'src/content/maps/faerun-1560.template.json')

if (!existsSync(dataPath)) {
  throw new Error(`Missing ${dataPath}; run the Faerûn extraction first.`)
}

const raw = JSON.parse(readFileSync(dataPath, 'utf8'))
const records = Array.isArray(raw) ? raw : (raw.settlements ?? raw.points ?? [])
const width = Number(raw.mapWidth ?? raw.meta?.mapWidth ?? 4096)
const height = Number(raw.mapHeight ?? raw.meta?.mapHeight ?? 3072)

const REFS = new Set([
  'ref-port',
  'ref-walled-city',
  'ref-town',
  'ref-village',
  'ref-hamlet'
])

function slug(value, index) {
  const base = String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base.length > 0 ? base : `settlement-${index + 1}`
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function distanceKm(a, b) {
  // The atlas reports miles per base pixel (2048x1536); our template uses
  // the 4096x3072 render coordinates.
  const miles = Math.hypot((b.x - a.x) * 0.85449, (b.y - a.y) * 0.8138)
  return Math.round(miles * 1.60934 * 10) / 10
}

const nodes = []
const used = new Set()
for (const [index, record] of records.entries()) {
  const nameRu = String(record.nameRu ?? record.name ?? '').trim()
  if (nameRu.length === 0) continue
  const kind = String(record.kind ?? 'town').toLowerCase()
  const major = kind === 'capital' || kind === 'city'
  const portLike = /порт|гавань|врата|глубоковод|невервинтер|балдур/i.test(nameRu)
  // OCR labels that sit in water are almost always seas/regions, not towns.
  // Major ports are allowed to sit on the coastline even when the label box
  // overlaps water.
  if (!major && !portLike && Number(record.waterHere ?? 0) >= 0.5) continue
  if (!major && !portLike && Number(record.water45 ?? 0) > 0.6) continue
  if (Number(record.confidence ?? 1) < 0.35) continue
  if (
    /море|океан|остров|лес|пустын|горы|хребет|долин|залив|пролив|побереж|равнин|болот|импери|королевств/i.test(
      nameRu
    ) &&
    !/город|порт|деревн|посел|крепост|замок|башн/i.test(nameRu)
  ) {
    continue
  }
  let id = String(record.id ?? `faerun-${slug(nameRu, index)}`)
  if (!id.startsWith('n-')) id = `n-${id.replace(/^n-/, '')}`
  if (used.has(id)) id = `${id}-${index + 1}`
  used.add(id)
  const defaultRef =
    kind === 'capital'
      ? 'ref-walled-city'
      : kind === 'city'
        ? 'ref-town'
        : kind === 'village'
          ? 'ref-village'
          : 'ref-hamlet'
  const portRef = /глубоковод|балдур|невервинтер|аскатла|порт|гавань/i.test(nameRu)
  const ref = REFS.has(record.ref)
    ? record.ref
    : portRef
      ? 'ref-port'
      : defaultRef
  nodes.push({
    id,
    kind: 'settlement',
    x: Math.round(clamp(Number(record.x) || 0, 0, width) * 10) / 10,
    y: Math.round(clamp(Number(record.y) || 0, 0, height) * 10) / 10,
    nameRu,
    nameEn: String(record.nameEn ?? nameRu).trim() || nameRu,
    description:
      kind === 'capital'
        ? 'Столица и крупнейший город региона.'
        : kind === 'city'
          ? 'Крупный город на торговом пути.'
          : kind === 'village'
            ? 'Деревня в окрестностях.'
            : 'Небольшой городок или посёлок.',
    rarity: kind === 'capital' || kind === 'city' ? 'uncommon' : 'common',
    cityTemplateId: ref,
    cityEntranceId: 'entrance'
  })
}

if (nodes.length === 0) throw new Error('No settlements found in the extraction.')

// OCR often sees the same label twice (a crop overlap). Keep the first point
// when a normalized name repeats within a short distance.
const uniqueNodes = []
for (const node of nodes) {
  const normalized = node.nameRu.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е')
  const duplicate = uniqueNodes.find(
    (other) =>
      other.nameRu.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е') === normalized &&
      Math.hypot(other.x - node.x, other.y - node.y) < 60
  )
  if (duplicate === undefined) uniqueNodes.push(node)
}
nodes.splice(0, nodes.length, ...uniqueNodes)

// Build a connected road graph: a Euclidean MST plus each node's two nearest
// neighbours. Duplicate pairs are removed before validation.
const pairs = new Map()
function addEdge(a, b) {
  if (a === b) return
  const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`
  if (pairs.has(key)) return
  pairs.set(key, { from: a, to: b })
}

const inTree = new Set([nodes[0].id])
while (inTree.size < nodes.length) {
  let best = null
  for (const from of nodes) {
    if (!inTree.has(from.id)) continue
    for (const to of nodes) {
      if (inTree.has(to.id)) continue
      const d = distanceKm(from, to)
      if (best === null || d < best.d) best = { from, to, d }
    }
  }
  if (best === null) break
  addEdge(best.from, best.to)
  inTree.add(best.to.id)
}

for (const node of nodes) {
  const nearest = nodes
    .filter((other) => other.id !== node.id)
    .map((other) => ({ other, d: distanceKm(node, other) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 2)
  for (const { other } of nearest) addEdge(node, other)
}

const edges = [...pairs.values()].map((edge, index) => {
  const d = distanceKm(edge.from, edge.to)
  return {
    id: `e-faerun-${index + 1}`,
    fromNodeId: edge.from.id,
    toNodeId: edge.to.id,
    distanceKm: d,
    travelHours: Math.max(0.1, Math.round((d / 4.5) * 10) / 10),
    mode: d > 160 ? 'sea' : d > 80 ? 'trail' : 'road'
  }
})

const merchantNames = [
  ['faerun-factor', 'Гильдейский фактор', 'Guild factor'],
  ['faerun-smith', 'Городской кузнец', 'City smith'],
  ['faerun-alchemist', 'Алхимик', 'Alchemist'],
  ['faerun-silk', 'Торговец шелком', 'Silk trader'],
  ['faerun-innkeeper', 'Хозяин постоялого двора', 'Innkeeper']
]
const merchantNodes = nodes.filter((node) => node.rarity === 'uncommon').slice(0, 5)
while (merchantNodes.length < 5 && merchantNodes.length < nodes.length) {
  merchantNodes.push(nodes[merchantNodes.length])
}
const merchants = merchantNodes.slice(0, 5).map((node, index) => ({
  slotId: merchantNames[index][0],
  nodeId: node.id,
  nameRu: merchantNames[index][1],
  nameEn: merchantNames[index][2],
  tier: index < 2 ? 'uncommon' : 'common',
  rarity: index < 2 ? 'uncommon' : 'common'
}))

const template = {
  id: 'faerun-1560',
  version: 1,
  level: 'region',
  width,
  height,
  svgAsset: 'src/content/maps/faerun-1560.jpg',
  biome: 'faerun',
  nameRu: 'Фаэрун, 1560 DR',
  nameEn: 'Faerûn, 1560 DR',
  data: {
    lore:
      'Фаэрун 1560 года: старые империи, торговые города и дороги, которые помнят больше, чем их правители.',
    nodes,
    edges,
    merchants
  },
  createdAt: '2026-12-01T12:00:00.000Z'
}

writeFileSync(outputPath, `${JSON.stringify(template, null, 2)}\n`, 'utf8')
console.log(
  `Wrote ${outputPath}: ${nodes.length} settlements, ${edges.length} edges, ${merchants.length} merchants`
)
