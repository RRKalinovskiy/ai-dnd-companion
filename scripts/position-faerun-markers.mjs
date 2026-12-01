#!/usr/bin/env node
/**
 * Place Faerûn markers at the bottom-centre of their OCR label box. The label
 * itself stays baked into the atlas; this only anchors the interactive pin
 * below it. Entries without a box were placed visually during extraction and
 * are left untouched.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const file = resolve(
  import.meta.dirname,
  '..',
  'src/content/maps/faerun-1560.settlements.json'
)
const data = JSON.parse(readFileSync(file, 'utf8'))
const height = Number(data.meta?.mapHeight ?? 3072)
const offsetY = 12

let placed = 0
for (const settlement of data.settlements ?? []) {
  const box = settlement.labelBox
  if (!Array.isArray(box) || box.length !== 4) continue
  const [x1, , x2, y2] = box.map(Number)
  settlement.x = Math.round(((x1 + x2) / 2) * 10) / 10
  settlement.y = Math.min(height - 8, Math.round((y2 + offsetY) * 10) / 10)
  placed += 1
}
data.meta.markerPlacement = `centered below label; +${offsetY}px`
data.meta.positionedFromLabelBoxes = placed
writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
console.log(`Positioned ${placed} Faerûn markers below their labels.`)
