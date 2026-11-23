import { describe, expect, it } from 'vitest'
import { srd2014Pack } from '@content/srd'
import { bardSwordsFighter } from '@content/bardSwordsFighter'
import {
  contentRu,
  localizedName,
  type ContentNameTableKey
} from '../../src/i18n/contentRu'

const TABLE_KEYS: readonly ContentNameTableKey[] = [
  'classes',
  'subclasses',
  'spells',
  'conditions',
  'features'
]

/** Condition ids the UI and the spell effects already use. */
const REQUIRED_CONDITION_IDS = [
  'incapacitated',
  'unconscious',
  'dead',
  'prone',
  'poisoned',
  'frightened',
  'restrained',
  'stunned',
  'blinded',
  'deafened',
  'charmed',
  'exhaustion',
  'faerie-fired',
  'vicious-mockery'
] as const

const CLASS_IDS = srd2014Pack.classes.map((classDef) => classDef.id).sort()
const SUBCLASS_IDS = srd2014Pack.classes
  .flatMap((classDef) => classDef.subclasses.map((subclass) => subclass.id))
  .sort()
const SPELL_IDS = srd2014Pack.spells.map((spell) => spell.id).sort()
const FEATURE_IDS = srd2014Pack.classes
  .flatMap((classDef) => [
    ...classDef.features.map((feature) => feature.id),
    ...classDef.subclasses.flatMap((subclass) =>
      subclass.features.map((feature) => feature.id)
    )
  ])
  .sort()

/** Homebrew features used by the seeded bard/fighter, absent from the SRD pack. */
const HOMEBREW_FEATURE_IDS = [
  'blade-flourish',
  'two-weapon-fighting',
  'fighting-style-defense',
  'combat-superiority',
  'maneuver-riposte',
  'maneuver-precision-attack',
  'maneuver-trip-attack'
] as const

/** Prefixes CharacterSheet tries when a feature keeps an unqualified id. */
const SEED_FEATURE_PREFIXES = bardSwordsFighter.classes.flatMap((entry) => [
  entry.classId,
  ...(entry.subclassId === undefined ? [] : [`${entry.classId}-${entry.subclassId}`])
])

describe('contentRu coverage', () => {
  it('covers every SRD class and subclass by id', () => {
    expect(Object.keys(contentRu.classes)).toHaveLength(12)
    expect(Object.keys(contentRu.classes).sort()).toEqual(CLASS_IDS)
    // The table may also carry local/homebrew names used by the seed character.
    expect(Object.keys(contentRu.subclasses).sort()).toEqual(
      expect.arrayContaining(SUBCLASS_IDS)
    )
    expect(contentRu.subclasses['college-of-swords']).toBe('Коллегия Мечей')
    expect(contentRu.subclasses['battle-master']).toBe('Мастер боя')
  })

  it('covers all 319 SRD spells by id', () => {
    expect(Object.keys(contentRu.spells)).toHaveLength(319)
    expect(Object.keys(contentRu.spells).sort()).toEqual(SPELL_IDS)
  })

  it('covers all 269 SRD class and subclass features by id', () => {
    expect(FEATURE_IDS).toHaveLength(269)
    // Homebrew ids may extend the table; every SRD id must still be present.
    expect(Object.keys(contentRu.features).sort()).toEqual(
      expect.arrayContaining(FEATURE_IDS)
    )
  })

  it('covers homebrew seed features and resolves every seeded feature', () => {
    for (const featureId of HOMEBREW_FEATURE_IDS) {
      expect(
        contentRu.features[featureId],
        `missing homebrew feature "${featureId}"`
      ).toBeTruthy()
    }

    for (const feature of bardSwordsFighter.features) {
      const candidates = [
        feature.id,
        ...SEED_FEATURE_PREFIXES.map((prefix) => `${prefix}-${feature.id}`)
      ]
      const translated = candidates
        .map((candidate) => contentRu.features[candidate])
        .find((name) => name !== undefined)
      expect(translated, `untranslated seed feature "${feature.id}"`).toBeTruthy()
    }
  })

  it('covers the conditions used by the UI and spell effects', () => {
    expect(Object.keys(contentRu.conditions).length).toBeGreaterThanOrEqual(
      REQUIRED_CONDITION_IDS.length
    )

    for (const conditionId of REQUIRED_CONDITION_IDS) {
      expect(
        contentRu.conditions[conditionId],
        `missing condition "${conditionId}"`
      ).toBeTruthy()
    }

    for (const spell of srd2014Pack.spells) {
      const conditionId = spell.effect?.condition
      if (conditionId !== undefined) {
        expect(
          contentRu.conditions[conditionId],
          `spell "${spell.id}" applies untranslated condition "${conditionId}"`
        ).toBeTruthy()
      }
    }
  })

  it('never stores an empty or untranslated name', () => {
    for (const tableKey of TABLE_KEYS) {
      for (const [id, name] of Object.entries(contentRu[tableKey])) {
        const label = `${tableKey}.${id}`
        expect(name.trim(), `${label} is empty`).not.toBe('')
        expect(name, `${label} has no Cyrillic text`).toMatch(/[А-Яа-яЁё]/)
        expect(name, `${label} still equals its id`).not.toBe(id)
      }
    }
  })

  it('uses the established Russian names for the core content', () => {
    expect(contentRu.classes.barbarian).toBe('Варвар')
    expect(contentRu.classes.wizard).toBe('Волшебник')
    expect(contentRu.subclasses['the-fiend']).toBe('Исчадие')
    expect(contentRu.spells.fireball).toBe('Огненный шар')
    expect(contentRu.spells['vicious-mockery']).toBe('Злая насмешка')
    expect(contentRu.conditions.prone).toBe('Сбит с ног')
    expect(contentRu.features['barbarian-rage']).toBe('Ярость')
  })
})

describe('localizedName', () => {
  it('returns the Russian name for a known id', () => {
    expect(localizedName('class', 'barbarian', 'Barbarian')).toBe('Варвар')
    expect(localizedName('subclass', 'the-fiend', 'The Fiend')).toBe('Исчадие')
    expect(localizedName('spell', 'fireball', 'Fireball')).toBe('Огненный шар')
    expect(localizedName('condition', 'prone', 'Prone')).toBe('Сбит с ног')
    expect(localizedName('feature', 'barbarian-rage', 'Rage')).toBe('Ярость')
  })

  it('accepts table names as well as singular kinds', () => {
    expect(localizedName('classes', 'wizard', 'Wizard')).toBe('Волшебник')
    expect(localizedName('spells', 'wish', 'Wish')).toBe('Желание')
    expect(localizedName('features', 'wizard-signature-spell', 'Signature Spell')).toBe(
      'Фирменное заклинание'
    )
  })

  it('returns the fallback for an unknown id', () => {
    expect(localizedName('spell', 'not-a-spell', 'Unknown Spell')).toBe('Unknown Spell')
    expect(localizedName('feature', 'not-a-feature', 'Unknown Feature')).toBe(
      'Unknown Feature'
    )
  })

  it('does not leak a name from another table', () => {
    expect(localizedName('condition', 'fireball', 'Fireball')).toBe('Fireball')
    expect(localizedName('class', 'fireball', 'Fireball')).toBe('Fireball')
  })

  it('falls back to the id when the fallback is empty', () => {
    expect(localizedName('spell', 'not-a-spell', '')).toBe('not-a-spell')
    expect(localizedName('spell', 'not-a-spell', '   ')).toBe('not-a-spell')
  })

  it('prefers the translation over a non-empty fallback', () => {
    expect(localizedName('spell', 'fireball', 'Fireball')).not.toBe('Fireball')
  })
})
