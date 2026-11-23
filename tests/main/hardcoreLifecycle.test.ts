import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  HARDCORE_DELETE_PHRASE,
  HardcoreService,
  HardcoreServiceError,
  createCampaignService,
  createHardcoreService,
  type CampaignService,
  type HardcoreServiceOptions
} from '../../src/main/services'
import { createHeroService, type HeroService } from '../../src/main/services'
import { CampaignEndingSchema, type WorldConfigDraft, type WorldId } from '../../src/shared/world'
import { createStorage, StorageConflictError, type Storage } from '../../src/storage'
import { makeHeroInput, makeWorldDraft } from './campaignServicesFixture'

const HARDCORE_WORLD = '3f2504e0-4f89-41d3-9a0c-0305e82c3501'
const NORMAL_WORLD = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c2'
const START = '2026-11-23T10:00:00.000Z'
const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

interface LifecycleFixture {
  storage: Storage
  campaigns: CampaignService
  heroes: HeroService
  hardcore: HardcoreService
  backupDir: string
  scope: { worldId: WorldId; heroId: string }
  heroId: string
  advance: (ms: number) => void
  nowIso: () => string
  endHardcoreWorld: () => Promise<void>
  createEndedNormalWorld: () => Promise<WorldId>
}

function hardcoreDraft(name: string): WorldConfigDraft {
  return { ...makeWorldDraft(name), hardcore: true }
}

function ending(hardcore: boolean, at: string) {
  return CampaignEndingSchema.parse({
    cause: 'player-ended',
    at,
    title: 'Финал',
    summary: 'Мир завершён.',
    epitaph: '',
    hardcore,
    finalSeq: 0
  })
}

async function createFixture(): Promise<LifecycleFixture> {
  const storage = createStorage(':memory:')
  const backupDir = join(mkdtempSync(join(tmpdir(), 'hardcore-lifecycle-')), 'backups')
  mkdirSync(backupDir, { recursive: true })
  let clock = Date.parse(START)
  const now = (): Date => new Date(clock)
  const nowIso = (): string => now().toISOString()
  const advance = (ms: number): void => {
    clock += ms
  }

  const hardcore = createHardcoreService({ storage, now, backupDir })
  const ids: string[] = [HARDCORE_WORLD, NORMAL_WORLD]
  let idIndex = 0
  const campaigns = createCampaignService({
    storage,
    now,
    newId: () => ids[idIndex++] ?? HARDCORE_WORLD,
    newSeed: () => 'seed-hardcore-lifecycle',
    lazyMaintenance: async () => {
      await hardcore.purgeExpired()
    }
  })
  const heroes = createHeroService({ storage })

  await campaigns.createWorld(hardcoreDraft('Секретное имя мира'), { activate: true })
  const heroDraft = await heroes.createHero(HARDCORE_WORLD, makeHeroInput('Рэйна'))
  const hero = await heroes.switchActiveHero(HARDCORE_WORLD, heroDraft.id)
  const scope = { worldId: HARDCORE_WORLD, heroId: hero.id }

  // World-scoped chat and recap, seeded while the world is still playable.
  storage.chat.append(HARDCORE_WORLD, {
    id: 'chat-hardcore-1',
    sessionId: 'session-hardcore',
    role: 'player',
    text: 'Последний шаг.',
    createdAt: nowIso()
  })
  storage.chat.append(HARDCORE_WORLD, {
    id: 'chat-hardcore-2',
    sessionId: 'session-hardcore',
    role: 'assistant',
    text: 'Финал близок.',
    createdAt: nowIso()
  })
  storage.worldRecaps.insert(HARDCORE_WORLD, 2, 'Краткий пересказ мира.')

  // Personal rows owned by the only hero.
  storage.personalJournal.add(scope, {
    title: 'Дневник',
    body: 'Личная запись.',
    important: false,
    tags: []
  })
  storage.quests.upsert(scope, { stableKey: 'quest-final', title: 'Последний квест' })
  storage.campaignFacts.upsert(scope, {
    stableKey: 'fact-north',
    kind: 'location',
    subjectKey: 'north',
    predicate: 'is',
    value: 'cold'
  })
  storage.memory.upsert(scope, {
    type: 'journal',
    stableKey: 'memory-final',
    title: 'Память',
    body: 'Личная память героя.'
  })

  storage.db
    .prepare('INSERT INTO npcs (id, name, updated_at, campaign_id) VALUES (?, ?, ?, ?)')
    .run('npc-hardcore', 'Свидетель', nowIso(), HARDCORE_WORLD)
  storage.npcKnowledge.upsert(scope, { npcId: 'npc-hardcore' })
  storage.db
    .prepare(
      `INSERT INTO npc_secrets (id, npc_id, campaign_id, text, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run('secret-hardcore', 'npc-hardcore', HARDCORE_WORLD, 'Тайна мира', nowIso())
  storage.db
    .prepare(
      `INSERT INTO hero_npc_revelations (hero_id, secret_id, revealed_at)
       VALUES (?, ?, ?)`
    )
    .run(hero.id, 'secret-hardcore', nowIso())

  // Hero-owned company aggregate.
  storage.companions.add(scope, { name: 'Спутник' })

  // World-attributed activity rows. These tables do not all have cascade
  // foreign keys, so purge must delete them explicitly.
  storage.db
    .prepare(
      `INSERT INTO events (id, session_id, type, actor_id, payload_json, created_at,
                           campaign_id, hero_id)
       VALUES (?, ?, ?, NULL, '{}', ?, ?, ?)`
    )
    .run('event-hardcore', 'session-hardcore', 'combat.end', nowIso(), HARDCORE_WORLD, hero.id)
  storage.db
    .prepare(
      `INSERT INTO snapshots (id, session_id, seq, state_json, created_at,
                              campaign_id, hero_id)
       VALUES (?, ?, ?, '{}', ?, ?, ?)`
    )
    .run('snapshot-hardcore', 'session-hardcore', 1, nowIso(), HARDCORE_WORLD, hero.id)
  storage.db
    .prepare(
      `INSERT INTO combat_results (result_id, combat_id, campaign_id, outcome,
                                   payload_json, created_at)
       VALUES (?, ?, ?, 'victory', '{}', ?)`
    )
    .run('result-hardcore', 'combat-hardcore', HARDCORE_WORLD, nowIso())

  const endHardcoreWorld = async (): Promise<void> => {
    await campaigns.beginEnding(HARDCORE_WORLD, ending(true, nowIso()))
    await campaigns.finishEnded(HARDCORE_WORLD)
  }

  const createEndedNormalWorld = async (): Promise<WorldId> => {
    const created = await campaigns.createWorld(makeWorldDraft('Обычный мир'), {
      activate: false
    })
    await campaigns.beginEnding(created.world.id, ending(false, nowIso()))
    await campaigns.finishEnded(created.world.id)
    return created.world.id
  }

  return {
    storage,
    campaigns,
    heroes,
    hardcore,
    backupDir,
    scope,
    heroId: hero.id,
    advance,
    nowIso,
    endHardcoreWorld,
    createEndedNormalWorld
  }
}

function backupFiles(directory: string): string[] {
  return readdirSync(directory).filter((name) => name.endsWith('.db'))
}

function countRows(storage: Storage, table: string, column: string, value: string): number {
  const row = storage.db
    .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE ${column} = ?`)
    .get(value) as { count: number }
  return row.count
}

