import { describe, expect, it } from 'vitest'
import type {
  CharacterSheet,
  Combatant,
  CombatState,
  Spell,
  SpellEffect
} from '@shared/contracts'
import { EMPTY_COMBAT_ECONOMY } from '@shared/contracts'
import { resolveSpellEffect } from '@core/spellEffects'
import type { Rng } from '@core/rng'
import { bardSwordsFighter } from '@content/bardSwordsFighter'
import { faerieFire, hypnoticPattern } from '@content/spells'

/** Deterministic RNG: returns the supplied values in order and fails on exhaustion. */
function sequenceRng(...values: number[]): Rng {
  let index = 0
  return () => {
    const value = values[index]
    index += 1
    if (value === undefined) {
      throw new Error('RNG sequence exhausted')
    }
    return value
  }
}

/** Maps a desired d20 face to a value the rng can return. */
function d20Face(face: number): number {
  return (face - 1) / 20
}

/** Maps a desired dN face to a value the rng can return. */
function dFace(face: number, sides: number): number {
  return (face - 1) / sides
}

function makeCombatant(
  overrides: Partial<Combatant> & Pick<Combatant, 'id' | 'name'>
): Combatant {
  return {
    kind: 'enemy',
    hp: { current: 20, max: 20, temp: 0 },
    ac: 15,
    initiative: 0,
    conditions: [],
    isActive: false,
    economy: { ...EMPTY_COMBAT_ECONOMY },
    ...overrides
  }
}

function makeCombat(combatants: Combatant[]): CombatState {
  return {
    id: 'combat-spell-effects',
    encounterId: 'test',
    round: 1,
    turnIndex: 0,
    status: 'active',
    combatants,
    log: ['Бой начался.']
  }
}

function makeEffect(overrides: Partial<SpellEffect> & Pick<SpellEffect, 'kind'>): SpellEffect {
  return {
    target: 'one',
    halfOnSave: false,
    automation: 'full',
    ...overrides
  }
}

function makeSpell(effect: SpellEffect): Spell {
  return {
    id: 'test-spell',
    name: 'Test Spell',
    level: 1,
    school: 'Evocation',
    castingTime: '1 action',
    range: '60 feet',
    components: ['V'],
    duration: 'Instantaneous',
    concentration: false,
    description: 'Test spell used by the spell effect unit tests.',
    automation: 'full',
    classes: [],
    effect
  }
}

function combatantAt(combat: CombatState, id: string): Combatant {
  const combatant = combat.combatants.find((candidate) => candidate.id === id)
  if (combatant === undefined) {
    throw new Error(`Combatant ${id} not found in test state`)
  }
  return combatant
}

function casterSheet(): CharacterSheet {
  return structuredClone(bardSwordsFighter)
}

/** A target sheet with +7 CON and DEX saves (ability 20, proficiency 2). */
function goblinSheet(): CharacterSheet {
  const sheet = casterSheet()
  sheet.id = 'goblin'
  sheet.name = 'Гоблин'
  sheet.proficiencyBonus = 2
  sheet.abilities.con = 20
  sheet.abilities.dex = 20
  sheet.savingThrowProficiencies = ['con', 'dex']
  return sheet
}

function requiredEffect(spell: Spell): SpellEffect {
  if (spell.effect === undefined) {
    throw new Error(`У заклинания «${spell.name}» нет эффекта в тесте.`)
  }
  return spell.effect
}

