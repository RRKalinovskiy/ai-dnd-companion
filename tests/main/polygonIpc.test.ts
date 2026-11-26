import { describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { reduceGameIntent } from '@core/engine'
import type {
  AiConnectionTest,
  AiSettings,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import { IpcChannels, type IpcChannel } from '@shared/ipc'
import type { TestSessionState } from '@shared/testHarness'

import {
  registerIpcHandlers,
  type AiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'
import { TestSessionService } from '../../src/main/services/testSessionService'

type InvokeHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>

const SETTINGS: AiSettings = {
  providerId: 'test',
  baseUrl: 'https://example.com/v1',
  model: 'test-model',
  headers: {},
  temperature: 0.7,
  maxTokens: 100,
  budgetUsd: 1
}

const CONNECTION: AiConnectionTest = { ok: true, message: 'ok' }

interface Harness {
  handlers: Map<IpcChannel, InvokeHandler>
  gameDispatch: ReturnType<typeof vi.fn>
  sourceReads: ReturnType<typeof vi.fn>
  authoritative: () => GameSnapshot
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

function createHarness(snapshot: GameSnapshot = createInitialSnapshot()): Harness {
  const handlers = new Map<IpcChannel, InvokeHandler>()

  const gameDispatch = vi.fn(async (_intent: GameIntent): Promise<GameSnapshot> => {
    throw new Error('real game dispatch must not be used by the Polygon')
  })
  const gameService: GameService = {
    getSnapshot: async () => structuredClone(snapshot),
    dispatch: gameDispatch
  }

  const settingsService: SettingsService = {
    getSettings: async () => SETTINGS,
    saveSettings: async () => SETTINGS,
    hasApiKey: async () => true,
    setApiKey: async () => undefined,
    importOpenCodeKey: async () => undefined
  }

  const narrate = vi.fn(async () => ({
    narration: 'Мастер отвечает.',
    addressed: [],
    suggestions: []
  }))
  const aiService: AiService = {
    testConnection: async () => CONNECTION,
    narrate
  }

  const ipc = {
    handle(channel: IpcChannel, listener: InvokeHandler) {
      handlers.set(channel, listener)
    }
  } as unknown as IpcRegistrar

  let nextSession = 0
  const sourceReads = vi.fn(async () => structuredClone(snapshot))
  const testSessionService = new TestSessionService(
    { getSnapshot: sourceReads },
    {
      // Release context: the Settings sandbox is disabled, the Polygon is not.
      enabled: false,
      rng: () => 0.5,
      sessionIdFactory: () => `test-polygon-${++nextSession}`
    }
  )

  registerIpcHandlers({
    ipc,
    gameService,
    settingsService,
    aiService,
    testSessionService,
    polygonService: testSessionService,
    testToolsEnabled: false,
    getVersion: () => 'test'
  })

  return {
    handlers,
    gameDispatch,
    sourceReads,
    authoritative: () => structuredClone(snapshot),
    call: async (channel, payload) => {
      const handler = handlers.get(channel)
      if (handler === undefined) {
        throw new Error(`No IPC handler registered for ${channel}`)
      }
      return handler(undefined, payload)
    }
  }
}

function activePlayer(state: TestSessionState): { id: string } | null {
  const combatant = state.combat?.combatants.find(
    (candidate) => candidate.isActive && candidate.kind === 'player'
  )
  return combatant === undefined ? null : { id: combatant.id }
}

function livingEnemy(state: TestSessionState): { id: string } | null {
  const combatant = state.combat?.combatants.find(
    (candidate) => candidate.kind === 'enemy' && candidate.hp.current > 0
  )
  return combatant === undefined ? null : { id: combatant.id }
}

async function dispatchState(
  harness: Harness,
  intent: GameIntent
): Promise<TestSessionState> {
  return (await harness.call(IpcChannels.polygonDispatch, {
    intent
  })) as TestSessionState
}

async function advanceUntilPlayer(harness: Harness): Promise<TestSessionState> {
  let state = await dispatchState(harness, { type: 'combat.next-turn' })
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (activePlayer(state) !== null) return state
    state = await dispatchState(harness, { type: 'combat.next-turn' })
  }
  return state
}

describe('Polygon IPC (release context)', () => {
  it('registers polygon:* but no test:* channels when testTools is off', async () => {
    const harness = createHarness()

    expect(harness.handlers.has(IpcChannels.polygonStart)).toBe(true)
    expect(harness.handlers.has(IpcChannels.polygonDispatch)).toBe(true)
    expect(harness.handlers.has(IpcChannels.polygonClose)).toBe(true)
    expect(
      [...harness.handlers.keys()].filter((channel) => channel.startsWith('test:'))
    ).toEqual([])

    await expect(
      harness.call(IpcChannels.testStartCombat, { scenarioId: 'goblin-ambush' })
    ).rejects.toThrow(/No IPC handler/)

    const state = (await harness.call(IpcChannels.polygonStart, {})) as TestSessionState
    expect(state.enabled).toBe(false)
    expect(state.status).toBe('ready')
    expect(state.scenarioId).toBe('wolf-pack')
    expect(state.combat?.encounterId).toBe('wolf-pack')
    expect(state.combat?.status).toBe('setup')
    expect(state.snapshot?.journal).toEqual([])
    expect(harness.gameDispatch).not.toHaveBeenCalled()
  })

  it('is strict about the scenario, request shape and allowlisted intents', async () => {
    const harness = createHarness()

    await expect(
      harness.call(IpcChannels.polygonStart, {
        scenarioId: 'wolf-pack',
        encounterId: 'crown-hall'
      })
    ).rejects.toMatchObject({ code: 'polygon-invalid-request' })

    await expect(
      harness.call(IpcChannels.polygonStart, { scenarioId: 'crown-hall' })
    ).rejects.toMatchObject({ code: 'polygon-invalid-request' })

    await expect(
      harness.call(IpcChannels.polygonDispatch, {
        intent: { type: 'combat.begin' }
      })
    ).rejects.toMatchObject({ code: 'polygon-not-open' })

    const state = (await harness.call(
      IpcChannels.polygonStart
    )) as TestSessionState
    expect(state.scenarioId).toBe('wolf-pack')

    await expect(
      harness.call(IpcChannels.polygonDispatch, {
        intent: { type: 'inventory.toggle-equip', itemId: 'torch' }
      })
    ).rejects.toMatchObject({ code: 'polygon-invalid-intent' })

    await expect(
      harness.call(IpcChannels.polygonDispatch, {
        intent: { type: 'combat.begin' },
        sessionId: 'test-polygon-1'
      })
    ).rejects.toMatchObject({ code: 'polygon-invalid-request' })

    await expect(
      harness.call(IpcChannels.polygonClose, { sessionId: 'test-polygon-1' })
    ).rejects.toMatchObject({ code: 'polygon-invalid-request' })
  })

  it('clones the snapshot and never calls storage-side game dispatch', async () => {
    const harness = createHarness()
    const before = harness.authoritative()

    const started = (await harness.call(IpcChannels.polygonStart)) as TestSessionState
    const begun = await dispatchState(harness, { type: 'combat.begin' })

    expect(started.snapshot?.combat?.status).toBe('setup')
    expect(begun.snapshot?.combat?.status).toBe('active')
    expect(begun.snapshot?.revision).toBe((started.snapshot?.revision ?? 0) + 1)
    expect(started.snapshot).not.toBe(harness.authoritative())
    expect(harness.authoritative()).toEqual(before)
    expect(harness.authoritative().combat).toBeNull()
    expect(harness.sourceReads).toHaveBeenCalledTimes(1)
    expect(harness.gameDispatch).not.toHaveBeenCalled()
  })

  it('dispatches a spell and an attack through polygon:dispatch', async () => {
    const harness = createHarness()
    await harness.call(IpcChannels.polygonStart)
    let state = await dispatchState(harness, { type: 'combat.begin' })

    // Wolves approach on their turn, so the 60-ft cantrip becomes reachable.
    state = await advanceUntilPlayer(harness)
    let player = activePlayer(state)
    let enemy = livingEnemy(state)
    expect(player).not.toBeNull()
    expect(enemy).not.toBeNull()

    let spellState: TestSessionState | null = null
    for (let attempt = 0; attempt < 3 && spellState === null; attempt += 1) {
      try {
        spellState = await dispatchState(harness, {
          type: 'spell.cast',
          actorId: player?.id ?? '',
          spellId: 'vicious-mockery',
          targetIds: [enemy?.id ?? '']
        })
      } catch (error: unknown) {
        if ((error as { code?: string }).code !== 'polygon-intent-rejected') throw error
        state = await advanceUntilPlayer(harness)
        player = activePlayer(state)
        enemy = livingEnemy(state)
      }
    }
    expect(spellState).not.toBeNull()
    if (spellState === null) throw new Error('spell was never accepted')
    const caster = spellState.combat?.combatants.find(
      (candidate) => candidate.id === player?.id
    )
    expect(caster?.economy?.actionUsed).toBe(true)

    // A fresh session for the melee attempt: the cantrip spent this turn.
    await harness.call(IpcChannels.polygonStart, { scenarioId: 'goblin-ambush' })
    state = await dispatchState(harness, { type: 'combat.begin' })

    let attacked = false
    for (let attempt = 0; attempt < 6 && !attacked; attempt += 1) {
      const active = activePlayer(state)
      const target = livingEnemy(state)
      if (active !== null && target !== null) {
        try {
          const next = await dispatchState(harness, {
            type: 'combat.attack',
            actorId: active.id,
            targetId: target.id
          })
          const attacker = next.combat?.combatants.find(
            (candidate) => candidate.id === active.id
          )
          expect(attacker?.economy?.actionUsed).toBe(true)
          expect(next.combat?.log.length ?? 0).toBeGreaterThan(0)
          attacked = true
          state = next
          break
        } catch (error: unknown) {
          if ((error as { code?: string }).code !== 'polygon-intent-rejected') {
            throw error
          }
        }
      }
      state = await advanceUntilPlayer(harness)
    }
    expect(attacked).toBe(true)
    expect(harness.gameDispatch).not.toHaveBeenCalled()
  })

  it('closes idempotently and rejects dispatch afterwards', async () => {
    const harness = createHarness()
    await harness.call(IpcChannels.polygonStart)

    expect(await harness.call(IpcChannels.polygonClose)).toEqual({ closed: true })
    expect(await harness.call(IpcChannels.polygonClose)).toEqual({ closed: true })
    await expect(
      harness.call(IpcChannels.polygonDispatch, {
        intent: { type: 'combat.begin' }
      })
    ).rejects.toMatchObject({ code: 'polygon-not-open' })
  })

  it('replaces the previous Polygon session on a repeated start', async () => {
    const harness = createHarness()

    const first = (await harness.call(IpcChannels.polygonStart, {
      scenarioId: 'wolf-pack'
    })) as TestSessionState
    const second = (await harness.call(IpcChannels.polygonStart, {
      scenarioId: 'goblin-ambush'
    })) as TestSessionState

    expect(first.sessionId).not.toBe(second.sessionId)
    expect(first.combat?.id).not.toBe(second.combat?.id)
    expect(second.scenarioId).toBe('goblin-ambush')

    const begun = await dispatchState(harness, { type: 'combat.begin' })
    expect(begun.combat?.status).toBe('active')
    expect(begun.combat?.encounterId).toBe('goblin-ambush')
  })

  it('rejects a start while a real combat is live', async () => {
    const armed = reduceGameIntent(createInitialSnapshot(), {
      type: 'combat.start',
      encounterId: 'wolf-pack',
      sourceDirectiveId: 'turn-real:0'
    })
    const live = reduceGameIntent(armed, { type: 'combat.begin' })
    const harness = createHarness(live)

    await expect(harness.call(IpcChannels.polygonStart)).rejects.toMatchObject({
      code: 'polygon-real-combat'
    })
    expect(harness.gameDispatch).not.toHaveBeenCalled()
  })

  it('draws a terminal defeat without killing the real hero', async () => {
    const harness = createHarness()
    const before = harness.authoritative()

    await harness.call(IpcChannels.polygonStart)
    await dispatchState(harness, { type: 'combat.begin' })
    const ended = await dispatchState(harness, {
      type: 'combat.end',
      outcome: 'defeat'
    })

    expect(ended.combat?.status).toBe('ended')
    expect(ended.combat?.result?.outcome).toBe('defeat')
    expect(ended.combat?.result?.resultId).toBeTruthy()

    // The real snapshot still owns the same living hero and no combat at all.
    expect(harness.authoritative()).toEqual(before)
    expect(harness.authoritative().combat).toBeNull()
    expect(harness.authoritative().character.hp).toEqual(before.character.hp)
    expect(harness.gameDispatch).not.toHaveBeenCalled()
    expect(harness.sourceReads).toHaveBeenCalledTimes(1)
  })
})
