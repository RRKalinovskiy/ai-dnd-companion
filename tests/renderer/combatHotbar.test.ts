import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type {
  CharacterSheet,
  Combatant,
  CombatState,
  GameSnapshot,
  Item,
  Spell,
  SpellEffect
} from '@shared/contracts'
import CombatHotbar from '../../src/renderer/components/CombatHotbar'
import {
  groupSpellsByLevel,
  HOTBAR_TABS,
  hotbarConditions,
  hotbarEconomy,
  hotbarItems,
  hotbarResources,
  hotbarWeaponSlots,
  spellSlotCounters
} from '../../src/renderer/components/combatHotbarModel'
import type { CombatSpellEntry } from '../../src/renderer/components/combatSpellBarModel'

function makeCombatant(
  input: Pick<Combatant, 'id' | 'name' | 'kind'> & Partial<Combatant>
): Combatant {
  return {
    hp: { current: 10, max: 10, temp: 0 },
    ac: 13,
    initiative: 0,
    conditions: [],
    isActive: false,
    economy: {
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      attacksRemaining: 1,
      movementUsed: 0,
      bonusActionSpellCast: false,
      leveledSpellCast: false
    },
    ...input
  }
}

function makeCombat(): CombatState {
  const hero = makeCombatant({
    id: 'hero',
    characterId: 'hero',
    name: 'Hero',
    kind: 'player',
    isActive: true,
    speed: 30,
    hp: { current: 20, max: 20, temp: 3 },
    conditions: ['poisoned'],
    conditionTimers: { poisoned: 2 },
    conditionSources: { poisoned: 'poison' }
  })
  const goblin = makeCombatant({
    id: 'goblin',
    name: 'Goblin',
    kind: 'enemy',
    hp: { current: 7, max: 7, temp: 0 }
  })

  return {
    id: 'combat-hotbar',
    encounterId: 'arena',
    round: 1,
    turnIndex: 0,
    status: 'active',
    combatants: [hero, goblin],
    log: [],
    setup: { mapId: 'arena', width: 10, height: 10 },
    tokens: [
      { combatantId: 'hero', cell: { x: 1, y: 1 }, size: 1 },
      { combatantId: 'goblin', cell: { x: 8, y: 8 }, size: 1 }
    ],
    phase: null
  }
}

function makeItem(
  input: Pick<Item, 'id' | 'name' | 'type'> & Partial<Item>
): Item {
  return {
    quantity: 1,
    equipped: false,
    description: '',
    properties: {},
    ...input
  }
}

function makeEffect(
  input: Partial<SpellEffect> & Pick<SpellEffect, 'kind'>
): SpellEffect {
  return { target: 'one', halfOnSave: false, automation: 'full', ...input }
}

function makeSpell(input: Partial<Spell> & Pick<Spell, 'id'>): Spell {
  return {
    name: input.id,
    level: 1,
    school: 'Evocation',
    castingTime: '1 action',
    range: '60 feet',
    components: ['V'],
    duration: 'Instantaneous',
    concentration: false,
    description: '',
    automation: 'reference',
    classes: [],
    ...input
  }
}

const magicMissile = makeSpell({
  id: 'magic-missile',
  name: 'Magic Missile',
  effect: makeEffect({ kind: 'attack', target: 'one', damage: '3d4' })
})

function makeSheet(overrides: Partial<CharacterSheet> = {}): CharacterSheet {
  return {
    id: 'hero',
    name: 'Hero',
    spells: [magicMissile],
    preparedSpellIds: ['magic-missile'],
    spellSlots: {
      '1': { used: 0, max: 2, recharge: 'long' },
      '3': { used: 2, max: 2, recharge: 'long' }
    },
    resources: {
      rage: { used: 1, max: 3, recharge: 'long' },
      ki: { used: 0, max: 2, recharge: 'short' }
    },
    inventory: [
      makeItem({
        id: 'longsword',
        name: 'Longsword',
        type: 'weapon',
        equipped: true,
        properties: { damage: '1d8' }
      }),
      makeItem({
        id: 'dagger',
        name: 'Dagger',
        type: 'weapon',
        equipped: true,
        properties: { damage: '1d4' }
      }),
      makeItem({
        id: 'potion-of-healing',
        name: 'Potion of Healing',
        type: 'consumable',
        quantity: 2
      })
    ],
    features: [
      {
        id: 'second-wind',
        name: 'Second Wind',
        description: 'Recover hit points.',
        source: 'Fighter',
        action: 'bonus',
        automation: 'reference'
      },
      {
        id: 'fighting-style',
        name: 'Fighting Style',
        description: 'Passive bonus.',
        source: 'Fighter',
        action: 'passive',
        automation: 'reference'
      }
    ],
    ...overrides
  } as unknown as CharacterSheet
}