describe('resolveSpellEffect — spell attack', () => {
  it('hits with a spell attack and applies damage without mutating the input', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8', damageType: 'radiant' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      // d20 10 + 7 = 17 vs AC 15, then 1d8 = 5.
      rng: sequenceRng(d20Face(10), dFace(5, 8))
    })

    expect(combatantAt(result.combat, 'goblin').hp.current).toBe(15)
    expect(result.logs.join('\n')).toContain('Заклинание «Test Spell»')
    expect(result.logs.join('\n')).toContain('попадание')
    expect(result.logs.join('\n')).toContain('Урон: 5')
    expect(result.logs.join('\n')).toContain('15/20 HP')

    // The input state and its log stay untouched.
    expect(combatantAt(combat, 'goblin').hp.current).toBe(20)
    expect(combat.log).toEqual(['Бой начался.'])
  })

  it('misses when the attack total is below AC', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      // d20 2 + 7 = 9 vs AC 15; a miss consumes no damage dice.
      rng: sequenceRng(d20Face(2))
    })

    expect(combatantAt(result.combat, 'goblin').hp.current).toBe(20)
    expect(result.logs.join('\n')).toContain('промах')
  })

  it('scores a critical hit on a natural 20 and doubles the damage dice', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      // Natural 20 always hits; 2d8 rolls 3 + 4 = 7.
      rng: sequenceRng(d20Face(20), dFace(3, 8), dFace(4, 8))
    })

    expect(combatantAt(result.combat, 'goblin').hp.current).toBe(13)
    expect(result.logs.join('\n')).toContain('критическое попадание')
    expect(result.logs.join('\n')).toContain('2d8')
  })

  it('requires a caster sheet for spell attacks', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8' })
    const spell = makeSpell(effect)

    expect(() =>
      resolveSpellEffect({
        combat,
        caster,
        casterSheet: undefined,
        spell,
        effect,
        targetIds: ['goblin'],
        slotLevel: 1,
        rng: sequenceRng()
      })
    ).toThrow('лист персонажа')
  })
})

describe('resolveSpellEffect — saving throws', () => {
  it('deals full damage and applies a condition on a failed save', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({
      kind: 'save',
      saveAbility: 'dex',
      damage: '2d6',
      halfOnSave: true,
      condition: 'frightened'
    })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      // d20 5 + 0 = 5 vs DC 15; 2d6 rolls 4 + 3 = 7.
      rng: sequenceRng(d20Face(5), dFace(4, 6), dFace(3, 6))
    })

    const updated = combatantAt(result.combat, 'goblin')
    expect(updated.hp.current).toBe(13)
    expect(updated.conditions).toContain('frightened')
    expect(result.logs.join('\n')).toContain('провал')
    expect(result.logs.join('\n')).toContain('урон 7')
    expect(result.logs.join('\n')).toContain('состояние «frightened»')
  })

  it('halves damage on a successful save when halfOnSave is set', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({
      kind: 'save',
      saveAbility: 'dex',
      damage: '2d6',
      halfOnSave: true
    })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      // d20 20 + 0 = 20 vs DC 15; 2d6 rolls 6 + 5 = 11, half is 5.
      rng: sequenceRng(d20Face(20), dFace(6, 6), dFace(5, 6))
    })

    expect(combatantAt(result.combat, 'goblin').hp.current).toBe(15)
    expect(result.logs.join('\n')).toContain('успех')
    expect(result.logs.join('\n')).toContain('половина урона 5')
  })

  it('negates damage on a successful save without halfOnSave', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({
      kind: 'save',
      saveAbility: 'wis',
      damage: '3d8',
      halfOnSave: false
    })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      // d20 15 + 0 = 15 vs DC 15: success, so no damage dice are rolled.
      rng: sequenceRng(d20Face(15))
    })

    expect(combatantAt(result.combat, 'goblin').hp.current).toBe(20)
    expect(result.logs.join('\n')).toContain('урона нет')
  })

  it('uses the target sheet save bonus when one is provided', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({
      kind: 'save',
      saveAbility: 'dex',
      damage: '1d8',
      halfOnSave: false
    })
    const spell = makeSpell(effect)
    const goblinSheet = casterSheet()
    goblinSheet.id = 'goblin'
    goblinSheet.abilities.dex = 16
    goblinSheet.savingThrowProficiencies = ['dex']

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      targetSheets: { goblin: goblinSheet },
      // d20 8 + 7 = 15 vs DC 15: success. Without the sheet this would fail.
      rng: sequenceRng(d20Face(8))
    })

    expect(combatantAt(result.combat, 'goblin').hp.current).toBe(20)
    expect(result.logs.join('\n')).toContain('+7')
    expect(result.logs.join('\n')).toContain('успех')
  })

  it('targets every living enemy for an all-enemies save and skips allies', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const first = makeCombatant({ id: 'goblin-1', name: 'Гоблин-1' })
    const second = makeCombatant({ id: 'goblin-2', name: 'Гоблин-2' })
    const ally = makeCombatant({ id: 'comp-kai', name: 'Кай', kind: 'companion' })
    const combat = makeCombat([caster, first, second, ally])
    const effect = makeEffect({
      kind: 'save',
      target: 'all-enemies',
      saveAbility: 'dex',
      damage: '1d6',
      halfOnSave: false
    })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: [],
      slotLevel: 1,
      // Both goblins fail; 1d6 rolls 4 and 6.
      rng: sequenceRng(
        d20Face(5),
        dFace(4, 6),
        d20Face(2),
        dFace(6, 6)
      )
    })

    expect(combatantAt(result.combat, 'goblin-1').hp.current).toBe(16)
    expect(combatantAt(result.combat, 'goblin-2').hp.current).toBe(14)
    expect(combatantAt(result.combat, 'comp-kai').hp.current).toBe(20)
    expect(combatantAt(result.combat, 'comp-kai').conditions).toEqual([])
  })
})

