import { describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type { GameEvent, GameSnapshot, JournalEntry } from '@shared/contracts'

import { GameService, type GameStorage } from '../../src/main/services/gameService'

/**
 * In-memory `GameStorage` for combat outcome tests.
 *
 * The production repository is SQLite; using it here would require the native
 * better-sqlite3 ABI and is covered by the L2 release suite. This fake keeps
 * the same transaction/event/snapshot contract so the GameService result path
 * can be tested deterministically without storage or Electron.
 */
function memoryStorage(): GameStorage {
  let seq = 0
  let latest: { snapshot: GameSnapshot; seq: number } | null = null
  const events: GameEvent[] = []

  const storage = {
    db: {
      transaction<T>(fn: () => T): () => T {
        return () => fn()
      }
    },
    events: {
      append(event: GameEvent, _sessionId?: string): void {
        seq += 1
        events.push({ ...event, seq })
      },
      list(_sessionId: string, afterSeq = 0): GameEvent[] {
        return events.filter((event) => event.seq > afterSeq)
      }
    },
    snapshots: {
      save(snapshot: GameSnapshot, nextSeq: number): void {
        latest = { snapshot: structuredClone(snapshot), seq: nextSeq }
      },
      latest(_sessionId: string): { snapshot: GameSnapshot; seq: number } | null {
        return latest === null
          ? null
          : { snapshot: structuredClone(latest.snapshot), seq: latest.seq }
      }
    },
    journal: {
      list: (): JournalEntry[] => [],
      add: (): never => {
        throw new Error('journal is not used in this test')
      },
      upsert: (entry: JournalEntry): JournalEntry => entry,
      toggleImportant: (): JournalEntry | null => null
    },
    npcs: {
      upsert: (): never => {
        throw new Error('NPC writes are not used in this test')
      }
    }
  }

  return storage as unknown as GameStorage
}

function startRequest(index: number) {
  return {
    type: 'combat.start' as const,
    encounterId: 'goblin-ambush',
    sourceDirectiveId: `turn-test-combat-outcome:${index}`
  }
}

describe('GameService combat outcome integration', () => {
  it('passes an explicit retreat through the result builder and keeps it on repeat end', async () => {
    const storage = memoryStorage()
    const service = new GameService(storage, createInitialSnapshot(), { rng: () => 0.5 })

    const started = await service.startCombat(startRequest(0))
    const fightId = started.combat?.id
    expect(fightId).toBeDefined()
    expect(started.combat?.status).toBe('setup')
    expect(started.combat?.result).toBeUndefined()

    const begun = await service.dispatch({ type: 'combat.begin' })
    expect(begun.combat?.status).toBe('active')
    expect(begun.combat?.result).toBeUndefined()

    const ended = await service.dispatch({ type: 'combat.end', outcome: 'retreat' })
    const result = ended.combat?.result
    expect(result).toBeDefined()
    if (result === undefined || result === null || fightId === undefined) {
      throw new Error('missing combat result')
    }

    expect(ended.combat?.id).toBe(fightId)
    expect(ended.combat?.status).toBe('ended')
    expect(result).toMatchObject({
      combatId: fightId,
      encounterId: 'goblin-ambush',
      outcome: 'retreat',
      objective: 'failed'
    })
    expect(result.partyBefore).toHaveLength(3)
    expect(result.partyBefore.map((member) => [member.id, member.hp])).toEqual(
      (started.combat?.combatants ?? [])
        .filter((combatant) => combatant.kind !== 'enemy')
        .map((combatant) => [combatant.id, combatant.hp.current])
    )
    expect(ended.campaign.status).toBe('active')
    expect(storage.snapshots.latest(ended.sessionId)?.snapshot.combat?.result).toEqual(result)

    // A second `combat.end` with a different explicit outcome is a no-op for
    // the fight/result: the first resultId and outcome stay authoritative.
    const repeated = await service.dispatch({ type: 'combat.end', outcome: 'enemies-fled' })
    expect(repeated.combat?.id).toBe(fightId)
    expect(repeated.combat).toEqual(ended.combat)
    expect(repeated.combat?.result?.resultId).toBe(result.resultId)
    expect(repeated.combat?.result?.outcome).toBe('retreat')
    expect(storage.snapshots.latest(ended.sessionId)?.snapshot.combat?.result).toEqual(result)
  })

  it('builds enemies-fled for a second fight and one result per combatId', async () => {
    const storage = memoryStorage()
    const service = new GameService(storage, createInitialSnapshot(), { rng: () => 0.5 })

    const first = await service.startCombat(startRequest(1))
    const firstId = first.combat?.id
    if (firstId === undefined) throw new Error('missing first combat id')
    await service.dispatch({ type: 'combat.begin' })
    const firstEnded = await service.dispatch({ type: 'combat.end', outcome: 'retreat' })
    const firstResult = firstEnded.combat?.result
    if (firstResult === undefined || firstResult === null) {
      throw new Error('missing first result')
    }

    const second = await service.startCombat(startRequest(2))
    const secondId = second.combat?.id
    if (secondId === undefined) throw new Error('missing second combat id')
    expect(secondId).not.toBe(firstId)
    expect(second.combat?.result).toBeUndefined()

    await service.dispatch({ type: 'combat.begin' })
    const secondEnded = await service.dispatch({ type: 'combat.end', outcome: 'enemies-fled' })
    const secondResult = secondEnded.combat?.result

    expect(secondResult).toBeDefined()
    if (secondResult === undefined || secondResult === null) {
      throw new Error('missing second result')
    }
    expect(secondResult).toMatchObject({
      combatId: secondId,
      encounterId: 'goblin-ambush',
      outcome: 'enemies-fled',
      objective: 'partial'
    })
    expect(secondResult.resultId).not.toBe(firstResult.resultId)
    expect(secondEnded.campaign.status).toBe('active')
    expect(storage.snapshots.latest(secondEnded.sessionId)?.snapshot.combat?.result).toEqual(
      secondResult
    )
  })
})
