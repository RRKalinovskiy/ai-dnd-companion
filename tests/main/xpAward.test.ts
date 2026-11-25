import { describe, expect, it } from 'vitest'

import { startEncounterCombat } from '@content/encounters'
import { createInitialSnapshot } from '@content/seed'
import { beginCombat } from '@core/combat/machine'
import { combatantSeedFromSheet } from '@core/combat/seeds'
import type {
  CharacterSheet,
  CombatState,
  GameEvent,
  GameSnapshot,
  JournalEntry
} from '@shared/contracts'

import {
  GameService,
  type GameChatPort,
  type GameStorage
} from '../../src/main/services/gameService'
import { TestSessionService } from '../../src/main/services/testSessionService'

function memoryStorage(): GameStorage {
  let seq = 0
  let latest: { snapshot: GameSnapshot; seq: number } | null = null
  const events: GameEvent[] = []
  return {
    db: { transaction: <T>(fn: () => T) => () => fn() },
    events: {
      append(event: GameEvent): void {
        seq += 1
        events.push({ ...event, seq })
      },
      list: (_sessionId: string, afterSeq = 0) =>
        events.filter((event) => event.seq > afterSeq)
    },
    snapshots: {
      save(snapshot: GameSnapshot, nextSeq: number): void {
        latest = { snapshot: structuredClone(snapshot), seq: nextSeq }
      },
      latest: () => (latest === null ? null : structuredClone(latest))
    },
    journal: {
      list: (): JournalEntry[] => [],
      add: (): never => {
        throw new Error('journal is unused')
      },
      upsert: (entry: JournalEntry): JournalEntry => entry,
      toggleImportant: (): JournalEntry | null => null
    },
    npcs: {
      upsert: (): never => {
        throw new Error('npc writes are unused')
      }
    }
  } as unknown as GameStorage
}

function chatSpy(fail = false): { port: GameChatPort; messages: string[] } {
  const messages: string[] = []
  return {
    messages,
    port: {
      async appendSystem(_worldId, text): Promise<unknown> {
        if (fail) throw new Error('chat is closed')
        messages.push(text)
        return {}
      }
    }
  }
}

function levelOneWizard(): CharacterSheet {
  const base = createInitialSnapshot().character
  return {
    ...base,
    id: 'pc-xp',
    name: 'Ари',
    classes: [{ classId: 'wizard', level: 1 }],
    experience: 0,
    proficiencyBonus: 2,
    abilities: { str: 10, dex: 12, con: 10, int: 16, wis: 10, cha: 10 },
    hp: { current: 4, max: 6, temp: 0 },
    ac: 12,
    features: [],
    spells: [],
    spellSlots: { '1': { max: 2, used: 2, recharge: 'long' } },
    resources: {},
    inventory: [],
    savingThrowProficiencies: ['int', 'wis'],
    skillProficiencies: {}
  }
}

function battle(sheet: CharacterSheet, defeated: boolean, archetypeId?: string): CombatState {
  const active = beginCombat(
    startEncounterCombat('goblin-ambush', [combatantSeedFromSheet(sheet, 'player')]),
    () => 0.5
  )
  return {
    ...active,
    combatants: active.combatants.map((combatant) => {
      if (combatant.kind !== 'enemy') {
        return {
          ...combatant,
          hp: { ...combatant.hp, current: sheet.hp.current },
          isActive: combatant.kind === 'player'
        }
      }
      return {
        ...combatant,
        ...(archetypeId === undefined ? {} : { archetypeId }),
        hp: { ...combatant.hp, current: defeated ? 0 : combatant.hp.max },
        conditions: defeated ? ['dead'] : [],
        isActive: false
      }
    })
  }
}

function snapshotWith(sheet: CharacterSheet, combat: CombatState): GameSnapshot {
  return { ...createInitialSnapshot(), character: sheet, companions: [], combat }
}

