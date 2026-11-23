#!/usr/bin/env node
/**
 * Release-surface guard for Phase 6 V0 (V0 plan 10.1/10.3).
 *
 * The build must be produced without `VITE_TEST_TOOLS`. This script checks the
 * packaged preload/renderer output, not `src`: `test:*` channels and internal
 * `combat.start` may legitimately exist in main, but never in the renderer
 * surface or the preload bridge of a release build.
 *
 * Scope note: the renderer bundle legitimately contains the internal
 * `combat.start` case from `src/core/engine.ts` and the browser mock. Public
 * manual-start detection therefore uses the removed UI markers instead of the
 * generic engine string (V0 review P2-01).
 *
 *   npm run build
 *   node scripts/check-release-surface.mjs
 *
 * Optional targets:
 *   node scripts/check-release-surface.mjs out/preload out/renderer
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'

const DEFAULT_TARGETS = ['out/preload', 'out/renderer']
const SOURCE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.html'])

const FORBIDDEN = [
  {
    pattern: /test:(?:start-combat|start-trade|dispatch|reset|close)\b/u,
    label: 'test:* IPC channel',
    targets: ['preload', 'renderer', 'generic']
  },
  {
    pattern: /["']combat\.start["']/u,
    label: 'public combat.start intent',
    targets: ['preload']
  },
  {
    pattern: /["']campaign\.end["']/u,
    label: 'public campaign.end intent',
    targets: ['preload', 'renderer', 'generic']
  },
  {
    pattern: /["']world\.delete["']/u,
    label: 'public world.delete intent',
    targets: ['preload', 'renderer', 'generic']
  },
  {
    pattern: /["']ai:narrate["']/u,
    label: 'public ai:narrate channel',
    targets: ['preload']
  },
  {
    pattern: /npc_secrets|npc-secrets/u,
    label: 'NPC secrets reference',
    targets: ['preload', 'renderer', 'generic']
  },
  {
    pattern: /topbar__combat|GOBLIN_AMBUSH_ENCOUNTER_ID|handleStartCombat/u,
    label: 'manual combat-start CTA',
    targets: ['renderer']
  }
]

const requestedTargets = process.argv.slice(2)
const targets = requestedTargets.length > 0 ? requestedTargets : DEFAULT_TARGETS

async function* walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true })

  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      yield* walk(path)
    } else if (entry.isFile()) {
      yield path
    }
  }
}

function hasSourceExtension(path) {
  const dot = path.lastIndexOf('.')
  return dot >= 0 && SOURCE_EXTENSIONS.has(path.slice(dot))
}

function targetKind(target) {
  const normalized = target.replace(/\\/gu, '/')
  if (normalized.includes('/preload')) return 'preload'
  if (normalized.includes('/renderer')) return 'renderer'
  return 'generic'
}

function findViolations(content, kind) {
  return FORBIDDEN.filter(
    ({ pattern, targets: appliesTo }) =>
      appliesTo.includes(kind) && pattern.test(content)
  ).map(({ label }) => label)
}

const offenders = []
const missing = []
let scannedFiles = 0

for (const target of targets) {
  try {
    const info = await stat(target)
    if (!info.isDirectory()) {
      offenders.push({ file: target, label: 'not a directory' })
      continue
    }
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      missing.push(target)
      continue
    }
    throw error
  }

  const kind = targetKind(target)

  for await (const file of walk(target)) {
    if (!hasSourceExtension(file)) continue
    scannedFiles += 1
    const content = await readFile(file, 'utf8')
    for (const label of findViolations(content, kind)) {
      offenders.push({ file: relative(process.cwd(), file), label })
    }
  }
}

if (missing.length > 0) {
  console.error('Release surface scan is missing build output:')
  for (const target of missing) console.error(`  - ${target}`)
  console.error('Run `npm run build` without VITE_TEST_TOOLS and retry.')
  process.exit(1)
}

if (scannedFiles === 0) {
  console.error('Release surface scan found no JS/HTML files in:')
  for (const target of targets) console.error(`  - ${target}`)
  process.exit(1)
}

if (offenders.length > 0) {
  console.error('Release surface scan failed:')
  for (const offender of offenders) {
    console.error(`  - ${offender.file}: ${offender.label}`)
  }
  console.error(
    'Rebuild with VITE_TEST_TOOLS unset. Do not ship a preload/renderer with the sandbox surface.'
  )
  process.exit(1)
}

console.log(
  `Release surface scan passed for ${scannedFiles} file(s): ${targets.join(', ')}.`
)
