import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  SuccessorServiceError,
  createSuccessorService,
  type SuccessorService,
  type SuccessorServiceEvent
} from '../../src/main/services'
import { GameSnapshotSchema, type GameSnapshot } from '../../src/shared/contracts'
import {
  WorldConfigSchema,
  createLegacyWorldConfig,
  type WorldConfig,
  type WorldId
} from '../../src/shared/world'
import type { PersonalScopeInput } from '../../src/storage'
import {
  WORLD_A,
  WORLD_B,
  createCampaignServicesFixture,
  type CampaignServicesFixture
} from './campaignServicesFixture'

const CREATED_AT = '2026-11-21T10:00:00.000Z'
const SESSION_ID = 'session-aethel'
const PREDECESSOR_NAME = 'Аэлита'
const REVEALED_SECRET = 'secret-ilyra-revealed'
const HIDDEN_SECRET = 'secret-ilyra-hidden'

function worldConfigFor(worldId: WorldId, name: string): WorldConfig {
  return WorldConfigSchema.parse({
    ...createLegacyWorldConfig(),
    id: worldId,
    name
  })
}

function characterSheet(
  id: string,
  name: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id,
    name,
    ruleset: '5e-2014',
    species: 'Elf',
    background: 'Noble',
    classes: [{ classId: 'fighter', subclassId: 'champion', level: 5 }],
    abilities: { str: 16, dex: 14, con: 15, int: 10, wis: 12, cha: 13 },
    proficiencyBonus: 3,
    hp: { current: 37, max: 44, temp: 2 },
    ac: 17,
    speed: 30,
    initiativeBonus: 2,
    savingThrowProficiencies: ['str', 'con'],
    skillProficiencies: { athletics: 'proficient', perception: 'expertise' },
    features: [],
    spells: [],
    spellSlots: {},
    resources: {},
    inventory: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    conditions: [],
    notes: '',
    ...overrides
  }
}

function makePredecessorSnapshot(
  worldId: WorldId,
  heroId: string,
  companyId: string
): GameSnapshot {
  return GameSnapshotSchema.parse({
    schemaVersion: 3,
    sessionId: SESSION_ID,
    revision: 4,
    world: worldConfigFor(worldId, 'Мир А'),
    worldId,
    heroId,
    heroProfile: {
      name: PREDECESSOR_NAME,
      species: 'Elf',
      background: 'Noble',
      level: 5,
      classes: [{ classId: 'fighter', subclassId: 'champion', level: 5 }],
      bio: 'Био погибшей героини.'
    },
    companyId,
    campaign: {
      status: 'active',
      stage: 'act-2',
      arcNumber: 2,
      milestones: [],
      deadline: { kind: 'milestones', remaining: 1 },
      ending: null,
      startedAt: CREATED_AT,
      lastSessionId: SESSION_ID
    },
    character: characterSheet(heroId, PREDECESSOR_NAME, {
      gender: 'female',
      preparedSpellIds: ['bless', 'shield'],
      spellSlots: { '1': { max: 4, used: 1, recharge: 'long' } },
      resources: { 'second-wind': { max: 1, used: 0, recharge: 'short' } },
      inventory: [
        {
          id: 'longsword',
          name: 'Longsword',
          type: 'weapon',
          quantity: 1,
          equipped: true,
          description: '',
          properties: { damage: '1d8' }
        },
        {
          id: 'potion-healing',
          name: 'Potion of Healing',
          type: 'consumable',
          quantity: 3,
          equipped: false,
          description: '',
          properties: {}
        }
      ],
      currency: { cp: 12, sp: 4, ep: 0, gp: 123, pp: 2 },
      conditions: ['blessed'],
      notes: 'Личные заметки погибшей.'
    }),
    companions: [
      {
        sheet: characterSheet('companion-sheet-dorna', 'Дорна', {
          gender: 'female',
          hp: { current: 22, max: 31, temp: 0 },
          ac: 16
        }),
        profile: {
          characterId: 'companion-sheet-dorna',
          personality: 'Прямолинейная и верная.',
          goals: ['Защитить отряд'],
          loyalty: 2,
          controlMode: 'ai',
          tactics: 'support'
        }
      }
    ],
    combat: null,
    trade: null,
    journal: [],
    npcs: [],
    diceHistory: []
  })
}

