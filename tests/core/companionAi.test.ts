import { describe, expect, it } from 'vitest'
import type { CharacterSheet, Combatant, Companion, GameSnapshot } from '@shared/contracts'
import { EMPTY_COMBAT_ECONOMY, GameSnapshotSchema } from '@shared/contracts'
import { chooseCompanionSpell } from '@core/companionAi'
import { bardSwordsFighter } from '@content/bardSwordsFighter'
import { lifeCleric, thiefRogue } from '@content/companions'

interface SnapshotOptions {
  playerHp?: number
  clericHp?: number
  rogueHp?: number
  /** Overrides current HP in combat only, leaving the sheets untouched. */
  combatHp?: Partial<Record<'player' | 'cleric' | 'rogue', number>>
  withCombat?: boolean
}

function toCombatant(sheet: CharacterSheet, kind: Combatant['kind']): Combatant {
  return {
    id: sheet.id,
    name: sheet.name,
    kind,
    characterId: sheet.id,
    hp: { ...sheet.hp },
    ac: sheet.ac,
    initiative: 0,
    conditions: [...sheet.conditions],
    isActive: false,
    economy: { ...EMPTY_COMBAT_ECONOMY }
  }
}

function makeGoblin(): Combatant {
  return {
    id: 'goblin-1',
    name: 'Гоблин',
    kind: 'enemy',
    hp: { current: 7, max: 7, temp: 0 },
    ac: 15,
    initiative: 0,
    conditions: [],
    isActive: false,
    economy: { ...EMPTY_COMBAT_ECONOMY }
  }
}

function makeSnapshot(options: SnapshotOptions = {}): GameSnapshot {
  const character = structuredClone(bardSwordsFighter)
  character.hp.current = options.playerHp ?? character.hp.max

  const cleric = structuredClone(lifeCleric)
  cleric.sheet.hp.current = options.clericHp ?? cleric.sheet.hp.max

  const rogue = structuredClone(thiefRogue)
  rogue.sheet.hp.current = options.rogueHp ?? rogue.sheet.hp.max

  const combatants: Combatant[] = [
    toCombatant(character, 'player'),
    toCombatant(cleric.sheet, 'companion'),
    toCombatant(rogue.sheet, 'companion'),
    makeGoblin()
  ]

  setCombatHp(combatants, character.id, options.combatHp?.player)
  setCombatHp(combatants, cleric.sheet.id, options.combatHp?.cleric)
  setCombatHp(combatants, rogue.sheet.id, options.combatHp?.rogue)

  return GameSnapshotSchema.parse({
    sessionId: 'session-companion-ai',
    character,
    companions: [cleric, rogue],
    combat:
      options.withCombat === false
        ? null
        : {
            id: 'combat-companion-ai',
            encounterId: 'test',
            round: 1,
            turnIndex: 0,
            status: 'active',
            combatants,
            log: []
          },
    journal: [],
    npcs: [],
    diceHistory: []
  })
}

function setCombatHp(
  combatants: Combatant[],
  id: string,
  current: number | undefined
): void {
  if (current === undefined) {
    return
  }
  const combatant = combatants.find((candidate) => candidate.id === id)
  if (combatant !== undefined) {
    combatant.hp.current = current
  }
}

function companionById(snapshot: GameSnapshot, id: string): Companion {
  const companion = snapshot.companions.find((candidate) => candidate.sheet.id === id)
  if (companion === undefined) {
    throw new Error(`Companion ${id} not found in test snapshot`)
  }
  return companion
}

function addCombatCondition(snapshot: GameSnapshot, id: string, condition: string): void {
  const combatant = snapshot.combat?.combatants.find((candidate) => candidate.id === id)
  if (combatant === undefined) {
    throw new Error(`Combatant ${id} not found in test snapshot`)
  }
  if (!combatant.conditions.includes(condition)) {
    combatant.conditions.push(condition)
  }
}

