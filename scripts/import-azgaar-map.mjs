#!/usr/bin/env node
/**
 * Convert an Azgaar Fantasy Map Generator `.map` file into the compact JSON
 * used by the renderer's demo world map.
 *
 * Usage:
 *   node scripts/import-azgaar-map.mjs path/to/map.map [out.json]
 *
 * The `.map` format is a header line followed by newline-separated JSON
 * sections and one multi-line SVG. This script only reads the map JSON, the
 * biome list (ignored), states and burgs; the visual background is captured
 * separately from the generator (PNG/JPEG/SVG) so the renderer stays offline.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'

const input = process.argv[2]
const output = process.argv[3] ?? 'src/renderer/assets/azgaar-valcaia.json'
if (!input) {
  console.error('Usage: node scripts/import-azgaar-map.mjs path/to/map.map [out.json]')
  process.exit(1)
}

const raw = readFileSync(resolve(input), 'utf8').replace(/\r/g, '')
const lines = raw.split('\n')
const header = lines[0]?.split('|') ?? []
const map = JSON.parse(lines[1])

function findArray(predicate) {
  for (const line of lines) {
    if (!line.startsWith('[')) continue
    try {
      const value = JSON.parse(line)
      if (Array.isArray(value) && predicate(value)) return value
    } catch {
      // not a JSON section
    }
  }
  return null
}

const states = findArray(
  (value) => value.length > 1 && value[0]?.name === 'Neutrals' && 'urban' in value[0]
)
const burgs = findArray((value) => value[0]?.removed === true && value.length > 1)
if (states === null || burgs === null) {
  console.error('Could not find states or burgs in the map file.')
  process.exit(1)
}

const settlements = burgs
  .filter((burg) => burg && burg.removed !== true && Number.isFinite(burg.x) && burg.name)
  .map((burg) => ({
    id: `burg-${burg.i}`,
    name: String(burg.name),
    x: Math.round(burg.x * 100) / 100,
    y: Math.round(burg.y * 100) / 100,
    stateId: `state-${burg.state ?? 0}`,
    population: Math.round((burg.population ?? 0) * 1000),
    capital: burg.capital === 1,
    port: burg.port === 1,
    group: burg.group === 'cities' ? 'city' : 'town'
  }))

const statesOut = states
  .filter((state) => state && state.i > 0)
  .map((state) => ({
    id: `state-${state.i}`,
    name: String(state.name ?? `State ${state.i}`),
    color: typeof state.color === 'string' ? state.color : '#8a8a8a'
  }))

const data = {
  id: `azgaar-${map.lore?.name ? map.lore.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'demo'}`,
  name: map.lore?.name ?? basename(input).replace(/\.map$/i, ''),
  width: map.graph?.width ?? Number(header[4]) ?? 8430,
  height: map.graph?.height ?? Number(header[5]) ?? 4000,
  seed: String(map.seed ?? header[3] ?? ''),
  year: Number(map.lore?.calendar?.year ?? 0) || null,
  states: statesOut,
  settlements
}

writeFileSync(resolve(output), JSON.stringify(data), 'utf8')
console.log(
  `Wrote ${output}: ${settlements.length} settlements, ${statesOut.length} states, ${JSON.stringify(data).length} bytes`
)
