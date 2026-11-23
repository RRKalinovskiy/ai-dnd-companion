import { describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { reduceGameIntent } from '@core/engine'
import type { GameSnapshot } from '@shared/contracts'

import {
  GameService,
  type GameStorage
} from '../../src/main/services/gameService'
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

describe('TestSessionService sandbox', () => {
  it('sandboxNoSave: clones the snapshot with empty memory and no trade ledger', async () => {
    const { service, authoritative } = makeService()
    const before = structuredClone(authoritative())

    const state = await service.startCombat({ scenarioId: 'goblin-ambush' })

    expect(state.enabled).toBe(true)
    expect(state.status).toBe('ready')
    expect(state.kind).toBe('combat')
    expect(state.sessionId).toBe('test-session-1')
    expect(state.snapshot?.sessionId).toBe('test-session-1')
    expect(state.snapshot?.journal).toEqual([])
    expect(state.snapshot?.npcs).toEqual([])
    expect(state.snapshot?.trade).toBeNull()
    expect(state.snapshot?.combat?.status).toBe('setup')
    expect(state.snapshot?.combat?.encounterId).toBe('goblin-ambush')
    expect(state.combat?.encounterId).toBe('goblin-ambush')

    // The authoritative save was only read, never mutated.
    expect(authoritative()).toEqual(before)
    expect(before.journal.length).toBeGreaterThan(0)
    expect(before.npcs.length).toBeGreaterThan(0)
  })

  it('runs allowlisted combat intents in the sandbox and rejects memory writes', async () => {
    const { service, authoritative } = makeService()
    const before = structuredClone(authoritative())

    const started = await service.startCombat({ scenarioId: 'goblin-ambush' })
    const sessionId = started.sessionId
    if (sessionId === null) throw new Error('missing session id')

    await expect(
      service.dispatch({ sessionId, intent: { type: 'inventory.toggle-equip', itemId: 'torch' } })
    ).rejects.toMatchObject({ code: 'invalid-intent' })

    const begun = await service.dispatch({ sessionId, intent: { type: 'combat.begin' } })
    expect(begun.snapshot?.combat?.status).toBe('active')
    expect(begun.snapshot?.revision).toBe(2)
    expect(begun.dirty).toBe(true)

    expect(authoritative()).toEqual(before)
    expect(authoritative().combat).toBeNull()
  })

  it('keeps one active session, resets idempotently, and rejects stale sessions', async () => {
    const { service, authoritative } = makeService()
    const before = structuredClone(authoritative())

    const first = await service.startCombat({ scenarioId: 'goblin-ambush' })
    expect(first.sessionId).not.toBeNull()

    await expect(
      service.startTrade({ merchantId: 'merchant-mirta' })
    ).rejects.toMatchObject({ code: 'session-active' })

    const reset = await service.reset(
      first.sessionId === null ? {} : { sessionId: first.sessionId }
    )
    expect(reset.status).toBe('idle')
    expect(reset.snapshot).toBeNull()

    const secondReset = await service.reset(
      first.sessionId === null ? {} : { sessionId: first.sessionId }
    )
    expect(secondReset).toEqual(reset)

    await expect(
      service.dispatch({
        sessionId: first.sessionId ?? 'test-stale',
        intent: { type: 'combat.begin' }
      })
    ).rejects.toMatchObject({ code: 'stale-session' })

    expect(authoritative()).toEqual(before)
  })

  it('closes a sandbox explicitly and stays idle', async () => {
    const { service } = makeService()
    const started = await service.startCombat({ scenarioId: 'crown-hall' })
    expect(started.combat?.encounterId).toBe('crown-hall')

    const closed = await service.close(
      started.sessionId === null ? {} : { sessionId: started.sessionId }
    )
    expect(closed.status).toBe('idle')
    expect((await service.close()).status).toBe('idle')
  })

  it('opens trade as a preview without quote, commit, transaction or save', async () => {
    const { service, authoritative } = makeService()
    const before = structuredClone(authoritative())

    const state = await service.startTrade({ merchantId: 'merchant-mirta' })

    expect(state.kind).toBe('trade')
    expect(state.merchantId).toBe('merchant-mirta')
    expect(state.snapshot?.trade).toBeNull()
    expect(state.tradePreview?.merchantId).toBe('merchant-mirta')
    expect(state.tradePreview?.engineReady).toBe(false)
    expect(state.tradePreview?.goods).toHaveLength(6)
    expect(state.tradePreview?.goods.every((good) => good.qty > 0)).toBe(true)
    expect(state.tradePreview?.walletCp).toBeGreaterThan(0)

    expect(state.snapshot?.journal).toEqual([])
    expect(state.snapshot?.npcs).toEqual([])
    expect(authoritative()).toEqual(before)
    expect(authoritative().trade).toBeNull()

    const sessionId = state.sessionId
    if (sessionId === null) throw new Error('missing session id')
    await expect(
      service.dispatch({
        sessionId,
        intent: {
          type: 'trade.quote',
          merchantId: 'merchant-mirta',
          direction: 'buy',
          lines: [{ itemId: 'torch', qty: 1 }]
        }
      })
    ).rejects.toMatchObject({ code: 'trade-preview-only' })

    expect(authoritative()).toEqual(before)
  })

  it('sandboxNoSave: keeps the authoritative GameService snapshot deep-equal and never touches storage', async () => {
    const fail = (): never => {
      throw new Error('test sandbox must not write storage')
    }
    const storage = {
      db: { transaction: fail },
      events: { append: fail, list: fail },
      snapshots: { save: fail, latest: () => undefined },
      journal: {
        list: () => [],
        upsert: fail,
        add: fail,
        toggleImportant: fail
      },
      npcs: { upsert: fail }
    } as unknown as GameStorage

    const game = new GameService(storage, createInitialSnapshot())
    const before = await game.getSnapshot()
    const service = new TestSessionService(game, {
      enabled: true,
      rng: () => 0.5,
      now: () => FIXED_NOW,
      sessionIdFactory: () => 'test-session-1'
    })

    const started = await service.startCombat({ scenarioId: 'goblin-ambush' })
    if (started.sessionId === null) throw new Error('missing session id')
    await service.dispatch({
      sessionId: started.sessionId,
      intent: { type: 'combat.begin' }
    })
    await service.reset({ sessionId: started.sessionId })

    await expect(service.startTrade({ merchantId: 'merchant-mirta' })).resolves.toMatchObject({
      status: 'ready',
      kind: 'trade'
    })
    await service.close()

    expect(await game.getSnapshot()).toEqual(before)
  })

  it('refuses to start the sandbox over an active real combat', async () => {
    const initial = createInitialSnapshot()
    const withCombat = reduceGameIntent(
      reduceGameIntent(initial, {
        type: 'combat.start',
        encounterId: 'goblin-ambush',
        sourceDirectiveId: 'turn-test-session:0'
      }),
      { type: 'combat.begin' },
      () => 0.5
    )
    const service = new TestSessionService(
      { getSnapshot: async () => structuredClone(withCombat) },
      {
        enabled: true,
        rng: () => 0.5,
        sessionIdFactory: () => 'test-session-1'
      }
    )

    await expect(
      service.startCombat({ scenarioId: 'goblin-ambush' })
    ).rejects.toMatchObject({ code: 'real-combat-active' })
  })

  it('is disabled unless the compile-time/test flag is on', async () => {
    const service = new TestSessionService(
      { getSnapshot: async () => createInitialSnapshot() },
      { enabled: false }
    )

    await expect(
      service.startCombat({ scenarioId: 'goblin-ambush' })
    ).rejects.toMatchObject({ code: 'test-tools-disabled' })
  })
})
