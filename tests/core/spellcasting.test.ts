import { describe, expect, it } from 'vitest'
import type {
  CharacterSheet,
  Combatant,
  CombatState,
  Companion,
  GameIntent,
  GameSnapshot,
  Spell,
  SpellEffect
} from '@shared/contracts'
import { EMPTY_COMBAT_ECONOMY, GameSnapshotSchema } from '@shared/contracts'
import { applyCondition } from '@core/conditions'
import { applySpellCast } from '@core/spellcasting'
import type { Rng } from '@core/rng'

type SpellCastIntent = Extract<GameIntent, { type: 'spell.cast' }>

const HERO_ID = 'pc-liyel'
const CLERIC_ID = 'comp-dorna'
const GOBLIN_ID = 'goblin-1'
const GOBLIN_TWO_ID = 'goblin-2'

function makeSpell(overrides: Partial<Spell> & Pick<Spell, 'id' | 'name'>): Spell {
  return {
    level: 0,
    school: 'Evocation',
    castingTime: '1 action',
    range: '60 feet',
    components: ['V'],
    duration: 'Instantaneous',
    concentration: false,
    description: '',
    automation: 'guided',
    classes: [],
    ...overrides
  }
}

function makeEffect(overrides: Partial<SpellEffect> = {}): SpellEffect {
  return {
    kind: 'attack',
    target: 'one',
    halfOnSave: false,
    automation: 'full',
    ...overrides
  }
}

function makeSheet(
  id: string,
  name: string,
  spells: Spell[],
  spellSlots: CharacterSheet['spellSlots'],
  overrides: Partial<CharacterSheet> = {}
): CharacterSheet {
  return {
    id,
    name,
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
    spellSlots,
    resources: {},
    inventory: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    conditions: [],
    notes: '',
    ...overrides
  }
}

function slots(...levels: number[]): CharacterSheet['spellSlots'] {
  const result: CharacterSheet['spellSlots'] = {}
  for (const level of levels) {
    result[String(level)] = { max: 3, used: 0, recharge: 'long' }
  }
  return result
}

function makeCombatant(
  overrides: Partial<Combatant> & Pick<Combatant, 'id' | 'name'>
): Combatant {
  return {
    kind: 'enemy',
    hp: { current: 20, max: 20, temp: 0 },
    ac: 13,
    initiative: 0,
    conditions: [],
    isActive: false,
    economy: { ...EMPTY_COMBAT_ECONOMY },
    ...overrides
  }
}

function makeCompanion(): Companion {
  const sheet = makeSheet(
    CLERIC_ID,
    'Дорна',
    [
      makeSpell({
        id: 'healing-word',
        name: 'Healing Word',
        level: 1,
        castingTime: '1 bonus action',
        automation: 'full',
        effect: makeEffect({ kind: 'heal', heal: '1d4', target: 'one' })
      })
    ],
    slots(1),
    {
      classes: [{ classId: 'cleric', subclassId: 'life-domain', level: 9 }],
      abilities: { str: 13, dex: 10, con: 14, int: 8, wis: 18, cha: 12 },
      hp: { current: 20, max: 30, temp: 0 },
      savingThrowProficiencies: ['wis', 'cha']
    }
  )

  return {
    sheet,
    profile: {
      characterId: CLERIC_ID,
      personality: 'Спокойная.',
      goals: [],
      loyalty: 2,
      controlMode: 'ai',
      tactics: 'support'
    }
  }
}

function makeCombatState(combatants: Combatant[]): CombatState {
  return {
    id: 'combat-test',
    encounterId: 'test',
    round: 1,
    turnIndex: 0,
    status: 'active',
    combatants,
    log: ['Бой начался.']
  }
}

interface SnapshotOptions {
  character?: CharacterSheet
  companions?: Companion[]
  combatants?: Combatant[]
}

function makeSnapshot(options: SnapshotOptions = {}): GameSnapshot {
  const character =
    options.character ??
    makeSheet(HERO_ID, 'Лиэль', [], slots(1, 2, 3))

  const combatants = options.combatants ?? [
    makeCombatant({
      id: HERO_ID,
      name: 'Лиэль',
      kind: 'player',
      characterId: HERO_ID,
      isActive: true,
      hp: { current: 40, max: 40, temp: 0 }
    }),
    makeCombatant({
      id: CLERIC_ID,
      name: 'Дорна',
      kind: 'companion',
      characterId: CLERIC_ID,
      hp: { current: 20, max: 30, temp: 0 }
    }),
    makeCombatant({ id: GOBLIN_ID, name: 'Гоблин-1' }),
    makeCombatant({
      id: GOBLIN_TWO_ID,
      name: 'Гоблин-2',
      hp: { current: 12, max: 12, temp: 0 }
    })
  ]

  return GameSnapshotSchema.parse({
    sessionId: 'session-test',
    character,
    companions: options.companions ?? [makeCompanion()],
    combat: makeCombatState(combatants),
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
  if (found === undefined) {
    throw new Error(`Combatant ${id} not found in test snapshot`)
  }
  return found
}

function constantRng(value: number): Rng {
  return () => value
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested)
    }
    Object.freeze(value)
  }
  return value
}

