#!/usr/bin/env node
/**
 * Post-build guard: fails if the synthetic NPC-secret canary or the legacy
 * `secrets: [...]` NPC field is present in source or in the packaged output.
 * Run after a clean build:
 *
 *   node scripts/check-secrets.mjs
 *   node scripts/check-secrets.mjs src   # source-only check
 *
 * The `out/` directory must be deleted before building; stale bundles may
 * still contain data from older revisions and must never be packaged.
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'

const CANARY = 'CANARY_NPC_SECRET_DO_NOT_SHIP'
const LEGACY_SECRET_FIELD = /["']?\bsecrets\b["']?\s*:\s*\[/u
const DEFAULT_TARGETS = ['src', 'out']

const targets = process.argv.slice(2)
const selectedTargets = targets.length > 0 ? targets : DEFAULT_TARGETS

async function* walk(directory) {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return
    throw error
  }

  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      yield* walk(path)
    } else if (entry.isFile()) {
      yield path
    }
  }
}

function findViolations(content) {
  const violations = []
  if (content.includes(CANARY)) {
    violations.push('synthetic NPC-secret canary')
  }
  if (LEGACY_SECRET_FIELD.test(content)) {
    violations.push('legacy NPC secrets field')
  }
  return violations
}

const offenders = []

for (const target of selectedTargets) {
  try {
    const info = await stat(target)
    if (!info.isDirectory()) {
      offenders.push({ file: target, label: 'not a directory' })
      continue
    }
  } catch (error) {
    if (error && error.code === 'ENOENT') continue
    throw error
  }

  for await (const file of walk(target)) {
    const content = await readFile(file, 'utf8')
    for (const label of findViolations(content)) {
      offenders.push({ file: relative(process.cwd(), file), label })
    }
  }
}

if (offenders.length > 0) {
  console.error('Secret scan failed:')
  for (const offender of offenders) {
    console.error(`  - ${offender.file}: ${offender.label}`)
  }
  console.error(
    'Delete stale out/ and rebuild; do not package artifacts that contain NPC secrets.'
  )
  process.exit(1)
}

console.log(`Secret scan passed for: ${selectedTargets.join(', ')}.`)