describe('resolveSpellEffect — conditions', () => {
  it('applies a condition on a failed save and never duplicates it', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({
      kind: 'condition',
      saveAbility: 'wis',
      condition: 'charmed'
    })
    const spell = makeSpell(effect)

    const first = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      rng: sequenceRng(d20Face(5))
    })

    expect(combatantAt(first.combat, 'goblin').conditions).toEqual(['charmed'])
    expect(first.logs.join('\n')).toContain('состояние «charmed»')

    const second = resolveSpellEffect({
      combat: first.combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      rng: sequenceRng(d20Face(5))
    })

    expect(combatantAt(second.combat, 'goblin').conditions).toEqual(['charmed'])
    expect(second.logs.join('\n')).toContain('уже действует')
  })

  it('does not apply a condition on a successful save', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({
      kind: 'condition',
      saveAbility: 'wis',
      condition: 'charmed'
    })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      rng: sequenceRng(d20Face(20))
    })

    expect(combatantAt(result.combat, 'goblin').conditions).toEqual([])
    expect(result.logs.join('\n')).toContain('состояние не наложено')
  })

  it('applies a condition without a roll when no save ability is set', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'condition', condition: 'prone' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: undefined,
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      rng: sequenceRng()
    })

    expect(combatantAt(result.combat, 'goblin').conditions).toEqual(['prone'])
  })
})

describe('resolveSpellEffect — healing', () => {
  it('heals the target and leaves temporary HP alone', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const ally = makeCombatant({
      id: 'comp-dorna',
      name: 'Дорна',
      kind: 'companion',
      hp: { current: 10, max: 20, temp: 4 }
    })
    const combat = makeCombat([caster, ally])
    const effect = makeEffect({ kind: 'heal', heal: '1d4+2' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: undefined,
      spell,
      effect,
      targetIds: ['comp-dorna'],
      slotLevel: 1,
      // 1d4 rolls 3, +2 = 5.
      rng: sequenceRng(dFace(3, 4))
    })

    const updated = combatantAt(result.combat, 'comp-dorna')
    expect(updated.hp.current).toBe(15)
    expect(updated.hp.temp).toBe(4)
    expect(result.logs.join('\n')).toContain('восстанавливает 5 HP')
    expect(result.logs.join('\n')).toContain('15/20')
  })

  it('caps healing at the maximum and wakes an unconscious ally', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const ally = makeCombatant({
      id: 'comp-dorna',
      name: 'Дорна',
      kind: 'companion',
      hp: { current: 0, max: 20, temp: 0 },
      conditions: ['unconscious']
    })
    const combat = makeCombat([caster, ally])
    const effect = makeEffect({ kind: 'heal', heal: '1d4+2' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: undefined,
      spell,
      effect,
      targetIds: ['comp-dorna'],
      slotLevel: 1,
      rng: sequenceRng(dFace(4, 4))
    })

    const updated = combatantAt(result.combat, 'comp-dorna')
    expect(updated.hp.current).toBe(6)
    expect(updated.conditions).toEqual([])
  })
})