const spark = makeSpell({
  id: 'spark',
  name: 'Искра',
  level: 0,
  castingTime: '1 action'
})

const magicMissile = makeSpell({
  id: 'magic-missile',
  name: 'Волшебная стрела',
  level: 1,
  castingTime: '1 action'
})

const shieldOfFaith = makeSpell({
  id: 'shield-of-faith',
  name: 'Щит веры',
  level: 1,
  castingTime: '1 bonus action',
  concentration: true
})

const bless = makeSpell({
  id: 'bless',
  name: 'Благословение',
  level: 1,
  castingTime: '1 action',
  concentration: true
})

const fireball = makeSpell({
  id: 'fireball',
  name: 'Огненный шар',
  level: 3,
  castingTime: '1 action'
})

const healingWord = makeSpell({
  id: 'healing-word',
  name: 'Healing Word',
  level: 1,
  castingTime: '1 bonus action',
  automation: 'full',
  effect: makeEffect({ kind: 'heal', heal: '1d4', target: 'one' })
})

const viciousMockery = makeSpell({
  id: 'vicious-mockery',
  name: 'Насмешка',
  level: 0,
  castingTime: '1 action',
  automation: 'guided'
})

function snapshotWithHeroSpells(spells: Spell[]): GameSnapshot {
  const character = makeSheet(HERO_ID, 'Лиэль', spells, slots(1, 2, 3))
  return makeSnapshot({ character })
}

describe('applySpellCast — prepared spells', () => {
  it('casts a prepared leveled spell and spends its slot', () => {
    const character = makeSheet(HERO_ID, 'Лиэль', [magicMissile], slots(1, 2, 3), {
      preparedSpellIds: [magicMissile.id]
    })
    const snapshot = makeSnapshot({ character })

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]),
      constantRng(0.5)
    )

    expect(result.character.spellSlots['1']?.used).toBe(1)
    expect(combatant(result, HERO_ID).economy.actionUsed).toBe(true)
  })

  it('casts a prepared cantrip without spending a slot', () => {
    const character = makeSheet(HERO_ID, 'Лиэль', [spark], slots(1, 2, 3), {
      preparedSpellIds: [spark.id]
    })
    const snapshot = makeSnapshot({ character })

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, spark.id, [GOBLIN_ID]),
      constantRng(0.5)
    )

    expect(result.character.spellSlots['1']?.used).toBe(0)
    expect(result.character.spellSlots['2']?.used).toBe(0)
    expect(result.character.spellSlots['3']?.used).toBe(0)
    expect(combatant(result, HERO_ID).economy.actionUsed).toBe(true)
  })

  it('rejects an unprepared spell without spending a slot or an action', () => {
    const character = makeSheet(HERO_ID, 'Лиэль', [spark, magicMissile], slots(1, 2, 3), {
      preparedSpellIds: [spark.id]
    })
    const snapshot = makeSnapshot({ character })

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]))
    ).toThrow(/не подготовлено или неизвестно/)

    expect(snapshot.character.spellSlots['1']?.used).toBe(0)
    expect(snapshot.character.spellSlots['2']?.used).toBe(0)
    expect(snapshot.character.spellSlots['3']?.used).toBe(0)
    expect(combatant(snapshot, HERO_ID).economy.actionUsed).toBe(false)
    expect(combatant(snapshot, HERO_ID).economy.bonusActionUsed).toBe(false)
  })

  it('allows any spell on a legacy sheet without preparedSpellIds', () => {
    const character = makeSheet(HERO_ID, 'Лиэль', [magicMissile], slots(1, 2, 3))
    expect(character.preparedSpellIds).toBeUndefined()
    const snapshot = makeSnapshot({ character })

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]),
      constantRng(0.5)
    )

    expect(result.character.spellSlots['1']?.used).toBe(1)
    expect(combatant(result, HERO_ID).economy.actionUsed).toBe(true)
  })

  it('rejects an unprepared cantrip and spends no action', () => {
    const character = makeSheet(HERO_ID, 'Лиэль', [spark], slots(1, 2, 3), {
      preparedSpellIds: []
    })
    const snapshot = makeSnapshot({ character })

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, spark.id, [GOBLIN_ID]), constantRng(0.5))
    ).toThrow(/не подготовлено или неизвестно/)

    expect(snapshot.character.spellSlots['1']?.used).toBe(0)
    expect(combatant(snapshot, HERO_ID).economy.actionUsed).toBe(false)
  })
})

