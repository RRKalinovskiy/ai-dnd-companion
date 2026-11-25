import { describe, expect, it, vi } from 'vitest'

import type { CharacterBuildInput, GameSnapshot } from '@shared/contracts'
import type { DndApi } from '@shared/ipc'
import type { StartHeroRequest, StartHeroResult } from '@shared/newGame'
import type { WorldId } from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'

import {
  chooseNewGameMode,
  createNewGameFlow,
  describeNewGameFailure,
  isNewGameBlocked,
  newGameWorldCreated,
  submitNewWorldHero
} from '../../src/renderer/components/newGameFlow'

const WORLD_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301' as WorldId

function makeBuild(): CharacterBuildInput {
  return {
    name: 'Аэлита',
    species: 'Elf',
    background: 'Noble',
    gender: 'female',
    classes: [{ classId: 'fighter', level: 1 }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
    skillChoices: ['athletics', 'perception']
  }
}

function makeWorld(): WorldSummaryView {
  return {
    id: WORLD_ID,
    name: 'Мир А',
    genreId: 'dark-fantasy',
    toneId: 'grim',
    sessionLength: 'campaign',
    difficulty: 'balanced',
    hardcore: false,
    status: 'active',
    isActive: true,
    activeHeroId: null,
    archivedAt: null,
    createdAt: '2026-11-25T12:00:00.000Z',
    updatedAt: '2026-11-25T12:00:00.000Z',
    lastPlayedAt: '2026-11-25T12:00:00.000Z',
    heroCount: 0
  }
}

function makeResult(snapshot: Partial<GameSnapshot> = {}): StartHeroResult {
  return {
    snapshot: {
      schemaVersion: 3,
      sessionId: 'session-test',
      revision: 0,
      worldId: WORLD_ID,
      heroId: 'hero-1',
      ...snapshot
    } as unknown as GameSnapshot
  }
}

function makeApi(
  startHero: (request: StartHeroRequest) => Promise<StartHeroResult>
): Pick<DndApi, 'game'> {
  return { game: { startHero } } as unknown as Pick<DndApi, 'game'>
}

describe('new game flow model', () => {
  it('starts on the choice and moves the new-world option to the wizard', () => {
    const initial = createNewGameFlow()
    expect(initial).toEqual({ stage: 'choice', mode: null, world: null })

    const newWorld = chooseNewGameMode('new-world')
    expect(newWorld.stage).toBe('world')
    expect(newWorld.mode).toBe('new-world')
    expect(newWorld.world).toBeNull()

    const withWorld = newGameWorldCreated(newWorld, makeWorld())
    expect(withWorld.stage).toBe('hero')
    expect(withWorld.world?.name).toBe('Мир А')
  })

  it('leaves the current-world path for the existing builder', () => {
    const current = chooseNewGameMode('current-world')
    expect(current.stage).toBe('choice')
    expect(current.mode).toBe('current-world')
    expect(current.world).toBeNull()

    expect(newGameWorldCreated(current, makeWorld())).toBe(current)
  })

  it('blocks every hero/world switch while a combat object is live', () => {
    expect(isNewGameBlocked(null)).toBe(false)
    expect(isNewGameBlocked(undefined)).toBe(false)
    expect(isNewGameBlocked({} as GameSnapshot['combat'])).toBe(true)
    expect(isNewGameBlocked({ status: 'setup' } as GameSnapshot['combat'])).toBe(true)
    expect(isNewGameBlocked({ status: 'active' } as GameSnapshot['combat'])).toBe(true)
    // A finished encounter keeps its result but must not lock a new world.
    expect(isNewGameBlocked({ status: 'ended' } as GameSnapshot['combat'])).toBe(false)
  })
})

describe('submitNewWorldHero', () => {
  it('calls game:start-hero and then reloads snapshot + chat', async () => {
    const calls: string[] = []
    const startHero = vi.fn(async (request: StartHeroRequest) => {
      calls.push('start-hero')
      expect(request.worldId).toBe(WORLD_ID)
      expect(request.build.name).toBe('Аэлита')
      return makeResult()
    })
    const reload = vi.fn(async () => {
      calls.push('reload')
    })

    const result = await submitNewWorldHero({
      api: makeApi(startHero),
      reload,
      worldId: WORLD_ID,
      build: makeBuild(),
      combat: null
    })

    expect(result).toEqual({ ok: true })
    expect(startHero).toHaveBeenCalledTimes(1)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(calls).toEqual(['start-hero', 'reload'])
  })

  it('does nothing in combat', async () => {
    const startHero = vi.fn(async () => makeResult())
    const reload = vi.fn(async () => undefined)

    const result = await submitNewWorldHero({
      api: makeApi(startHero),
      reload,
      worldId: WORLD_ID,
      build: makeBuild(),
      combat: {} as GameSnapshot['combat']
    })

    expect(result).toEqual({ ok: false, reason: 'combat' })
    expect(startHero).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('submits after an ended combat', async () => {
    const startHero = vi.fn(async () => makeResult())
    const reload = vi.fn(async () => undefined)

    const result = await submitNewWorldHero({
      api: makeApi(startHero),
      reload,
      worldId: WORLD_ID,
      build: makeBuild(),
      combat: { status: 'ended' } as GameSnapshot['combat']
    })

    expect(result).toEqual({ ok: true })
    expect(startHero).toHaveBeenCalledTimes(1)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('keeps the builder and does not reload when the host rejects', async () => {
    const denied = new Error('В этом мире уже есть герой с таким именем.')
    const startHero = vi.fn(async () => {
      throw denied
    })
    const reload = vi.fn(async () => undefined)

    const result = await submitNewWorldHero({
      api: makeApi(startHero),
      reload,
      worldId: WORLD_ID,
      build: makeBuild(),
      combat: null
    })

    expect(result).toMatchObject({
      ok: false,
      reason: 'start-hero',
      error: denied
    })
    expect(reload).not.toHaveBeenCalled()

    if (!result.ok) {
      expect(describeNewGameFailure(result, (key) => key)).toBe(denied.message)
    }
  })

  it('does not reload a session from another world', async () => {
    const startHero = vi.fn(async () =>
      makeResult({ worldId: '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1' })
    )
    const reload = vi.fn(async () => undefined)

    const result = await submitNewWorldHero({
      api: makeApi(startHero),
      reload,
      worldId: WORLD_ID,
      build: makeBuild(),
      combat: null
    })

    expect(result).toEqual({ ok: false, reason: 'start-hero' })
    expect(reload).not.toHaveBeenCalled()
  })
})