interface SeededPredecessor {
  predecessorId: string
  hero: NonNullable<ReturnType<CampaignServicesFixture['storage']['heroes']['get']>>
  company: NonNullable<
    ReturnType<CampaignServicesFixture['storage']['companies']['get']>
  >
  companions: ReturnType<CampaignServicesFixture['storage']['companions']['list']>
  journal: ReturnType<CampaignServicesFixture['storage']['personalJournal']['list']>[number]
  quest: ReturnType<CampaignServicesFixture['storage']['quests']['list']>[number]
  fact: ReturnType<CampaignServicesFixture['storage']['campaignFacts']['list']>[number]
  memory: ReturnType<CampaignServicesFixture['storage']['memory']['list']>[number]
  knowledge: ReturnType<CampaignServicesFixture['storage']['npcKnowledge']['list']>[number]
  snapshot: GameSnapshot
  chat: ReturnType<CampaignServicesFixture['storage']['chat']['list']>
  recaps: ReturnType<CampaignServicesFixture['storage']['worldRecaps']['list']>
}

async function seedPredecessor(
  fixture: CampaignServicesFixture
): Promise<SeededPredecessor> {
  const storage = fixture.storage
  const predecessorId = fixture.heroA1.id
  const scope: PersonalScopeInput = { worldId: WORLD_A, heroId: predecessorId }

  const company = storage.companies.update(scope, {
    name: 'Дружина Аэлиты',
    capacity: 6
  })

  await fixture.companies.addCompanion(WORLD_A, predecessorId, {
    name: 'Дорна',
    templateId: 'tpl-dorna',
    source: 'player',
    profile: { personality: 'Прямолинейная и верная.', loyalty: 2 }
  })
  await fixture.companies.addCompanion(WORLD_A, predecessorId, {
    name: 'Сова',
    templateId: 'tpl-owl',
    source: 'ai',
    status: 'inactive',
    profile: { personality: 'Молчаливая разведчица.' }
  })

  const journal = storage.personalJournal.add(scope, {
    title: 'Тайник под кроватью',
    body: 'Там лежит карта и ключ.',
    important: true,
    tags: ['тайник', 'карта'],
    sessionId: SESSION_ID,
    stableKey: 'journal:hideout',
    source: 'player',
    visibility: 'player',
    status: 'active',
    importance: 4
  })
  const quest = storage.quests.upsert(scope, {
    stableKey: 'quest:sun-disc',
    title: 'Вернуть Солнечный диск',
    body: 'Реликвия украдена из храма.',
    questStatus: 'active',
    importance: 5,
    sessionId: SESSION_ID,
    visibility: 'player',
    source: 'seed',
    status: 'active',
    revision: 2
  })
  const fact = storage.campaignFacts.upsert(scope, {
    stableKey: 'fact:olhovy-brod',
    kind: 'location',
    subjectKey: 'olhovy-brod',
    predicate: 'state',
    value: 'тревога',
    objectKey: 'olhovy-brod',
    threadStatus: 'open',
    visibility: 'player',
    source: 'seed',
    status: 'active',
    importance: 3,
    revision: 2
  })
  const memory = storage.memory.upsert(scope, {
    type: 'journal',
    stableKey: 'journal:night',
    title: 'Ночь в таверне',
    body: 'Партия познакомилась с Илирой.',
    tags: ['таверна'],
    lockedFields: ['title'],
    source: 'player',
    visibility: 'player',
    status: 'active',
    importance: 4,
    revision: 3
  })

  storage.npcs.upsert({
    id: 'npc-ilyra',
    name: 'Илира',
    role: 'трактирщица',
    faction: 'Медный котёл',
    location: 'Ольховый Брод',
    goals: ['сохранить таверну'],
    fears: ['пожар'],
    notes: 'Говорит быстро.'
  })
  storage.db
    .prepare<[string, string]>('UPDATE npcs SET campaign_id = ? WHERE id = ?')
    .run(WORLD_A, 'npc-ilyra')
  storage.db
    .prepare(
      `INSERT INTO npc_secrets
         (id, npc_id, campaign_id, text, visibility, source, revealed_at, created_at)
       VALUES (?, ?, ?, ?, 'secret', 'seed', ?, ?)`
    )
    .run(REVEALED_SECRET, 'npc-ilyra', WORLD_A, 'Тайна раскрыта.', CREATED_AT, CREATED_AT)
  storage.db
    .prepare(
      `INSERT INTO npc_secrets
         (id, npc_id, campaign_id, text, visibility, source, revealed_at, created_at)
       VALUES (?, ?, ?, ?, 'secret', 'seed', NULL, ?)`
    )
    .run(HIDDEN_SECRET, 'npc-ilyra', WORLD_A, 'Тайна не раскрыта.', CREATED_AT)
  storage.db
    .prepare(
      `INSERT INTO hero_npc_revelations (hero_id, secret_id, revealed_at)
       VALUES (?, ?, ?)`
    )
    .run(predecessorId, REVEALED_SECRET, CREATED_AT)
  const knowledge = storage.npcKnowledge.upsert(scope, {
    npcId: 'npc-ilyra',
    attitude: 3,
    notes: 'Говорит быстро и боится огня.',
    goals: ['сохранить таверну'],
    fears: ['пожар'],
    lastSeen: CREATED_AT,
    source: 'player'
  })

  const snapshot = makePredecessorSnapshot(WORLD_A, predecessorId, company.id)
  storage.snapshots.saveForHero(WORLD_A, predecessorId, snapshot, 1)

  storage.chat.append(WORLD_A, {
    sessionId: SESSION_ID,
    role: 'player',
    text: 'Я спрашиваю трактирщицу о диске.',
    createdAt: CREATED_AT
  })
  storage.chat.append(WORLD_A, {
    sessionId: SESSION_ID,
    role: 'assistant',
    text: 'Илира понижает голос и оглядывается.',
    createdAt: CREATED_AT
  })
  storage.worldRecaps.insert(WORLD_A, 2, 'Героиня расспросила Илиру о пропавшем диске.')

  await fixture.heroes.markHeroDead(WORLD_A, predecessorId)

  const hero = storage.heroes.get(WORLD_A, predecessorId)
  if (hero === null) {
    throw new Error('seed predecessor is missing')
  }
  const companions = storage.companions.list(scope)
  const chat = storage.chat.list(WORLD_A)
  const recaps = storage.worldRecaps.list(WORLD_A)

  return {
    predecessorId,
    hero,
    company,
    companions,
    journal,
    quest,
    fact,
    memory,
    knowledge,
    snapshot,
    chat,
    recaps
  }
}