describe('applySpellCast — slots', () => {
  it('does not spend a slot for a cantrip', () => {
    const snapshot = snapshotWithHeroSpells([spark])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, spark.id, [GOBLIN_ID], 3),
      constantRng(0.5)
    )

    expect(result.character.spellSlots['1']?.used).toBe(0)
    expect(result.character.spellSlots['2']?.used).toBe(0)
    expect(result.character.spellSlots['3']?.used).toBe(0)
    expect(combatant(result, HERO_ID).economy.actionUsed).toBe(true)
    expect(result.combat?.log.some((line) => line.includes('заговор'))).toBe(true)
  })

  it('spends the spell level slot by default', () => {
    const snapshot = snapshotWithHeroSpells([magicMissile])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]),
      constantRng(0.5)
    )

    expect(result.character.spellSlots['1']?.used).toBe(1)
    expect(result.character.spellSlots['2']?.used).toBe(0)
  })

  it('upcasts into a higher slot when asked', () => {
    const snapshot = snapshotWithHeroSpells([magicMissile])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID], 2),
      constantRng(0.5)
    )

    expect(result.character.spellSlots['1']?.used).toBe(0)
    expect(result.character.spellSlots['2']?.used).toBe(1)
    expect(result.combat?.log.some((line) => line.includes('ячейка 2-го уровня'))).toBe(true)
  })

  it('rejects a cast without a free slot', () => {
    const character = makeSheet(HERO_ID, 'Лиэль', [magicMissile], {
      '1': { max: 1, used: 1, recharge: 'long' }
    })
    const snapshot = makeSnapshot({ character })

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]))
    ).toThrow(/нет свободной ячейки 1-го уровня/)
  })

  it('rejects a slot level lower than the spell level', () => {
    const snapshot = snapshotWithHeroSpells([fireball])

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, fireball.id, [GOBLIN_ID], 2))
    ).toThrow(/ниже уровня заклинания/)
  })

  it('rejects a missing slot level', () => {
    const character = makeSheet(HERO_ID, 'Лиэль', [fireball], slots(1, 2))
    const snapshot = makeSnapshot({ character })

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, fireball.id, [GOBLIN_ID]))
    ).toThrow(/нет ячеек 3-го уровня/)
  })

  it('rejects slot level 0 for a leveled spell', () => {
    const snapshot = snapshotWithHeroSpells([magicMissile])

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID], 0))
    ).toThrow(/Недопустимый уровень ячейки/)
  })
})

describe('applySpellCast — action economy', () => {
  it('spends an action for a normal cast', () => {
    const snapshot = snapshotWithHeroSpells([magicMissile])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]),
      constantRng(0.5)
    )

    const hero = combatant(result, HERO_ID)
    expect(hero.economy.actionUsed).toBe(true)
    expect(hero.economy.bonusActionUsed).toBe(false)
  })

  it('spends a bonus action for a bonus-action cast', () => {
    const snapshot = snapshotWithHeroSpells([shieldOfFaith])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, shieldOfFaith.id, [HERO_ID]),
      constantRng(0.5)
    )

    const hero = combatant(result, HERO_ID)
    expect(hero.economy.actionUsed).toBe(false)
    expect(hero.economy.bonusActionUsed).toBe(true)
  })

  it('rejects a second action spell in the same turn', () => {
    const snapshot = snapshotWithHeroSpells([magicMissile])
    if (snapshot.combat === null) {
      throw new Error('test setup failed')
    }
    const usedSnapshot: GameSnapshot = {
      ...snapshot,
      combat: {
        ...snapshot.combat,
        combatants: snapshot.combat.combatants.map((candidate) =>
          candidate.id === HERO_ID
            ? { ...candidate, economy: { ...candidate.economy, actionUsed: true } }
            : candidate
        )
      }
    }

    expect(() =>
      applySpellCast(usedSnapshot, castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]))
    ).toThrow(/уже использовал действие/)
  })

  it('rejects a second bonus-action spell in the same turn', () => {
    const snapshot = snapshotWithHeroSpells([shieldOfFaith])
    const usedSnapshot: GameSnapshot = {
      ...snapshot,
      combat:
        snapshot.combat === null
          ? null
          : {
              ...snapshot.combat,
              combatants: snapshot.combat.combatants.map((candidate) =>
                candidate.id === HERO_ID
                  ? {
                      ...candidate,
                      economy: { ...candidate.economy, bonusActionUsed: true }
                    }
                  : candidate
              )
            }
    }

    expect(() =>
      applySpellCast(usedSnapshot, castIntent(HERO_ID, shieldOfFaith.id, [HERO_ID]))
    ).toThrow(/уже использовал бонусное действие/)
  })
})

