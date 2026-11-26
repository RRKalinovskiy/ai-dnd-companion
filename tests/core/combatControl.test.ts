import { describe, expect, it } from 'vitest'
import type {
  CharacterSheet,
  Combatant,
  CombatState,
  GameIntent,
  GameSnapshot,
  Spell
} from '@shared/contracts'
import { EMPTY_COMBAT_ECONOMY, GameSnapshotSchema } from '@shared/contracts'
import { enemyArchetypes } from '@content/enemies'
import { planEnemyTurn } from '@core/combat/ai'
import {
  controlSpellSaveDc,
  effectiveHostility,
  isHostileTo
} from '@core/combatControl'
import { tickRoundConditions } from '@core/conditions'
import type { Rng } from '@core/rng'
import { applySpellCast } from '@core/spellcasting'

type SpellCastIntent = Extract<GameIntent, { type: 'spell.cast' }>

const HERO_ID = 'hero'
const GOBLIN_ID = 'goblin'
const GOBLIN_TWO_ID = 'goblin-2'

function sequenceRng(...values: number[]): Rng {
  let index = 0
  return () => {
    const value = values[index]
    index += 1
    if (value === undefined) throw new Error('RNG sequence exhausted')
    return value
  }
}

function d20Face(face: number): number {
  return (face - 1) / 20
}

function makeSpell(overrides: Partial<Spell> & Pick<Spell, 'id' | 'name'>): Spell {
  return {
    level: 1,
    school: 'Enchantment',
    castingTime: '1 action',
    range: '60 feet',
    components: ['V'],
    duration: '1 minute',
    concentration: false,
    description: '',
    automation: 'reference',
    classes: [],
    ...overrides
  }
}

const charmPerson = makeSpell({ id: 'charm-person', name: 'Charm Person' })
const dominatePerson = makeSpell({
  id: 'dominate-person',
  name: 'Dominate Person',
  level: 5,
  concentration: true
})
const concentrationProbe = makeSpell({
  id: 'concentration-probe',
  name: 'Concentration Probe',
  concentration: true
})

function makeSheet(
  spells: Spell[],
  overrides: Partial<CharacterSheet> = {}
): CharacterSheet {
  return {
    id: HERO_ID,
    name: 'Лиэль',
    ruleset: '5e-2014',
    species: 'Human',
    background: 'Acolyte',
    classes: [{ classId: 'bard', level: 6 }],
    experience: 14_000,
    abilities: { str: 8, dex: 16, con: 14, int: 10, wis: 12, cha: 18 },
    proficiencyBonus: 4,
    hp: { current: 40, max: 40, temp: 0 },
    ac: 15,
    speed: 30,
    initiativeBonus: 2,
    savingThrowProficiencies: ['dex', 'cha'],
    skillProficiencies: {},
    features: [],
    spells,
    spellSlots: {
      '1': { max: 3, used: 0, recharge: 'long' },
      '5': { max: 2, used: 0, recharge: 'long' }
    },
    resources: {},
    inventory: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    conditions: [],
    notes: '',
    ...overrides
  }
}

function makeCombatant(
  overrides: Partial<Combatant> & Pick<Combatant, 'id' | 'name' | 'kind'>
): Combatant {
  return {
    hp: { current: 20, max: 20, temp: 0 },
    ac: 13,
    initiative: 10,
    conditions: [],
    isActive: false,
    economy: { ...EMPTY_COMBAT_ECONOMY },
    ...overrides
  }
}

function makeCombatState(combatants: Combatant[]): CombatState {
  return {
    id: 'combat-control',
    encounterId: 'test',
    round: 1,
    turnIndex: 0,
    status: 'active',
    combatants,
    log: ['Бой начался.']
  }
}