function makeService(
  fixture: CampaignServicesFixture,
  events?: SuccessorServiceEvent[]
): SuccessorService {
  return createSuccessorService({
    storage: fixture.storage,
    ...(events === undefined ? {} : { onEvent: (event) => events.push(event) })
  })
}

function scope(heroId: string): PersonalScopeInput {
  return { worldId: WORLD_A, heroId }
}

describe('SuccessorService', () => {
  let fixture: CampaignServicesFixture

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
  })

  afterEach(() => {
    fixture?.storage.close()
  })

  it('full-transfers profile, sheet, company, companions and personal records', async () => {
    const seed = await seedPredecessor(fixture)
    const events: SuccessorServiceEvent[] = []
    const successors = makeService(fixture, events)

    const card = await successors.createSuccessor(WORLD_A, seed.predecessorId, {
      name: 'Бран',
      gender: 'male'
    })

    expect(card.id).not.toBe(seed.predecessorId)
    expect(card.worldId).toBe(WORLD_A)
    expect(card.name).toBe('Бран')
    expect(card.gender).toBe('male')
    expect(card.status).toBe('draft')
    expect(card.isActive).toBe(false)
    expect(card.predecessorHeroId).toBe(seed.predecessorId)
    expect(card.species).toBe(seed.hero.profile.species)
    expect(card.background).toBe(seed.hero.profile.background)
    expect(card.level).toBe(seed.hero.profile.level)
    expect(card.classes).toEqual(seed.hero.profile.classes)
    expect(card.company?.name).toBe(seed.company.name)
    expect(card.company?.capacity).toBe(seed.company.capacity)
    expect(card.company?.activeCompanionCount).toBe(1)
    expect(card.company?.totalCompanionCount).toBe(2)

    const stored = fixture.storage.heroes.get(WORLD_A, card.id)
    expect(stored).not.toBeNull()
    expect(stored?.profile).toEqual({ ...seed.hero.profile, name: 'Бран' })
    expect(stored?.gender).toBe('male')
    expect(stored?.predecessorHeroId).toBe(seed.predecessorId)
    expect(stored?.status).toBe('draft')

    const sheet = fixture.storage.snapshots.latestByHero(WORLD_A, card.id)
    expect(sheet).not.toBeNull()
    const copiedSheet = sheet?.snapshot
    expect(copiedSheet?.schemaVersion).toBe(3)
    expect(copiedSheet?.sessionId).not.toBe(seed.snapshot.sessionId)
    expect(copiedSheet?.revision).toBe(0)
    expect(copiedSheet?.worldId).toBe(WORLD_A)
    expect(copiedSheet?.heroId).toBe(card.id)
    expect(copiedSheet?.heroProfile?.name).toBe('Бран')
    expect(copiedSheet?.companyId).toBe(card.company?.id)
    expect(copiedSheet?.character.id).toBe(card.id)
    expect(copiedSheet?.character.name).toBe('Бран')
    expect(copiedSheet?.character.gender).toBe('male')
    expect(copiedSheet?.character.abilities).toEqual(
      seed.snapshot.character.abilities
    )
    expect(copiedSheet?.character.skillProficiencies).toEqual(
      seed.snapshot.character.skillProficiencies
    )
    expect(copiedSheet?.character.savingThrowProficiencies).toEqual(
      seed.snapshot.character.savingThrowProficiencies
    )
    expect(copiedSheet?.character.hp).toEqual(seed.snapshot.character.hp)
    expect(copiedSheet?.character.ac).toBe(seed.snapshot.character.ac)
    expect(copiedSheet?.character.speed).toBe(seed.snapshot.character.speed)
    expect(copiedSheet?.character.initiativeBonus).toBe(
      seed.snapshot.character.initiativeBonus
    )
    expect(copiedSheet?.character.inventory).toEqual(seed.snapshot.character.inventory)
    expect(copiedSheet?.character.currency).toEqual(seed.snapshot.character.currency)
    expect(copiedSheet?.character.preparedSpellIds).toEqual(
      seed.snapshot.character.preparedSpellIds
    )
    expect(copiedSheet?.character.spellSlots).toEqual(seed.snapshot.character.spellSlots)
    expect(copiedSheet?.character.resources).toEqual(seed.snapshot.character.resources)
    expect(copiedSheet?.companions).toEqual(seed.snapshot.companions)
    expect(copiedSheet?.combat).toBeNull()
    expect(copiedSheet?.trade).toBeNull()
    expect(copiedSheet?.journal).toEqual([])
    expect(copiedSheet?.npcs).toEqual([])
    expect(copiedSheet?.diceHistory).toEqual([])

    const company = fixture.storage.companies.get(scope(card.id))
    expect(company).not.toBeNull()
    expect(company?.id).not.toBe(seed.company.id)
    expect(company?.name).toBe(seed.company.name)
    expect(company?.capacity).toBe(seed.company.capacity)
    expect(company?.status).toBe(seed.company.status)

    const companions = fixture.storage.companions.list(scope(card.id))
    expect(companions).toHaveLength(seed.companions.length)
    expect(
      companions.map((companion) => ({
        name: companion.name,
        templateId: companion.templateId,
        source: companion.source,
        status: companion.status,
        profile: companion.profile
      }))
    ).toEqual(
      seed.companions.map((companion) => ({
        name: companion.name,
        templateId: companion.templateId,
        source: companion.source,
        status: companion.status,
        profile: companion.profile
      }))
    )
    const predecessorCompanionIds = new Set(seed.companions.map((row) => row.id))
    expect(companions.every((row) => !predecessorCompanionIds.has(row.id))).toBe(true)
    expect(companions.every((row) => row.companyId === card.company?.id)).toBe(true)

    const journal = fixture.storage.personalJournal.list(scope(card.id))
    expect(journal).toHaveLength(1)
    expect(journal[0]?.id).not.toBe(seed.journal.id)
    expect(journal[0]).toMatchObject({
      title: seed.journal.title,
      body: seed.journal.body,
      important: seed.journal.important,
      tags: seed.journal.tags,
      sessionId: seed.journal.sessionId,
      stableKey: seed.journal.stableKey,
      source: seed.journal.source,
      visibility: seed.journal.visibility,
      status: seed.journal.status,
      importance: seed.journal.importance,
      revision: seed.journal.revision,
      originHeroId: seed.predecessorId
    })

    const quests = fixture.storage.quests.list(scope(card.id))
    expect(quests).toHaveLength(1)
    expect(quests[0]?.id).not.toBe(seed.quest.id)
    expect(quests[0]).toMatchObject({
      stableKey: seed.quest.stableKey,
      title: seed.quest.title,
      body: seed.quest.body,
      questStatus: seed.quest.questStatus,
      importance: seed.quest.importance,
      sessionId: seed.quest.sessionId,
      visibility: seed.quest.visibility,
      source: seed.quest.source,
      status: seed.quest.status,
      revision: seed.quest.revision,
      originHeroId: seed.predecessorId
    })

    const facts = fixture.storage.campaignFacts.list(scope(card.id))
    expect(facts).toHaveLength(1)
    expect(facts[0]?.id).not.toBe(seed.fact.id)
    expect(facts[0]).toMatchObject({
      stableKey: seed.fact.stableKey,
      kind: seed.fact.kind,
      subjectKey: seed.fact.subjectKey,
      predicate: seed.fact.predicate,
      value: seed.fact.value,
      objectKey: seed.fact.objectKey,
      threadStatus: seed.fact.threadStatus,
      visibility: seed.fact.visibility,
      source: seed.fact.source,
      status: seed.fact.status,
      importance: seed.fact.importance,
      revision: seed.fact.revision,
      originHeroId: seed.predecessorId
    })

    const memory = fixture.storage.memory.list(scope(card.id))
    expect(memory).toHaveLength(1)
    expect(memory[0]?.id).not.toBe(seed.memory.id)
    expect(memory[0]).toMatchObject({
      type: seed.memory.type,
      stableKey: seed.memory.stableKey,
      title: seed.memory.title,
      body: seed.memory.body,
      tags: seed.memory.tags,
      lockedFields: seed.memory.lockedFields,
      source: seed.memory.source,
      visibility: seed.memory.visibility,
      status: seed.memory.status,
      importance: seed.memory.importance,
      revision: seed.memory.revision,
      originHeroId: seed.predecessorId
    })

    const knowledge = fixture.storage.npcKnowledge.list(scope(card.id))
    expect(knowledge).toEqual([
      {
        ...seed.knowledge,
        heroId: card.id,
        originHeroId: seed.predecessorId
      }
    ])

    expect(fixture.storage.npcRevelations.list(scope(card.id))).toEqual([
      {
        heroId: card.id,
        worldId: WORLD_A,
        secretId: REVEALED_SECRET,
        revealedAt: CREATED_AT
      }
    ])

    expect(events).toEqual([
      {
        type: 'successor.created',
        worldId: WORLD_A,
        predecessorHeroId: seed.predecessorId,
        heroId: card.id
      }
    ])
  })

  it('keeps the dead predecessor and its records unchanged and does not activate the successor', async () => {
    const seed = await seedPredecessor(fixture)
    const successors = makeService(fixture)

    const card = await successors.createSuccessor(WORLD_A, seed.predecessorId, {
      name: 'Бран',
      gender: 'male'
    })

    const oldHero = fixture.storage.heroes.get(WORLD_A, seed.predecessorId)
    expect(oldHero?.status).toBe('dead')
    expect(oldHero?.diedAt).not.toBeNull()
    expect(oldHero?.profile).toEqual(seed.hero.profile)
    expect(oldHero?.updatedAt).toBe(seed.hero.updatedAt)
    expect(fixture.storage.heroes.get(WORLD_A, seed.predecessorId)?.status).toBe('dead')

    expect(fixture.storage.companies.get(scope(seed.predecessorId))?.id).toBe(
      seed.company.id
    )
    expect(
      fixture.storage.companions.list(scope(seed.predecessorId)).map((row) => row.id)
    ).toEqual(seed.companions.map((row) => row.id))
    expect(
      fixture.storage.personalJournal.list(scope(seed.predecessorId)).map((row) => row.id)
    ).toEqual([seed.journal.id])
    expect(fixture.storage.quests.list(scope(seed.predecessorId)).map((row) => row.id)).toEqual(
      [seed.quest.id]
    )
    expect(
      fixture.storage.campaignFacts.list(scope(seed.predecessorId)).map((row) => row.id)
    ).toEqual([seed.fact.id])
    expect(fixture.storage.memory.list(scope(seed.predecessorId)).map((row) => row.id)).toEqual(
      [seed.memory.id]
    )
    expect(fixture.storage.snapshots.latestByHero(WORLD_A, seed.predecessorId)?.seq).toBe(1)

    const world = fixture.storage.worlds.get(WORLD_A)
    expect(world?.status).toBe('active')
    expect(world?.activeHeroId).toBeNull()
    expect(await fixture.heroes.getActiveHero(WORLD_A)).toBeNull()
    expect(card.status).toBe('draft')
    expect(card.isActive).toBe(false)
  })

  it('returns the existing successor on repeat without duplicates or writes', async () => {
    const seed = await seedPredecessor(fixture)
    const events: SuccessorServiceEvent[] = []
    const successors = makeService(fixture, events)

    const first = await successors.createSuccessor(WORLD_A, seed.predecessorId, {
      name: 'Бран',
      gender: 'male'
    })
    const beforeReplay = {
      heroes: fixture.storage.heroes.list(WORLD_A).length,
      companions: fixture.storage.companions.list(scope(first.id)).length,
      journal: fixture.storage.personalJournal.list(scope(first.id)).length,
      quests: fixture.storage.quests.list(scope(first.id)).length,
      facts: fixture.storage.campaignFacts.list(scope(first.id)).length,
      memory: fixture.storage.memory.list(scope(first.id)).length,
      knowledge: fixture.storage.npcKnowledge.list(scope(first.id)).length,
      revelations: fixture.storage.npcRevelations.list(scope(first.id)).length,
      sheetSeq: fixture.storage.snapshots.latestByHero(WORLD_A, first.id)?.seq ?? null,
      events: events.length
    }

    const second = await successors.createSuccessor(WORLD_A, seed.predecessorId, {
      name: 'Другое имя',
      gender: 'female'
    })

    expect(second).toEqual(first)
    expect(
      fixture.storage.heroes
        .list(WORLD_A)
        .filter((hero) => hero.predecessorHeroId === seed.predecessorId)
    ).toHaveLength(1)
    expect({
      heroes: fixture.storage.heroes.list(WORLD_A).length,
      companions: fixture.storage.companions.list(scope(first.id)).length,
      journal: fixture.storage.personalJournal.list(scope(first.id)).length,
      quests: fixture.storage.quests.list(scope(first.id)).length,
      facts: fixture.storage.campaignFacts.list(scope(first.id)).length,
      memory: fixture.storage.memory.list(scope(first.id)).length,
      knowledge: fixture.storage.npcKnowledge.list(scope(first.id)).length,
      revelations: fixture.storage.npcRevelations.list(scope(first.id)).length,
      sheetSeq: fixture.storage.snapshots.latestByHero(WORLD_A, first.id)?.seq ?? null,
      events: events.length
    }).toEqual(beforeReplay)
  })

  it('denies a predecessor from another world', async () => {
    const seed = await seedPredecessor(fixture)
    const successors = makeService(fixture)

    const failure = await successors
      .createSuccessor(WORLD_B, seed.predecessorId, {
        name: 'Чужой',
        gender: 'female'
      })
      .catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(SuccessorServiceError)
    expect((failure as SuccessorServiceError).code).toBe('hero-cross-world')
    expect(fixture.storage.heroes.list(WORLD_B)).toHaveLength(2)
    expect(
      fixture.storage.heroes
        .list(WORLD_A)
        .filter((hero) => hero.predecessorHeroId === seed.predecessorId)
    ).toHaveLength(0)
  })

  it('rejects a living predecessor', async () => {
    const successors = makeService(fixture)

    await expect(
      successors.createSuccessor(WORLD_A, fixture.heroA2.id, {
        name: 'Наследник',
        gender: 'female'
      })
    ).rejects.toMatchObject({ code: 'predecessor-not-dead' })
    expect(
      fixture.storage.heroes
        .list(WORLD_A)
        .filter((hero) => hero.predecessorHeroId === fixture.heroA2.id)
    ).toHaveLength(0)
  })

  it('rejects an archived world', async () => {
    const seed = await seedPredecessor(fixture)
    await fixture.campaigns.switchWorld(WORLD_B)
    await fixture.campaigns.archiveWorld(WORLD_A)
    const successors = makeService(fixture)

    await expect(
      successors.createSuccessor(WORLD_A, seed.predecessorId, {
        name: 'Наследник',
        gender: 'female'
      })
    ).rejects.toMatchObject({ code: 'world-archived' })
    expect(
      fixture.storage.heroes
        .list(WORLD_A)
        .filter((hero) => hero.predecessorHeroId === seed.predecessorId)
    ).toHaveLength(0)
  })

  it('rejects an ended world but allows the ending state owned by the death flow', async () => {
    const seed = await seedPredecessor(fixture)
    const successors = makeService(fixture)

    fixture.storage.db
      .prepare<[string]>("UPDATE campaigns SET status = 'ending' WHERE id = ?")
      .run(WORLD_A)
    const duringEnding = await successors.createSuccessor(WORLD_A, seed.predecessorId, {
      name: 'Бран',
      gender: 'male'
    })
    expect(duringEnding.status).toBe('draft')

    await fixture.heroes.markHeroDead(WORLD_A, fixture.heroA2.id)
    fixture.storage.db
      .prepare<[string]>("UPDATE campaigns SET status = 'ended' WHERE id = ?")
      .run(WORLD_A)
    await expect(
      successors.createSuccessor(WORLD_A, fixture.heroA2.id, {
        name: 'Второй',
        gender: 'female'
      })
    ).rejects.toMatchObject({ code: 'world-ended' })

    // Repeating the existing predecessor is still a no-op in an ended world.
    const repeated = await successors.createSuccessor(WORLD_A, seed.predecessorId, {
      name: 'Игнорируется',
      gender: 'female'
    })
    expect(repeated.id).toBe(duringEnding.id)
  })

  it('never copies world chat or recap', async () => {
    const seed = await seedPredecessor(fixture)
    const successors = makeService(fixture)

    await successors.createSuccessor(WORLD_A, seed.predecessorId, {
      name: 'Бран',
      gender: 'male'
    })

    expect(fixture.storage.chat.list(WORLD_A)).toEqual(seed.chat)
    expect(fixture.storage.worldRecaps.list(WORLD_A)).toEqual(seed.recaps)
    expect(fixture.storage.chat.list(WORLD_B)).toEqual([])
    expect(fixture.storage.worldRecaps.list(WORLD_B)).toEqual([])
  })

  it('requires a concrete gender and does not create a hero on invalid input', async () => {
    await seedPredecessor(fixture)
    const successors = makeService(fixture)
    const before = fixture.storage.heroes.list(WORLD_A).length

    const missingGender = await successors
      .createSuccessor(WORLD_A, fixture.heroA1.id, { name: 'Без пола' } as never)
      .catch((error: unknown) => error)
    expect(missingGender).toBeInstanceOf(SuccessorServiceError)
    expect((missingGender as SuccessorServiceError).code).toBe(
      'invalid-successor-input'
    )

    await expect(
      successors.createSuccessor(WORLD_A, fixture.heroA1.id, {
        name: 'Неизвестный пол',
        gender: 'other'
      } as never)
    ).rejects.toMatchObject({ code: 'invalid-successor-input' })

    expect(fixture.storage.heroes.list(WORLD_A)).toHaveLength(before)
  })

  it('keeps the original chain root as origin_hero_id across generations', async () => {
    const seed = await seedPredecessor(fixture)
    const successors = makeService(fixture)

    const first = await successors.createSuccessor(WORLD_A, seed.predecessorId, {
      name: 'Бран',
      gender: 'male'
    })
    const firstJournal = fixture.storage.personalJournal.list(scope(first.id))
    expect(firstJournal[0]?.originHeroId).toBe(seed.predecessorId)

    await fixture.heroes.markHeroDead(WORLD_A, first.id)
    const second = await successors.createSuccessor(WORLD_A, first.id, {
      name: 'Вейла',
      gender: 'female'
    })

    const stored = fixture.storage.heroes.get(WORLD_A, second.id)
    expect(stored?.predecessorHeroId).toBe(first.id)
    expect(second.predecessorHeroId).toBe(first.id)

    const secondJournal = fixture.storage.personalJournal.list(scope(second.id))
    expect(secondJournal).toHaveLength(1)
    expect(secondJournal[0]?.originHeroId).toBe(seed.predecessorId)
    expect(secondJournal[0]?.id).not.toBe(firstJournal[0]?.id)
    expect(
      fixture.storage.quests.list(scope(second.id))[0]?.originHeroId
    ).toBe(seed.predecessorId)
    expect(
      fixture.storage.campaignFacts.list(scope(second.id))[0]?.originHeroId
    ).toBe(seed.predecessorId)
    expect(fixture.storage.memory.list(scope(second.id))[0]?.originHeroId).toBe(
      seed.predecessorId
    )
    expect(
      fixture.storage.npcKnowledge.list(scope(second.id))[0]?.originHeroId
    ).toBe(seed.predecessorId)
  })

  it('creates the successor without a sheet when the predecessor has no snapshot', async () => {
    const successors = makeService(fixture)
    await fixture.heroes.markHeroDead(WORLD_A, fixture.heroA1.id)

    const card = await successors.createSuccessor(WORLD_A, fixture.heroA1.id, {
      name: 'Бран',
      gender: 'male'
    })

    expect(card.status).toBe('draft')
    expect(fixture.storage.snapshots.latestByHero(WORLD_A, card.id)).toBeNull()
    expect(fixture.storage.personalJournal.list(scope(card.id))).toEqual([])
  })
})