describe('applySpellCast — spell timing', () => {
  it('rejects a leveled action spell after a bonus-action spell', () => {
    const snapshot = snapshotWithHeroSpells([healingWord, fireball])

    const healed = applySpellCast(
      snapshot,
      castIntent(HERO_ID, healingWord.id, [HERO_ID]),
      constantRng(0.99)
    )
    const heroAfterHeal = combatant(healed, HERO_ID)
    expect(heroAfterHeal.economy.bonusActionSpellCast).toBe(true)
    expect(heroAfterHeal.economy.leveledSpellCast).toBe(true)

    expect(() =>
      applySpellCast(healed, castIntent(HERO_ID, fireball.id, [GOBLIN_ID]), constantRng(0.99))
    ).toThrow(/после бонусного заклинания можно кастовать только заговор с временем каста «1 действие»/)
    // The rejected cast spends nothing.
    expect(combatant(healed, HERO_ID).economy.actionUsed).toBe(false)
    expect(healed.character.spellSlots['3']?.used).toBe(0)
  })

  it('allows an action cantrip after a bonus-action spell', () => {
    const snapshot = snapshotWithHeroSpells([healingWord, viciousMockery])

    const healed = applySpellCast(
      snapshot,
      castIntent(HERO_ID, healingWord.id, [HERO_ID]),
      constantRng(0.99)
    )
    const mocked = applySpellCast(
      healed,
      castIntent(HERO_ID, viciousMockery.id, [GOBLIN_ID]),
      constantRng(0.99)
    )

    const hero = combatant(mocked, HERO_ID)
    expect(hero.economy.bonusActionUsed).toBe(true)
    expect(hero.economy.actionUsed).toBe(true)
    expect(hero.economy.bonusActionSpellCast).toBe(true)
    expect(hero.economy.leveledSpellCast).toBe(true)
    // Only the bonus-action spell consumed a slot.
    expect(mocked.character.spellSlots['1']?.used).toBe(1)
    expect(mocked.combat?.log.some((line) => line.includes('заговор'))).toBe(true)
  })

  it('does not mark a cantrip as a leveled spell', () => {
    const snapshot = snapshotWithHeroSpells([viciousMockery])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, viciousMockery.id, [GOBLIN_ID]),
      constantRng(0.99)
    )

    const hero = combatant(result, HERO_ID)
    expect(hero.economy.actionUsed).toBe(true)
    expect(hero.economy.bonusActionSpellCast).toBe(false)
    expect(hero.economy.leveledSpellCast).toBe(false)
  })

  it('rejects a bonus-action spell after a leveled action spell', () => {
    const snapshot = snapshotWithHeroSpells([fireball, healingWord])

    const blasted = applySpellCast(
      snapshot,
      castIntent(HERO_ID, fireball.id, [GOBLIN_ID]),
      constantRng(0)
    )
    expect(combatant(blasted, HERO_ID).economy.leveledSpellCast).toBe(true)

    expect(() =>
      applySpellCast(blasted, castIntent(HERO_ID, healingWord.id, [HERO_ID]), constantRng(0.99))
    ).toThrow(/нельзя кастовать бонусное заклинание/)
    expect(combatant(blasted, HERO_ID).economy.bonusActionUsed).toBe(false)
  })

  it('rejects a second bonus-action spell in the same turn', () => {
    const snapshot = snapshotWithHeroSpells([healingWord])

    const first = applySpellCast(
      snapshot,
      castIntent(HERO_ID, healingWord.id, [HERO_ID]),
      constantRng(0.99)
    )
    expect(combatant(first, HERO_ID).economy.bonusActionUsed).toBe(true)

    expect(() =>
      applySpellCast(first, castIntent(HERO_ID, healingWord.id, [HERO_ID]), constantRng(0.99))
    ).toThrow(/уже использовал бонусное действие/)
  })

  it('keeps timing flags after a failed cast and only resetEconomy clears them', () => {
    const snapshot = snapshotWithHeroSpells([healingWord, fireball])

    const healed = applySpellCast(
      snapshot,
      castIntent(HERO_ID, healingWord.id, [HERO_ID]),
      constantRng(0.99)
    )

    expect(() =>
      applySpellCast(healed, castIntent(HERO_ID, fireball.id, [GOBLIN_ID]), constantRng(0.99))
    ).toThrow()

    const hero = combatant(healed, HERO_ID)
    expect(hero.economy.bonusActionSpellCast).toBe(true)
    expect(hero.economy.leveledSpellCast).toBe(true)
  })
})