function makeSnapshot(options: {
  character?: CharacterSheet
  combatants?: Combatant[]
} = {}): GameSnapshot {
  return GameSnapshotSchema.parse({
    sessionId: 'session-control',
    character: options.character ?? makeSheet([charmPerson]),
    companions: [],
    combat: makeCombatState(
      options.combatants ?? [
        makeCombatant({
          id: HERO_ID,
          name: 'Лиэль',
          kind: 'player',
          characterId: HERO_ID,
          isActive: true
        }),
        makeCombatant({ id: GOBLIN_ID, name: 'Гоблин', kind: 'enemy' }),
        makeCombatant({ id: GOBLIN_TWO_ID, name: 'Гоблин-2', kind: 'enemy' })
      ]
    ),
    journal: [],
    npcs: [],
    diceHistory: []
  })
}

function castIntent(
  actorId: string,
  spellId: string,
  targetIds: string[] = [],
  slotLevel?: number
): SpellCastIntent {
  return {
    type: 'spell.cast',
    actorId,
    spellId,
    targetIds,
    ...(slotLevel === undefined ? {} : { slotLevel })
  }
}

function combatant(snapshot: GameSnapshot, id: string): Combatant {
  const found = snapshot.combat?.combatants.find((candidate) => candidate.id === id)
  if (found === undefined) throw new Error(`Combatant ${id} not found`)
  return found
}

describe('effective hostility', () => {
  it('flips a dominated enemy to the party side without changing kind', () => {
    const hero = makeCombatant({ id: HERO_ID, name: 'Лиэль', kind: 'player' })
    const goblin = makeCombatant({
      id: GOBLIN_ID,
      name: 'Гоблин',
      kind: 'enemy',
      conditions: ['dominated']
    })
    const other = makeCombatant({ id: GOBLIN_TWO_ID, name: 'Гоблин-2', kind: 'enemy' })

    expect(goblin.kind).toBe('enemy')
    expect(effectiveHostility(goblin)).toBe('party')
    expect(isHostileTo(hero, goblin)).toBe(false)
    expect(isHostileTo(goblin, other)).toBe(true)
  })

  it('keeps charmed creatures on their original side', () => {
    const charmed = makeCombatant({
      id: GOBLIN_ID,
      name: 'Гоблин',
      kind: 'enemy',
      conditions: ['charmed']
    })

    expect(effectiveHostility(charmed)).toBe('enemy')
  })
})

