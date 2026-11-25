import { afterEach, describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { buildCharacter } from '@core/characterBuilder'
import type { CharacterBuildInput, GameSnapshot } from '@shared/contracts'
import { GameSnapshotV3Schema } from '@shared/phase6'
import { IpcChannels, type IpcChannel } from '@shared/ipc'
import type { AiConnectionTest, AiSettings } from '@shared/contracts'
import {
  newGameSessionId,
  StartHeroRequestSchema,
  StartHeroResultSchema
} from '@shared/newGame'
import type { HeroId, WorldId } from '@shared/world'

import {
  registerIpcHandlers,
  type AiService,
  type GameService as IpcGameService,
  type IpcRegistrar,
  type NewGameServicePort,
  type SettingsService
} from '../../src/main/ipc'
import {
  GameService,
  NewGameServiceError,
  createCampaignService,
  createHeroService,
  createNewGameService,
  type CampaignService,
  type HeroService,
  type NewGameService
} from '../../src/main/services'
import { createStorage, type Storage } from '../../src/storage'
import {
  WORLD_A,
  WORLD_B,
  makeWorldDraft
} from './campaignServicesFixture'

const UNKNOWN_WORLD = '99999999-9999-4999-8999-999999999999' as WorldId
const START = '2026-11-25T12:00:00.000Z'

interface Fixture {
  storage: Storage
  campaigns: CampaignService
  heroes: HeroService
  game: GameService
  newGame: NewGameService
}

function makeBuild(overrides: Partial<CharacterBuildInput> = {}): CharacterBuildInput {
  return {
    name: 'Аэлита',
    species: 'Elf',
    background: 'Noble',
    gender: 'female',
    classes: [{ classId: 'fighter', level: 1 }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
    skillChoices: ['athletics', 'perception'],
    ...overrides
  }
}

async function createFixture(): Promise<Fixture> {
  const storage = createStorage(':memory:')
  let idIndex = 0
  const ids = [WORLD_A, WORLD_B]
  const campaigns = createCampaignService({
    storage,
    now: () => new Date(START),
    newId: () => ids[idIndex++] ?? WORLD_B,
    newSeed: () => 'seed-new-game-test'
  })
  const heroes = createHeroService({ storage })
  const game = new GameService(storage, createInitialSnapshot())
  const newGame = createNewGameService({
    storage,
    heroes,
    game,
    now: () => new Date(START)
  })

  await campaigns.createWorld(makeWorldDraft('Мир А'), { activate: true })
  return { storage, campaigns, heroes, game, newGame }
}

describe('new game session service', () => {
  let fixture: Fixture | null = null

  afterEach(() => {
    fixture?.storage.close()
    fixture = null
    vi.restoreAllMocks()
  })

  it('creates a v3 hero session, persists it hero-scoped and activates the world/hero', async () => {
    fixture = await createFixture()
    const { storage, newGame, game } = fixture
    const build = makeBuild()

    const snapshot = await newGame.startHeroSession(WORLD_A, build)

    expect(snapshot.schemaVersion).toBe(3)
    expect(snapshot.worldId).toBe(WORLD_A)
    expect(snapshot.world.id).toBe(WORLD_A)
    expect(snapshot.world.name).toBe('Мир А')
    expect(snapshot.heroId).toBeDefined()
    expect(snapshot.heroProfile?.name).toBe('Аэлита')
    expect(snapshot.sessionId).toBe(
      newGameSessionId(WORLD_A, snapshot.heroId as HeroId)
    )
    expect(snapshot.companyId).toBe(`company-${snapshot.heroId}`)

    expect(snapshot.campaign.status).toBe('active')
    expect(snapshot.campaign.stage).toBe('prologue')
    expect(snapshot.campaign.startedAt).toBe(START)
    expect(snapshot.campaign.lastSessionId).toBe(snapshot.sessionId)
    expect(snapshot.campaign.milestones).toEqual([])
    expect(snapshot.campaign.deadline).toEqual({
      kind: 'milestones',
      remaining: 0
    })
    expect(snapshot.campaign.ending).toBeNull()

    expect(snapshot.character.id).toBe(snapshot.heroId)
    expect(snapshot.character.name).toBe(build.name)
    expect(snapshot.character.gender).toBe(build.gender)
    expect(snapshot.character.species).toBe(build.species)
    expect(snapshot.character.background).toBe(build.background)
    expect(snapshot.character.classes).toEqual(build.classes)
    expect(snapshot.character.abilities).toEqual(build.abilities)
    expect(snapshot.character.skillProficiencies.athletics).toBe('proficient')
    expect(snapshot.character.skillProficiencies.perception).toBe('proficient')

    expect(snapshot.companions).toEqual([])
    expect(snapshot.combat).toBeNull()
    expect(snapshot.trade).toBeNull()
    expect(snapshot.journal).toEqual([])
    expect(snapshot.npcs).toEqual([])
    expect(snapshot.diceHistory).toEqual([])

    expect(GameSnapshotV3Schema.safeParse(snapshot).success).toBe(true)

    const hero = storage.heroes.get(WORLD_A, snapshot.heroId as string)
    expect(hero?.status).toBe('active')
    expect(storage.worlds.get(WORLD_A)?.activeHeroId).toBe(hero?.id)

    const persisted = storage.snapshots.latestByHero(
      WORLD_A,
      snapshot.heroId as string
    )
    expect(persisted?.snapshot).toEqual(snapshot)
    expect(persisted?.seq).toBe(0)

    expect(await game.getSnapshot()).toEqual(snapshot)
  })

  it('is repeat-safe by world + normalized name and does not duplicate the hero', async () => {
    fixture = await createFixture()
    const { storage, newGame } = fixture

    const first = await newGame.startHeroSession(WORLD_A, makeBuild())
    const second = await newGame.startHeroSession(
      WORLD_A,
      makeBuild({ name: '  Аэлита  ' })
    )

    expect(second.sessionId).toBe(first.sessionId)
    expect(second.heroId).toBe(first.heroId)
    expect(storage.heroes.list(WORLD_A)).toHaveLength(1)
    expect(storage.worlds.get(WORLD_A)?.activeHeroId).toBe(first.heroId)
    expect(storage.snapshots.latestByHero(WORLD_A, first.heroId as string)?.seq).toBe(0)
  })

  it('rolls the active hero back when the session cannot be saved, then retries without a duplicate', async () => {
    fixture = await createFixture()
    const { storage, newGame } = fixture
    const save = vi
      .spyOn(storage.snapshots, 'saveForHero')
      .mockImplementation(() => {
        throw new Error('disk full')
      })

    await expect(
      newGame.startHeroSession(WORLD_A, makeBuild())
    ).rejects.toMatchObject({ code: 'storage-failed' })

    expect(storage.worlds.get(WORLD_A)?.activeHeroId).toBeNull()
    const draft = storage.heroes.list(WORLD_A)[0]
    expect(draft?.status).toBe('draft')
    expect(storage.snapshots.latestByHero(WORLD_A, draft?.id as string)).toBeNull()

    save.mockRestore()
    const snapshot = await newGame.startHeroSession(WORLD_A, makeBuild())

    expect(snapshot.heroId).toBe(draft?.id)
    expect(storage.heroes.list(WORLD_A)).toHaveLength(1)
    expect(storage.worlds.get(WORLD_A)?.activeHeroId).toBe(draft?.id)
  })

  it('rejects an invalid build, missing gender, unknown world and archived world', async () => {
    fixture = await createFixture()
    const { storage, campaigns, newGame } = fixture

    await expect(
      newGame.startHeroSession(WORLD_A, {
        ...makeBuild(),
        gender: undefined
      } as unknown as CharacterBuildInput)
    ).rejects.toMatchObject({ code: 'invalid-build' })

    await expect(
      newGame.startHeroSession(WORLD_A, {
        ...makeBuild(),
        stats: { str: 30 }
      } as unknown as CharacterBuildInput)
    ).rejects.toMatchObject({ code: 'invalid-build' })

    await expect(
      newGame.startHeroSession(WORLD_A, makeBuild({ classes: [{ classId: 'missing', level: 1 }] }))
    ).rejects.toMatchObject({ code: 'invalid-build' })

    await expect(
      newGame.startHeroSession(UNKNOWN_WORLD, makeBuild())
    ).rejects.toMatchObject({ code: 'world-not-found' })

    await campaigns.createWorld(makeWorldDraft('Мир Б'), { activate: false })
    await campaigns.archiveWorld(WORLD_B)
    await expect(
      newGame.startHeroSession(WORLD_B, makeBuild({ name: 'Другой' }))
    ).rejects.toMatchObject({ code: 'world-archived' })

    expect(storage.worlds.get(WORLD_A)?.activeHeroId).toBeNull()
    expect(storage.heroes.list(WORLD_A)).toHaveLength(0)
  })

  it('serializes concurrent starts into the same hero and session', async () => {
    fixture = await createFixture()
    const { storage, newGame } = fixture

    const [left, right] = await Promise.all([
      newGame.startHeroSession(WORLD_A, makeBuild()),
      newGame.startHeroSession(WORLD_A, makeBuild())
    ])

    expect(left.heroId).toBe(right.heroId)
    expect(left.sessionId).toBe(right.sessionId)
    expect(storage.heroes.list(WORLD_A)).toHaveLength(1)
  })

  it('activates the session world so chat stays world-scoped', async () => {
    fixture = await createFixture()
    const { storage, campaigns, newGame } = fixture

    await campaigns.createWorld(makeWorldDraft('Мир Б'), { activate: false })
    expect(storage.worlds.getActive()?.id).toBe(WORLD_A)

    const snapshot = await newGame.startHeroSession(
      WORLD_B,
      makeBuild({ name: 'Селена' })
    )

    expect(snapshot.worldId).toBe(WORLD_B)
    expect(storage.worlds.getActive()?.id).toBe(WORLD_B)
    expect(storage.worlds.get(WORLD_B)?.activeHeroId).toBe(snapshot.heroId)
  })

  it('rejects a same-name hero with different identity data', async () => {
    fixture = await createFixture()
    const { newGame } = fixture

    await newGame.startHeroSession(WORLD_A, makeBuild())

    await expect(
      newGame.startHeroSession(
        WORLD_A,
        makeBuild({ classes: [{ classId: 'fighter', level: 2 }] })
      )
    ).rejects.toMatchObject({ code: 'hero-name-conflict' })
  })
})

describe('GameService.loadSession', () => {
  let storage: Storage | null = null

  afterEach(() => {
    storage?.close()
    storage = null
  })

  it('replaces the session, resets the trade runtime and re-reads the new seq', async () => {
    storage = createStorage(':memory:')
    const first = createInitialSnapshot()
    const game = new GameService(storage, first)

    await game.dispatch({
      type: 'dice.roll',
      request: { expression: '1d20', mode: 'normal' }
    })
    await game.dispatch({ type: 'trade.open', merchantId: 'merchant-mirta' })
    expect((await game.getSnapshot()).trade).not.toBeNull()

    const second: GameSnapshot = {
      ...structuredClone(first),
      sessionId: 'session-load-test',
      revision: 4,
      campaign: {
        ...structuredClone(first.campaign),
        lastSessionId: 'session-load-test',
        startedAt: '2026-11-25T12:00:00.000Z'
      },
      character: {
        ...structuredClone(first.character),
        name: 'Новая сессия'
      },
      combat: null,
      trade: null,
      journal: [],
      npcs: [],
      diceHistory: []
    }
    storage.snapshots.save(second, 0)

    const loaded = await game.loadSession(second)
    expect(loaded.sessionId).toBe('session-load-test')
    expect(loaded.revision).toBe(4)
    expect(loaded.character.name).toBe('Новая сессия')
    expect(loaded.trade).toBeNull()

    await expect(
      game.dispatch({
        type: 'trade.quote',
        merchantId: 'merchant-mirta',
        direction: 'buy',
        lines: [{ itemId: 'potion-of-healing', qty: 1 }]
      })
    ).rejects.toMatchObject({ code: 'intent-rejected' })

    const after = await game.dispatch({
      type: 'dice.roll',
      request: { expression: '1d20', mode: 'normal' }
    })
    expect(after.sessionId).toBe('session-load-test')
    // If lastSeq had leaked from the first session, readAppendedSeq could miss
    // the new event; a successful dispatch saves revision 5 in the new session.
    const persisted = storage.snapshots.latest('session-load-test')
    expect(persisted?.seq).toBeGreaterThan(0)
    expect(persisted?.snapshot.revision).toBe(5)
    expect(after.diceHistory).toHaveLength(1)
  })

  it('rejects an invalid snapshot and keeps the current session running', async () => {
    storage = createStorage(':memory:')
    const initial = createInitialSnapshot()
    const game = new GameService(storage, initial)

    await expect(
      game.loadSession({
        ...structuredClone(initial),
        sessionId: '',
        world: { invalid: true }
      } as unknown as GameSnapshot)
    ).rejects.toMatchObject({ code: 'invalid-initial-snapshot' })

    expect((await game.getSnapshot()).sessionId).toBe(initial.sessionId)
  })
})

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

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

function createIpcHarness(
  newGameService: NewGameServicePort | undefined
): {
  handlers: Map<IpcChannel, InvokeHandler>
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
} {
  const handlers = new Map<IpcChannel, InvokeHandler>()
  const ipc = {
    handle(channel: IpcChannel, listener: InvokeHandler) {
      handlers.set(channel, listener)
    }
  } as unknown as IpcRegistrar
  const snapshot = createInitialSnapshot()
  const gameService: IpcGameService = {
    getSnapshot: async () => structuredClone(snapshot),
    dispatch: async () => structuredClone(snapshot)
  }
  const settingsService: SettingsService = {
    getSettings: async () => SETTINGS,
    saveSettings: async () => SETTINGS,
    hasApiKey: async () => true,
    setApiKey: async () => undefined,
    importOpenCodeKey: async () => undefined
  }
  const aiService: AiService = {
    testConnection: async () => CONNECTION,
    narrate: async () => ({ narration: '', addressed: [], suggestions: [] })
  }

  registerIpcHandlers({
    ipc,
    gameService,
    settingsService,
    aiService,
    ...(newGameService === undefined ? {} : { newGameService }),
    getVersion: () => 'test'
  })

  return {
    handlers,
    call: async (channel, payload) => {
      const handler = handlers.get(channel)
      if (handler === undefined) {
        throw new Error(`No IPC handler registered for ${channel}`)
      }
      return handler(undefined, payload)
    }
  }
}

describe('game:start-hero IPC', () => {
  let fixture: Fixture | null = null

  afterEach(() => {
    fixture?.storage.close()
    fixture = null
    vi.restoreAllMocks()
  })

  it('registers the channel and returns a validated v3 snapshot', async () => {
    fixture = await createFixture()
    const harness = createIpcHarness(fixture.newGame)

    expect(harness.handlers.has(IpcChannels.gameStartHero)).toBe(true)

    const request = StartHeroRequestSchema.parse({
      worldId: WORLD_A,
      build: makeBuild()
    })
    const result = (await harness.call(
      IpcChannels.gameStartHero,
      request
    )) as unknown

    const parsed = StartHeroResultSchema.parse(result)
    expect(parsed.snapshot.schemaVersion).toBe(3)
    expect(parsed.snapshot.worldId).toBe(WORLD_A)
    expect(parsed.snapshot.character.name).toBe('Аэлита')
    expect(parsed.snapshot.character.id).toBe(parsed.snapshot.heroId)
  })

  it('rejects extra fields, missing gender and an unknown world before the service', async () => {
    fixture = await createFixture()
    const service = {
      startHeroSession: vi.fn(fixture.newGame.startHeroSession.bind(fixture.newGame))
    }
    const harness = createIpcHarness(service)

    for (const payload of [
      { worldId: WORLD_A, build: makeBuild(), extra: true },
      { worldId: WORLD_A, build: { ...makeBuild(), stats: { str: 30 } } },
      { worldId: WORLD_A, build: { ...makeBuild(), gender: undefined } }
    ]) {
      await expect(
        harness.call(IpcChannels.gameStartHero, payload)
      ).rejects.toMatchObject({ code: 'invalid-new-game-input' })
    }
    expect(service.startHeroSession).not.toHaveBeenCalled()

    await expect(
      harness.call(IpcChannels.gameStartHero, {
        worldId: UNKNOWN_WORLD,
        build: makeBuild()
      })
    ).rejects.toMatchObject({ code: 'world-not-found' })
  })

  it('reports unavailability without a service', async () => {
    const harness = createIpcHarness(undefined)
    await expect(
      harness.call(IpcChannels.gameStartHero, {
        worldId: WORLD_A,
        build: makeBuild()
      })
    ).rejects.toMatchObject({ code: 'new-game-unavailable' })
  })
})

describe('new game snapshot contract', () => {
  it('builds the same character sheet as the canonical builder', () => {
    const build = makeBuild()
    const sheet = buildCharacter(build)
    expect(sheet.name).toBe(build.name)
    expect(sheet.classes).toEqual(build.classes)
  })

  it('has a stable deterministic session id', () => {
    expect(newGameSessionId(WORLD_A, 'hero-1')).toBe('session-' + WORLD_A + '-hero-1')
  })

  it('does not create a NewGameServiceError for a valid request schema', () => {
    const request = StartHeroRequestSchema.parse({
      worldId: WORLD_A,
      build: makeBuild()
    })
    expect(request.build.gender).toBe('female')
    expect(NewGameServiceError).toBeTypeOf('function')
  })
})