describe('applySpellCast — concentration', () => {
  it('sets concentration on the caster', () => {
    const snapshot = snapshotWithHeroSpells([bless])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, bless.id, [HERO_ID]),
      constantRng(0.5)
    )

    expect(combatant(result, HERO_ID).concentrationSpellId).toBe(bless.id)
    expect(result.combat?.log.some((line) => line.includes('концентрируется'))).toBe(true)
  })

  it('replaces an existing concentration and logs the break', () => {
    const snapshot = snapshotWithHeroSpells([bless, shieldOfFaith])
    const withConcentration: GameSnapshot = {
      ...snapshot,
      combat:
        snapshot.combat === null
          ? null
          : {
              ...snapshot.combat,
              combatants: snapshot.combat.combatants.map((candidate) =>
                candidate.id === HERO_ID
                  ? { ...candidate, concentrationSpellId: bless.id }
                  : candidate
              )
            }
    }

    const result = applySpellCast(
      withConcentration,
      castIntent(HERO_ID, shieldOfFaith.id, [HERO_ID]),
      constantRng(0.5)
    )

    expect(combatant(result, HERO_ID).concentrationSpellId).toBe(shieldOfFaith.id)
    expect(
      result.combat?.log.some((line) =>
        line.includes('прерывает концентрацию на «Благословение»')
      )
    ).toBe(true)
  })

  it('keeps concentration when casting a non-concentration spell', () => {
    const snapshot = snapshotWithHeroSpells([bless, magicMissile])
    const withConcentration: GameSnapshot = {
      ...snapshot,
      combat:
        snapshot.combat === null
          ? null
          : {
              ...snapshot.combat,
              combatants: snapshot.combat.combatants.map((candidate) =>
                candidate.id === HERO_ID
                  ? { ...candidate, concentrationSpellId: bless.id }
                  : candidate
              )
            }
    }

    const result = applySpellCast(
      withConcentration,
      castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]),
      constantRng(0.5)
    )

    expect(combatant(result, HERO_ID).concentrationSpellId).toBe(bless.id)
  })

  it('removes conditions sourced from the replaced concentration spell', () => {
    const snapshot = snapshotWithHeroSpells([bless, shieldOfFaith])
    const concentrating: GameSnapshot = {
      ...snapshot,
      combat:
        snapshot.combat === null
          ? null
          : {
              ...snapshot.combat,
              combatants: snapshot.combat.combatants.map((candidate) => {
                if (candidate.id === HERO_ID) {
                  return { ...candidate, concentrationSpellId: bless.id }
                }
                if (candidate.id === GOBLIN_ID) {
                  return applyCondition(candidate, 'faerie-fired', {
                    rounds: 10,
                    sourceSpellId: bless.id
                  })
                }
                return candidate
              })
            }
    }

    const result = applySpellCast(
      concentrating,
      castIntent(HERO_ID, shieldOfFaith.id, [HERO_ID]),
      constantRng(0.5)
    )

    const goblin = combatant(result, GOBLIN_ID)
    expect(goblin.conditions).not.toContain('faerie-fired')
    expect(goblin.conditionSources?.['faerie-fired']).toBeUndefined()
    expect(goblin.conditionTimers?.['faerie-fired']).toBeUndefined()
    expect(combatant(result, HERO_ID).concentrationSpellId).toBe(shieldOfFaith.id)
  })

  it('keeps conditions sourced from a different spell when concentration is replaced', () => {
    const snapshot = snapshotWithHeroSpells([bless, shieldOfFaith])
    const concentrating: GameSnapshot = {
      ...snapshot,
      combat:
        snapshot.combat === null
          ? null
          : {
              ...snapshot.combat,
              combatants: snapshot.combat.combatants.map((candidate) => {
                if (candidate.id === HERO_ID) {
                  return { ...candidate, concentrationSpellId: bless.id }
                }
                if (candidate.id === GOBLIN_ID) {
                  return applyCondition(candidate, 'faerie-fired', {
                    sourceSpellId: 'faerie-fire'
                  })
                }
                return candidate
              })
            }
    }

    const result = applySpellCast(
      concentrating,
      castIntent(HERO_ID, shieldOfFaith.id, [HERO_ID]),
      constantRng(0.5)
    )

    const goblin = combatant(result, GOBLIN_ID)
    expect(goblin.conditions).toContain('faerie-fired')
    expect(goblin.conditionSources?.['faerie-fired']).toBe('faerie-fire')
  })
})

describe('applySpellCast — guided and reference effects', () => {
  it('spends the slot and action but deals no damage when effect is missing', () => {
    const snapshot = snapshotWithHeroSpells([magicMissile])
    const before = combatant(snapshot, GOBLIN_ID).hp.current

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]),
      constantRng(0.99)
    )

    expect(combatant(result, GOBLIN_ID).hp.current).toBe(before)
    expect(result.character.spellSlots['1']?.used).toBe(1)
    expect(result.combat?.log.some((line) => line.includes('вручную'))).toBe(true)
  })

  it('does not automate an effect marked guided', () => {
    const guided = makeSpell({
      id: 'guided-bolt',
      name: 'Направленный снаряд',
      level: 1,
      automation: 'guided',
      effect: makeEffect({ automation: 'guided', damage: '4d6' })
    })
    const snapshot = snapshotWithHeroSpells([guided])
    const before = combatant(snapshot, GOBLIN_ID).hp.current

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, guided.id, [GOBLIN_ID]),
      constantRng(0.99)
    )

    expect(combatant(result, GOBLIN_ID).hp.current).toBe(before)
    expect(result.combat?.log.some((line) => line.includes('автоматизация «guided»'))).toBe(
      true
    )
  })
})

