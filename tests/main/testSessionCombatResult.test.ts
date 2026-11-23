import { describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type { GameSnapshot } from '@shared/contracts'

import {
  TestSessionService,
  type TestSessionServiceOptions
} from '../../src/main/services/testSessionService'

const FIXED_NOW = new Date('2026-11-21T12:00:00.000Z')

function makeService(options: Partial<TestSessionServiceOptions> = {}): {
  service: TestSessionService
  authoritative: () => GameSnapshot
} {
  const initial = createInitialSnapshot()
  let nextSession = 0
  const service = new TestSessionService(
    { getSnapshot: async () => structuredClone(initial) },
    {
      enabled: true,
      rng: () => 0.5,
      now: () => FIXED_NOW,
      sessionIdFactory: () => `test-session-${++nextSession}`,
      ...options
    }
  )
  return { service, authoritative: () => structuredClone(initial) }
}

describe('TestSessionService combat result integration', () => {
  it('builds one sandbox result on combat.end and keeps it on repeat end', async () => {
    const { service, authoritative } = makeService()
    const before = structuredClone(authoritative())

    const started = await service.startCombat({ scenarioId: 'goblin-ambush' })
    const sessionId = started.sessionId
    const fightId = started.combat?.id
    if (sessionId === null || fightId === undefined) throw new Error('missing sandbox session')

    expect(started.combat?.status).toBe('setup')
    expect(started.combat?.result).toBeUndefined()

    const begun = await service.dispatch({ sessionId, intent: { type: 'combat.begin' } })
    expect(begun.combat?.status).toBe('active')
    expect(begun.combat?.result).toBeUndefined()

    const ended = await service.dispatch({
      sessionId,
      intent: { type: 'combat.end', outcome: 'retreat' }
    })
    const result = ended.combat?.result
    expect(result).toBeDefined()
    if (result === undefined || result === null) throw new Error('missing sandbox result')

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
    expect(ended.snapshot?.combat?.result).toEqual(result)

    // A repeat end cannot replace the first result or mint a second combat.
    const repeated = await service.dispatch({
      sessionId,
      intent: { type: 'combat.end', outcome: 'victory' }
    })
    expect(repeated.combat?.id).toBe(fightId)
    expect(repeated.combat?.result).toEqual(result)
    expect(repeated.combat?.result?.resultId).toBe(result.resultId)
    expect(repeated.combat?.result?.outcome).toBe('retreat')
    expect(repeated.snapshot?.combat?.result).toEqual(result)

    // The sandbox remains isolated from the authoritative snapshot.
    expect(authoritative()).toEqual(before)
    expect(authoritative().combat).toBeNull()
  })

  it('uses the default mechanical outcome when combat.end has no explicit result', async () => {
    const { service } = makeService()
    const started = await service.startCombat({ scenarioId: 'goblin-ambush' })
    const sessionId = started.sessionId
    if (sessionId === null) throw new Error('missing sandbox session')

    await service.dispatch({ sessionId, intent: { type: 'combat.begin' } })
    const ended = await service.dispatch({ sessionId, intent: { type: 'combat.end' } })
    const result = ended.combat?.result

    expect(result).toBeDefined()
    expect(result?.outcome).toBe('defeat')
    expect(result?.objective).toBe('failed')
    expect(result?.enemies.some((enemy) => !enemy.defeated)).toBe(true)
  })

  it('starts a fresh sandbox fight with a new combatId and no inherited result', async () => {
    const { service } = makeService()
    const first = await service.startCombat({ scenarioId: 'goblin-ambush' })
    const firstSession = first.sessionId
    const firstFight = first.combat?.id
    if (firstSession === null || firstFight === undefined) {
      throw new Error('missing first sandbox fight')
    }

    await service.dispatch({ sessionId: firstSession, intent: { type: 'combat.begin' } })
    const ended = await service.dispatch({
      sessionId: firstSession,
      intent: { type: 'combat.end', outcome: 'retreat' }
    })
    expect(ended.combat?.result?.combatId).toBe(firstFight)

    await service.reset({ sessionId: firstSession })
    const second = await service.startCombat({ scenarioId: 'goblin-ambush' })
    expect(second.sessionId).not.toBe(firstSession)
    expect(second.combat?.id).not.toBe(firstFight)
    expect(second.combat?.status).toBe('setup')
    expect(second.combat?.result).toBeUndefined()
  })
})
