import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  createLegacyWorldConfig,
  WorldConfigSchema,
  type HeroId,
  type WorldConfig,
  type WorldId
} from '../../src/shared/world'
import {
  StorageConflictError,
  StorageScopeError,
  StorageValidationError,
  createStorage,
  type HeroCreateRecordInput,
  type PersonalScopeInput,
  type Storage
} from '../../src/storage'

const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1'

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

describe('hero, company and personal knowledge repositories', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createStorage(':memory:')
    storage.worlds.create({ config: worldConfig(WORLD_A, 'Мир А'), activate: true })
    storage.worlds.create({ config: worldConfig(WORLD_B, 'Мир Б') })
  })

  afterEach(() => {
    storage.close()
  })

  function seedTwoByTwo() {
    return {
      a1: storage.heroes.create(WORLD_A, heroInput('Айрин', 'female')),
      a2: storage.heroes.create(WORLD_A, heroInput('Бран', 'male')),
      b1: storage.heroes.create(WORLD_B, heroInput('Велла', 'female')),
      b2: storage.heroes.create(WORLD_B, heroInput('Гарр', 'male'))
    }
  }

  it('creates draft heroes with mandatory gender, a company and world isolation', () => {
    const { a1, a2, b1, b2 } = seedTwoByTwo()

    expect(a1.gender).toBe('female')
    expect(a1.status).toBe('draft')
    expect(storage.heroes.list(WORLD_A).map((hero) => hero.id).sort()).toEqual(
      [a1.id, a2.id].sort()
    )
    expect(storage.heroes.list(WORLD_B).map((hero) => hero.id).sort()).toEqual(
      [b1.id, b2.id].sort()
    )
    expect(storage.heroes.get(WORLD_A, a1.id)?.id).toBe(a1.id)
    expect(() => storage.heroes.get(WORLD_A, b1.id)).toThrow(StorageScopeError)
    expect(() =>
      storage.companies.get(scope(WORLD_B, a1.id))
    ).toThrow(StorageScopeError)

    const company = storage.companies.get(scope(WORLD_A, a1.id))
    expect(company).not.toBeNull()
    expect(company?.capacity).toBe(4)
    expect(company?.worldId).toBe(WORLD_A)

    expect(() =>
      storage.heroes.create(
        WORLD_A,
        { ...heroInput('Без пола', 'female'), gender: undefined } as unknown as HeroCreateRecordInput
      )
    ).toThrow(StorageValidationError)
    expect(() =>
      storage.heroes.create(
        WORLD_A,
        { ...heroInput('Неизвестный', 'female'), gender: 'other' } as unknown as HeroCreateRecordInput
      )
    ).toThrow(StorageValidationError)
  })

  it('switches the one active hero in a transaction and clears it on death', () => {
    const { a1, a2, b1 } = seedTwoByTwo()

    expect(storage.heroes.getActive(WORLD_A)).toBeNull()
    expect(storage.heroes.switchActive(WORLD_A, a1.id)?.status).toBe('active')
    expect(storage.heroes.getActive(WORLD_A)?.id).toBe(a1.id)

    expect(storage.heroes.switchActive(WORLD_A, a2.id)?.id).toBe(a2.id)
    expect(storage.heroes.getActive(WORLD_A)?.id).toBe(a2.id)
    expect(storage.heroes.get(WORLD_A, a1.id)?.status).toBe('draft')
    expect(
      storage.heroes.list(WORLD_A).filter((hero) => hero.status === 'active')
    ).toHaveLength(1)
    expect(storage.heroes.getActive(WORLD_B)).toBeNull()

    expect(() => storage.heroes.switchActive(WORLD_B, a1.id)).toThrow(
      StorageScopeError
    )

    const dead = storage.heroes.markDead(WORLD_A, a2.id)
    expect(dead.status).toBe('dead')
    expect(dead.diedAt).not.toBeNull()
    expect(dead.diedAt).not.toBeUndefined()
    expect(storage.heroes.getActive(WORLD_A)).toBeNull()
    expect(storage.worlds.require(WORLD_A).activeHeroId).toBeNull()

    expect(storage.heroes.switchActive(WORLD_A, a1.id)?.id).toBe(a1.id)
    expect(storage.heroes.archive(WORLD_A, a2.id)?.status).toBe('archived')
  })

  it('enforces company capacity, duplicate templates and hero ownership', () => {
    const { a1, a2 } = seedTwoByTwo()
    const company = storage.companies.update(scope(WORLD_A, a1.id), { capacity: 2 })
    expect(company.capacity).toBe(2)

    const first = storage.companions.add(scope(WORLD_A, a1.id), {
      name: 'Дорна',
      templateId: 'tpl-dorna'
    })
    expect(first.companyId).toBe(company.id)
    expect(first.heroId).toBe(a1.id)

    expect(() =>
      storage.companions.add(scope(WORLD_A, a1.id), {
        name: 'Дорна-дубль',
        templateId: 'tpl-dorna'
      })
    ).toThrow(StorageConflictError)

    const second = storage.companions.add(scope(WORLD_A, a1.id), {
      name: 'Лиэль',
      templateId: 'tpl-liyel'
    })
    expect(storage.companions.list(scope(WORLD_A, a1.id))).toHaveLength(2)

    expect(() =>
      storage.companions.add(scope(WORLD_A, a1.id), {
        name: 'Третий',
        templateId: 'tpl-third'
      })
    ).toThrow(StorageConflictError)

    expect(() =>
      storage.companions.get(scope(WORLD_A, a2.id), first.id)
    ).toThrow(StorageScopeError)
    expect(() =>
      storage.companions.list(scope(WORLD_B, a1.id))
    ).toThrow(StorageScopeError)

    expect(() =>
      storage.companies.update(scope(WORLD_A, a1.id), { capacity: 1 })
    ).toThrow(StorageConflictError)

    storage.companions.update(scope(WORLD_A, a1.id), second.id, { status: 'inactive' })
    expect(storage.companies.update(scope(WORLD_A, a1.id), { capacity: 1 }).capacity).toBe(1)
    expect(() =>
      storage.companions.update(scope(WORLD_A, a1.id), second.id, { status: 'active' })
    ).toThrow(StorageConflictError)
  })

  it('keeps journal, quests, facts and memory inside one hero scope', () => {
    const { a1, a2, b1 } = seedTwoByTwo()

    const journal = storage.personalJournal.add(scope(WORLD_A, a1.id), {
      title: 'Тайник',
      body: 'Под кроватью.',
      important: true,
      tags: ['secret']
    })
    expect(journal.heroId).toBe(a1.id)
    expect(journal.worldId).toBe(WORLD_A)
    expect(storage.personalJournal.list(scope(WORLD_A, a1.id))).toHaveLength(1)
    expect(storage.personalJournal.list(scope(WORLD_A, a2.id))).toEqual([])
    expect(storage.personalJournal.list(scope(WORLD_B, b1.id))).toEqual([])
    expect(() =>
      storage.personalJournal.get(scope(WORLD_A, a2.id), journal.id)
    ).toThrow(StorageScopeError)

    const quest = storage.quests.upsert(scope(WORLD_A, a1.id), {
      stableKey: 'quest:sun-disc',
      title: 'Вернуть Солнечный диск',
      importance: 3
    })
    expect(storage.quests.list(scope(WORLD_A, a1.id))).toHaveLength(1)
    expect(storage.quests.list(scope(WORLD_A, a2.id))).toEqual([])
    expect(storage.quests.get(scope(WORLD_A, a1.id), quest.id)?.title).toBe(
      'Вернуть Солнечный диск'
    )
    expect(() => storage.quests.get(scope(WORLD_A, a2.id), quest.id)).toThrow(
      StorageScopeError
    )

    const fact = storage.campaignFacts.upsert(scope(WORLD_A, a1.id), {
      stableKey: 'fact:olhovy-brod',
      kind: 'location',
      subjectKey: 'olhovy-brod',
      predicate: 'state',
      value: 'тревога'
    })
    expect(storage.campaignFacts.list(scope(WORLD_A, a1.id))).toHaveLength(1)
    expect(storage.campaignFacts.list(scope(WORLD_A, a2.id))).toEqual([])
    expect(() =>
      storage.campaignFacts.get(scope(WORLD_A, a2.id), fact.id)
    ).toThrow(StorageScopeError)

    const memory = storage.memory.upsert(scope(WORLD_A, a1.id), {
      type: 'fact',
      stableKey: 'fact:night',
      title: 'Ночь в таверне',
      importance: 4
    })
    expect(storage.memory.list(scope(WORLD_A, a1.id))).toHaveLength(1)
    expect(storage.memory.list(scope(WORLD_A, a2.id))).toEqual([])
    expect(() => storage.memory.get(scope(WORLD_B, b1.id), memory.id)).toThrow(
      StorageScopeError
    )

    expect(() =>
      storage.personalJournal.list(undefined as unknown as PersonalScopeInput)
    ).toThrow(StorageValidationError)
  })

  it('scopes NPC knowledge by hero and by world', () => {
    const { a1, a2, b1 } = seedTwoByTwo()
    storage.npcs.upsert({
      id: 'npc-ilyra',
      name: 'Илира',
      role: '',
      faction: '',
      location: '',
      goals: [],
      fears: [],
      notes: ''
    })
    storage.db
      .prepare<[string, string]>('UPDATE npcs SET campaign_id = ? WHERE id = ?')
      .run(WORLD_A, 'npc-ilyra')

    const knowledge = storage.npcKnowledge.upsert(scope(WORLD_A, a1.id), {
      npcId: 'npc-ilyra',
      attitude: 2,
      notes: 'Говорит быстро.',
      goals: ['сохранить таверну'],
      fears: ['пожар']
    })
    expect(knowledge.heroId).toBe(a1.id)
    expect(knowledge.worldId).toBe(WORLD_A)

    expect(storage.npcKnowledge.get(scope(WORLD_A, a1.id), 'npc-ilyra')?.attitude).toBe(2)
    expect(storage.npcKnowledge.list(scope(WORLD_A, a2.id))).toEqual([])
    expect(storage.npcKnowledge.get(scope(WORLD_A, a2.id), 'npc-ilyra')).toBeNull()
    expect(() =>
      storage.npcKnowledge.upsert(scope(WORLD_B, b1.id), { npcId: 'npc-ilyra' })
    ).toThrow(StorageScopeError)
  })
})