describe('applySpellCast — effect delegation', () => {
  it('resolves a full effect when only the effect automation is full', () => {
    // Content spells keep spell-level automation "guided" for rules text while
    // marking the structured effect itself "full".
    const bolt = makeSpell({
      id: 'bolt',
      name: 'Огненный снаряд',
      level: 1,
      automation: 'guided',
      effect: makeEffect({ kind: 'attack', damage: '2d6', damageType: 'fire' })
    })
    const snapshot = snapshotWithHeroSpells([bolt])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, bolt.id, [GOBLIN_ID]),
      constantRng(0.99)
    )

    expect(combatant(result, GOBLIN_ID).hp.current).toBeLessThan(20)
  })

  it('applies an attack effect to an enemy', () => {
    const bolt = makeSpell({
      id: 'bolt',
      name: 'Огненный снаряд',
      level: 1,
      automation: 'full',
      effect: makeEffect({ kind: 'attack', damage: '2d6', damageType: 'fire' })
    })
    const snapshot = snapshotWithHeroSpells([bolt])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, bolt.id, [GOBLIN_ID]),
      constantRng(0.99)
    )

    expect(combatant(result, GOBLIN_ID).hp.current).toBeLessThan(20)
    expect(result.character.spellSlots['1']?.used).toBe(1)
  })

  it('applies a save effect to an enemy', () => {
    const burst = makeSpell({
      id: 'burst',
      name: 'Звуковой удар',
      level: 1,
      automation: 'full',
      effect: makeEffect({
        kind: 'save',
        saveAbility: 'con',
        damage: '3d6',
        damageType: 'thunder'
      })
    })
    const snapshot = snapshotWithHeroSpells([burst])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, burst.id, [GOBLIN_ID]),
      constantRng(0)
    )

    expect(combatant(result, GOBLIN_ID).hp.current).toBeLessThan(20)
  })

  it('applies a save effect to every living enemy', () => {
    const blast = makeSpell({
      id: 'blast',
      name: 'Волна пламени',
      level: 1,
      automation: 'full',
      effect: makeEffect({
        kind: 'save',
        target: 'all-enemies',
        saveAbility: 'dex',
        damage: '1d6',
        damageType: 'fire',
        halfOnSave: true
      })
    })
    const snapshot = snapshotWithHeroSpells([blast])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, blast.id, []),
      constantRng(0)
    )

    expect(combatant(result, GOBLIN_ID).hp.current).toBeLessThan(20)
    expect(combatant(result, GOBLIN_TWO_ID).hp.current).toBeLessThan(12)
  })

  it('heals an ally and syncs the companion sheet', () => {
    const heal = makeSpell({
      id: 'minor-heal',
      name: 'Малое лечение',
      level: 1,
      automation: 'full',
      effect: makeEffect({ kind: 'heal', heal: '1d8', target: 'one' })
    })
    const snapshot = snapshotWithHeroSpells([heal])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, heal.id, [CLERIC_ID]),
      constantRng(0.99)
    )

    expect(combatant(result, CLERIC_ID).hp.current).toBeGreaterThan(20)
    const cleric = result.companions.find((companion) => companion.sheet.id === CLERIC_ID)
    expect(cleric?.sheet.hp.current).toBe(combatant(result, CLERIC_ID).hp.current)
  })

  it('lets a companion cast a bonus-action heal', () => {
    const companionSnapshot = makeSnapshot()
    const woundedCompanionTurn: GameSnapshot = {
      ...companionSnapshot,
      character: {
        ...companionSnapshot.character,
        hp: { current: 25, max: 40, temp: 0 }
      },
      combat:
        companionSnapshot.combat === null
          ? null
          : {
              ...companionSnapshot.combat,
              turnIndex: 1,
              combatants: companionSnapshot.combat.combatants.map((candidate) => ({
                ...candidate,
                isActive: candidate.id === CLERIC_ID,
                ...(candidate.id === HERO_ID
                  ? { hp: { ...candidate.hp, current: 25 } }
                  : {})
              }))
            }
    }

    const result = applySpellCast(
      woundedCompanionTurn,
      castIntent(CLERIC_ID, 'healing-word', [HERO_ID]),
      constantRng(0.99)
    )

    const cleric = combatant(result, CLERIC_ID)
    expect(cleric.economy.actionUsed).toBe(false)
    expect(cleric.economy.bonusActionUsed).toBe(true)
    expect(cleric.concentrationSpellId).toBeUndefined()
    expect(result.character.hp.current).toBeGreaterThan(25)
    expect(result.character.hp.current).toBe(combatant(result, HERO_ID).hp.current)
    const companionSheet = result.companions.find(
      (companion) => companion.sheet.id === CLERIC_ID
    )?.sheet
    expect(companionSheet?.spellSlots['1']?.used).toBe(1)
  })

  it('uses the caster for a self-targeted effect and ignores targetIds', () => {
    const ward = makeSpell({
      id: 'ward',
      name: 'Личная защита',
      level: 1,
      automation: 'full',
      effect: makeEffect({ kind: 'utility', target: 'self' })
    })
    const snapshot = snapshotWithHeroSpells([ward])

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, ward.id, [GOBLIN_ID]),
      constantRng(0.5)
    )

    expect(combatant(result, HERO_ID).hp.current).toBe(40)
    expect(result.combat?.log.some((line) => line.includes('применяет «Личная защита»'))).toBe(
      true
    )
  })
})

