import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '../../src/content/seed'
import {
  createLegacyWorldConfig,
  WorldConfigSchema,
  type HeroId,
  type WorldConfig,
  type WorldId
} from '../../src/shared/world'
import {
  createStorage,
  StorageScopeError,
  type Storage
} from '../../src/storage'

const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3401'
const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c2'
const LEGACY_WORLD = 'campaign-legacy'
const CREATED_AT = '2026-11-23T10:00:00.000Z'
const NOW = '2026-11-23T11:00:00.000Z'

function worldConfig(id: WorldId, name: string): WorldConfig {
  const base = createLegacyWorldConfig()
  return WorldConfigSchema.parse({
    ...base,
    id,
    name,
    seed: base.seed,
    createdAt: base.createdAt
  })
}

function createHero(storage: Storage, worldId: WorldId, name: string): HeroId {
  const hero = storage.heroes.create(worldId, {
    name,
    gender: 'female',
    species: 'Human',
    background: 'Folk hero',
    classes: [{ classId: 'fighter', level: 1 }],
    bio: ''
  })
  return hero.id
}

function seedPersonal(storage: Storage, worldId: WorldId, heroId: HeroId): void {
  const scope = { worldId, heroId }
  storage.personalJournal.add(scope, {
    title: 'Дневник героя',
    body: 'Тело заметки не должно попадать в ошибки.',
    important: false,
    tags: ['test']
  })
  storage.quests.upsert(scope, {
    stableKey: 'quest:test',
    title: 'Проверить каскад',
    body: ''
  })
  storage.campaignFacts.upsert(scope, {
    stableKey: 'fact:test',
    kind: 'location',
    subjectKey: 'north',
    predicate: 'is',
    value: 'cold'
  })
  storage.memory.upsert(scope, {
    type: 'journal',
    stableKey: 'memory:test',
    title: 'Память',
    body: 'Память героя.'
  })
}

function seedNpcKnowledge(storage: Storage, worldId: WorldId, heroId: HeroId): string {
  const npcId = `npc-${heroId}`
  storage.npcs.upsert({
    id: npcId,
    name: `NPC ${heroId}`,
    role: '',
    faction: '',
    location: '',
    goals: [],
    fears: [],
    notes: ''
  })
  storage.db
    .prepare('UPDATE npcs SET campaign_id = ? WHERE id = ?')
    .run(worldId, npcId)
  storage.npcKnowledge.upsert({ worldId, heroId }, { npcId, notes: 'Знает героя.' })
  return npcId
}

function seedRevelation(storage: Storage, worldId: WorldId, heroId: HeroId, npcId: string): string {
  const secretId = `secret-${heroId}`
  storage.db
    .prepare(
      `INSERT INTO npc_secrets
         (id, npc_id, campaign_id, text, visibility, source, revealed_at, created_at)
       VALUES (?, ?, ?, 'Секрет мира', 'secret', 'seed', NULL, ?)`
    )
    .run(secretId, npcId, worldId, CREATED_AT)
  storage.db
    .prepare(
      `INSERT INTO hero_npc_revelations (hero_id, secret_id, revealed_at)
       VALUES (?, ?, ?)`
    )
    .run(heroId, secretId, CREATED_AT)
  return secretId
}

function seedMemoryHistory(storage: Storage, worldId: WorldId, heroId: HeroId): void {
  storage.db
    .prepare(
      `INSERT INTO memory_proposals
         (proposal_id, campaign_id, hero_id, target_type, status, content_hash,
          payload_json, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, 'memory', 'pending', 'hash', '{}', ?, ?, ?)`
    )
    .run(`proposal-${heroId}`, worldId, heroId, NOW, CREATED_AT, CREATED_AT)
  storage.db
    .prepare(
      `INSERT INTO memory_revisions
         (id, campaign_id, hero_id, record_type, record_id, revision, actor,
          before_json, after_json, created_at)
       VALUES (?, ?, ?, 'journal', 'record-1', 1, 'engine', NULL, '{}', ?)`
    )
    .run(`revision-${heroId}`, worldId, heroId, CREATED_AT)
}

