import { describe, expect, it } from 'vitest'

import type {
  CharacterSheet,
  Combatant,
  CombatState,
  GameSnapshot,
  Spell,
  SpellEffect
} from '@shared/contracts'
import {
  availableCombatSpells,
  briefSpellDescription,
  defaultSpellSelection,
  evaluateCombatSpell,
  heroStorageId,
  isSpellSelected,
  mergeSpellOrder,
  moveSpellInOrder,
  orderSpellsById,
  placeHoverCard,
  readSpellLock,
  readSpellOrder,
  spellLockStorageKey,
  spellOrderStorageKey,
  writeSpellLock,
  writeSpellOrder
} from '../../src/renderer/components/combatSpellBarModel'
import type {
  StorageLike
} from '../../src/renderer/components/combatSpellBarModel'

const t = (key: string): string => key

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

function makeCombat(overrides: Partial<CombatState> = {}): CombatState {
  const hero = makeCombatant({
    id: 'hero',
    characterId: 'hero',
    name: 'Hero',
    kind: 'player',
    isActive: true,
    speed: 30
  })
  const goblin = makeCombatant({
    id: 'goblin',
    name: 'Goblin',
    kind: 'enemy',
    hp: { current: 7, max: 7, temp: 0 }
  })

  return {
    id: 'combat-1',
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
    phase: null,
    ...overrides
  }
}

function makeSnapshot(combat: CombatState | null): GameSnapshot {
  return { combat } as unknown as GameSnapshot
}

function makeSheet(
  spells: Spell[],
  options: {
    preparedSpellIds?: string[]
    spellSlots?: Record<string, { used: number; max: number }>
  } = {}
): CharacterSheet {
  return {
    id: 'hero',
    name: 'Hero',
    spells,
    spellSlots: options.spellSlots ?? { '1': { used: 0, max: 2 } },
    ...(options.preparedSpellIds === undefined
      ? {}
      : { preparedSpellIds: options.preparedSpellIds })
  } as unknown as CharacterSheet
}

function effect(
  input: Partial<SpellEffect> & Pick<SpellEffect, 'kind'>
): SpellEffect {
  return {
    target: 'one',
    halfOnSave: false,
    automation: 'full',
    ...input
  }
}

function makeSpell(input: Partial<Spell> & Pick<Spell, 'id'>): Spell {
  return {
    name: input.id,
    level: 1,
    school: 'Evocation',
    castingTime: '1 action',
    range: '60 feet',
    components: ['V', 'S'],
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
  effect: effect({ kind: 'attack', target: 'one', damage: '3d4', damageType: 'force' })
})
const shield = makeSpell({
  id: 'shield',
  name: 'Shield',
  castingTime: '1 reaction',
  effect: effect({ kind: 'utility', target: 'self' })
})
const cureWounds = makeSpell({
  id: 'cure-wounds',
  name: 'Cure Wounds',
  effect: effect({ kind: 'heal', target: 'one', heal: '1d8' })
})
const unpreparedSpell = makeSpell({
  id: 'unprepared-spell',
  name: 'Unprepared Spell',
  effect: effect({ kind: 'attack', target: 'one', damage: '1d6' })
})
const bonusSpell = makeSpell({
  id: 'bonus-spell',
  name: 'Bonus Spell',
  castingTime: '1 bonus action',
  effect: effect({ kind: 'utility', target: 'self' })
})
const longCast = makeSpell({
  id: 'long-cast',
  name: 'Long Cast',
  castingTime: '1 minute',
  effect: effect({ kind: 'utility', target: 'self' })
})
const noSlotSpell = makeSpell({
  id: 'no-slot-spell',
  name: 'No Slot Spell',
  level: 2,
  effect: effect({ kind: 'attack', target: 'one', damage: '2d6' })
})
const allEnemies = makeSpell({
  id: 'all-enemies',
  name: 'All Enemies',
  effect: effect({ kind: 'save', target: 'all-enemies', damage: '2d6' })
})

const SUITE = [
  magicMissile,
  shield,
  cureWounds,
  unpreparedSpell,
  bonusSpell,
  longCast,
  noSlotSpell
]
const PREPARED = [
  'magic-missile',
  'shield',
  'cure-wounds',
  'bonus-spell',
  'long-cast',
  'no-slot-spell'
]