describe('control spell casting', () => {
  it('applies charmed with rounds, source and caster on a failed WIS save', () => {
    const snapshot = makeSnapshot()
    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, 'charm-person', [GOBLIN_ID], 1),
      sequenceRng(d20Face(1))
    )
    const goblin = combatant(result, GOBLIN_ID)

    expect(goblin.conditions).toContain('charmed')
    expect(goblin.conditionTimers?.charmed).toBe(10)
    expect(goblin.conditionSources?.charmed).toBe('charm-person')
    expect(goblin.conditionCasterIds?.charmed).toBe(HERO_ID)
    expect(combatant(result, HERO_ID).concentrationSpellId).toBeUndefined()
    expect(result.combat?.log.join('\n')).toContain('провал')
    expect(result.combat?.log.join('\n')).toContain('Очарован')
  })

  it('leaves no condition when the save succeeds', () => {
    const snapshot = makeSnapshot()
    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, 'charm-person', [GOBLIN_ID], 1),
      sequenceRng(d20Face(20))
    )
    const goblin = combatant(result, GOBLIN_ID)

    expect(goblin.conditions).not.toContain('charmed')
    expect(goblin.conditionTimers).toBeUndefined()
    expect(goblin.conditionCasterIds).toBeUndefined()
    expect(result.combat?.log.join('\n')).toContain('успех, контроль не наложен')
  })

  it('does not keep concentration when a domination save succeeds', () => {
    const snapshot = makeSnapshot({ character: makeSheet([dominatePerson]) })
    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, 'dominate-person', [GOBLIN_ID], 5),
      sequenceRng(d20Face(20))
    )

    expect(combatant(result, GOBLIN_ID).conditions).not.toContain('dominated')
    expect(combatant(result, HERO_ID).concentrationSpellId).toBeUndefined()
    expect(result.combat?.log.join('\n')).toContain('не требуется')
  })

  it('rejects a non-hostile target', () => {
    const snapshot = makeSnapshot()

    expect(() =>
      applySpellCast(
        snapshot,
        castIntent(HERO_ID, 'charm-person', [HERO_ID], 1),
        sequenceRng(d20Face(1))
      )
    ).toThrow('живой враг')
  })

  it('uses the caster sheet formula for the save DC', () => {
    expect(controlSpellSaveDc(makeSheet([charmPerson]))).toBe(16)
    expect(controlSpellSaveDc(undefined)).toBe(13)
    expect(controlSpellSaveDc(undefined, 17)).toBe(17)
  })

  it('lets a sheet-less enemy cast a control override with fallback DC 13', () => {
    const sheet = makeSheet([])
    const snapshot = makeSnapshot({
      character: sheet,
      combatants: [
        makeCombatant({
          id: GOBLIN_ID,
          name: 'Гоблин',
          kind: 'enemy',
          isActive: true,
          archetypeId: 'goblin',
          spellSaveDc: 20
        }),
        makeCombatant({
          id: HERO_ID,
          name: 'Лиэль',
          kind: 'player',
          characterId: HERO_ID
        })
      ]
    })
    const result = applySpellCast(
      snapshot,
      castIntent(GOBLIN_ID, 'charm-person', [HERO_ID]),
      sequenceRng(d20Face(15))
    )
    const hero = combatant(result, HERO_ID)

    expect(hero.conditions).toContain('charmed')
    expect(hero.conditionCasterIds?.charmed).toBe(GOBLIN_ID)
    expect(result.combat?.log.join('\n')).toContain('врождённая магия')
    expect(result.combat?.log.join('\n')).toContain('против DC 20')
  })
})

describe('dominated and charmed AI behaviour', () => {
  it('makes a dominated enemy attack its former allies, not the party', () => {
    const dominated = makeCombatant({
      id: 'dominated',
      name: 'Подчинённый гоблин',
      kind: 'enemy',
      isActive: true,
      archetypeId: 'goblin',
      conditions: ['dominated']
    })
    const formerAlly = makeCombatant({
      id: 'former-ally',
      name: 'Бывший союзник',
      kind: 'enemy',
      archetypeId: 'goblin'
    })
    const hero = makeCombatant({ id: HERO_ID, name: 'Лиэль', kind: 'player' })
    const combat = makeCombatState([dominated, formerAlly, hero])

    const plan = planEnemyTurn({ combat, archetypes: enemyArchetypes })

    expect(plan?.targetId).toBe('former-ally')
  })

  it('skips a dominated enemy turn when no former ally remains', () => {
    const dominated = makeCombatant({
      id: 'dominated',
      name: 'Подчинённый гоблин',
      kind: 'enemy',
      isActive: true,
      archetypeId: 'goblin',
      conditions: ['dominated']
    })
    const hero = makeCombatant({ id: HERO_ID, name: 'Лиэль', kind: 'player' })
    const combat = makeCombatState([dominated, hero])

    expect(planEnemyTurn({ combat, archetypes: enemyArchetypes })).toBeNull()
  })

  it('prevents a charmed enemy from attacking its charmer but keeps other targets', () => {
    const charmed = makeCombatant({
      id: GOBLIN_ID,
      name: 'Очарованный гоблин',
      kind: 'enemy',
      isActive: true,
      archetypeId: 'goblin',
      conditions: ['charmed'],
      conditionSources: { charmed: 'charm-person' },
      conditionCasterIds: { charmed: HERO_ID }
    })
    const hero = makeCombatant({ id: HERO_ID, name: 'Лиэль', kind: 'player' })
    const ally = makeCombatant({
      id: 'ally',
      name: 'Спутник',
      kind: 'companion',
      characterId: 'ally'
    })

    const withAlternative = planEnemyTurn({
      combat: makeCombatState([charmed, hero, ally]),
      archetypes: enemyArchetypes
    })
    expect(withAlternative?.targetId).toBe('ally')

    const onlyCharmer = planEnemyTurn({
      combat: makeCombatState([charmed, hero]),
      archetypes: enemyArchetypes
    })
    expect(onlyCharmer).toBeNull()
  })
})