describe('HardcoreService lifecycle', () => {
  let fixture: LifecycleFixture

  beforeEach(async () => {
    fixture = await createFixture()
  })

  afterEach(() => {
    fixture?.storage.close()
    if (fixture?.backupDir !== undefined) {
      rmSync(fixture.backupDir, { recursive: true, force: true })
    }
  })

  it('rejects delete for a non-ended hardcore world without a backup', async () => {
    await expect(
      fixture.hardcore.requestDelete(HARDCORE_WORLD, HARDCORE_DELETE_PHRASE)
    ).rejects.toMatchObject({ code: 'world-not-ended' })

    expect(backupFiles(fixture.backupDir)).toHaveLength(0)
    expect(fixture.storage.worlds.get(HARDCORE_WORLD)?.status).toBe('active')
  })

  it('rejects the wrong confirmation phrase and creates no backup', async () => {
    await fixture.endHardcoreWorld()

    for (const phrase of ['', 'удалить мир', 'УДАЛИТЬ', ' УДАЛИТЬ МИР ']) {
      await expect(
        fixture.hardcore.requestDelete(HARDCORE_WORLD, phrase)
      ).rejects.toMatchObject({ code: 'phrase-mismatch' })
    }

    expect(backupFiles(fixture.backupDir)).toHaveLength(0)
    expect(fixture.storage.worlds.get(HARDCORE_WORLD)?.status).toBe('ended')
  })

  it('rejects delete for an ended non-hardcore world', async () => {
    const normalWorld = await fixture.createEndedNormalWorld()

    await expect(
      fixture.hardcore.requestDelete(normalWorld, HARDCORE_DELETE_PHRASE)
    ).rejects.toMatchObject({ code: 'not-hardcore' })

    expect(backupFiles(fixture.backupDir)).toHaveLength(0)
    expect(fixture.storage.worlds.get(normalWorld)?.status).toBe('ended')
  })

  it('creates a database backup, soft deletes and hides the world from the list', async () => {
    await fixture.endHardcoreWorld()

    const result = await fixture.hardcore.requestDelete(
      HARDCORE_WORLD,
      HARDCORE_DELETE_PHRASE
    )

    expect(result.world).toMatchObject({
      id: HARDCORE_WORLD,
      status: 'deleted',
      hardcore: true,
      deletedAt: fixture.nowIso(),
      purgeAfter: new Date(Date.parse(START) + DAY).toISOString()
    })
    expect(result.undoUntil).toBe(
      new Date(Date.parse(START) + 10 * MINUTE).toISOString()
    )
    expect(result.backupPath).toContain('backups')
    expect(result.backupPath).not.toContain('Секретное')
    expect(result.backupPath).not.toContain('Рэйна')

    const files = backupFiles(fixture.backupDir)
    expect(files).toHaveLength(1)
    expect(files[0]).not.toContain('Секретное')
    expect(statSync(result.backupPath).size).toBeGreaterThan(0)

    // The snapshot is a real pre-delete database copy, not an empty marker.
    const snapshot = new Database(result.backupPath, {
      readonly: true,
      fileMustExist: true
    })
    try {
      const row = snapshot
        .prepare('SELECT status, hardcore FROM campaigns WHERE id = ?')
        .get(HARDCORE_WORLD) as { status: string; hardcore: number } | undefined
      expect(row).toEqual({ status: 'ended', hardcore: 1 })
      const chat = snapshot
        .prepare('SELECT COUNT(*) AS count FROM chat_messages WHERE campaign_id = ?')
        .get(HARDCORE_WORLD) as { count: number }
      expect(chat.count).toBe(2)
    } finally {
      snapshot.close()
    }

    const stored = fixture.storage.worlds.get(HARDCORE_WORLD)
    expect(stored?.status).toBe('deleted')
    const active = fixture.storage.worlds.getActive()
    expect(active?.id).not.toBe(HARDCORE_WORLD)
    expect(active).not.toBeNull()

    const list = await fixture.campaigns.listWorlds()
    expect(list.map((world) => world.id)).not.toContain(HARDCORE_WORLD)
    await expect(fixture.campaigns.getWorld(HARDCORE_WORLD)).rejects.toMatchObject({
      code: 'world-not-found'
    })
  })

  it('undo within ten minutes restores ended, not active', async () => {
    await fixture.endHardcoreWorld()
    await fixture.hardcore.requestDelete(HARDCORE_WORLD, HARDCORE_DELETE_PHRASE)

    fixture.advance(10 * MINUTE)
    const restored = await fixture.hardcore.undoDelete(HARDCORE_WORLD)

    expect(restored.restored).toBe(true)
    expect(restored.world.status).toBe('ended')
    expect(restored.world.deletedAt).toBeNull()
    expect(restored.world.purgeAfter).toBeNull()

    const stored = fixture.storage.worlds.get(HARDCORE_WORLD)
    expect(stored?.status).toBe('ended')
    expect(stored?.deletedAt).toBeNull()

    const list = await fixture.campaigns.listWorlds()
    expect(list.find((world) => world.id === HARDCORE_WORLD)?.status).toBe('ended')
  })

  it('undo after ten minutes is rejected and leaves the world deleted', async () => {
    await fixture.endHardcoreWorld()
    await fixture.hardcore.requestDelete(HARDCORE_WORLD, HARDCORE_DELETE_PHRASE)

    fixture.advance(10 * MINUTE + 1)
    await expect(fixture.hardcore.undoDelete(HARDCORE_WORLD)).rejects.toMatchObject({
      code: 'undo-expired'
    })

    expect(fixture.storage.worlds.get(HARDCORE_WORLD)?.status).toBe('deleted')
    expect(backupFiles(fixture.backupDir)).toHaveLength(1)
  })

  it('keeps all rows before 24 hours and purges them only after the grace period', async () => {
    await fixture.endHardcoreWorld()
    await fixture.hardcore.requestDelete(HARDCORE_WORLD, HARDCORE_DELETE_PHRASE)

    fixture.advance(23 * HOUR + 59 * MINUTE)
    const early = await fixture.hardcore.purgeExpired()
    expect(early.purged).toEqual([])
    expect(fixture.storage.worlds.get(HARDCORE_WORLD)?.status).toBe('deleted')
    expect(countRows(fixture.storage, 'chat_messages', 'campaign_id', HARDCORE_WORLD)).toBe(2)

    fixture.advance(2 * MINUTE) // exactly 24h01m after the delete
    const result = await fixture.hardcore.purgeExpired()
    expect(result.purged.map((entry) => entry.worldId)).toEqual([HARDCORE_WORLD])

    const counts = result.purged[0]!.counts
    expect(counts).toMatchObject({
      messages: 2,
      recaps: 1,
      journal: 1,
      quests: 1,
      campaignFacts: 1,
      memory: 1,
      npcKnowledge: 1,
      npcRevelations: 1,
      npcSecrets: 1,
      npcs: 1,
      companies: 1,
      companions: 1,
      heroes: 1,
      events: 1,
      snapshots: 1,
      combatResults: 1,
      campaignState: 1,
      world: 1
    })

    expect(fixture.storage.worlds.get(HARDCORE_WORLD)).toBeNull()
    for (const [table, column] of [
      ['chat_messages', 'campaign_id'],
      ['world_recaps', 'world_id'],
      ['journal', 'campaign_id'],
      ['quests', 'campaign_id'],
      ['campaign_facts', 'campaign_id'],
      ['memory_records', 'campaign_id'],
      ['memory_proposals', 'campaign_id'],
      ['memory_revisions', 'campaign_id'],
      ['hero_npc_knowledge', 'world_id'],
      ['npc_secrets', 'campaign_id'],
      ['npcs', 'campaign_id'],
      ['companies', 'world_id'],
      ['companions', 'world_id'],
      ['heroes', 'world_id'],
      ['events', 'campaign_id'],
      ['snapshots', 'campaign_id'],
      ['combat_results', 'campaign_id'],
      ['campaign_state', 'campaign_id']
    ] as const) {
      expect(countRows(fixture.storage, table, column, HARDCORE_WORLD)).toBe(0)
    }
    expect(countRows(fixture.storage, 'hero_npc_revelations', 'hero_id', fixture.heroId)).toBe(0)
    expect(
      (fixture.storage.db.prepare('SELECT COUNT(*) AS count FROM memory_fts').get() as {
        count: number
      }).count
    ).toBe(0)

    // Other worlds are untouched.
    expect(fixture.storage.worlds.list().length).toBeGreaterThan(0)
  })

  it('is idempotent: a second purge removes nothing and a second delete is rejected', async () => {
    await fixture.endHardcoreWorld()
    await fixture.hardcore.requestDelete(HARDCORE_WORLD, HARDCORE_DELETE_PHRASE)

    fixture.advance(DAY)
    const first = await fixture.hardcore.purgeExpired()
    expect(first.purged).toHaveLength(1)

    const second = await fixture.hardcore.purgeExpired()
    expect(second.purged).toEqual([])
    expect(fixture.storage.worlds.get(HARDCORE_WORLD)).toBeNull()

    await expect(
      fixture.hardcore.requestDelete(HARDCORE_WORLD, HARDCORE_DELETE_PHRASE)
    ).rejects.toMatchObject({ code: 'world-not-found' })
    expect(backupFiles(fixture.backupDir)).toHaveLength(1)
  })

  it('rejects a repeated requestDelete without writing a second backup', async () => {
    await fixture.endHardcoreWorld()
    await fixture.hardcore.requestDelete(HARDCORE_WORLD, HARDCORE_DELETE_PHRASE)
    expect(backupFiles(fixture.backupDir)).toHaveLength(1)

    await expect(
      fixture.hardcore.requestDelete(HARDCORE_WORLD, HARDCORE_DELETE_PHRASE)
    ).rejects.toMatchObject({ code: 'world-deleted' })
    expect(backupFiles(fixture.backupDir)).toHaveLength(1)
  })

  it('purges expired worlds lazily before the world list', async () => {
    await fixture.endHardcoreWorld()
    await fixture.hardcore.requestDelete(HARDCORE_WORLD, HARDCORE_DELETE_PHRASE)

    fixture.advance(DAY)
    const list = await fixture.campaigns.listWorlds()

    expect(list.map((world) => world.id)).not.toContain(HARDCORE_WORLD)
    expect(fixture.storage.worlds.get(HARDCORE_WORLD)).toBeNull()
  })

  it('storage purge refuses a world that was not explicitly soft-deleted', () => {
    expect(() => fixture.storage.worlds.purgeWorld(HARDCORE_WORLD)).toThrow(
      StorageConflictError
    )
    expect(fixture.storage.worlds.get(HARDCORE_WORLD)?.status).toBe('active')
    expect(countRows(fixture.storage, 'chat_messages', 'campaign_id', HARDCORE_WORLD)).toBe(2)
  })

  it('aborts the delete when the backup cannot be written', async () => {
    await fixture.endHardcoreWorld()
    const failing = createHardcoreService({
      storage: fixture.storage,
      now: () => new Date(START),
      createBackup: () => {
        throw new Error('disk is full')
      }
    } satisfies HardcoreServiceOptions)

    const failure = await failing
      .requestDelete(HARDCORE_WORLD, HARDCORE_DELETE_PHRASE)
      .catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(HardcoreServiceError)
    expect((failure as HardcoreServiceError).code).toBe('backup-failed')

    expect(fixture.storage.worlds.get(HARDCORE_WORLD)?.status).toBe('ended')
    expect(backupFiles(fixture.backupDir)).toHaveLength(0)
  })
})