function availableIds(
  combat: CombatState,
  spells: readonly Spell[],
  sheet: CharacterSheet,
  options: { isCasting?: boolean } = {}
): string[] {
  const active = combat.combatants.find((combatant) => combatant.isActive) ?? null
  const actor = combat.combatants.find((combatant) => combatant.id === 'hero') ?? null
  return availableCombatSpells({
    snapshot: makeSnapshot(combat),
    combat,
    loading: false,
    sheet,
    actor,
    active,
    spells,
    t,
    ...(options.isCasting === undefined ? {} : { isCasting: options.isCasting })
  })
    .map((entry) => entry.spell.id)
    .sort()
}

function memoryStorage(initial: Record<string, string> = {}): StorageLike & {
  map: Map<string, string>
} {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    }
  }
}

describe('combat spell availability', () => {
  it('shows only prepared spells that fit the turn economy, slots and targets', () => {
    const combat = makeCombat({
      combatants: makeCombat().combatants.map((combatant) =>
        combatant.id === 'hero'
          ? { ...combatant, economy: { ...combatant.economy, bonusActionUsed: true } }
          : combatant
      )
    })
    const sheet = makeSheet(SUITE, { preparedSpellIds: PREPARED })

    expect(availableIds(combat, SUITE, sheet)).toEqual([
      'cure-wounds',
      'magic-missile',
      'shield'
    ])
  })

  it('hides target spells when no living enemy exists but keeps support spells', () => {
    const combat = makeCombat({
      combatants: makeCombat().combatants.filter((combatant) => combatant.kind === 'player')
    })
    const spells = [magicMissile, shield, cureWounds]
    const sheet = makeSheet(spells)

    expect(availableIds(combat, spells, sheet)).toEqual(['cure-wounds', 'shield'])
  })

  it('hides every spell when another combatant is active', () => {
    const combat = makeCombat({
      combatants: makeCombat().combatants.map((combatant) => ({
        ...combatant,
        isActive: combatant.id === 'goblin'
      }))
    })
    const sheet = makeSheet(SUITE, { preparedSpellIds: PREPARED })

    expect(availableIds(combat, SUITE, sheet)).toEqual([])
  })

  it('respects action and bonus-action economy', () => {
    const combat = makeCombat({
      combatants: makeCombat().combatants.map((combatant) =>
        combatant.id === 'hero'
          ? { ...combatant, economy: { ...combatant.economy, actionUsed: true } }
          : combatant
      )
    })
    const spells = [magicMissile, shield, cureWounds, bonusSpell]
    const sheet = makeSheet(spells)

    expect(availableIds(combat, spells, sheet)).toEqual(['bonus-spell', 'shield'])
  })

  it('hides everything while the caster is incapacitated', () => {
    const combat = makeCombat({
      combatants: makeCombat().combatants.map((combatant) =>
        combatant.id === 'hero'
          ? { ...combatant, conditions: ['stunned'] }
          : combatant
      )
    })
    const sheet = makeSheet(SUITE, { preparedSpellIds: PREPARED })

    expect(availableIds(combat, SUITE, sheet)).toEqual([])
  })

  it('hides an all-enemies spell when the encounter has no living enemies', () => {
    const withoutEnemies = makeCombat({
      combatants: makeCombat().combatants.filter((combatant) => combatant.kind === 'player')
    })
    const withEnemy = makeCombat()
    const spells = [allEnemies]
    const sheet = makeSheet(spells)

    expect(availableIds(withoutEnemies, spells, sheet)).toEqual([])
    expect(availableIds(withEnemy, spells, sheet)).toEqual(['all-enemies'])
  })

  it('treats a missing prepared list as "all spells are available"', () => {
    const combat = makeCombat()
    const spells = [magicMissile, shield]
    const sheet = makeSheet(spells)

    expect(availableIds(combat, spells, sheet)).toEqual(['magic-missile', 'shield'])
  })

  it('hides every spell while a cast is already in flight', () => {
    const combat = makeCombat()
    const sheet = makeSheet([magicMissile])

    expect(availableIds(combat, [magicMissile], sheet, { isCasting: true })).toEqual([])
  })
})

