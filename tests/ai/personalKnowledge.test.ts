import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  PERSONAL_KNOWLEDGE_MAX_TOKENS,
  PersonalKnowledgeError,
  collectPersonalKnowledge,
  createPersonalKnowledge,
  estimatePersonalKnowledgeTokens,
  toScopedMemoryItems,
  type PersonalKnowledgeResult,
  type PersonalKnowledgeStorage
} from '../../src/main/ai/personalKnowledge'
import {
  WorldConfigSchema,
  createLegacyWorldConfig,
  type HeroId,
  type WorldConfig,
  type WorldId
} from '../../src/shared/world'
import {
  createStorage,
  type HeroCreateRecordInput,
  type PersonalScopeInput,
  type Storage
} from '../../src/storage'

const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1'
const SUCCESSOR_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
const CREATED_AT = '2026-11-21T10:00:00.000Z'

const SECRET_MARKER = 'CANARY_PERSONAL_KNOWLEDGE_SECRET'
const GM_MARKER = 'CANARY_PERSONAL_KNOWLEDGE_GM'

function worldConfig(id: WorldId, name: string): WorldConfig {
  return WorldConfigSchema.parse({
    ...createLegacyWorldConfig(),
    id,
    name
  })
}

function heroInput(name: string, gender: 'male' | 'female'): HeroCreateRecordInput {
  return {
    name,
    gender,
    species: 'Elf',
    background: 'Sage',
    classes: [{ classId: 'wizard', level: 2 }],
    bio: `${name} bio`
  }
}

function scope(worldId: WorldId, heroId: HeroId): PersonalScopeInput {
  return { worldId, heroId }
}

function expectKnowledgeError(fn: () => unknown, code: PersonalKnowledgeError['code']): void {
  try {
    fn()
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(PersonalKnowledgeError)
    expect((error as PersonalKnowledgeError).code).toBe(code)
    return
  }
  throw new Error(`Expected PersonalKnowledgeError with code ${code}`)
}

function textOf(result: PersonalKnowledgeResult): string {
  return JSON.stringify(result.items)
}

function projectionTokens(result: PersonalKnowledgeResult): number {
  const projection = result.items.map((item) => ({ kind: item.kind, text: item.text }))
  return estimatePersonalKnowledgeTokens(JSON.stringify(projection))
}

