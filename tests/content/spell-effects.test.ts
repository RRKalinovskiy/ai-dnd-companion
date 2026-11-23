import { describe, expect, it } from 'vitest'
import type { Spell, SpellEffect } from '@shared/contracts'
import { SpellEffectSchema, SpellSchema } from '@shared/contracts'
import { spells } from '@content/spells'

/**
 * Phase 1 spell effects. The table mirrors the contract agreed for Group 2A:
 * seven spells resolve without extra state, everything else stays guided.
 */
const expectedEffects: Record<string, SpellEffect> = {
  'vicious-mockery': {
    kind: 'save',
    target: 'one',
    saveAbility: 'wis',
    damage: '2d4',
    damageType: 'psychic',
    halfOnSave: false,
    automation: 'full'
  },
  'healing-word': {
    kind: 'heal',
    target: 'one',
    heal: '1d4+3',
    upcastDice: '1d4',
    halfOnSave: false,
    automation: 'full'
  },
  'cure-wounds': {
    kind: 'heal',
    target: 'one',
    heal: '1d8+3',
    upcastDice: '1d8',
    halfOnSave: false,
    automation: 'full'
  },
  'guiding-bolt': {
    kind: 'attack',
    target: 'one',
    damage: '4d6',
    damageType: 'radiant',
    upcastDice: '1d6',
    halfOnSave: false,
    automation: 'full'
  },
  shatter: {
    kind: 'save',
    target: 'all-enemies',
    saveAbility: 'con',
    damage: '3d8',
    damageType: 'thunder',
    upcastDice: '1d8',
    halfOnSave: true,
    automation: 'full'
  },
  'faerie-fire': {
    kind: 'save',
    target: 'all-enemies',
    saveAbility: 'dex',
    condition: 'faerie-fired',
    conditionDuration: 'minute',
    halfOnSave: false,
    automation: 'full'
  },
  'hypnotic-pattern': {
    kind: 'save',
    target: 'all-enemies',
    saveAbility: 'wis',
    condition: 'incapacitated',
    conditionDuration: 'minute',
    halfOnSave: false,
    automation: 'full'
  }
}

function spellById(id: string): Spell {
  const spell = spells.find((entry) => entry.id === id)
  if (spell === undefined) {
    throw new Error(`Missing spell: ${id}`)
  }
  return spell
}

describe('spell effects', () => {
  it('keeps the spell pack intact', () => {
    expect(spells).toHaveLength(13)
    expect(new Set(spells.map((spell) => spell.id)).size).toBe(spells.length)
    expect(spells.filter((spell) => spell.effect !== undefined)).toHaveLength(7)
  })

  it('parses every spell and effect with the shared schemas', () => {
    for (const spell of spells) {
      expect(() => SpellSchema.parse(spell)).not.toThrow()

      if (spell.effect !== undefined) {
        expect(() => SpellEffectSchema.parse(spell.effect)).not.toThrow()
      }
    }

    for (const spell of spells) {
      const parsed = SpellSchema.parse(spell)
      expect(parsed.id).toBe(spell.id)
      expect(parsed.name).toBe(spell.name)
      expect(parsed.description).toBe(spell.description)
    }
  })

  it('matches the Phase 1 effect table', () => {
    for (const [id, expected] of Object.entries(expectedEffects)) {
      const parsed = SpellSchema.parse(spellById(id))

      expect(parsed.effect, id).toBeDefined()
      expect(parsed.effect, id).toStrictEqual(expected)
    }
  })

  it('keeps concentration on Faerie Fire and Hypnotic Pattern', () => {
    expect(spellById('faerie-fire').concentration).toBe(true)
    expect(spellById('hypnotic-pattern').concentration).toBe(true)
    expect(spellById('faerie-fire').effect?.conditionDuration).toBe('minute')
    expect(spellById('hypnotic-pattern').effect?.conditionDuration).toBe('minute')
  })

  it('lets Shatter deal half damage on a successful save', () => {
    const effect = spellById('shatter').effect

    expect(effect?.halfOnSave).toBe(true)
    expect(effect?.saveAbility).toBe('con')
    expect(effect?.damage).toBe('3d8')
    expect(effect?.damageType).toBe('thunder')
  })

  it('keeps non-effect spells guided', () => {
    for (const spell of spells) {
      if (spell.effect === undefined) {
        expect(spell.automation).toBe('guided')
      }
    }
  })
})
