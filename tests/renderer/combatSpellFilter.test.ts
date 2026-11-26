import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CharacterSheet, Combatant, CombatState, GameSnapshot } from '@shared/contracts'
import { EMPTY_COMBAT_ECONOMY } from '@shared/contracts'
import { srd2014Pack } from '@content/srd'
import CombatHotbar from '../../src/renderer/components/CombatHotbar'
import { availableCombatSpells } from '../../src/renderer/components/combatSpellBarModel'
import { combatantSide } from '../../src/renderer/components/combatWindowModel'
import {
  filterCombatSpells,
  isCombatSpell
} from '../../src/renderer/components/combatSpellFilter'

const t = (key: string): string => key

function spell(id: string) {
  const found = srd2014Pack.spells.find((candidate) => candidate.id === id)
  if (found === undefined) throw new Error(`Missing SRD spell ${id}`)
  return found
}

function makeCombatant(
  input: Pick<Combatant, 'id' | 'name' | 'kind'> & Partial<Combatant>
): Combatant {
  return {
    hp: { current: 10, max: 10, temp: 0 },
    ac: 13,
    initiative: 0,
    conditions: [],
    isActive: false,
    economy: { ...EMPTY_COMBAT_ECONOMY },
    ...input
  }
}

function makeCombat(): CombatState {
  return {
    id: 'combat-filter',
    encounterId: 'test',
    round: 1,
    turnIndex: 0,
    status: 'active',
    combatants: [
      makeCombatant({
        id: 'hero',
        name: 'Hero',
        kind: 'player',
        characterId: 'hero',
        isActive: true,
        speed: 30
      }),
      makeCombatant({ id: 'goblin', name: 'Goblin', kind: 'enemy' })
    ],
    log: []
  }
}

function makeSheet(spells: CharacterSheet['spells']): CharacterSheet {
  return {
    id: 'hero',
    name: 'Hero',
    spells,
    preparedSpellIds: spells.map((entry) => entry.id),
    spellSlots: {
      '1': { used: 0, max: 2, recharge: 'long' },
      '3': { used: 0, max: 1, recharge: 'long' }
    },
    features: [],
    resources: {},
    inventory: []
  } as unknown as CharacterSheet
}

function availableIds(spells: CharacterSheet['spells']): string[] {
  const combat = makeCombat()
  const active = combat.combatants.find((combatant) => combatant.isActive) ?? null
  const actor = combat.combatants.find((combatant) => combatant.id === 'hero') ?? null
  return availableCombatSpells({
    snapshot: { combat } as GameSnapshot,
    combat,
    loading: false,
    sheet: makeSheet(spells),
    actor,
    active,
    spells,
    t
  }).map((entry) => entry.spell.id)
}

describe('combat spell filter', () => {
  it('excludes known utility, ritual and research spells', () => {
    const excluded = [
      'detect-magic',
      'identify',
      'comprehend-languages',
      'detect-poison-and-disease',
      'find-traps',
      'locate-creature',
      'alarm',
      'unseen-servant',
      'message',
      'prestidigitation',
      'druidcraft',
      'thaumaturgy',
      'minor-illusion'
    ]

    for (const id of excluded) {
      expect(isCombatSpell(spell(id)), id).toBe(false)
    }
  })

  it('keeps damage, healing, defence and control spells', () => {
    for (const id of ['fireball', 'cure-wounds', 'shield', 'charm-person']) {
      expect(isCombatSpell(spell(id)), id).toBe(true)
    }
    expect(isCombatSpell(spell('command'))).toBe(true)
  })

  it('filters a spell list without reordering the survivors', () => {
    const spells = [
      spell('detect-magic'),
      spell('fireball'),
      spell('identify'),
      spell('cure-wounds'),
      spell('shield'),
      spell('charm-person')
    ]

    expect(filterCombatSpells(spells).map((entry) => entry.id)).toEqual([
      'fireball',
      'cure-wounds',
      'shield',
      'charm-person'
    ])
  })

  it('keeps excluded spells out of the combat hotbar model', () => {
    const ids = availableIds([
      spell('detect-magic'),
      spell('fireball'),
      spell('charm-person')
    ])

    expect(ids).not.toContain('detect-magic')
    expect(ids).toContain('fireball')
    expect(ids).toContain('charm-person')
  })

  it('does not render excluded spells in the hotbar markup', () => {
    const combat = makeCombat()
    const hero = combat.combatants[0]
    if (hero === undefined) throw new Error('Missing hero')
    const sheet = makeSheet([
      spell('detect-magic'),
      spell('fireball'),
      spell('charm-person')
    ])
    const html = renderToStaticMarkup(
      createElement(CombatHotbar, {
        combat,
        active: hero,
        tab: 'class',
        onTabChange: () => undefined,
        canAttack: true,
        attackReason: 'attack',
        onAttack: () => undefined,
        snapshotProp: {
          character: sheet,
          companions: [],
          combat
        } as unknown as GameSnapshot
      })
    )

    expect(html).not.toContain('data-spell-id="detect-magic"')
    expect(html).toContain('data-spell-id="fireball"')
    expect(html).toContain('data-spell-id="charm-person"')
  })

  it('shows the dominated status with rounds and the party side', () => {
    const base = makeCombat()
    const hero = base.combatants[0]
    if (hero === undefined) throw new Error('Missing hero')
    const dominatedHero: Combatant = {
      ...hero,
      conditions: ['dominated'],
      conditionTimers: { dominated: 4 }
    }
    const combat: CombatState = {
      ...base,
      combatants: [dominatedHero, ...base.combatants.slice(1)]
    }
    const html = renderToStaticMarkup(
      createElement(CombatHotbar, {
        combat,
        active: dominatedHero,
        tab: 'general',
        onTabChange: () => undefined,
        canAttack: true,
        attackReason: 'attack',
        onAttack: () => undefined,
        snapshotProp: {
          character: makeSheet([]),
          companions: [],
          combat
        } as unknown as GameSnapshot
      })
    )

    expect(html).toContain('data-condition="dominated"')
    expect(html).toContain('Подчинён')
    expect(html).toContain('ещё 4 р.')

    const goblin = base.combatants.find((entry) => entry.id === 'goblin')
    if (goblin === undefined) throw new Error('Missing goblin')
    expect(combatantSide({ ...goblin, conditions: ['dominated'] })).toBe('party')
  })
})
