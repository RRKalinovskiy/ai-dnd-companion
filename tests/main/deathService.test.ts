import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { startEncounterCombat } from '@content/encounters'
import { beginCombat } from '@core/combat/machine'
import { buildCombatResult } from '@core/combatResult'
import { combatantSeedFromSheet } from '@core/combat/seeds'
import { GameSnapshotSchema, type CombatState, type GameSnapshot } from '../../src/shared/contracts'
import type { CombatOutcome } from '../../src/shared/phase6'
import {
  LEGACY_CAMPAIGN_ID,
  LEGACY_HERO_ID,
  type HeroId,
  type WorldId
} from '../../src/shared/world'
import {
  TestSessionService,
  createChatService,
  createDeathService,
  createGameService,
  createSuccessorService,
  type DeathContext,
  type DeathService,
  type DeathServiceEvent
} from '../../src/main/services'
import { TEST_SCENARIOS } from '../../src/main/services/testSessionService'
import {
  WORLD_A,
  WORLD_B,
  createCampaignServicesFixture,
  makeHeroInput,
  makeWorldDraft,
  type CampaignServicesFixture
} from './campaignServicesFixture'

const CREATED_AT = '2026-11-23T10:00:00.000Z'

interface DeathServices {
  chat: ReturnType<typeof createChatService>
  successors: ReturnType<typeof createSuccessorService>
  death: DeathService
}

function makeServices(
  fixture: CampaignServicesFixture,
  events?: DeathServiceEvent[]
): DeathServices {
  const chat = createChatService({ storage: fixture.storage })
  const successors = createSuccessorService({ storage: fixture.storage })
  const death = createDeathService({
    storage: fixture.storage,
    campaigns: fixture.campaigns,
    chat,
    successors,
    now: () => new Date(CREATED_AT),
    ...(events === undefined ? {} : { onEvent: (event) => events.push(event) })
  })
  return { chat, successors, death }
}

interface SnapshotOptions {
  hp?: number
  dead?: boolean
  revision?: number
  sessionId?: string
  combat?: CombatState | null
}

/** Valid v3 snapshot for one fixture hero; the character sheet is the same object the game would persist. */
function makeSnapshot(
  fixture: CampaignServicesFixture,
  worldId: WorldId,
  heroId: string,
  options: SnapshotOptions = {}
): GameSnapshot {
  const world = fixture.storage.worlds.require(worldId)
  const hero = fixture.storage.heroes.get(worldId, heroId)
  if (hero === null) {
    throw new Error(`fixture hero ${heroId} is missing`)
  }
  const company = fixture.storage.companies.get({ worldId, heroId })
  const base = createInitialSnapshot()
  const sessionId = options.sessionId ?? `session-death-${heroId}`
  const hp = options.hp ?? 0
  const dead = options.dead ?? hp <= 0

  return GameSnapshotSchema.parse({
    schemaVersion: 3,
    sessionId,
    revision: options.revision ?? 3,
    world: world.config,
    worldId,
    heroId,
    heroProfile: hero.profile,
    companyId: company?.id ?? `company-${heroId}`,
    campaign: {
      ...base.campaign,
      status: 'active',
      ending: null,
      lastSessionId: sessionId
    },
    character: {
      ...base.character,
      id: heroId,
      name: hero.profile.name,
      gender: hero.gender ?? 'female',
      hp: { ...base.character.hp, current: hp, temp: 0 },
      conditions: dead ? ['dead'] : [],
      inventory: structuredClone(base.character.inventory),
      currency: structuredClone(base.character.currency)
    },
    companions: [],
    combat: options.combat ?? null,
    trade: null,
    journal: [],
    npcs: [],
    diceHistory: []
  })
}

