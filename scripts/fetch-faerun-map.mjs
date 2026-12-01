#!/usr/bin/env node
/**
 * Download the local-only Faerûn atlas image.
 *
 * The image is intentionally ignored by Git (see FAERUN-NOTICE.txt). It is
 * fetched only on the developer's machine for the personal demo pack. Do not
 * publish a build containing it without permission from the map author and a
 * legal review of the Wizards of the Coast Fan Content Policy.
 */
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const source =
  'https://mrachnyfaerun.ru/static/atlas/faerun-1560-original.jpg'
const output = resolve(
  import.meta.dirname,
  '..',
  'src/content/maps/faerun-1560.jpg'
)

if (existsSync(output)) {
  console.log(`Already present: ${output}`)
  process.exit(0)
}

console.warn(
  'Faerûn atlas: unofficial fan map. Local/demo use only; see src/content/maps/FAERUN-NOTICE.txt.'
)
const response = await fetch(source)
if (!response.ok) {
  throw new Error(`Faerûn atlas download failed: HTTP ${response.status}`)
}
const bytes = Buffer.from(await response.arrayBuffer())
if (bytes.length < 1_000_000) {
  throw new Error(`Faerûn atlas download is suspiciously small: ${bytes.length} bytes`)
}
await writeFile(output, bytes)
console.log(`Wrote ${output} (${(bytes.length / 1024 / 1024).toFixed(1)} MiB)`)