describe('applySpellCast — validation and immutability', () => {
  it('rejects an enemy caster without a sheet', () => {
    const snapshot = snapshotWithHeroSpells([magicMissile])
    const enemyActive: GameSnapshot = {
      ...snapshot,
      combat:
        snapshot.combat === null
          ? null
          : {
              ...snapshot.combat,
              combatants: snapshot.combat.combatants.map((candidate) => ({
                ...candidate,
                isActive: candidate.id === GOBLIN_ID
              }))
            }
    }

    expect(() =>
      applySpellCast(enemyActive, castIntent(GOBLIN_ID, magicMissile.id, [HERO_ID]))
    ).toThrow(/нет листа персонажа/)
  })

  it('rejects an unknown spell', () => {
    const snapshot = snapshotWithHeroSpells([magicMissile])

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, 'unknown-spell', [GOBLIN_ID]))
    ).toThrow(/Заклинание не найдено/)
  })

  it('rejects actions out of turn and from a defeated caster', () => {
    const snapshot = snapshotWithHeroSpells([magicMissile])
    const notActive: GameSnapshot = {
      ...snapshot,
      combat:
        snapshot.combat === null
          ? null
          : {
              ...snapshot.combat,
              combatants: snapshot.combat.combatants.map((candidate) =>
                candidate.id === HERO_ID ? { ...candidate, isActive: false } : candidate
              )
            }
    }
    expect(() =>
      applySpellCast(notActive, castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]))
    ).toThrow(/Сейчас не ход/)

    const dead: GameSnapshot = {
      ...snapshot,
      combat:
        snapshot.combat === null
          ? null
          : {
              ...snapshot.combat,
              combatants: snapshot.combat.combatants.map((candidate) =>
                candidate.id === HERO_ID
                  ? { ...candidate, hp: { ...candidate.hp, current: 0 } }
                  : candidate
              )
            }
    }
    expect(() =>
      applySpellCast(dead, castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]))
    ).toThrow(/0 HP/)
  })

  it('requires exactly one target for a single-target effect', () => {
    const bolt = makeSpell({
      id: 'bolt',
      name: 'Огненный снаряд',
      level: 1,
      automation: 'full',
      effect: makeEffect({ kind: 'attack', damage: '1d6' })
    })
    const snapshot = snapshotWithHeroSpells([bolt])

    expect(() => applySpellCast(snapshot, castIntent(HERO_ID, bolt.id, []))).toThrow(
      /ровно одну цель/
    )

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, bolt.id, [GOBLIN_ID, GOBLIN_TWO_ID]))
    ).toThrow(/ровно одну цель/)
  })

  it('rejects healing an enemy and damaging an ally for full effects', () => {
    const heal = makeSpell({
      id: 'minor-heal',
      name: 'Малое лечение',
      level: 1,
      automation: 'full',
      effect: makeEffect({ kind: 'heal', heal: '1d8' })
    })
    const snapshot = snapshotWithHeroSpells([heal])

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, heal.id, [GOBLIN_ID]))
    ).toThrow(/лечит союзников/)

    const bolt = makeSpell({
      id: 'bolt',
      name: 'Огненный снаряд',
      level: 1,
      automation: 'full',
      effect: makeEffect({ kind: 'attack', damage: '1d6' })
    })
    const boltSnapshot = snapshotWithHeroSpells([bolt])

    expect(() =>
      applySpellCast(boltSnapshot, castIntent(HERO_ID, bolt.id, [CLERIC_ID]))
    ).toThrow(/должно выбирать целью врага/)
  })

  it('rejects a target that is not in the combat', () => {
    const snapshot = snapshotWithHeroSpells([magicMissile])

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, magicMissile.id, ['missing']))
    ).toThrow(/Участник боя не найден/)
  })

  it('rejects an all-enemies effect when no living enemies remain', () => {
    const blast = makeSpell({
      id: 'blast',
      name: 'Волна пламени',
      level: 1,
      automation: 'full',
      effect: makeEffect({
        kind: 'save',
        target: 'all-enemies',
        saveAbility: 'dex',
        damage: '1d6'
      })
    })
    const snapshot = snapshotWithHeroSpells([blast])
    const withoutEnemies: GameSnapshot = {
      ...snapshot,
      combat:
        snapshot.combat === null
          ? null
          : {
              ...snapshot.combat,
              combatants: snapshot.combat.combatants.filter(
                (candidate) => candidate.kind !== 'enemy'
              )
            }
    }

    expect(() =>
      applySpellCast(withoutEnemies, castIntent(HERO_ID, blast.id, []))
    ).toThrow(/Нет живых врагов/)
  })

  it('heals an unconscious ally from 0 HP through applySpellCast', () => {
    const hero = makeSheet(HERO_ID, 'Лиэль', [], slots(1), {
      hp: { current: 0, max: 40, temp: 0 },
      conditions: ['unconscious']
    })
    const snapshot = makeSnapshot({
      character: hero,
      combatants: [
        makeCombatant({
          id: HERO_ID,
          name: 'Лиэль',
          kind: 'player',
          characterId: HERO_ID,
          hp: { current: 0, max: 40, temp: 0 },
          conditions: ['unconscious']
        }),
        makeCombatant({
          id: CLERIC_ID,
          name: 'Дорна',
          kind: 'companion',
          characterId: CLERIC_ID,
          isActive: true
        }),
        makeCombatant({ id: GOBLIN_ID, name: 'Гоблин-1' })
      ]
    })

    const result = applySpellCast(
      snapshot,
      castIntent(CLERIC_ID, 'healing-word', [HERO_ID]),
      constantRng(0.5)
    )

    expect(result.character.hp.current).toBeGreaterThan(0)
    expect(result.character.conditions).not.toContain('unconscious')
  })

  it('does not clear concentration conditions when casting a non-concentration spell', () => {
    const faerieFire = makeSpell({
      id: 'faerie-fire',
      name: 'Faerie Fire',
      level: 1,
      castingTime: '1 action',
      concentration: true,
      automation: 'full',
      effect: makeEffect({
        kind: 'save',
        saveAbility: 'dex',
        condition: 'faerie-fired',
        target: 'all-enemies'
      })
    })
    const character = makeSheet(HERO_ID, 'Лиэль', [faerieFire, magicMissile], slots(1))
    const snapshot = makeSnapshot({
      character,
      combatants: [
        makeCombatant({
          id: HERO_ID,
          name: 'Лиэль',
          kind: 'player',
          characterId: HERO_ID,
          isActive: true,
          concentrationSpellId: 'faerie-fire'
        }),
        makeCombatant({
          id: GOBLIN_ID,
          name: 'Гоблин-1',
          conditions: ['faerie-fired'],
          conditionSources: { 'faerie-fired': 'faerie-fire' }
        })
      ]
    })

    const result = applySpellCast(
      snapshot,
      castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]),
      constantRng(0.5)
    )

    expect(combatant(result, GOBLIN_ID).conditions).toContain('faerie-fired')
    expect(combatant(result, HERO_ID).concentrationSpellId).toBe('faerie-fire')
  })

  it('does not mutate a deeply frozen snapshot or intent', () => {
    const bolt = makeSpell({
      id: 'bolt',
      name: 'Огненный снаряд',
      level: 1,
      automation: 'full',
      effect: makeEffect({ kind: 'attack', damage: '1d6' })
    })
    const snapshot = deepFreeze(snapshotWithHeroSpells([bolt]))
    const intent = deepFreeze(castIntent(HERO_ID, bolt.id, [GOBLIN_ID]))

    const result = applySpellCast(snapshot, intent, constantRng(0.99))

    expect(result).not.toBe(snapshot)
    expect(result.character).not.toBe(snapshot.character)
    expect(result.combat).not.toBe(snapshot.combat)
    expect(snapshot.character.spellSlots['1']?.used).toBe(0)
    expect(combatant(snapshot, HERO_ID).economy.actionUsed).toBe(false)
  })

  it('throws when combat has not started', () => {
    const snapshot = { ...makeSnapshot(), combat: null }

    expect(() =>
      applySpellCast(snapshot, castIntent(HERO_ID, magicMissile.id, [GOBLIN_ID]))
    ).toThrow(/Бой не начат/)
  })
})
