import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Spell } from '@shared/contracts'
import { SpellSchema } from '@shared/contracts'
import { spells as phase1Spells } from '@content/spells'

/**
 * Group 1B: the 319 SRD 5.1 spells are normalized from the Open5e dump into
 * the shared `Spell` contract. These tests pin the contract-facing shape and
 * the seven effects that already exist in the Phase 1 pack.
 */

type RawSpell = {
  slug: string
  name: string
  desc?: string
  higher_level?: string
  material?: string
  range: string
  components: string
  duration: string
  concentration?: string
  requires_concentration?: boolean
  casting_time: string
  level_int: number
  school: string
  dnd_class: string
}

type RawSpellDump = {
  count: number
  results: RawSpell[]
}

function readJson<T>(relativePath: string): T {
  const url = new URL(relativePath, import.meta.url)
  const text = readFileSync(url, 'utf8').replace(/^\uFEFF/, '')
  return JSON.parse(text) as T
}

const raw = readJson<RawSpellDump>('../../src/content/srd/spells.raw.json')
const normalized = readJson<unknown>('../../src/content/srd/spells.normalized.json')

const spells: Spell[] = SpellSchema.array().parse(normalized)
const byId = new Map(spells.map((spell) => [spell.id, spell]))
const rawById = new Map(raw.results.map((spell) => [spell.slug, spell]))

const CLASS_IDS = [
  'barbarian',
  'bard',
  'cleric',
  'druid',
  'fighter',
  'monk',
  'paladin',
  'ranger',
  'rogue',
  'sorcerer',
  'warlock',
  'wizard'
]

const EFFECT_IDS = [
  'vicious-mockery',
  'healing-word',
  'cure-wounds',
  'guiding-bolt',
  'shatter',
  'faerie-fire',
  'hypnotic-pattern'
]

describe('SRD spell normalization', () => {
  it('contains all 319 raw spells with unique ids', () => {
    expect(Array.isArray(normalized)).toBe(true)
    expect(raw.count).toBe(319)
    expect(raw.results).toHaveLength(319)
    expect(spells).toHaveLength(319)
    expect(new Set(spells.map((spell) => spell.id)).size).toBe(319)

    expect(new Set(spells.map((spell) => spell.id))).toEqual(
      new Set(raw.results.map((spell) => spell.slug))
    )
  })

  it('maps the core raw fields one to one', () => {
    for (const spell of spells) {
      const source = rawById.get(spell.id)
      expect(source, spell.id).toBeDefined()
      if (source === undefined) {
        continue
      }

      expect(spell.name, spell.id).toBe(source.name)
      expect(spell.level, spell.id).toBe(source.level_int)
      expect(spell.level, spell.id).toBeGreaterThanOrEqual(0)
      expect(spell.level, spell.id).toBeLessThanOrEqual(9)
      expect(spell.school, spell.id).toBe(source.school)
      expect(spell.range, spell.id).toBe(source.range)
      expect(spell.duration, spell.id).toBe(source.duration)
      expect(spell.castingTime.length, spell.id).toBeLessThanOrEqual(60)

      if (/^1 reaction\b/i.test(source.casting_time)) {
        expect(spell.castingTime, spell.id).toBe('1 reaction')
      } else {
        expect(spell.castingTime, spell.id).toBe(source.casting_time)
      }

      expect(spell.components, spell.id).toEqual(
        source.components
          .split(',')
          .map((part) => part.trim())
          .filter((part) => part.length > 0)
      )
      expect(spell.components.length, spell.id).toBeLessThanOrEqual(6)

      expect(spell.concentration, spell.id).toBe(
        source.concentration === 'yes' || source.requires_concentration === true
      )
    }
  })

  it('keeps raw rules text and appends upcast and material notes', () => {
    for (const spell of spells) {
      const source = rawById.get(spell.id)
      expect(source, spell.id).toBeDefined()
      if (source === undefined) {
        continue
      }

      const description = (source.desc ?? '').trim()
      const higherLevel = (source.higher_level ?? '').trim()
      const material = (source.material ?? '').trim()

      expect(spell.description.length, spell.id).toBeGreaterThan(0)
      expect(spell.description.length, spell.id).toBeLessThanOrEqual(10_000)
      expect(spell.description.startsWith(description), spell.id).toBe(true)

      if (higherLevel.length > 0) {
        expect(spell.description, spell.id).toContain(
          `На больших уровнях: ${higherLevel}`
        )
      }
      if (material.length > 0) {
        expect(spell.description, spell.id).toContain(material)
      }
    }
  })

  it('copies the seven Phase 1 effects and their guided automation', () => {
    const phase1Effects = new Map(
      phase1Spells
        .filter((spell) => spell.effect !== undefined)
        .map((spell) => [spell.id, spell])
    )

    expect(new Set(phase1Effects.keys())).toEqual(new Set(EFFECT_IDS))
    expect(spells.filter((spell) => spell.effect !== undefined)).toHaveLength(7)

    for (const id of EFFECT_IDS) {
      const spell = byId.get(id)
      const phase1 = phase1Effects.get(id)

      expect(spell, id).toBeDefined()
      expect(phase1, id).toBeDefined()
      if (spell === undefined || phase1 === undefined) {
        continue
      }

      expect(spell.effect, id).toStrictEqual(phase1.effect)
      expect(spell.effect?.automation, id).toBe('full')
      expect(spell.automation, id).toBe(phase1.automation)
      expect(spell.automation, id).toBe('guided')
    }
  })

  it('leaves every other spell as a reference without an effect', () => {
    for (const spell of spells) {
      if (EFFECT_IDS.includes(spell.id)) {
        continue
      }

      expect(spell.effect, spell.id).toBeUndefined()
      expect(spell.automation, spell.id).toBe('reference')
    }
  })

  it('maps dnd_class names to class slugs', () => {
    for (const spell of spells) {
      expect(spell.classes.length, spell.id).toBeGreaterThan(0)
      expect(spell.classes.length, spell.id).toBeLessThanOrEqual(8)
      expect(new Set(spell.classes).size, spell.id).toBe(spell.classes.length)

      for (const classId of spell.classes) {
        expect(CLASS_IDS, spell.id).toContain(classId)
      }
    }

    expect(byId.get('acid-arrow')?.classes).toEqual(['druid', 'wizard'])
    expect(byId.get('fireball')?.classes).toEqual(['sorcerer', 'wizard'])
    expect(byId.get('vicious-mockery')?.classes).toEqual(['bard'])
    expect(byId.get('eldritch-blast')?.classes).toEqual(['warlock'])
    expect(byId.get('cure-wounds')?.classes).toEqual([
      'bard',
      'cleric',
      'druid',
      'paladin',
      'ranger'
    ])
    expect(byId.get('detect-magic')?.classes).toEqual([
      'bard',
      'cleric',
      'druid',
      'paladin',
      'ranger',
      'sorcerer',
      'wizard'
    ])

    const classUnion = new Set(spells.flatMap((spell) => spell.classes))
    expect(classUnion).toEqual(
      new Set(['bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard'])
    )
  })

  it('moves long reaction triggers into the description', () => {
    for (const id of ['counterspell', 'hellish-rebuke']) {
      const spell = byId.get(id)
      const source = rawById.get(id)

      expect(spell, id).toBeDefined()
      expect(source, id).toBeDefined()
      if (spell === undefined || source === undefined) {
        continue
      }

      expect(spell.castingTime).toBe('1 reaction')
      expect(spell.description).toContain(`Триггер: ${source.casting_time}`)
    }
  })
})