describe('control duration and concentration', () => {
  it('expires a control condition on the round boundary after its timer', () => {
    const snapshot = makeSnapshot()
    const cast = applySpellCast(
      snapshot,
      castIntent(HERO_ID, 'charm-person', [GOBLIN_ID], 1),
      sequenceRng(d20Face(1))
    )

    let combat = cast.combat
    expect(combat).not.toBeNull()
    for (let round = 0; round < 9; round += 1) {
      combat = combat === null ? null : tickRoundConditions(combat)
    }
    expect(combatant({ ...cast, combat }, GOBLIN_ID).conditionTimers?.charmed).toBe(1)

    combat = combat === null ? null : tickRoundConditions(combat)
    const goblin = combatant({ ...cast, combat }, GOBLIN_ID)

    expect(goblin.conditions).not.toContain('charmed')
    expect(goblin.conditionTimers).toBeUndefined()
    expect(goblin.conditionSources).toBeUndefined()
    expect(goblin.conditionCasterIds).toBeUndefined()
    expect(combat?.log.join('\n')).toContain('заканчивается')
  })

  it('returns a dominated enemy to normal AI when control expires', () => {
    const dominated = makeCombatant({
      id: 'dominated',
      name: 'Подчинённый гоблин',
      kind: 'enemy',
      isActive: true,
      archetypeId: 'goblin',
      conditions: ['dominated'],
      conditionTimers: { dominated: 1 },
      conditionSources: { dominated: 'dominate-person' },
      conditionCasterIds: { dominated: HERO_ID }
    })
    const formerAlly = makeCombatant({
      id: 'former-ally',
      name: 'Бывший союзник',
      kind: 'enemy',
      archetypeId: 'goblin'
    })
    const hero = makeCombatant({ id: HERO_ID, name: 'Лиэль', kind: 'player' })

    const expired = tickRoundConditions(makeCombatState([dominated, formerAlly, hero]))
    const plan = planEnemyTurn({ combat: expired, archetypes: enemyArchetypes })

    expect(plan?.targetId).toBe(HERO_ID)
  })

  it('clears a dominated condition when the caster starts another concentration', () => {
    const sheet = makeSheet([dominatePerson, concentrationProbe])
    const snapshot = makeSnapshot({ character: sheet })
    const first = applySpellCast(
      snapshot,
      castIntent(HERO_ID, 'dominate-person', [GOBLIN_ID], 5),
      sequenceRng(d20Face(1))
    )
    expect(combatant(first, GOBLIN_ID).conditions).toContain('dominated')

    const secondCombat = first.combat
    expect(secondCombat).not.toBeNull()
    if (secondCombat === null) return

    const refreshed: GameSnapshot = {
      ...first,
      combat: {
        ...secondCombat,
        combatants: secondCombat.combatants.map((entry) =>
          entry.id === HERO_ID
            ? {
                ...entry,
                isActive: true,
                economy: { ...EMPTY_COMBAT_ECONOMY }
              }
            : entry
        )
      }
    }
    const second = applySpellCast(
      refreshed,
      castIntent(HERO_ID, 'concentration-probe', [], 1),
      sequenceRng()
    )

    expect(combatant(second, GOBLIN_ID).conditions).not.toContain('dominated')
    expect(combatant(second, GOBLIN_ID).conditionSources).toBeUndefined()
    expect(second.combat?.log.join('\n')).toContain('прерывает концентрацию')
  })
})