describe('spell selection', () => {
  const fireBolt = makeSpell({
    id: 'fire-bolt',
    name: 'Fire Bolt',
    level: 0,
    effect: effect({ kind: 'attack', target: 'one', damage: '1d10' })
  })

  function entryFor(spellToEvaluate: Spell, combat: CombatState, sheet: CharacterSheet) {
    const active = combat.combatants.find((combatant) => combatant.isActive) ?? null
    const actor = combat.combatants.find((combatant) => combatant.id === 'hero') ?? null
    return evaluateCombatSpell(spellToEvaluate, {
      snapshot: makeSnapshot(combat),
      combat,
      loading: false,
      sheet,
      actor,
      active,
      spells: [spellToEvaluate],
      t
    })
  }

  it('selects the first legal target and the first available slot', () => {
    const combat = makeCombat()
    const sheet = makeSheet([cureWounds])

    expect(defaultSpellSelection(entryFor(cureWounds, combat, sheet))).toEqual({
      spellId: 'cure-wounds',
      targetId: 'hero',
      slotLevel: 1
    })
  })

  it('selects an enemy target and leaves cantrip slots undefined', () => {
    const combat = makeCombat()
    const sheet = makeSheet([fireBolt], { spellSlots: {} })

    expect(defaultSpellSelection(entryFor(fireBolt, combat, sheet))).toEqual({
      spellId: 'fire-bolt',
      targetId: 'goblin',
      slotLevel: undefined
    })
  })

  it('leaves the target empty for self-only spells', () => {
    expect(
      defaultSpellSelection(entryFor(shield, makeCombat(), makeSheet([shield])))
    ).toEqual({ spellId: 'shield', targetId: '', slotLevel: 1 })
  })

  it('marks exactly the clicked spell as selected', () => {
    const entry = entryFor(shield, makeCombat(), makeSheet([shield]))
    expect(isSpellSelected(entry, 'shield')).toBe(true)
    expect(isSpellSelected(entry, 'magic-missile')).toBe(false)
  })
})

describe('spell order and lock persistence', () => {
  it('keeps the saved order and appends new spells at the end', () => {
    expect(mergeSpellOrder(['b', 'a', 'gone', 'a'], ['a', 'b', 'c', 'd'])).toEqual([
      'b',
      'a',
      'c',
      'd'
    ])
    expect(mergeSpellOrder([], ['a', 'b'])).toEqual(['a', 'b'])
    expect(mergeSpellOrder(null, ['a', 'b'])).toEqual(['a', 'b'])
  })

  it('orders known spells by id and appends unknown ones in natural order', () => {
    const spells = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
    expect(orderSpellsById(spells, ['c', 'a', 'missing']).map((spell) => spell.id)).toEqual([
      'c',
      'a',
      'b',
      'd'
    ])
  })

  it('moves an icon before or after its drop target', () => {
    expect(moveSpellInOrder(['a', 'b', 'c'], 'c', 'a', 'before')).toEqual([
      'c',
      'a',
      'b'
    ])
    expect(moveSpellInOrder(['a', 'b', 'c'], 'a', 'b', 'after')).toEqual([
      'b',
      'a',
      'c'
    ])
    expect(moveSpellInOrder(['a', 'b', 'c'], 'a', 'b', 'before')).toEqual([
      'a',
      'b',
      'c'
    ])
  })

  it('appends the source if the drop target vanished or is the same icon', () => {
    expect(moveSpellInOrder(['a', 'b'], 'b', 'missing', 'before')).toEqual([
      'a',
      'b'
    ])
    expect(moveSpellInOrder(['a', 'b'], 'b', 'b', 'before')).toEqual(['a', 'b'])
  })

  it('uses the documented per-hero storage keys', () => {
    expect(spellOrderStorageKey('hero-1')).toBe('combatSpellOrder:hero-1')
    expect(spellLockStorageKey('hero-1')).toBe('combatSpellLock:hero-1')
  })

  it('round-trips order and lock through storage', () => {
    const storage = memoryStorage()

    expect(readSpellOrder(storage, 'hero')).toEqual([])
    expect(readSpellLock(storage, 'hero')).toBe(false)

    writeSpellOrder(storage, 'hero', ['cure-wounds', 'shield'])
    writeSpellLock(storage, 'hero', true)

    expect(storage.map.get('combatSpellOrder:hero')).toBe(
      JSON.stringify(['cure-wounds', 'shield'])
    )
    expect(readSpellOrder(storage, 'hero')).toEqual(['cure-wounds', 'shield'])
    expect(readSpellLock(storage, 'hero')).toBe(true)

    writeSpellLock(storage, 'hero', false)
    expect(readSpellLock(storage, 'hero')).toBe(false)
  })

  it('survives corrupt storage and missing storage', () => {
    const storage = memoryStorage({
      'combatSpellOrder:hero': '{not-json',
      'combatSpellLock:hero': '1'
    })

    expect(readSpellOrder(storage, 'hero')).toEqual([])
    expect(readSpellOrder(storage, 'missing')).toEqual([])
    expect(readSpellOrder(null, 'hero')).toEqual([])
    expect(readSpellLock(null, 'hero')).toBe(false)
    expect(readSpellLock(storage, 'hero')).toBe(true)

    const notArray = memoryStorage({ 'combatSpellOrder:hero': '{"a":1}' })
    expect(readSpellOrder(notArray, 'hero')).toEqual([])

    const mixed = memoryStorage({
      'combatSpellOrder:hero': JSON.stringify(['a', 3, 'b'])
    })
    expect(readSpellOrder(mixed, 'hero')).toEqual(['a', 'b'])
  })

  it('keys preferences by the stable character id when present', () => {
    const combatant = makeCombatant({
      id: 'combat-instance',
      characterId: 'stable-hero',
      name: 'Hero',
      kind: 'player'
    })
    expect(heroStorageId(combatant)).toBe('stable-hero')
    expect(heroStorageId({ id: 'combat-instance' } as Combatant)).toBe(
      'combat-instance'
    )
    expect(heroStorageId(null)).toBe('player')
  })
})