describe('DeathService', () => {
  let fixture: CampaignServicesFixture

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
  })

  afterEach(() => {
    fixture?.storage.close()
  })

  it('marks the hero dead, saves the hero-scoped sheet, writes a recap and enters ending', async () => {
    const events: DeathServiceEvent[] = []
    const { chat, death } = makeServices(fixture, events)

    await chat.appendPlayer(WORLD_A, 'Я иду в бой.')
    await chat.appendAssistant(WORLD_A, 'Гоблин замахивается.')
    const snapshot = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id)

    const outcome = await death.handleDefeat(
      WORLD_A,
      fixture.heroA1.id,
      'character-death',
      { snapshot, seq: 1 }
    )

    expect(outcome.changed).toBe(true)
    expect(outcome.snapshotSaved).toBe(true)
    expect(outcome.world.status).toBe('ending')
    expect(outcome.predecessor.status).toBe('dead')
    expect(outcome.recap?.throughSeq).toBe(2)
    expect(outcome.recap?.text).toContain('Я иду в бой.')

    // The non-hardcore death adds one assistant notice without rewriting history.
    const chatAfterDeath = fixture.storage.chat.list(WORLD_A)
    expect(chatAfterDeath).toHaveLength(3)
    expect(chatAfterDeath[0]?.text).toBe('Я иду в бой.')
    expect(chatAfterDeath[1]?.text).toBe('Гоблин замахивается.')
    expect(chatAfterDeath[2]).toMatchObject({
      id: `death-successor-${fixture.heroA1.id}`,
      role: 'assistant',
      text: expect.stringContaining(fixture.heroA1.name)
    })

    const hero = fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)
    expect(hero?.status).toBe('dead')
    expect(hero?.diedAt).not.toBeNull()

    const world = fixture.storage.worlds.get(WORLD_A)
    expect(world?.status).toBe('ending')
    expect(world?.activeHeroId).toBeNull()

    const sheet = fixture.storage.snapshots.latestByHero(WORLD_A, fixture.heroA1.id)
    expect(sheet?.seq).toBe(1)
    expect(sheet?.snapshot.character.id).toBe(fixture.heroA1.id)
    expect(sheet?.snapshot.character.hp.current).toBe(0)

    expect(events).toEqual([
      {
        type: 'hero.died',
        worldId: WORLD_A,
        heroId: fixture.heroA1.id,
        cause: 'character-death'
      }
    ])
    expect(fixture.campaignEvents).toEqual([
      { type: 'world.ending', worldId: WORLD_A, cause: 'character-death' }
    ])
  })

  it('is a repeat no-op: no new hero, world, recap, snapshot or event writes', async () => {
    const events: DeathServiceEvent[] = []
    const { chat, death } = makeServices(fixture, events)
    await chat.appendPlayer(WORLD_A, 'Один ход.')
    const snapshot = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id)
    const noticeId = `death-successor-${fixture.heroA1.id}`

    const first = await death.handleDefeat(WORLD_A, fixture.heroA1.id, 'character-death', {
      snapshot,
      seq: 1
    })
    const chatAfterFirst = fixture.storage.chat.list(WORLD_A)
    // The non-hardcore death posts exactly one deterministic assistant notice.
    expect(chatAfterFirst.filter((message) => message.id === noticeId)).toHaveLength(1)

    const heroUpdatedAt = fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.updatedAt
    const worldUpdatedAt = fixture.storage.worlds.get(WORLD_A)?.updatedAt
    const sheetSeq = fixture.storage.snapshots.latestByHero(WORLD_A, fixture.heroA1.id)?.seq
    const recapCount = fixture.storage.worldRecaps.list(WORLD_A).length
    const eventCount = events.length
    const campaignEventCount = fixture.campaignEvents.length

    const second = await death.handleDefeat(WORLD_A, fixture.heroA1.id, 'character-death', {
      snapshot,
      seq: 1
    })

    expect(second.changed).toBe(false)
    expect(second.snapshotSaved).toBe(false)
    expect(second.world).toEqual(first.world)
    expect(second.predecessor.updatedAt).toBe(first.predecessor.updatedAt)
    // A repeated call must not append a second notice with the same id.
    expect(fixture.storage.chat.list(WORLD_A)).toEqual(chatAfterFirst)
    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.updatedAt).toBe(
      heroUpdatedAt
    )
    expect(fixture.storage.worlds.get(WORLD_A)?.updatedAt).toBe(worldUpdatedAt)
    expect(fixture.storage.snapshots.latestByHero(WORLD_A, fixture.heroA1.id)?.seq).toBe(
      sheetSeq
    )
    expect(fixture.storage.worldRecaps.list(WORLD_A)).toHaveLength(recapCount)
    expect(events).toHaveLength(eventCount)
    expect(fixture.campaignEvents).toHaveLength(campaignEventCount)
  })

  it('confirmSuccessor full-inherits the sheet and records, then activates and reactivates the world', async () => {
    const events: DeathServiceEvent[] = []
    const { chat, death } = makeServices(fixture, events)
    await chat.appendPlayer(WORLD_A, 'Мы нашли диск.')
    const snapshot = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id)

    fixture.storage.personalJournal.add(
      { worldId: WORLD_A, heroId: fixture.heroA1.id },
      {
        title: 'Карта под кроватью',
        body: 'Там лежит ключ.',
        important: true,
        tags: ['карта'],
        stableKey: 'journal:death',
        source: 'player',
        visibility: 'player',
        status: 'active',
        importance: 3
      }
    )

    await death.handleDefeat(WORLD_A, fixture.heroA1.id, 'character-death', {
      snapshot,
      seq: 1
    })
    const chatAfterDeath = fixture.storage.chat.list(WORLD_A)
    const recapAfterDeath = fixture.storage.worldRecaps.latest(WORLD_A)

    const confirmation = await death.confirmSuccessor(WORLD_A, fixture.heroA1.id, {
      name: 'Бран',
      gender: 'male'
    })

    expect(confirmation.successor.id).not.toBe(fixture.heroA1.id)
    expect(confirmation.successor.status).toBe('active')
    expect(confirmation.successor.isActive).toBe(true)
    expect(confirmation.successor.predecessorHeroId).toBe(fixture.heroA1.id)
    expect(confirmation.world.status).toBe('active')
    expect(confirmation.world.activeHeroId).toBe(confirmation.successor.id)
    expect(confirmation.recap).toEqual(recapAfterDeath)

    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.status).toBe('dead')
    expect(fixture.storage.heroes.get(WORLD_A, confirmation.successor.id)?.status).toBe(
      'active'
    )
    expect((await fixture.heroes.getActiveHero(WORLD_A))?.id).toBe(confirmation.successor.id)

    const sheet = fixture.storage.snapshots.latestByHero(
      WORLD_A,
      confirmation.successor.id
    )
    expect(sheet?.snapshot.heroId).toBe(confirmation.successor.id)
    expect(sheet?.snapshot.character.id).toBe(confirmation.successor.id)
    expect(sheet?.snapshot.character.inventory).toEqual(snapshot.character.inventory)
    expect(sheet?.snapshot.character.currency).toEqual(snapshot.character.currency)
    // The death sheet is terminal (0 HP/dead); the new hero starts playable.
    expect(sheet?.snapshot.character.hp.current).toBe(sheet?.snapshot.character.hp.max)
    expect(sheet?.snapshot.character.conditions).not.toContain('dead')

    const copiedJournal = fixture.storage.personalJournal.list({
      worldId: WORLD_A,
      heroId: confirmation.successor.id
    })
    expect(copiedJournal).toHaveLength(1)
    expect(copiedJournal[0]?.title).toBe('Карта под кроватью')
    expect(copiedJournal[0]?.originHeroId).toBe(fixture.heroA1.id)

    expect(fixture.storage.chat.list(WORLD_A)).toEqual(chatAfterDeath)
    expect(fixture.storage.worldRecaps.latest(WORLD_A)).toEqual(recapAfterDeath)

    expect(events.map((event) => event.type)).toEqual(['hero.died', 'successor.activated'])
    expect(fixture.campaignEvents.map((event) => event.type)).toEqual([
      'world.ending',
      'world.reactivated'
    ])

    // Repeating confirmation returns the same successor and does not duplicate it.
    const repeated = await death.confirmSuccessor(WORLD_A, fixture.heroA1.id, {
      name: 'Другое имя',
      gender: 'female'
    })
    expect(repeated.successor.id).toBe(confirmation.successor.id)
    expect(
      fixture.storage.heroes
        .list(WORLD_A)
        .filter((hero) => hero.predecessorHeroId === fixture.heroA1.id)
    ).toHaveLength(1)
    expect(events.map((event) => event.type)).toEqual(['hero.died', 'successor.activated'])

    // A stale replay of the old terminal snapshot must not re-end the world.
    const stale = await death.handleDefeat(WORLD_A, fixture.heroA1.id, 'character-death', {
      snapshot
    })
    expect(stale.changed).toBe(false)
    expect(fixture.storage.worlds.get(WORLD_A)?.status).toBe('active')
    expect(fixture.storage.heroes.get(WORLD_A, confirmation.successor.id)?.status).toBe(
      'active'
    )
  })

  it('keeps the dead predecessor and its sheet read-only after succession', async () => {
    const { death } = makeServices(fixture)
    fixture.storage.personalJournal.add(
      { worldId: WORLD_A, heroId: fixture.heroA1.id },
      {
        title: 'Дневник',
        body: 'Запись погибшей.',
        important: false,
        tags: [],
        source: 'player',
        visibility: 'player',
        status: 'active',
        importance: 1
      }
    )
    const snapshot = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id)
    await death.handleDefeat(WORLD_A, fixture.heroA1.id, 'character-death', { snapshot })

    const beforeHero = fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)
    const beforeSheet = fixture.storage.snapshots.latestByHero(WORLD_A, fixture.heroA1.id)
    const beforeJournal = fixture.storage.personalJournal.list({
      worldId: WORLD_A,
      heroId: fixture.heroA1.id
    })

    await death.confirmSuccessor(WORLD_A, fixture.heroA1.id, {
      name: 'Бран',
      gender: 'male'
    })

    const afterHero = fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)
    const afterSheet = fixture.storage.snapshots.latestByHero(WORLD_A, fixture.heroA1.id)
    const afterJournal = fixture.storage.personalJournal.list({
      worldId: WORLD_A,
      heroId: fixture.heroA1.id
    })

    expect(afterHero).toEqual(beforeHero)
    expect(afterHero?.status).toBe('dead')
    expect(afterSheet).toEqual(beforeSheet)
    expect(afterJournal).toEqual(beforeJournal)
  })

  it('moves a hardcore world from ending to ended only on confirmHardcoreEnd and never deletes data', async () => {
    const hardcore = await fixture.campaigns.createWorld(
      { ...makeWorldDraft('Мир Хардкор'), hardcore: true },
      { activate: false }
    )
    const hardcoreHero = await fixture.heroes.createHero(
      hardcore.world.id,
      makeHeroInput('Хард', 'male')
    )
    await fixture.heroes.switchActiveHero(hardcore.world.id, hardcoreHero.id)
    const { death } = makeServices(fixture)
    const snapshot = makeSnapshot(fixture, hardcore.world.id, hardcoreHero.id)

    const defeat = await death.handleDefeat(hardcore.world.id, hardcoreHero.id, 'tpk', {
      snapshot
    })
    expect(defeat.world.status).toBe('ending')
    expect(defeat.world.hardcore).toBe(true)
    expect(fixture.storage.worlds.get(hardcore.world.id)?.status).toBe('ending')
    expect(fixture.storage.worlds.get(hardcore.world.id)?.endedAt ?? null).toBeNull()

    await expect(
      death.confirmSuccessor(hardcore.world.id, hardcoreHero.id, {
        name: 'Нельзя',
        gender: 'female'
      })
    ).rejects.toMatchObject({ code: 'hardcore-successor-forbidden' })

    const ended = await death.confirmHardcoreEnd(hardcore.world.id)
    expect(ended.status).toBe('ended')
    const endedAt = fixture.storage.worlds.get(hardcore.world.id)?.endedAt
    expect(endedAt).not.toBeNull()

    // No auto-delete: the world, dead hero, sheet and chat/recap remain.
    expect(fixture.storage.worlds.get(hardcore.world.id)).not.toBeNull()
    expect(fixture.storage.heroes.get(hardcore.world.id, hardcoreHero.id)?.status).toBe(
      'dead'
    )
    expect(
      fixture.storage.snapshots.latestByHero(hardcore.world.id, hardcoreHero.id)
    ).not.toBeNull()
    expect(fixture.storage.chat.list(hardcore.world.id)).toEqual([])

    const repeated = await death.confirmHardcoreEnd(hardcore.world.id)
    expect(repeated.status).toBe('ended')
    expect(fixture.storage.worlds.get(hardcore.world.id)?.endedAt).toBe(endedAt)
  })

  it('keeps cancelSuccessor a no-op before and after explicit successor confirmation', async () => {
    const { death } = makeServices(fixture)
    const snapshot = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id)
    await death.handleDefeat(WORLD_A, fixture.heroA1.id, 'character-death', { snapshot })

    const before = fixture.storage.worlds.get(WORLD_A)
    const cancelBefore = await death.cancelSuccessor(WORLD_A, fixture.heroA1.id)
    expect(cancelBefore.cancelled).toBe(false)
    expect(cancelBefore.successor).toBeNull()
    expect(cancelBefore.world.status).toBe('ending')
    expect(fixture.storage.worlds.get(WORLD_A)).toEqual(before)
    expect(
      fixture.storage.heroes
        .list(WORLD_A)
        .filter((hero) => hero.predecessorHeroId === fixture.heroA1.id)
    ).toHaveLength(0)

    const confirmation = await death.confirmSuccessor(WORLD_A, fixture.heroA1.id, {
      name: 'Бран',
      gender: 'male'
    })
    const cancelAfter = await death.cancelSuccessor(WORLD_A, fixture.heroA1.id)
    expect(cancelAfter.cancelled).toBe(false)
    expect(cancelAfter.successor?.id).toBe(confirmation.successor.id)
    expect(cancelAfter.world.status).toBe('active')
    expect(fixture.storage.heroes.get(WORLD_A, confirmation.successor.id)?.status).toBe(
      'active'
    )
    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.status).toBe('dead')
  })

  it('does not copy or remove chat, posts one successor notice and preserves an earlier recap', async () => {
    const { chat, death } = makeServices(fixture)
    await chat.appendPlayer(WORLD_A, 'Первый ход.')
    await chat.appendAssistant(WORLD_A, 'Ответ мастера.')
    fixture.storage.worldRecaps.insert(WORLD_A, 1, 'Старый пересказ.')
    const messagesBefore = fixture.storage.chat.list(WORLD_A)
    const oldRecap = fixture.storage.worldRecaps
      .list(WORLD_A)
      .find((recap) => recap.throughSeq === 1)

    const snapshot = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id)
    await death.handleDefeat(WORLD_A, fixture.heroA1.id, 'character-death', { snapshot })

    // Only one assistant notice is appended; the existing history is untouched.
    const messagesAfterDeath = fixture.storage.chat.list(WORLD_A)
    expect(messagesAfterDeath).toHaveLength(messagesBefore.length + 1)
    expect(messagesAfterDeath.slice(0, messagesBefore.length)).toEqual(messagesBefore)
    const notice = messagesAfterDeath[messagesBefore.length]
    expect(notice).toMatchObject({
      id: `death-successor-${fixture.heroA1.id}`,
      role: 'assistant',
      worldId: WORLD_A
    })
    expect(notice?.text).toContain(fixture.heroA1.name)

    expect(
      fixture.storage.worldRecaps.list(WORLD_A).find((recap) => recap.throughSeq === 1)
    ).toEqual(oldRecap)
    expect(fixture.storage.worldRecaps.latest(WORLD_A)?.throughSeq).toBe(2)

    await death.confirmSuccessor(WORLD_A, fixture.heroA1.id, {
      name: 'Бран',
      gender: 'male'
    })
    expect(fixture.storage.chat.list(WORLD_A)).toEqual(messagesAfterDeath)
    expect(fixture.storage.worldRecaps.latest(WORLD_A)?.throughSeq).toBe(2)
    expect(fixture.storage.chat.list(WORLD_B)).toEqual([])
  })

  it('rejects a foreign-world hero without touching either world', async () => {
    const { death } = makeServices(fixture)
    const snapshot = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id)

    await expect(
      death.handleDefeat(WORLD_B, fixture.heroA1.id, 'character-death', { snapshot })
    ).rejects.toMatchObject({ code: 'hero-cross-world' })

    expect(fixture.storage.worlds.get(WORLD_A)?.status).toBe('active')
    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.status).toBe('active')
    expect(
      fixture.storage.snapshots.latestByHero(WORLD_A, fixture.heroA1.id)
    ).toBeNull()
    expect(fixture.storage.worldRecaps.list(WORLD_A)).toEqual([])
  })

  it('rejects a living snapshot and a non-terminal source', async () => {
    const { death } = makeServices(fixture)
    const living = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id, { hp: 10 })

    await expect(
      death.handleDefeat(WORLD_A, fixture.heroA1.id, 'character-death', {
        snapshot: living
      })
    ).rejects.toMatchObject({ code: 'hero-not-defeated' })
    await expect(
      death.handleDefeat(WORLD_A, fixture.heroA1.id, 'defeat')
    ).rejects.toMatchObject({ code: 'invalid-source' })

    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.status).toBe('active')
    expect(fixture.storage.worlds.get(WORLD_A)?.status).toBe('active')
    expect(fixture.storage.snapshots.latestByHero(WORLD_A, fixture.heroA1.id)).toBeNull()
  })

  it('leaves the sandbox and its real save untouched', async () => {
    const events: DeathServiceEvent[] = []
    makeServices(fixture, events)
    const live = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id, { hp: 20 })

    const sandbox = new TestSessionService(
      { getSnapshot: async () => structuredClone(live) },
      {
        enabled: true,
        rng: () => 0.5,
        now: () => new Date(CREATED_AT),
        sessionIdFactory: () => 'test-death-sandbox'
      }
    )

    const started = await sandbox.startCombat({ scenarioId: TEST_SCENARIOS[0]!.id })
    expect(started.status).toBe('ready')
    const sessionId = started.sessionId
    if (sessionId === null) throw new Error('missing sandbox session')
    await sandbox.dispatch({ sessionId, intent: { type: 'combat.begin' } })
    await sandbox.dispatch({
      sessionId,
      intent: { type: 'combat.end', outcome: 'retreat' }
    })

    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.status).toBe('active')
    expect(fixture.storage.worlds.get(WORLD_A)?.status).toBe('active')
    expect(fixture.storage.snapshots.latestByHero(WORLD_A, fixture.heroA1.id)).toBeNull()
    expect(fixture.storage.worldRecaps.list(WORLD_A)).toEqual([])
    expect(events).toEqual([])
    expect(fixture.campaignEvents).toEqual([])
  })

  it('resolves the v3 legacy hero for a v2 snapshot without scope fields', async () => {
    const { death } = makeServices(fixture)
    const base = createInitialSnapshot()
    const legacySnapshot = GameSnapshotSchema.parse({
      ...base,
      schemaVersion: 2,
      sessionId: 'session-legacy-death',
      character: {
        ...base.character,
        hp: { ...base.character.hp, current: 0 },
        conditions: ['dead']
      },
      combat: null,
      trade: null
    })
    expect(legacySnapshot.worldId).toBeUndefined()
    expect(legacySnapshot.heroId).toBeUndefined()

    const outcome = await death.handleDefeat(
      LEGACY_CAMPAIGN_ID,
      null,
      'character-death',
      { snapshot: legacySnapshot }
    )

    expect(outcome.world.status).toBe('ending')
    expect(fixture.storage.heroes.get(LEGACY_CAMPAIGN_ID, LEGACY_HERO_ID)?.status).toBe(
      'dead'
    )
    const sheet = fixture.storage.snapshots.latestByHero(
      LEGACY_CAMPAIGN_ID,
      LEGACY_HERO_ID
    )
    expect(sheet?.snapshot.character.id).toBe(legacySnapshot.character.id)

    const repeated = await death.handleDefeat(
      LEGACY_CAMPAIGN_ID,
      null,
      'character-death',
      { snapshot: legacySnapshot }
    )
    expect(repeated.changed).toBe(false)
    expect(repeated.snapshotSaved).toBe(false)
    expect(repeated.predecessor.id).toBe(LEGACY_HERO_ID)
    expect(fixture.storage.worlds.get(LEGACY_CAMPAIGN_ID)?.status).toBe('ending')
  })

  it('calls the death service once for a terminal combat result and not for defeat', async () => {
    const live = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id, { hp: 20 })
    const setup = startEncounterCombat('goblin-ambush', [
      combatantSeedFromSheet(live.character, 'player')
    ])
    const active = beginCombat(setup, () => 0.5)
    const ended: CombatState = {
      ...active,
      status: 'ended',
      combatants: active.combatants.map((combatant) =>
        combatant.kind === 'player'
          ? {
              ...combatant,
              hp: { ...combatant.hp, current: 0 },
              conditions: ['dead'],
              isActive: false
            }
          : { ...combatant, isActive: false }
      )
    }
    const result = buildCombatResult({ combat: ended, before: active, v0Only: false })
    expect(result.outcome).toBe('tpk')

    const initial = GameSnapshotSchema.parse({
      ...live,
      character: {
        ...live.character,
        hp: { ...live.character.hp, current: 0 },
        conditions: ['dead']
      },
      combat: { ...ended, result }
    })

    const { death } = makeServices(fixture)
    let calls = 0
    const port = {
      async handleDefeat(
        worldId: WorldId,
        heroId: HeroId,
        source: CombatOutcome,
        context?: DeathContext
      ) {
        calls += 1
        return death.handleDefeat(worldId, heroId, source, context)
      }
    }

    const game = createGameService({
      storage: fixture.storage,
      initialSnapshot: initial,
      rng: () => 0.5,
      death: port
    })

    const endedSnapshot = await game.dispatch({ type: 'combat.end' })
    expect(endedSnapshot.combat?.result?.outcome).toBe('tpk')
    expect(calls).toBe(1)
    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.status).toBe('dead')
    expect(fixture.storage.worlds.get(WORLD_A)?.status).toBe('ending')
    expect(
      fixture.storage.snapshots.latestByHero(WORLD_A, fixture.heroA1.id)
    ).not.toBeNull()

    await game.dispatch({ type: 'combat.end' })
    expect(calls).toBe(1)
  })

  it('routes a legacy v2 terminal result to hero-legacy through GameService', async () => {
    const base = createInitialSnapshot()
    const setup = startEncounterCombat('goblin-ambush', [
      combatantSeedFromSheet(base.character, 'player')
    ])
    const active = beginCombat(setup, () => 0.5)
    const ended: CombatState = {
      ...active,
      status: 'ended',
      combatants: active.combatants.map((combatant) =>
        combatant.kind === 'player'
          ? {
              ...combatant,
              hp: { ...combatant.hp, current: 0 },
              conditions: ['dead'],
              isActive: false
            }
          : { ...combatant, isActive: false }
      )
    }
    const result = buildCombatResult({ combat: ended, before: active, v0Only: false })
    const initial = GameSnapshotSchema.parse({
      ...base,
      schemaVersion: 2,
      sessionId: 'session-legacy-game',
      character: {
        ...base.character,
        hp: { ...base.character.hp, current: 0 },
        conditions: ['dead']
      },
      combat: { ...ended, result }
    })
    expect(initial.worldId).toBeUndefined()
    expect(initial.heroId).toBeUndefined()

    const { death } = makeServices(fixture)
    const game = createGameService({
      storage: fixture.storage,
      initialSnapshot: initial,
      rng: () => 0.5,
      death
    })

    await game.dispatch({ type: 'combat.end' })

    expect(fixture.storage.heroes.get(LEGACY_CAMPAIGN_ID, LEGACY_HERO_ID)?.status).toBe(
      'dead'
    )
    expect(fixture.storage.worlds.get(LEGACY_CAMPAIGN_ID)?.status).toBe('ending')
    expect(
      fixture.storage.snapshots.latestByHero(LEGACY_CAMPAIGN_ID, LEGACY_HERO_ID)
    ).not.toBeNull()
  })
})