function seedSnapshot(storage: Storage, worldId: WorldId, heroId: HeroId, seq = 1): void {
  const base = createInitialSnapshot()
  storage.snapshots.saveForHero(
    worldId,
    heroId,
    {
      ...base,
      schemaVersion: 3,
      worldId,
      heroId
    },
    seq
  )
}

function seedHeroEvent(storage: Storage, worldId: WorldId, heroId: HeroId, id: string): void {
  storage.events.append(
    {
      id,
      seq: 0,
      type: 'hero.test',
      payload: { marker: id },
      timestamp: CREATED_AT
    },
    `session-${heroId}`
  )
  storage.db
    .prepare('UPDATE events SET campaign_id = ?, hero_id = ? WHERE id = ?')
    .run(worldId, heroId, id)
}

function seedChat(storage: Storage, worldId: WorldId, id: string): void {
  storage.chat.append(worldId, {
    id,
    sessionId: `session-${worldId}`,
    role: 'player',
    text: 'Сообщение мира.',
    createdAt: CREATED_AT
  })
  storage.worldRecaps.insert(worldId, 1, 'Итог мира.')
}

function seedTrade(storage: Storage, worldId: WorldId, suffix: string): void {
  storage.db
    .prepare(
      `INSERT INTO trade_merchants
         (campaign_id, merchant_id, quality_tier, gold_cp, stock_json, visit_id, updated_at)
       VALUES (?, ?, 'common', 100, '[]', 'visit-1', ?)`
    )
    .run(worldId, `merchant-${suffix}`, CREATED_AT)
  storage.db
    .prepare(
      `INSERT INTO trade_offers
         (offer_id, campaign_id, merchant_id, direction, status, created_at, expires_at)
       VALUES (?, ?, ?, 'buy', 'pending', ?, ?)`
    )
    .run(`offer-${suffix}`, worldId, `merchant-${suffix}`, CREATED_AT, NOW)
  storage.db
    .prepare(
      `INSERT INTO trade_ledger
         (id, campaign_id, offer_id, merchant_id, direction, total_cp,
          wallet_after_json, merchant_gold_after, payload_json, created_at)
       VALUES (?, ?, ?, ?, 'buy', 10, '[]', 90, '{}', ?)`
    )
    .run(`ledger-${suffix}`, worldId, `offer-${suffix}`, `merchant-${suffix}`, CREATED_AT)
  storage.db
    .prepare(
      `INSERT INTO inventory_ledger
         (id, command_id, campaign_id, kind, item_id, before_json, after_json,
          reason, policy, created_at)
       VALUES (?, ?, ?, 'inventory.break', 'item-1', '[]', '[]', 'test', 'auto', ?)`
    )
    .run(`inventory-${suffix}`, `command-${suffix}`, worldId, CREATED_AT)
  storage.db
    .prepare(
      `INSERT INTO scheduled_notifications
         (id, campaign_id, session_id, kind, title, body, clock, dedupe_key,
          created_at, updated_at)
       VALUES (?, ?, 'session-test', 'system', 'Title', 'Body', 'game', ?, ?, ?)`
    )
    .run(`notification-${suffix}`, worldId, `dedupe-${suffix}`, CREATED_AT, CREATED_AT)
  storage.db
    .prepare(
      `INSERT INTO combat_results
         (result_id, combat_id, campaign_id, outcome, payload_json, created_at)
       VALUES (?, ?, ?, 'victory', '{}', ?)`
    )
    .run(`result-${suffix}`, `combat-${suffix}`, worldId, CREATED_AT)
}

function count(
  storage: Storage,
  table: string,
  column: string,
  value: string
): number {
  const quotedTable = `"${table.replace(/"/g, '""')}"`
  const quotedColumn = `"${column.replace(/"/g, '""')}"`
  return (
    storage.db
      .prepare<[string], { count: number }>(
        `SELECT count(*) AS count FROM ${quotedTable} WHERE ${quotedColumn} = ?`
      )
      .get(value)?.count ?? 0
  )
}