function makeSnapshot(sheet: CharacterSheet, combat: CombatState): GameSnapshot {
  return { character: sheet, companions: [], combat } as unknown as GameSnapshot
}

describe('combat hotbar model', () => {
  it('exposes the five categories in the requested order', () => {
    expect(HOTBAR_TABS).toEqual([
      'general',
      'class',
      'items',
      'passives',
      'special'
    ])
  })

  it('resolves main-hand, off-hand and two-handed weapons', () => {
    const dual = hotbarWeaponSlots(makeSheet())
    expect(dual.main?.id).toBe('longsword')
    expect(dual.off?.id).toBe('dagger')
    expect(dual.twoHanded).toBe(false)
    expect(dual.conflict).toBe(false)

    const twoHanded = hotbarWeaponSlots(
      makeSheet({
        inventory: [
          makeItem({
            id: 'greatsword',
            name: 'Greatsword',
            type: 'weapon',
            equipped: true,
            properties: { twoHanded: true }
          })
        ]
      })
    )
    expect(twoHanded.main?.id).toBe('greatsword')
    expect(twoHanded.off).toBeNull()
    expect(twoHanded.twoHanded).toBe(true)

    expect(hotbarWeaponSlots(null)).toEqual({
      main: null,
      off: null,
      twoHanded: false,
      conflict: false
    })
  })

  it('flags a legacy shield plus two weapons conflict', () => {
    const sheet = makeSheet({
      inventory: [
        makeItem({
          id: 'longsword',
          name: 'Longsword',
          type: 'weapon',
          equipped: true
        }),
        makeItem({ id: 'dagger', name: 'Dagger', type: 'weapon', equipped: true }),
        makeItem({
          id: 'shield',
          name: 'Shield',
          type: 'armor',
          equipped: true,
          properties: { armorType: 'shield' }
        })
      ]
    })

    expect(hotbarWeaponSlots(sheet).conflict).toBe(true)
  })

  it('returns all nine spell circles with remaining and max values', () => {
    const counters = spellSlotCounters(makeSheet())

    expect(counters).toHaveLength(9)
    expect(counters[0]).toEqual({
      level: 1,
      roman: 'I',
      remaining: 2,
      max: 2,
      hasSlots: true
    })
    expect(counters[1]).toEqual({
      level: 2,
      roman: 'II',
      remaining: 0,
      max: 0,
      hasSlots: false
    })
    expect(counters[2]).toMatchObject({
      level: 3,
      roman: 'III',
      remaining: 0,
      max: 2,
      hasSlots: true
    })
    expect(spellSlotCounters(null)).toHaveLength(9)
    expect(spellSlotCounters(null).every((slot) => !slot.hasSlots)).toBe(true)
  })

  it('summarises the action economy and movement', () => {
    const active = makeCombatant({
      id: 'hero',
      name: 'Hero',
      kind: 'player',
      speed: 30,
      economy: {
        actionUsed: true,
        bonusActionUsed: false,
        reactionUsed: true,
        attacksRemaining: 1,
        movementUsed: 10,
        bonusActionSpellCast: false,
        leveledSpellCast: false
      }
    })

    expect(hotbarEconomy(active)).toEqual({
      actionUsed: true,
      bonusActionUsed: false,
      reactionUsed: true,
      attacksRemaining: 1,
      movementRemaining: 20,
      speed: 30
    })
  })

  it('deduplicates conditions and keeps timers, sources and duplicate counts', () => {
    const active = makeCombatant({
      id: 'hero',
      name: 'Hero',
      kind: 'player',
      conditions: ['poisoned', 'poisoned', 'prone'],
      conditionTimers: { poisoned: 2 },
      conditionSources: { poisoned: 'poison' }
    })

    expect(hotbarConditions(active)).toEqual([
      { id: 'poisoned', rounds: 2, sourceSpellId: 'poison', count: 2 },
      { id: 'prone', rounds: undefined, sourceSpellId: undefined, count: 1 }
    ])
  })

  it('groups available spells by tier without losing the saved order', () => {
    const entries = [
      { spell: { level: 1 }, id: 'a' },
      { spell: { level: 0 }, id: 'b' },
      { spell: { level: 1 }, id: 'c' },
      { spell: { level: 3 }, id: 'd' }
    ] as unknown as CombatSpellEntry[]

    expect(groupSpellsByLevel(entries).map((group) => group.level)).toEqual([0, 1, 3])
    expect(groupSpellsByLevel(entries)[1]?.entries).toEqual([entries[0], entries[2]])
  })

  it('sorts resources and excludes weapons from the items tab', () => {
    const sheet = makeSheet()

    expect(hotbarResources(sheet).map((resource) => resource.id)).toEqual(['ki', 'rage'])
    expect(hotbarResources(sheet)[1]).toMatchObject({ remaining: 2, max: 3 })
    expect(hotbarResources(null)).toEqual([])
    expect(hotbarItems(sheet).map((item) => item.id)).toEqual(['potion-of-healing'])
    expect(hotbarItems(null)).toEqual([])
  })
})