describe('resolveSpellEffect — damage, temporary HP, and defeat', () => {
  it('absorbs damage with temporary HP before current HP', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({
      id: 'goblin',
      name: 'Гоблин',
      hp: { current: 5, max: 10, temp: 10 }
    })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      // 8 damage: 8 absorbed by temporary HP, current HP stays at 5.
      rng: sequenceRng(d20Face(10), dFace(8, 8))
    })

    const updated = combatantAt(result.combat, 'goblin')
    expect(updated.hp.current).toBe(5)
    expect(updated.hp.temp).toBe(2)
    expect(updated.conditions).toEqual([])
  })

  it('marks an enemy at 0 HP as dead and turns off its active turn', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({
      id: 'goblin',
      name: 'Гоблин',
      hp: { current: 5, max: 10, temp: 3 },
      isActive: true
    })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      // 8 damage: 3 absorbed, 5 reaches current HP and drops it to 0.
      rng: sequenceRng(d20Face(10), dFace(8, 8))
    })

    const updated = combatantAt(result.combat, 'goblin')
    expect(updated.hp.current).toBe(0)
    expect(updated.hp.temp).toBe(0)
    expect(updated.conditions).toContain('dead')
    expect(updated.isActive).toBe(false)
    expect(result.logs.join('\n')).toContain('повержен')
  })

  it('marks a non-enemy at 0 HP as unconscious', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({
      id: 'npc-guard',
      name: 'Стражник',
      kind: 'npc',
      hp: { current: 5, max: 10, temp: 0 }
    })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['npc-guard'],
      slotLevel: 1,
      rng: sequenceRng(d20Face(10), dFace(8, 8))
    })

    const updated = combatantAt(result.combat, 'npc-guard')
    expect(updated.hp.current).toBe(0)
    expect(updated.conditions).toContain('unconscious')
    expect(updated.conditions).not.toContain('dead')
  })
})

describe('resolveSpellEffect — targeting and utility', () => {
  it('writes a log line for a utility effect without changing combat', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'utility', target: 'self' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: undefined,
      spell,
      effect,
      targetIds: [],
      slotLevel: 1,
      rng: sequenceRng()
    })

    expect(result.combat.combatants).toEqual(combat.combatants)
    expect(result.logs.join('\n')).toContain('не автоматизирован')
  })

  it('throws when a single-target effect has no target', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8' })
    const spell = makeSpell(effect)

    expect(() =>
      resolveSpellEffect({
        combat,
        caster,
        casterSheet: casterSheet(),
        spell,
        effect,
        targetIds: [],
        slotLevel: 1,
        rng: sequenceRng()
      })
    ).toThrow('Нет целей')
  })

  it('throws when the target is not part of the combat', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8' })
    const spell = makeSpell(effect)

    expect(() =>
      resolveSpellEffect({
        combat,
        caster,
        casterSheet: casterSheet(),
        spell,
        effect,
        targetIds: ['missing'],
        slotLevel: 1,
        rng: sequenceRng()
      })
    ).toThrow('не найден')
  })
})

describe('resolveSpellEffect — condition lifecycle', () => {
  it('gives Faerie Fire a 10-round timer and its spell as the source', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell: faerieFire,
      effect: requiredEffect(faerieFire),
      targetIds: ['goblin'],
      slotLevel: 1,
      // DEX save 5 + 0 = 5 vs DC 15: failure.
      rng: sequenceRng(d20Face(5))
    })

    const updated = combatantAt(result.combat, 'goblin')
    expect(updated.conditions).toContain('faerie-fired')
    expect(updated.conditionTimers?.['faerie-fired']).toBe(10)
    expect(updated.conditionSources?.['faerie-fired']).toBe('faerie-fire')
  })

  it('gives Hypnotic Pattern a 10-round timer and its spell as the source', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell: hypnoticPattern,
      effect: requiredEffect(hypnoticPattern),
      targetIds: ['goblin'],
      slotLevel: 3,
      // WIS save 5 + 0 = 5 vs DC 15: failure.
      rng: sequenceRng(d20Face(5))
    })

    const updated = combatantAt(result.combat, 'goblin')
    expect(updated.conditions).toContain('incapacitated')
    expect(updated.conditionTimers?.['incapacitated']).toBe(10)
    expect(updated.conditionSources?.['incapacitated']).toBe('hypnotic-pattern')
  })

  it.each([
    ['turn', 1],
    ['round', 1],
    ['minute', 10],
    ['until-save', undefined],
    [undefined, undefined]
  ] as const)('maps conditionDuration %s to %s rounds', (duration, rounds) => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({ id: 'goblin', name: 'Гоблин' })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({
      kind: 'condition',
      condition: 'prone',
      conditionDuration: duration
    })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: undefined,
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      rng: sequenceRng()
    })

    const updated = combatantAt(result.combat, 'goblin')
    expect(updated.conditions).toEqual(['prone'])
    expect(updated.conditionTimers?.['prone']).toBe(rounds)
    expect(updated.conditionSources?.['prone']).toBe('test-spell')
  })
})