function countAll(storage: Storage, table: string): number {
  const quoted = `"${table.replace(/"/g, '""')}"`
  return (
    storage.db.prepare<[], { count: number }>(`SELECT count(*) AS count FROM ${quoted}`).get()
      ?.count ?? 0
  )
}

describe('journal delete', () => {
  let storage: Storage
  let heroA: HeroId
  let heroB: HeroId

  beforeEach(() => {
    storage = createStorage(':memory:')
    storage.worlds.create({ config: worldConfig(WORLD_A, 'Мир А'), activate: true })
    storage.worlds.create({ config: worldConfig(WORLD_B, 'Мир Б'), activate: false })
    heroA = createHero(storage, WORLD_A, 'Аэлита')
    heroB = createHero(storage, WORLD_B, 'Вейла')
  })

  afterEach(() => {
    storage.close()
  })

  it('deletes only the scoped entry and leaves another hero/world untouched', () => {
    const scopeA = { worldId: WORLD_A, heroId: heroA }
    const scopeB = { worldId: WORLD_B, heroId: heroB }
    const entryA = storage.personalJournal.add(scopeA, {
      title: 'Заметка А',
      body: 'Только герой А.',
      important: false,
      tags: []
    })
    const entryB = storage.personalJournal.add(scopeB, {
      title: 'Заметка Б',
      body: 'Только герой Б.',
      important: false,
      tags: []
    })

    storage.personalJournal.delete(scopeA, entryA.id)

    expect(storage.personalJournal.get(scopeA, entryA.id)).toBeNull()
    expect(storage.personalJournal.get(scopeB, entryB.id)?.id).toBe(entryB.id)
    expect(count(storage, 'journal', 'id', entryA.id)).toBe(0)
    expect(count(storage, 'journal', 'id', entryB.id)).toBe(1)
  })

  it('rejects a foreign entry without deleting it', () => {
    const entry = storage.personalJournal.add(
      { worldId: WORLD_A, heroId: heroA },
      { title: 'Чужая', body: 'Нельзя.', important: false, tags: [] }
    )

    expect(() =>
      storage.personalJournal.delete({ worldId: WORLD_B, heroId: heroB }, entry.id)
    ).toThrow(StorageScopeError)
    expect(count(storage, 'journal', 'id', entry.id)).toBe(1)
  })

  it('rejects a missing entry instead of silently succeeding', () => {
    expect(() =>
      storage.personalJournal.delete({ worldId: WORLD_A, heroId: heroA }, 'missing-entry')
    ).toThrow(StorageScopeError)
  })

  it('keeps the legacy journal delete by id idempotent', () => {
    const entry = storage.journal.add({
      title: 'Legacy',
      body: 'Старая запись.',
      important: false,
      tags: []
    })

    expect(storage.journal.delete(entry.id)).toBe(true)
    expect(storage.journal.delete(entry.id)).toBe(false)
    expect(storage.journal.list()).toEqual([])
  })

  it('tolerates a missing row and removes a legacy mirror row only when allowed', () => {
    const scope = { worldId: WORLD_A, heroId: heroA }
    const legacy = storage.journal.add({
      title: 'Legacy mirror',
      body: 'Пишет старый journal.add.',
      important: false,
      tags: []
    })

    expect(() => storage.personalJournal.delete(scope, legacy.id)).toThrow(StorageScopeError)
    expect(
      storage.personalJournal.delete(scope, legacy.id, { allowLegacy: true })
    ).toBe(true)
    expect(
      storage.personalJournal.delete(scope, 'missing-entry', { allowLegacy: true })
    ).toBe(false)

    const foreign = storage.personalJournal.add(
      { worldId: WORLD_B, heroId: heroB },
      { title: 'Чужая', body: 'Нельзя.', important: false, tags: [] }
    )
    expect(() =>
      storage.personalJournal.delete(scope, foreign.id, { allowLegacy: true })
    ).toThrow(StorageScopeError)
    expect(count(storage, 'journal', 'id', foreign.id)).toBe(1)
  })
})

