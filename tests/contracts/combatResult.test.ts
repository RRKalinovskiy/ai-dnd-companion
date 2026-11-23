import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { CombatOutcomeSchema, CombatResultSchema } from '@shared/phase6'

function fixture(relativePath: string): unknown {
  const path = fileURLToPath(new URL(`./fixtures/${relativePath}`, import.meta.url))
  return JSON.parse(readFileSync(path, 'utf8')) as unknown
}

const VALID_RESULT = fixture('valid/combatResult.json')

describe('CombatResult', () => {
  it('parses the canonical victory result', () => {
    const parsed = CombatResultSchema.safeParse(VALID_RESULT)

    expect(parsed.success).toBe(true)
    if (!parsed.success) {
      return
    }

    expect(parsed.data.outcome).toBe('victory')
    expect(parsed.data).not.toHaveProperty('campaignEnd')
    expect(parsed.data).not.toHaveProperty('delete')
  })

  it('accepts exactly the six frozen outcomes', () => {
    expect(CombatOutcomeSchema.options).toEqual([
      'victory',
      'defeat',
      'retreat',
      'enemies-fled',
      'character-death',
      'tpk'
    ])

    for (const outcome of CombatOutcomeSchema.options) {
      expect(
        CombatResultSchema.safeParse({ ...(VALID_RESULT as Record<string, unknown>), outcome })
          .success
      ).toBe(true)
    }

    expect(
      CombatResultSchema.safeParse({
        ...(VALID_RESULT as Record<string, unknown>),
        outcome: 'win'
      }).success
    ).toBe(false)
  })

  it('keeps tpk and character-death distinct', () => {
    const tpk = CombatResultSchema.parse({
      ...(VALID_RESULT as Record<string, unknown>),
      outcome: 'tpk'
    })
    const characterDeath = CombatResultSchema.parse({
      ...(VALID_RESULT as Record<string, unknown>),
      outcome: 'character-death'
    })

    expect(tpk.outcome).not.toBe(characterDeath.outcome)
  })

  it('rejects unknown lifecycle fields such as campaignEnd', () => {
    expect(
      CombatResultSchema.safeParse(
        fixture('invalid/combatResult-unknown-field.json')
      ).success
    ).toBe(false)
  })

  it('rejects a non-v4 resultId', () => {
    expect(
      CombatResultSchema.safeParse({
        ...(VALID_RESULT as Record<string, unknown>),
        resultId: 'result-1'
      }).success
    ).toBe(false)
  })
})