describe('resolveSpellEffect — concentration after damage', () => {
  function concentratingGoblin(): Combatant {
    return makeCombatant({
      id: 'goblin',
      name: 'Гоблин',
      conditions: ['faerie-fired'],
      concentrationSpellId: 'faerie-fire',
      conditionTimers: { 'faerie-fired': 10 },
      conditionSources: { 'faerie-fired': 'faerie-fire' }
    })
  }

  it('breaks concentration on a failed CON save and removes the spell condition', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = concentratingGoblin()
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      targetSheets: { goblin: goblinSheet() },
      // Advantage from faerie-fired: 10 or 2 + 7 = 17 vs AC 15;
      // damage 4 (DC 10); CON 1 + 7 = 8 fails.
      rng: sequenceRng(d20Face(10), d20Face(2), dFace(4, 8), d20Face(1))
    })

    const updated = combatantAt(result.combat, 'goblin')
    expect(updated.hp.current).toBe(16)
    expect(updated.conditions).not.toContain('faerie-fired')
    expect(updated.conditionTimers).toBeUndefined()
    expect(updated.conditionSources).toBeUndefined()
    expect(updated.concentrationSpellId).toBeUndefined()
    expect(result.logs.join('\n')).toContain('Концентрация прервана')

    // The input state is untouched.
    expect(combatantAt(combat, 'goblin').conditions).toContain('faerie-fired')
    expect(combatantAt(combat, 'goblin').concentrationSpellId).toBe('faerie-fire')
  })

  it('keeps the condition when the CON save succeeds, using the target sheet bonus', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = concentratingGoblin()
    const combat = makeCombat([caster, target])
    const effect = makeEffect({
      kind: 'save',
      saveAbility: 'dex',
      damage: '1d6',
      halfOnSave: true
    })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      targetSheets: { goblin: goblinSheet() },
      // DEX 5 + 7 = 12 vs DC 15 fails; damage 4 (DC 10); CON 5 + 7 = 12 succeeds.
      rng: sequenceRng(d20Face(5), dFace(4, 6), d20Face(5))
    })

    const updated = combatantAt(result.combat, 'goblin')
    expect(updated.hp.current).toBe(16)
    expect(updated.conditions).toContain('faerie-fired')
    expect(updated.conditionTimers?.['faerie-fired']).toBe(10)
    expect(updated.conditionSources?.['faerie-fired']).toBe('faerie-fire')
    expect(updated.concentrationSpellId).toBe('faerie-fire')
    expect(result.logs.join('\n')).toContain('Концентрация сохранена')
    expect(result.logs.join('\n')).toContain('CON 12 против DC 10')
  })

  it('does not check concentration for a target that is not concentrating', () => {
    const caster = makeCombatant({ id: 'pc-liyel', name: 'Лиэль', kind: 'player' })
    const target = makeCombatant({
      id: 'goblin',
      name: 'Гоблин',
      conditions: ['faerie-fired'],
      conditionTimers: { 'faerie-fired': 10 },
      conditionSources: { 'faerie-fired': 'faerie-fire' }
    })
    const combat = makeCombat([caster, target])
    const effect = makeEffect({ kind: 'attack', damage: '1d8' })
    const spell = makeSpell(effect)

    const result = resolveSpellEffect({
      combat,
      caster,
      casterSheet: casterSheet(),
      spell,
      effect,
      targetIds: ['goblin'],
      slotLevel: 1,
      // Only the advantage dice and the damage die are consumed.
      rng: sequenceRng(d20Face(10), d20Face(2), dFace(4, 8))
    })

    const updated = combatantAt(result.combat, 'goblin')
    expect(updated.hp.current).toBe(16)
    expect(updated.conditions).toContain('faerie-fired')
    expect(updated.conditionTimers?.['faerie-fired']).toBe(10)
    expect(updated.conditionSources?.['faerie-fired']).toBe('faerie-fire')
    expect(result.logs.join('\n')).not.toContain('Концентрация')
  })
})