describe('hero delete cascade', () => {
  let storage: Storage
  let heroA: HeroId
  let heroA2: HeroId
  let heroB: HeroId

  beforeEach(() => {
    storage = createStorage(':memory:')
    storage.worlds.create({ config: worldConfig(WORLD_A, 'Мир А'), activate: true })
    storage.worlds.create({ config: worldConfig(WORLD_B, 'Мир Б'), activate: false })
    heroA = createHero(storage, WORLD_A, 'Аэлита')
    heroA2 = createHero(storage, WORLD_A, 'Бран')
    heroB = createHero(storage, WORLD_B, 'Вейла')
    storage.heroes.switchActive(WORLD_A, heroA)
    storage.heroes.switchActive(WORLD_B, heroB)
  })

  afterEach(() => {
    storage.close()
  })

  it('removes every hero-scoped row, clears the pointer and keeps world chat', () => {
    const scopeA = { worldId: WORLD_A, heroId: heroA }
    seedPersonal(storage, WORLD_A, heroA)
    const npcId = seedNpcKnowledge(storage, WORLD_A, heroA)
    const secretId = seedRevelation(storage, WORLD_A, heroA, npcId)
    seedMemoryHistory(storage, WORLD_A, heroA)
    seedSnapshot(storage, WORLD_A, heroA)
    seedHeroEvent(storage, WORLD_A, heroA, 'event-a')
    const company = storage.companies.ensure(scopeA)
    storage.companions.add(scopeA, { name: 'Дорна' })
    seedChat(storage, WORLD_A, 'chat-a')
    seedTrade(storage, WORLD_A, 'a')

    // Another hero in the same world keeps its own company/companions.
    const companyA2 = storage.companies.ensure({ worldId: WORLD_A, heroId: heroA2 })
    storage.companions.add({ worldId: WORLD_A, heroId: heroA2 }, { name: 'Грим' })

    const result = storage.heroes.delete(WORLD_A, heroA)

    expect(result.deleted).toBe(true)
    expect(result.counts).toMatchObject({
      journal: 1,
      quests: 1,
      campaignFacts: 1,
      sessionChronicles: 0,
      memory: 1,
      npcKnowledge: 1,
      npcRevelations: 1,
      companions: 1,
      companies: 1,
      snapshots: 1,
      events: 1,
      hero: 1
    })
    expect(result.counts.memoryProposals).toBe(1)
    expect(result.counts.memoryRevisions).toBe(1)

    expect(storage.heroes.get(WORLD_A, heroA)).toBeNull()
    expect(storage.worlds.get(WORLD_A)?.activeHeroId).toBeNull()
    expect(storage.heroes.getActive(WORLD_A)).toBeNull()

    expect(count(storage, 'journal', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'quests', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'campaign_facts', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'memory_records', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'memory_proposals', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'memory_revisions', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'hero_npc_knowledge', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'hero_npc_revelations', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'companions', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'companies', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'snapshots', 'hero_id', heroA)).toBe(0)
    expect(count(storage, 'events', 'hero_id', heroA)).toBe(0)

    // World-level rows and the other hero survive.
    expect(count(storage, 'npc_secrets', 'id', secretId)).toBe(1)
    expect(count(storage, 'chat_messages', 'campaign_id', WORLD_A)).toBe(1)
    expect(count(storage, 'world_recaps', 'world_id', WORLD_A)).toBe(1)
    expect(count(storage, 'trade_merchants', 'campaign_id', WORLD_A)).toBe(1)
    expect(storage.heroes.get(WORLD_A, heroA2)?.id).toBe(heroA2)
    expect(count(storage, 'companies', 'id', companyA2.id)).toBe(1)
    expect(count(storage, 'companies', 'id', company.id)).toBe(0)
    expect(storage.heroes.get(WORLD_B, heroB)?.id).toBe(heroB)
    expect(storage.worlds.get(WORLD_B)?.activeHeroId).toBe(heroB)
  })

  it('is idempotent and reports deleted=false on a repeat', () => {
    const first = storage.heroes.delete(WORLD_A, heroA)
    const second = storage.heroes.delete(WORLD_A, heroA)

    expect(first.deleted).toBe(true)
    expect(second.deleted).toBe(false)
    expect(second.counts.hero).toBe(0)
    expect(storage.worlds.get(WORLD_A)?.activeHeroId).toBeNull()
  })

  it('denies a hero from another world and leaves it intact', () => {
    expect(() => storage.heroes.delete(WORLD_A, heroB)).toThrow(StorageScopeError)
    expect(storage.heroes.get(WORLD_B, heroB)?.id).toBe(heroB)
    expect(storage.worlds.get(WORLD_B)?.activeHeroId).toBe(heroB)
  })

  it('rolls back every deletion when the hero row fails', () => {
    const scopeA = { worldId: WORLD_A, heroId: heroA }
    seedPersonal(storage, WORLD_A, heroA)
    storage.companions.add(scopeA, { name: 'Дорна' })

    storage.db.exec(`
      CREATE TRIGGER fail_hero_delete
      BEFORE DELETE ON heroes
      BEGIN
        SELECT RAISE(ABORT, 'injected hero failure');
      END;
    `)

    expect(() => storage.heroes.delete(WORLD_A, heroA)).toThrow(/injected hero failure/)

    expect(count(storage, 'journal', 'hero_id', heroA)).toBe(1)
    expect(count(storage, 'companions', 'hero_id', heroA)).toBe(1)
    expect(count(storage, 'companies', 'hero_id', heroA)).toBe(1)
    expect(storage.heroes.get(WORLD_A, heroA)?.id).toBe(heroA)
    expect(storage.worlds.get(WORLD_A)?.activeHeroId).toBe(heroA)
  })
})

