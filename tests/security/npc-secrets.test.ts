import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { GameIntentSchema, GameSnapshotSchema } from '@shared/contracts'
import { createInitialSnapshot } from '@content/seed'
import { createMockSnapshot } from '../../src/renderer/mock/mockApi'

/**
 * Synthetic marker only. It must never appear in shipped source or bundles;
 * using a fake value avoids keeping real story spoilers in the repository.
 */
const CANARY_SECRET = 'CANARY_NPC_SECRET_DO_NOT_SHIP'

const PROJECT_ROOT = fileURLToPath(new URL('../..', import.meta.url))

describe('NPC secrets isolation', () => {
  it('keeps the initial snapshot free of the canary secret', () => {
    const snapshot = createInitialSnapshot()

    expect(JSON.stringify(snapshot)).not.toContain(CANARY_SECRET)
    for (const npc of snapshot.npcs) {
      expect(npc).not.toHaveProperty('secrets')
    }
  })

  it('keeps the renderer mock snapshot free of the canary secret', () => {
    const snapshot = createMockSnapshot()

    expect(JSON.stringify(snapshot)).not.toContain(CANARY_SECRET)
    for (const npc of snapshot.npcs) {
      expect(npc).not.toHaveProperty('secrets')
    }
  })

  it('strips legacy secrets when parsing an old snapshot', () => {
    const legacySnapshot = {
      ...createInitialSnapshot(),
      npcs: [
        {
          id: 'npc-legacy',
          name: 'Старый НПС',
          role: '',
          faction: '',
          location: '',
          attitude: 0,
          goals: [],
          fears: [],
          secrets: [CANARY_SECRET],
          notes: ''
        }
      ]
    }

    const parsed = GameSnapshotSchema.parse(legacySnapshot)

    expect(parsed.npcs[0]).not.toHaveProperty('secrets')
    expect(JSON.stringify(parsed)).not.toContain(CANARY_SECRET)
  })

  it('rejects host-only fields on npc.upsert instead of stripping them', () => {
    const forbiddenValues: Record<string, unknown> = {
      secrets: [CANARY_SECRET],
      visibility: 'secret',
      attitude: 3,
      source: 'player',
      revision: 1,
      lockedFields: ['name'],
      status: 'active'
    }

    for (const [field, value] of Object.entries(forbiddenValues)) {
      const parsed = GameIntentSchema.safeParse({
        type: 'npc.upsert',
        npc: {
          name: 'Новый НПС',
          [field]: value
        }
      })

      expect(parsed.success, `npc.upsert must reject ${field}`).toBe(false)
      expect(JSON.stringify(parsed)).not.toContain(CANARY_SECRET)
    }
  })

  it('does not contain the canary in src sources', async () => {
    const files = await listSourceFiles(join(PROJECT_ROOT, 'src'))
    expect(files.length).toBeGreaterThan(0)

    for (const file of files) {
      const content = await readFile(file, 'utf8')
      expect(content.includes(CANARY_SECRET)).toBe(false)
    }
  })
})

async function listSourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files: string[] = []

  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await listSourceFiles(path)))
    } else if (/\.(ts|tsx|js|jsx|json|css)$/u.test(entry.name)) {
      files.push(path)
    }
  }

  return files
}