describe('personal knowledge (W4.2)', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createStorage(':memory:')
    storage.worlds.create({ config: worldConfig(WORLD_A, 'Мир А'), activate: true })
    storage.worlds.create({ config: worldConfig(WORLD_B, 'Мир Б') })
  })

  afterEach(() => {
    storage.close()
  })

  function seedHeroes() {
    return {
      a1: storage.heroes.create(WORLD_A, heroInput('Айрин', 'female')),
      a2: storage.heroes.create(WORLD_A, heroInput('Бран', 'male')),
      b1: storage.heroes.create(WORLD_B, heroInput('Велла', 'female')),
      b2: storage.heroes.create(WORLD_B, heroInput('Гарр', 'male'))
    }
  }

  function addNpc(
    worldId: WorldId,
    npc: {
      id: string
      name: string
      role?: string
      faction?: string
      location?: string
      notes?: string
      goals?: string[]
      fears?: string[]
    }
  ): void {
    storage.npcs.upsert({
      id: npc.id,
      name: npc.name,
      role: npc.role ?? '',
      faction: npc.faction ?? '',
      location: npc.location ?? '',
      goals: npc.goals ?? [],
      fears: npc.fears ?? [],
      notes: npc.notes ?? ''
    })
    storage.db.prepare('UPDATE npcs SET campaign_id = ? WHERE id = ?').run(worldId, npc.id)
  }

  function insertSecret(input: {
    id: string
    npcId: string
    worldId: WorldId
    text: string
    visibility: 'player' | 'secret' | 'gm'
    revealedAt?: string | null
  }): void {
    storage.db
      .prepare(
        `INSERT INTO npc_secrets
           (id, npc_id, campaign_id, text, visibility, source, revealed_at, created_at)
         VALUES (?, ?, ?, ?, ?, 'seed', ?, ?)`
      )
      .run(
        input.id,
        input.npcId,
        input.worldId,
        input.text,
        input.visibility,
        input.revealedAt ?? null,
        CREATED_AT
      )
  }

  function reveal(heroId: HeroId, secretId: string): void {
    storage.db
      .prepare(
        `INSERT INTO hero_npc_revelations (hero_id, secret_id, revealed_at)
         VALUES (?, ?, ?)`
      )
      .run(heroId, secretId, CREATED_AT)
  }

  it('isolates two worlds and two heroes per world', () => {
    const { a1, a2, b1, b2 } = seedHeroes()

    for (const [hero, title] of [
      [a1, 'Дневник А1'],
      [a2, 'Дневник А2'],
      [b1, 'Дневник Б1'],
      [b2, 'Дневник Б2']
    ] as const) {
      storage.personalJournal.add(scope(hero.worldId, hero.id), {
        title,
        body: 'Запись героя.',
        important: false,
        tags: []
      })
    }

    const a1Result = collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a1.id })
    const a2Result = collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a2.id })
    const b1Result = collectPersonalKnowledge(storage, { worldId: WORLD_B, heroId: b1.id })
    const b2Result = collectPersonalKnowledge(storage, { worldId: WORLD_B, heroId: b2.id })

    expect(a1Result.items.map((item) => item.text)).toEqual(['Дневник А1: Запись героя.'])
    expect(a2Result.items.map((item) => item.text)).toEqual(['Дневник А2: Запись героя.'])
    expect(b1Result.items.map((item) => item.text)).toEqual(['Дневник Б1: Запись героя.'])
    expect(b2Result.items.map((item) => item.text)).toEqual(['Дневник Б2: Запись героя.'])

    expect(textOf(a1Result)).not.toContain('Дневник А2')
    expect(textOf(a1Result)).not.toContain('Дневник Б1')
    expect(textOf(a2Result)).not.toContain('Дневник А1')

    expectKnowledgeError(
      () => collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: b1.id }),
      'hero-cross-world'
    )
    expectKnowledgeError(
      () => collectPersonalKnowledge(storage, { worldId: WORLD_B, heroId: a1.id }),
      'hero-cross-world'
    )
  })

  it('requires heroId before reading anything and never falls back to a global read', () => {
    const { a1 } = seedHeroes()
    storage.personalJournal.add(scope(WORLD_A, a1.id), {
      title: 'Единственная запись',
      body: 'Не должна появиться без heroId.',
      important: false,
      tags: []
    })

    expectKnowledgeError(
      () => collectPersonalKnowledge(storage, { worldId: WORLD_A }),
      'missing-hero-id'
    )
    expectKnowledgeError(
      () => collectPersonalKnowledge(storage, null),
      'missing-hero-id'
    )
    expectKnowledgeError(
      () => collectPersonalKnowledge(storage, { heroId: a1.id }),
      'missing-world-id'
    )
    expectKnowledgeError(
      () => collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: 'not-a-hero' }),
      'invalid-hero-id'
    )
    expectKnowledgeError(
      () =>
        collectPersonalKnowledge(storage, {
          worldId: '11111111-1111-4111-8111-111111111111',
          heroId: a1.id
        }),
      'world-not-found'
    )
    expectKnowledgeError(
      () =>
        collectPersonalKnowledge(storage, {
          worldId: WORLD_A,
          heroId: '11111111-1111-4111-8111-111111111111'
        }),
      'hero-not-found'
    )
    expectKnowledgeError(
      () => collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a1.id }, { maxTokens: 0 }),
      'invalid-max-tokens'
    )
  })

  it('excludes secret, gm, archived and player-deleted rows', () => {
    const { a1 } = seedHeroes()
    const heroScope = scope(WORLD_A, a1.id)

    storage.personalJournal.add(heroScope, {
      title: 'Видимая запись',
      body: 'PLAYER_VISIBLE_JOURNAL',
      important: false,
      tags: [],
      stableKey: 'journal:visible'
    })
    storage.personalJournal.add(heroScope, {
      title: 'Секрет',
      body: SECRET_MARKER,
      important: false,
      tags: [],
      stableKey: 'journal:secret',
      visibility: 'secret'
    })
    storage.personalJournal.add(heroScope, {
      title: 'Мастер',
      body: GM_MARKER,
      important: false,
      tags: [],
      stableKey: 'journal:gm',
      visibility: 'gm'
    })

    storage.quests.upsert(heroScope, {
      stableKey: 'quest:visible',
      title: 'Видимый квест',
      body: 'PLAYER_VISIBLE_QUEST',
      visibility: 'player'
    })
    storage.quests.upsert(heroScope, {
      stableKey: 'quest:secret',
      title: 'Секретный квест',
      body: SECRET_MARKER,
      visibility: 'secret'
    })

    storage.campaignFacts.upsert(heroScope, {
      stableKey: 'fact:visible',
      kind: 'location',
      subjectKey: 'таверна',
      predicate: 'состояние',
      value: 'PLAYER_VISIBLE_FACT',
      visibility: 'player'
    })
    storage.campaignFacts.upsert(heroScope, {
      stableKey: 'fact:gm',
      kind: 'lore',
      subjectKey: 'башня',
      predicate: 'правда',
      value: GM_MARKER,
      visibility: 'gm'
    })

    storage.memory.upsert(heroScope, {
      type: 'chronicle',
      stableKey: 'memory:visible',
      title: 'Видимая хроника',
      body: 'PLAYER_VISIBLE_MEMORY',
      visibility: 'player'
    })
    storage.memory.upsert(heroScope, {
      type: 'chronicle',
      stableKey: 'memory:secret',
      title: 'Секретная хроника',
      body: SECRET_MARKER,
      visibility: 'secret'
    })
    storage.memory.upsert(heroScope, {
      type: 'chronicle',
      stableKey: 'memory:gm',
      title: 'Хроника мастера',
      body: GM_MARKER,
      visibility: 'gm'
    })
    storage.memory.upsert(heroScope, {
      type: 'chronicle',
      stableKey: 'memory:deleted-by-player',
      title: 'Удалено игроком',
      body: 'PLAYER_DELETED_MEMORY',
      deletedByPlayer: true
    })

    const result = collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a1.id })
    const texts = textOf(result)

    expect(texts).toContain('PLAYER_VISIBLE_JOURNAL')
    expect(texts).toContain('PLAYER_VISIBLE_QUEST')
    expect(texts).toContain('PLAYER_VISIBLE_FACT')
    expect(texts).toContain('PLAYER_VISIBLE_MEMORY')
    expect(texts).not.toContain(SECRET_MARKER)
    expect(texts).not.toContain(GM_MARKER)
    expect(texts).not.toContain('PLAYER_DELETED_MEMORY')

    expect(result.stats.excludedVisibility).toBeGreaterThanOrEqual(5)
    expect(result.stats.excludedStatus).toBeGreaterThanOrEqual(1)
    expect(result.items.every((item) => item.source !== 'npc_revelation')).toBe(true)
  })

  it('includes a revealed NPC secret and hides unrevealed or gm secrets', () => {
    const { a1 } = seedHeroes()
    addNpc(WORLD_A, { id: 'npc-ilyra', name: 'Илира' })

    insertSecret({
      id: 'secret-revealed',
      npcId: 'npc-ilyra',
      worldId: WORLD_A,
      text: 'Илира — оборотень.',
      visibility: 'secret',
      revealedAt: CREATED_AT
    })
    insertSecret({
      id: 'secret-hidden',
      npcId: 'npc-ilyra',
      worldId: WORLD_A,
      text: 'Илира служит культу.',
      visibility: 'secret',
      revealedAt: null
    })
    insertSecret({
      id: 'secret-gm',
      npcId: 'npc-ilyra',
      worldId: WORLD_A,
      text: `${GM_MARKER}: Илира — аватар.`,
      visibility: 'gm',
      revealedAt: CREATED_AT
    })
    insertSecret({
      id: 'secret-stale-revealed-at',
      npcId: 'npc-ilyra',
      worldId: WORLD_A,
      text: 'STALE_REVEALED_AT_WITHOUT_REVELATION',
      visibility: 'secret',
      revealedAt: CREATED_AT
    })

    reveal(a1.id, 'secret-revealed')
    reveal(a1.id, 'secret-gm')

    const result = collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a1.id })
    const texts = textOf(result)

    expect(texts).toContain('Илира — оборотень.')
    expect(texts).not.toContain('Илира служит культу.')
    expect(texts).not.toContain(GM_MARKER)
    expect(texts).not.toContain('STALE_REVEALED_AT_WITHOUT_REVELATION')

    const revelations = result.items.filter((item) => item.source === 'npc_revelation')
    expect(revelations).toHaveLength(1)
    expect(revelations[0]?.secretId).toBe('secret-revealed')
    expect(revelations[0]?.inheritedFromHeroId).toBeNull()
    expect(result.stats.unresolvedRevelations).toBe(1)

    const otherHero = storage.heroes.create(WORLD_A, heroInput('Другой', 'male'))
    const otherResult = collectPersonalKnowledge(storage, {
      worldId: WORLD_A,
      heroId: otherHero.id
    })
    expect(textOf(otherResult)).not.toContain('оборотень')
    expect(otherResult.items.filter((item) => item.source === 'npc_revelation')).toEqual([])

    const disabled = collectPersonalKnowledge(
      storage,
      { worldId: WORLD_A, heroId: a1.id },
      { revealedSecrets: null }
    )
    expect(disabled.items.filter((item) => item.source === 'npc_revelation')).toEqual([])
    expect(disabled.stats.unresolvedRevelations).toBe(2)
    expect(textOf(disabled)).not.toContain('оборотень')
  })

  it('reads journal, quests, facts, memory and NPC knowledge with canonical dedupe', () => {
    const { a1 } = seedHeroes()
    const heroScope = scope(WORLD_A, a1.id)

    addNpc(WORLD_A, {
      id: 'npc-dorna',
      name: 'Дорна',
      role: 'трактирщица',
      notes: 'PUBLIC_CARD_NOTES_SHOULD_NOT_LEAK',
      goals: ['PUBLIC_CARD_GOAL_SHOULD_NOT_LEAK'],
      fears: ['PUBLIC_CARD_FEAR_SHOULD_NOT_LEAK']
    })

    storage.personalJournal.add(heroScope, {
      title: 'Дорога',
      body: 'CANONICAL_JOURNAL',
      important: true,
      tags: [],
      stableKey: 'journal:road'
    })
    storage.memory.upsert(heroScope, {
      type: 'journal',
      stableKey: 'journal:road',
      title: 'Дубликат',
      body: 'MEMORY_DUPLICATE_JOURNAL'
    })

    storage.quests.upsert(heroScope, {
      stableKey: 'quest:sun',
      title: 'Вернуть Солнечный диск',
      body: 'CANONICAL_QUEST',
      importance: 4,
      questStatus: 'active'
    })
    storage.memory.upsert(heroScope, {
      type: 'quest',
      stableKey: 'quest:sun',
      title: 'Дубликат квеста',
      body: 'MEMORY_DUPLICATE_QUEST'
    })

    storage.campaignFacts.upsert(heroScope, {
      stableKey: 'fact:mine',
      kind: 'location',
      subjectKey: 'шахта',
      predicate: 'состояние',
      value: 'CANONICAL_FACT',
      importance: 2
    })
    storage.memory.upsert(heroScope, {
      type: 'fact',
      stableKey: 'fact:mine',
      title: 'Дубликат факта',
      body: 'MEMORY_DUPLICATE_FACT'
    })

    storage.memory.upsert(heroScope, {
      type: 'chronicle',
      stableKey: 'chronicle:road',
      title: 'Хроника',
      body: 'MEMORY_CHRONICLE',
      importance: 1
    })

    storage.npcKnowledge.upsert(heroScope, {
      npcId: 'npc-dorna',
      attitude: 2,
      notes: 'Помнит долг.',
      goals: ['сохранить таверну'],
      fears: ['пожар']
    })

    const result = collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a1.id })
    const texts = textOf(result)

    expect(texts).toContain('CANONICAL_JOURNAL')
    expect(texts).not.toContain('MEMORY_DUPLICATE_JOURNAL')
    expect(texts).toContain('CANONICAL_QUEST')
    expect(texts).not.toContain('MEMORY_DUPLICATE_QUEST')
    expect(texts).toContain('CANONICAL_FACT')
    expect(texts).not.toContain('MEMORY_DUPLICATE_FACT')
    expect(texts).toContain('MEMORY_CHRONICLE')
    expect(texts).toContain('Дорна, трактирщица')
    expect(texts).toContain('Помнит долг.')
    expect(texts).toContain('Цели: сохранить таверну')
    expect(texts).toContain('Страхи: пожар')
    expect(texts).toContain('Отношение: +2')
    expect(texts).not.toContain('PUBLIC_CARD_NOTES_SHOULD_NOT_LEAK')
    expect(texts).not.toContain('PUBLIC_CARD_GOAL_SHOULD_NOT_LEAK')
    expect(texts).not.toContain('PUBLIC_CARD_FEAR_SHOULD_NOT_LEAK')

    expect(result.items.map((item) => item.kind).sort()).toEqual(
      ['chronicle', 'fact', 'journal', 'npc_knowledge', 'quest'].sort()
    )
    expect(result.items.filter((item) => item.kind === 'journal')).toHaveLength(1)
    expect(result.items.filter((item) => item.kind === 'quest')).toHaveLength(1)
    expect(result.items.filter((item) => item.kind === 'fact')).toHaveLength(1)
    expect(result.items.filter((item) => item.kind === 'chronicle')).toHaveLength(1)
    expect(result.items.filter((item) => item.kind === 'npc_knowledge')).toHaveLength(1)
    expect(result.stats.duplicates).toBe(3)
    expect(result.stats.bySource).toEqual({
      journal: 1,
      quest: 1,
      campaign_fact: 1,
      memory: 1,
      npc_knowledge: 1,
      npc_revelation: 0
    })

    const memoryItems = toScopedMemoryItems(result)
    expect(memoryItems).toHaveLength(result.items.length)
    expect(memoryItems.every((item) => item.kind !== 'companion')).toBe(true)
    expect(memoryItems.every((item) => typeof item.text === 'string')).toBe(true)
  })

  it('reads inherited rows in the successor context once and keeps attribution', () => {
    const { a1 } = seedHeroes()
    addNpc(WORLD_A, { id: 'npc-ilyra', name: 'Илира' })

    storage.personalJournal.add(scope(WORLD_A, a1.id), {
      title: 'Наследие',
      body: 'INHERITED_JOURNAL',
      important: false,
      tags: [],
      stableKey: 'journal:inherited'
    })
    storage.personalJournal.add(scope(WORLD_A, a1.id), {
      title: 'Секрет предшественника',
      body: SECRET_MARKER,
      important: false,
      tags: [],
      stableKey: 'journal:inherited-secret',
      visibility: 'secret'
    })
    storage.quests.upsert(scope(WORLD_A, a1.id), {
      stableKey: 'quest:inherited',
      title: 'Наследие квеста',
      body: 'INHERITED_QUEST',
      importance: 3
    })
    storage.memory.upsert(scope(WORLD_A, a1.id), {
      type: 'quest',
      stableKey: 'quest:inherited',
      title: 'Дубликат наследства',
      body: 'INHERITED_MEMORY_DUPLICATE'
    })
    storage.campaignFacts.upsert(scope(WORLD_A, a1.id), {
      stableKey: 'fact:inherited',
      kind: 'lore',
      subjectKey: 'род',
      predicate: 'наследие',
      value: 'INHERITED_FACT'
    })
    storage.memory.upsert(scope(WORLD_A, a1.id), {
      type: 'chronicle',
      stableKey: 'chronicle:inherited',
      title: 'Хроника рода',
      body: 'INHERITED_CHRONICLE'
    })
    storage.npcKnowledge.upsert(scope(WORLD_A, a1.id), {
      npcId: 'npc-ilyra',
      notes: 'INHERITED_NPC_KNOWLEDGE'
    })

    insertSecret({
      id: 'secret-inherited',
      npcId: 'npc-ilyra',
      worldId: WORLD_A,
      text: 'INHERITED_SECRET_TEXT',
      visibility: 'secret',
      revealedAt: CREATED_AT
    })
    reveal(a1.id, 'secret-inherited')

    storage.heroes.markDead(WORLD_A, a1.id)
    const successor = storage.successors.createFromPredecessor(WORLD_A, a1.id, {
      heroId: SUCCESSOR_ID,
      name: 'Наследница',
      gender: 'female'
    })
    expect(successor.created).toBe(true)

    storage.personalJournal.add(scope(WORLD_A, a1.id), {
      title: 'После наследника',
      body: 'POST_SUCCESSOR_PREDECESSOR_ONLY',
      important: false,
      tags: [],
      stableKey: 'journal:post-succession'
    })

    const result = collectPersonalKnowledge(storage, {
      worldId: WORLD_A,
      heroId: successor.hero.id
    })
    const texts = textOf(result)

    expect(result.predecessorHeroId).toBe(a1.id)
    expect(texts).toContain('INHERITED_JOURNAL')
    expect(texts).toContain('INHERITED_QUEST')
    expect(texts).toContain('INHERITED_FACT')
    expect(texts).toContain('INHERITED_CHRONICLE')
    expect(texts).toContain('INHERITED_NPC_KNOWLEDGE')
    expect(texts).toContain('INHERITED_SECRET_TEXT')
    expect(texts).not.toContain(SECRET_MARKER)
    expect(texts).not.toContain('POST_SUCCESSOR_PREDECESSOR_ONLY')
    expect(texts).not.toContain('INHERITED_MEMORY_DUPLICATE')

    expect(result.items.filter((item) => item.kind === 'journal')).toHaveLength(1)
    expect(result.items.filter((item) => item.kind === 'quest')).toHaveLength(1)
    expect(result.items.filter((item) => item.kind === 'fact')).toHaveLength(1)
    expect(result.items.filter((item) => item.kind === 'chronicle')).toHaveLength(1)
    expect(result.items.filter((item) => item.kind === 'npc_knowledge')).toHaveLength(2)

    const inheritedJournal = result.items.find((item) => item.kind === 'journal')
    expect(inheritedJournal?.inheritedFromHeroId).toBe(a1.id)
    const inheritedQuest = result.items.find((item) => item.kind === 'quest')
    expect(inheritedQuest?.inheritedFromHeroId).toBe(a1.id)
    const inheritedFact = result.items.find((item) => item.kind === 'fact')
    expect(inheritedFact?.inheritedFromHeroId).toBe(a1.id)
    const inheritedChronicle = result.items.find((item) => item.kind === 'chronicle')
    expect(inheritedChronicle?.inheritedFromHeroId).toBe(a1.id)
    const inheritedNpc = result.items.find((item) => item.source === 'npc_knowledge')
    expect(inheritedNpc?.inheritedFromHeroId).toBe(a1.id)
    const inheritedSecret = result.items.find((item) => item.source === 'npc_revelation')
    expect(inheritedSecret?.inheritedFromHeroId).toBeNull()

    const keys = result.items.map((item) => item.key)
    expect(new Set(keys).size).toBe(keys.length)

    const predecessor = collectPersonalKnowledge(storage, {
      worldId: WORLD_A,
      heroId: a1.id
    })
    expect(textOf(predecessor)).toContain('POST_SUCCESSOR_PREDECESSOR_ONLY')
    expect(textOf(predecessor)).toContain('INHERITED_SECRET_TEXT')
  })

  it('keeps the prompt projection within 800 tokens and reports the trim', () => {
    const { a1 } = seedHeroes()
    const heroScope = scope(WORLD_A, a1.id)
    const longBody = 'х'.repeat(1200)

    storage.personalJournal.add(heroScope, {
      title: 'Главная запись',
      body: longBody,
      important: true,
      tags: [],
      stableKey: 'journal:top',
      importance: 5
    })
    for (let index = 1; index <= 12; index += 1) {
      storage.personalJournal.add(heroScope, {
        title: `Запись ${index}`,
        body: longBody,
        important: false,
        tags: [],
        stableKey: `journal:item-${index}`,
        importance: index % 4
      })
    }

    const result = collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a1.id })
    expect(result.tokens).toBeLessThanOrEqual(PERSONAL_KNOWLEDGE_MAX_TOKENS)
    expect(result.tokens).toBe(projectionTokens(result))
    expect(result.truncated).toBe(true)
    expect(result.stats.dropped).toBeGreaterThan(0)
    expect(result.items.length).toBeGreaterThan(0)
    expect(result.items[0]?.stableKey).toBe('journal:top')

    const small = collectPersonalKnowledge(
      storage,
      { worldId: WORLD_A, heroId: a1.id },
      { maxTokens: 40 }
    )
    expect(small.maxTokens).toBe(40)
    expect(small.tokens).toBeLessThanOrEqual(40)
    expect(small.tokens).toBe(projectionTokens(small))
    expect(small.truncated).toBe(true)

    const clippedHero = storage.heroes.create(WORLD_A, heroInput('Клип', 'male'))
    storage.personalJournal.add(scope(WORLD_A, clippedHero.id), {
      title: 'Одна огромная запись',
      body: 'я'.repeat(5000),
      important: false,
      tags: [],
      stableKey: 'journal:huge'
    })
    const clipped = collectPersonalKnowledge(
      storage,
      { worldId: WORLD_A, heroId: clippedHero.id },
      { maxTokens: 20 }
    )
    expect(clipped.tokens).toBeLessThanOrEqual(20)
    expect(clipped.truncated).toBe(true)
    expect(clipped.items).toHaveLength(1)
    expect(clipped.items[0]?.text.endsWith('…')).toBe(true)
  })

  it('produces a deterministic order independent of insertion order', () => {
    const { a1 } = seedHeroes()
    const heroScope = scope(WORLD_A, a1.id)

    storage.personalJournal.add(heroScope, {
      title: 'Пятая',
      body: 'five',
      important: false,
      tags: [],
      stableKey: 'journal:five',
      importance: 5
    })
    storage.memory.upsert(heroScope, {
      type: 'chronicle',
      stableKey: 'chronicle:four',
      title: 'Четвёртая',
      body: 'four',
      importance: 4
    })
    storage.quests.upsert(heroScope, {
      stableKey: 'quest:three',
      title: 'Третья',
      body: 'three',
      importance: 3
    })
    storage.campaignFacts.upsert(heroScope, {
      stableKey: 'fact:two',
      kind: 'lore',
      subjectKey: 'два',
      predicate: 'значение',
      value: 'two',
      importance: 2
    })
    storage.memory.upsert(heroScope, {
      type: 'fact',
      stableKey: 'fact:one',
      title: 'Первая',
      body: 'one',
      importance: 1
    })

    const first = collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a1.id })
    const second = collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a1.id })

    expect(second).toEqual(first)
    expect(first.items.map((item) => item.importance)).toEqual([5, 4, 3, 2, 1])
    expect(first.items.map((item) => item.stableKey)).toEqual([
      'journal:five',
      'chronicle:four',
      'quest:three',
      'fact:two',
      'fact:one'
    ])
  })

  it('returns an empty result for a hero with no player-visible knowledge', () => {
    const { a2 } = seedHeroes()
    const result = collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a2.id })

    expect(result.items).toEqual([])
    expect(result.tokens).toBe(0)
    expect(result.tokensBeforeBudget).toBe(0)
    expect(result.truncated).toBe(false)
    expect(result.stats.included).toBe(0)
    expect(result.stats.read).toBe(0)
    expect(result.stats.bySource).toEqual({
      journal: 0,
      quest: 0,
      campaign_fact: 0,
      memory: 0,
      npc_knowledge: 0,
      npc_revelation: 0
    })

    storage.personalJournal.add(scope(WORLD_A, a2.id), {
      title: 'Только секрет',
      body: SECRET_MARKER,
      important: false,
      tags: [],
      visibility: 'secret'
    })
    const hidden = collectPersonalKnowledge(storage, { worldId: WORLD_A, heroId: a2.id })
    expect(hidden.items).toEqual([])
    expect(hidden.tokens).toBe(0)
    expect(textOf(hidden)).not.toContain(SECRET_MARKER)
  })

  it('never leaks record bodies through a storage failure message', () => {
    const { a1 } = seedHeroes()
    const failingStorage = {
      ...storage,
      personalJournal: {
        ...storage.personalJournal,
        list: () => {
          throw new Error(`storage failed: ${SECRET_MARKER}`)
        }
      }
    } as unknown as PersonalKnowledgeStorage

    const reader = createPersonalKnowledge(failingStorage)
    try {
      reader.read({ worldId: WORLD_A, heroId: a1.id })
      throw new Error('Expected PersonalKnowledgeError')
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(PersonalKnowledgeError)
      const knowledgeError = error as PersonalKnowledgeError
      expect(knowledgeError.code).toBe('storage-failed')
      expect(knowledgeError.message).not.toContain(SECRET_MARKER)
      expect(String(knowledgeError.stack)).not.toContain(SECRET_MARKER)
    }
  })
})