describe('victory XP award', () => {
  it('awards defeated-enemy XP and levels up HP and spell slots', async () => {
    const storage = memoryStorage()
    const sheet = levelOneWizard()
    const chat = chatSpy()
    const service = new GameService(storage, snapshotWith(sheet, battle(sheet, true)), {
      rng: () => 0.5,
      chat: chat.port
    })

    const ended = await service.dispatch({ type: 'combat.end' })

    expect(ended.combat?.result?.outcome).toBe('victory')
    expect(ended.combat?.result?.xp).toBe(400) // 2 goblins + hobgoblin + bugbear
    expect(ended.character.experience).toBe(400)
    expect(ended.character.classes).toEqual([{ classId: 'wizard', level: 2 }])
    expect(ended.character.proficiencyBonus).toBe(2)
    expect(ended.character.hp).toEqual({ current: 8, max: 10, temp: 0 })
    expect(ended.character.spellSlots['1']).toEqual({
      max: 3,
      used: 2,
      recharge: 'long'
    })
    expect(chat.messages).toHaveLength(1)
    expect(chat.messages[0]).toContain('Новый уровень')

    const persisted = storage.snapshots.latest('')?.snapshot
    expect(persisted?.character.experience).toBe(400)
    expect(persisted?.character.classes[0]?.level).toBe(2)
  })

  it('does not award on defeat or retreat', async () => {
    for (const outcome of ['defeat', 'retreat'] as const) {
      const sheet = levelOneWizard()
      const chat = chatSpy()
      const service = new GameService(
        memoryStorage(),
        snapshotWith(sheet, battle(sheet, false)),
        { rng: () => 0.5, chat: chat.port }
      )

      const ended = await service.dispatch({ type: 'combat.end', outcome })

      expect(ended.combat?.result?.outcome).toBe(outcome)
      expect(ended.combat?.result?.xp).toBe(0)
      expect(ended.character.experience).toBe(0)
      expect(ended.character.classes[0]?.level).toBe(1)
      expect(chat.messages).toHaveLength(0)
    }
  })

  it('applies every pending level-up in one award', async () => {
    const sheet = levelOneWizard()
    const service = new GameService(
      memoryStorage(),
      snapshotWith(sheet, battle(sheet, true, 'crown-guard')),
      { rng: () => 0.5 }
    )

    const ended = await service.dispatch({ type: 'combat.end' })

    expect(ended.combat?.result?.xp).toBe(11_600) // 4 x CR 7 boss profile
    expect(ended.character.experience).toBe(11_600)
    expect(ended.character.classes).toEqual([{ classId: 'wizard', level: 5 }])
    expect(ended.character.proficiencyBonus).toBe(3)
    expect(ended.character.hp).toEqual({ current: 20, max: 22, temp: 0 })
    expect(ended.character.spellSlots).toEqual({
      '1': { max: 4, used: 2, recharge: 'long' },
      '2': { max: 3, used: 0, recharge: 'long' },
      '3': { max: 2, used: 0, recharge: 'long' }
    })
  })

  it('keeps the award when the chat message fails', async () => {
    const sheet = levelOneWizard()
    const chat = chatSpy(true)
    const service = new GameService(
      memoryStorage(),
      snapshotWith(sheet, battle(sheet, true)),
      { rng: () => 0.5, chat: chat.port }
    )

    const ended = await service.dispatch({ type: 'combat.end' })

    expect(ended.character.experience).toBe(400)
    expect(ended.character.classes[0]?.level).toBe(2)
  })

  it('never awards XP inside the test sandbox', async () => {
    const source = {
      getSnapshot: async () => ({
        ...createInitialSnapshot(),
        character: levelOneWizard(),
        companions: []
      })
    }
    const sandbox = new TestSessionService(source, { enabled: true, rng: () => 0.5 })
    const started = await sandbox.startCombat({ scenarioId: 'goblin-ambush' })
    const sessionId = started.sessionId
    if (sessionId === null) throw new Error('missing sandbox session')

    await sandbox.dispatch({ sessionId, intent: { type: 'combat.begin' } })
    const ended = await sandbox.dispatch({
      sessionId,
      intent: { type: 'combat.end' }
    })

    // Public sandbox flow ends in defeat; no sheet/XP write path exists at all.
    expect(ended.combat?.result?.xp).toBe(0)
    expect(ended.snapshot?.character.experience).toBe(0)
    expect(ended.snapshot?.character.classes[0]?.level).toBe(1)
  })
})