describe('world delete cascade', () => {
  let storage: Storage
  let heroA: HeroId
  let heroB: HeroId

  beforeEach(() => {
    storage = createStorage(':memory:')
    storage.worlds.create({ config: worldConfig(WORLD_A, 'Мир А'), activate: true })
    storage.worlds.create({ config: worldConfig(WORLD_B, 'Мир Б'), activate: false })
    heroA = createHero(storage, WORLD_A, 'Аэлита')
    heroB = createHero(storage, WORLD_B, 'Вейла')
    storage.heroes.switchActive(WORLD_A, heroA)
    storage.heroes.switchActive(WORLD_B, heroB)
  })

  afterEach(() => {
    storage.close()
  })

  it('deletes the whole world and every world-scoped row', () => {
    seedPersonal(storage, WORLD_A, heroA)
    const npcId = seedNpcKnowledge(storage, WORLD_A, heroA)
    seedRevelation(storage, WORLD_A, heroA, npcId)
    seedSnapshot(storage, WORLD_A, heroA)
    seedHeroEvent(storage, WORLD_A, heroA, 'event-a')
    seedChat(storage, WORLD_A, 'chat-a')
    seedTrade(storage, WORLD_A, 'a')

    seedPersonal(storage, WORLD_B, heroB)
    seedChat(storage, WORLD_B, 'chat-b')

    const result = storage.worlds.deleteWorld(WORLD_A)

    expect(result.deleted).toBe(true)
    expect(result.counts).toMatchObject({
      messages: 1,
      recaps: 1,
      heroes: 1,
      npcs: 1,
      npcSecrets: 1,
      npcRevelations: 1,
      journal: 1,
      quests: 1,
      campaignFacts: 1,
      memory: 1,
      companies: 1,
      snapshots: 1,
      events: 1,
      tradeMerchants: 1,
      tradeOffers: 1,
      tradeLedger: 1,
      inventoryLedger: 1,
      notifications: 1,
      combatResults: 1,
      campaignState: 1,
      world: 1
    })

    expect(storage.worlds.get(WORLD_A)).toBeNull()
    for (const [table, column] of [
      ['journal', 'campaign_id'],
      ['quests', 'campaign_id'],
      ['campaign_facts', 'campaign_id'],
      ['memory_records', 'campaign_id'],
      ['heroes', 'world_id'],
      ['companies', 'world_id'],
      ['companions', 'world_id'],
      ['npcs', 'campaign_id'],
      ['npc_secrets', 'campaign_id'],
      ['chat_messages', 'campaign_id'],
      ['world_recaps', 'world_id'],
      ['snapshots', 'campaign_id'],
      ['events', 'campaign_id'],
      ['campaign_state', 'campaign_id'],
      ['trade_merchants', 'campaign_id'],
      ['trade_offers', 'campaign_id'],
      ['trade_ledger', 'campaign_id'],
      ['inventory_ledger', 'campaign_id'],
      ['scheduled_notifications', 'campaign_id'],
      ['combat_results', 'campaign_id']
    ] as const) {
      expect(count(storage, table, column, WORLD_A)).toBe(0)
    }

    // The other world is intact and became the active fallback.
    expect(storage.worlds.get(WORLD_B)?.activeHeroId).toBe(heroB)
    expect(count(storage, 'heroes', 'world_id', WORLD_B)).toBe(1)
    expect(count(storage, 'journal', 'campaign_id', WORLD_B)).toBe(1)
    expect(count(storage, 'chat_messages', 'campaign_id', WORLD_B)).toBe(1)
    expect(storage.worlds.getActive()?.id).toBe(WORLD_B)
  })

  it('is idempotent and moves the active pointer to null when nothing remains', () => {
    const first = storage.worlds.deleteWorld(WORLD_A)
    expect(first.deleted).toBe(true)
    expect(storage.worlds.getActive()?.id).toBe(WORLD_B)

    const second = storage.worlds.deleteWorld(WORLD_A)
    expect(second.deleted).toBe(false)
    expect(second.counts.world).toBe(0)

    // The fresh database also contains the seeded legacy world, so it becomes
    // the fallback until it is deleted too.
    expect(storage.worlds.deleteWorld(WORLD_B).deleted).toBe(true)
    expect(storage.worlds.getActive()?.id).toBe(LEGACY_WORLD)

    expect(storage.worlds.deleteWorld(LEGACY_WORLD).deleted).toBe(true)
    expect(storage.worlds.getActive()).toBeNull()
    expect(storage.worlds.list({ includeDeleted: true })).toEqual([])
  })

  it('deletes a legacy world without a soft-delete step', () => {
    expect(storage.worlds.get(LEGACY_WORLD)).not.toBeNull()
    const result = storage.worlds.deleteWorld(LEGACY_WORLD)
    expect(result.deleted).toBe(true)
    expect(storage.worlds.get(LEGACY_WORLD)).toBeNull()
    expect(storage.worlds.getActive()?.id).toBe(WORLD_A)
  })

  it('rolls back the whole cascade when the campaign row fails', () => {
    seedChat(storage, WORLD_A, 'chat-a')
    seedPersonal(storage, WORLD_A, heroA)

    storage.db.exec(`
      CREATE TRIGGER fail_campaign_delete
      BEFORE DELETE ON campaigns
      BEGIN
        SELECT RAISE(ABORT, 'injected world failure');
      END;
    `)

    expect(() => storage.worlds.deleteWorld(WORLD_A)).toThrow(/injected world failure/)

    expect(storage.worlds.get(WORLD_A)?.id).toBe(WORLD_A)
    expect(storage.heroes.get(WORLD_A, heroA)?.id).toBe(heroA)
    expect(count(storage, 'journal', 'campaign_id', WORLD_A)).toBe(1)
    expect(count(storage, 'chat_messages', 'campaign_id', WORLD_A)).toBe(1)
    expect(storage.worlds.getActive()?.id).toBe(WORLD_A)
  })
})