describe('combat hotbar markup', () => {
  const hero = makeCombatant({
    id: 'hero',
    characterId: 'hero',
    name: 'Hero',
    kind: 'player',
    isActive: true,
    speed: 30,
    hp: { current: 20, max: 20, temp: 3 },
    conditions: ['poisoned'],
    conditionTimers: { poisoned: 2 },
    conditionSources: { poisoned: 'poison' }
  })
  const goblin = makeCombatant({
    id: 'goblin',
    name: 'Goblin',
    kind: 'enemy',
    hp: { current: 7, max: 7, temp: 0 }
  })
  const combat = makeCombat()
  const sheet = makeSheet()

  function render(tab: 'general' | 'class', selectedSpellId?: string): string {
    return renderToStaticMarkup(
      createElement(CombatHotbar, {
        combat,
        active: hero,
        tab,
        onTabChange: () => undefined,
        hasMap: true,
        canAttack: true,
        attackReason: 'attack',
        onAttack: () => undefined,
        snapshotProp: makeSnapshot(sheet, combat),
        ...(selectedSpellId === undefined
          ? {}
          : { initialSelectedSpellId: selectedSpellId })
      })
    )
  }

  it('renders hero HP, temp HP, conditions, weapon hands, tabs, circles and disabled reasons', () => {
    const html = render('general')

    expect(html).toContain('data-hotbar="true"')
    expect(html).toContain('HP 20/20')
    expect(html).toContain('+3')
    expect(html).toContain('data-condition="poisoned"')
    expect(html).toContain('data-weapon-id="longsword"')
    expect(html).toContain('data-weapon-id="dagger"')
    expect((html.match(/role="tab"/g) ?? [])).toHaveLength(5)
    expect(html).toContain('data-circle="1"')
    expect(html).toContain('data-circle="9"')
    expect(html).toContain('data-tile-id="attack"')
    expect(html).toContain('data-tile-id="dash"')
    expect(html).toContain('aria-disabled="true"')
    expect(html).toContain('aria-pressed="false"')
  })

  it('renders available spells in class tiers and the selected cast footer', () => {
    const html = render('class', 'magic-missile')

    expect(html).toContain('data-spell-id="magic-missile"')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('data-tile-id="feature-second-wind"')
    expect(html).toContain('data-cast-footer="true"')
    expect(html).toContain('Скастовать')
  })

  it('keeps unavailable engineered actions visible but disabled', () => {
    const html = render('class')

    expect(html).toContain('data-tile-id="feature-second-wind"')
    expect(html).toContain('движком')
  })
})