describe('hover card placement', () => {
  it('opens above the icon when there is room', () => {
    expect(
      placeHoverCard(
        { left: 300, top: 500, right: 340, bottom: 540, width: 40, height: 40 },
        { width: 320, height: 200 },
        { width: 1000, height: 800 }
      )
    ).toMatchObject({ side: 'top', top: 294, left: 300, align: 'start' })
  })

  it('flips below when the icon is near the top edge', () => {
    expect(
      placeHoverCard(
        { left: 300, top: 40, right: 340, bottom: 80, width: 40, height: 40 },
        { width: 320, height: 200 },
        { width: 1000, height: 800 }
      )
    ).toMatchObject({ side: 'bottom', top: 86 })
  })

  it('aligns to the right edge and clamps inside the viewport', () => {
    expect(
      placeHoverCard(
        { left: 950, top: 300, right: 990, bottom: 340, width: 40, height: 40 },
        { width: 300, height: 200 },
        { width: 1000, height: 800 }
      )
    ).toMatchObject({ left: 690, align: 'end' })

    expect(
      placeHoverCard(
        { left: 2, top: 300, right: 42, bottom: 340, width: 40, height: 40 },
        { width: 300, height: 200 },
        { width: 1000, height: 800 }
      )
    ).toMatchObject({ left: 8, align: 'start' })
  })

  it('clamps vertically when neither side has room', () => {
    expect(
      placeHoverCard(
        { left: 100, top: 140, right: 140, bottom: 180, width: 40, height: 40 },
        { width: 320, height: 200 },
        { width: 1000, height: 300 }
      )
    ).toMatchObject({ side: 'top', top: 8 })
  })
})

describe('hover card description', () => {
  it('keeps only the first paragraph and collapses whitespace', () => {
    expect(
      briefSpellDescription('First   paragraph\nwith lines.\n\nAt higher levels: more.')
    ).toBe('First paragraph with lines.')
  })

  it('truncates at a word boundary with an ellipsis', () => {
    const text = 'word '.repeat(100).trim()
    const brief = briefSpellDescription(text, 40)
    expect(brief.length).toBeLessThanOrEqual(41)
    expect(brief.endsWith('…')).toBe(true)
    expect(brief).not.toContain('wordword')
  })
})