describe('chooseCompanionSpell — Life cleric', () => {
  it('heals a wounded player with a 1st-level slot', () => {
    const snapshot = makeSnapshot({ playerHp: 20 })

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toEqual({
      spellId: 'healing-word',
      targetIds: ['pc-liyel'],
      slotLevel: 1
    })
  })

  it('prefers current combat HP over a stale sheet', () => {
    const snapshot = makeSnapshot({ combatHp: { player: 20 } })

    expect(snapshot.character.hp.current).toBe(snapshot.character.hp.max)
    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toEqual({
      spellId: 'healing-word',
      targetIds: ['pc-liyel'],
      slotLevel: 1
    })
  })

  it('falls back to sheet HP when there is no combat', () => {
    const snapshot = makeSnapshot({ playerHp: 20, withCombat: false })

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toEqual({
      spellId: 'healing-word',
      targetIds: ['pc-liyel'],
      slotLevel: 1
    })
  })

  it('does not heal a healthy party', () => {
    expect(chooseCompanionSpell(makeSnapshot(), 'comp-dorna')).toBeNull()
  })

  it('does not heal an ally at or above half HP', () => {
    // 37 / 73 is just above 50%, so the cleric keeps the slot.
    expect(chooseCompanionSpell(makeSnapshot({ playerHp: 37 }), 'comp-dorna')).toBeNull()
  })

  it('heals another companion when the player is healthy', () => {
    const snapshot = makeSnapshot({ rogueHp: 10 })

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toEqual({
      spellId: 'healing-word',
      targetIds: ['comp-kai'],
      slotLevel: 1
    })
  })

  it('picks the most wounded ally', () => {
    // Player 20/73 (~27%) is wounded, rogue 10/66 (~15%) is worse off.
    const snapshot = makeSnapshot({ playerHp: 20, rogueHp: 10 })

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')?.targetIds).toEqual(['comp-kai'])
  })

  it('heals an ally at 0 HP before a wounded ally', () => {
    // The rogue is unconscious at 0 HP, the player is merely wounded.
    const snapshot = makeSnapshot({ playerHp: 20, combatHp: { rogue: 0 } })
    addCombatCondition(snapshot, 'comp-kai', 'unconscious')

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toEqual({
      spellId: 'healing-word',
      targetIds: ['comp-kai'],
      slotLevel: 1
    })
  })

  it('does not heal a dead ally', () => {
    const snapshot = makeSnapshot({ playerHp: 0, combatHp: { player: 0 } })
    addCombatCondition(snapshot, 'pc-liyel', 'dead')

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toBeNull()
  })

  it('does not heal a dead ally outside combat', () => {
    const snapshot = makeSnapshot({ playerHp: 0, withCombat: false })
    snapshot.character.conditions.push('dead')

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toBeNull()
  })

  it('returns null when the cleric is incapacitated', () => {
    const snapshot = makeSnapshot({ playerHp: 20 })
    addCombatCondition(snapshot, 'comp-dorna', 'incapacitated')

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toBeNull()
  })

  it('uses a higher-level slot when 1st-level slots are exhausted', () => {
    const snapshot = makeSnapshot({ playerHp: 20 })
    const cleric = companionById(snapshot, 'comp-dorna')
    cleric.sheet.spellSlots['1'] = { max: 4, used: 4, recharge: 'long' }

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toEqual({
      spellId: 'healing-word',
      targetIds: ['pc-liyel'],
      slotLevel: 2
    })
  })

  it('returns null when every slot is spent', () => {
    const snapshot = makeSnapshot({ playerHp: 20 })
    const cleric = companionById(snapshot, 'comp-dorna')
    for (const slot of Object.values(cleric.sheet.spellSlots)) {
      slot.used = slot.max
    }

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toBeNull()
  })

  it('returns null when Healing Word is not prepared', () => {
    const snapshot = makeSnapshot({ playerHp: 20 })
    const cleric = companionById(snapshot, 'comp-dorna')
    cleric.sheet.spells = cleric.sheet.spells.filter((spell) => spell.id !== 'healing-word')

    expect(chooseCompanionSpell(snapshot, 'comp-dorna')).toBeNull()
  })

  it('does not mutate the snapshot', () => {
    const snapshot = makeSnapshot({ playerHp: 20 })
    const before = structuredClone(snapshot)

    chooseCompanionSpell(snapshot, 'comp-dorna')

    expect(snapshot).toEqual(before)
  })

  it('does not mutate the snapshot when choosing a downed ally', () => {
    const snapshot = makeSnapshot({ playerHp: 20, combatHp: { rogue: 0 } })
    addCombatCondition(snapshot, 'comp-kai', 'unconscious')
    const before = structuredClone(snapshot)

    chooseCompanionSpell(snapshot, 'comp-dorna')

    expect(snapshot).toEqual(before)
  })
})

describe('chooseCompanionSpell — other actors', () => {
  it('returns null for the rogue so the engine falls back to an attack', () => {
    const snapshot = makeSnapshot({ playerHp: 20 })

    expect(chooseCompanionSpell(snapshot, 'comp-kai')).toBeNull()
  })

  it('returns null for an actor that is not a companion', () => {
    expect(chooseCompanionSpell(makeSnapshot({ playerHp: 20 }), 'goblin-1')).toBeNull()
    expect(chooseCompanionSpell(makeSnapshot({ playerHp: 20 }), 'pc-liyel')).toBeNull()
  })
})
