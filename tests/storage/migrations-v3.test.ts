import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { WorldConfigSchema } from '../../src/shared/world'
import {
  CURRENT_SCHEMA_VERSION,
  LEGACY_CAMPAIGN_ID,
  MIGRATION_V3_REPORT_SETTING_KEY,
  MIGRATION_VERSIONS,
  MigrationError,
  MigrationFutureVersionError,
  V3_STEP_IDS,
  getMigrationReport,
  getMigrationV3Report,
  migrate
} from '../../src/storage'
import {
  CREATED_AT,
  SECRET_MARKER,
  SESSION_ID,
  count,
  createV2Fixture,
  tableColumns,
  tableExists
} from './v3Fixture'

const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1'

describe('migration v3', () => {
  let directory: string
  let databasePath: string
  let db: Database.Database

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'dnd-migration-v3-'))
    databasePath = join(directory, 'game.db')
    db = createV2Fixture(databasePath)
  })

  afterEach(async () => {
    if (db !== undefined && db.open) {
      db.close()
    }
    await rm(directory, { recursive: true, force: true })
  })

  it('migrates v2 to v3 with worlds, heroes, scopes and no data loss', () => {
    const before = {
      journal: count(db, 'journal'),
      npcs: count(db, 'npcs'),
      chat: count(db, 'chat_messages'),
      events: count(db, 'events'),
      snapshots: count(db, 'snapshots'),
      quests: count(db, 'quests'),
      facts: count(db, 'campaign_facts'),
      memory: count(db, 'memory_records'),
      chronicles: count(db, 'session_chronicles')
    }

    expect(migrate(db)).toBe(4)
    expect(CURRENT_SCHEMA_VERSION).toBe(4)
    expect(db.pragma('user_version', { simple: true })).toBe(4)

    for (const table of [
      'heroes',
      'companies',
      'companions',
      'world_recaps',
      'hero_npc_knowledge',
      'hero_npc_revelations'
    ]) {
      expect(tableExists(db, table), `missing table ${table}`).toBe(true)
    }

    expect(tableColumns(db, 'campaigns')).toEqual(
      expect.arrayContaining([
        'world_config_json',
        'hardcore',
        'active_hero_id',
        'archived_at'
      ])
    )
    expect(tableColumns(db, 'heroes')).toEqual(
      expect.arrayContaining([
        'gender',
        'status',
        'profile_json',
        'predecessor_hero_id',
        'created_at',
        'updated_at'
      ])
    )
    expect(tableColumns(db, 'journal')).toEqual(
      expect.arrayContaining(['hero_id', 'origin_hero_id'])
    )
    expect(tableColumns(db, 'chat_messages')).not.toContain('hero_id')

    const campaign = db
      .prepare<[string], {
        name: string
        world_config_json: string
        hardcore: number
        active_hero_id: string
        archived_at: string | null
      }>(
        `SELECT name, world_config_json, hardcore, active_hero_id, archived_at
         FROM campaigns WHERE id = ?`
      )
      .get(LEGACY_CAMPAIGN_ID)
    expect(campaign).toBeDefined()
    expect(campaign?.hardcore).toBe(0)
    expect(campaign?.active_hero_id).toBe('hero-legacy')
    expect(campaign?.archived_at).toBeNull()
    const worldConfig = WorldConfigSchema.parse(JSON.parse(campaign?.world_config_json ?? '{}'))
    expect(worldConfig.id).toBe(LEGACY_CAMPAIGN_ID)
    expect(worldConfig.hardcore).toBe(false)

    const hero = db
      .prepare<[string], {
        id: string
        world_id: string
        name: string
        gender: string | null
        status: string
        profile_json: string
        predecessor_hero_id: string | null
      }>(
        `SELECT id, world_id, name, gender, status, profile_json,
                predecessor_hero_id
         FROM heroes WHERE id = ?`
      )
      .get('hero-legacy')
    expect(hero).toMatchObject({
      id: 'hero-legacy',
      world_id: LEGACY_CAMPAIGN_ID,
      name: 'Лиэль Ветрокрылая',
      gender: 'female',
      status: 'active',
      predecessor_hero_id: null
    })
    const profile = JSON.parse(hero?.profile_json ?? '{}') as Record<string, unknown>
    expect(profile.name).toBe('Лиэль Ветрокрылая')
    expect(profile.level).toBe(3)
    expect(profile.classes).toEqual([{ classId: 'fighter', level: 3 }])

    expect(count(db, 'companies')).toBe(1)
    const company = db
      .prepare<[], { id: string; world_id: string; hero_id: string }>(
        'SELECT id, world_id, hero_id FROM companies'
      )
      .get()
    expect(company).toEqual({
      id: 'company-legacy',
      world_id: LEGACY_CAMPAIGN_ID,
      hero_id: 'hero-legacy'
    })

    expect(count(db, 'companions')).toBe(1)
    const companion = db
      .prepare<[], {
        id: string
        company_id: string
        hero_id: string
        world_id: string
        source: string
        display_json: string
      }>(
        `SELECT id, company_id, hero_id, world_id, source, display_json
         FROM companions`
      )
      .get()
    expect(companion).toMatchObject({
      id: 'comp-dorna',
      company_id: 'company-legacy',
      hero_id: 'hero-legacy',
      world_id: LEGACY_CAMPAIGN_ID,
      source: 'legacy'
    })
    expect(JSON.parse(companion?.display_json ?? '{}')).toEqual({ name: 'Дорна Камневер' })

    for (const table of [
      'journal',
      'quests',
      'campaign_facts',
      'session_chronicles',
      'memory_records',
      'memory_proposals',
      'memory_revisions'
    ]) {
      const row = db
        .prepare<[], { count: number }>(
          `SELECT count(*) AS count FROM "${table}"
           WHERE hero_id IS NULL OR hero_id <> 'hero-legacy'`
        )
        .get()
      expect(row?.count, `${table} hero scope`).toBe(0)
    }
    expect(
      db
        .prepare<[], { count: number }>(
          `SELECT count(*) AS count FROM journal WHERE origin_hero_id IS NOT NULL`
        )
        .get()?.count
    ).toBe(0)

    const knowledge = db
      .prepare<[], {
        hero_id: string
        npc_id: string
        attitude: number
        notes: string
        goals_json: string
      }>(
        `SELECT hero_id, npc_id, attitude, notes, goals_json
         FROM hero_npc_knowledge`
      )
      .get()
    expect(knowledge).toMatchObject({
      hero_id: 'hero-legacy',
      npc_id: 'npc-1',
      attitude: 2,
      notes: 'Говорит быстро.'
    })
    expect(JSON.parse(knowledge?.goals_json ?? '[]')).toEqual(['сохранить таверну'])

    expect(count(db, 'hero_npc_revelations')).toBe(1)
    const revelation = db
      .prepare<[], { hero_id: string; secret_id: string; revealed_at: string }>(
        'SELECT hero_id, secret_id, revealed_at FROM hero_npc_revelations'
      )
      .get()
    expect(revelation?.hero_id).toBe('hero-legacy')
    expect(revelation?.revealed_at).toBe(CREATED_AT)

    expect(tableExists(db, 'world_recaps')).toBe(true)
    expect(count(db, 'world_recaps')).toBe(0)

    expect(count(db, 'journal')).toBe(before.journal)
    expect(count(db, 'npcs')).toBe(before.npcs)
    expect(count(db, 'chat_messages')).toBe(before.chat)
    expect(count(db, 'events')).toBe(before.events)
    expect(count(db, 'snapshots')).toBe(before.snapshots)
    expect(count(db, 'quests')).toBe(before.quests)
    expect(count(db, 'campaign_facts')).toBe(before.facts)
    expect(count(db, 'memory_records')).toBe(before.memory)
    expect(count(db, 'session_chronicles')).toBe(before.chronicles)

    const chat = db
      .prepare<[], { campaign_id: string; text: string }>(
        'SELECT campaign_id, text FROM chat_messages'
      )
      .get()
    expect(chat).toEqual({
      campaign_id: LEGACY_CAMPAIGN_ID,
      text: 'Я спрашиваю трактирщицу о диске.'
    })

    const activeWorld = db
      .prepare<[string], { value_json: string }>(
        'SELECT value_json FROM settings WHERE key = ?'
      )
      .get('activeWorldId')
    expect(activeWorld).toBeDefined()
    expect(JSON.parse(activeWorld?.value_json ?? 'null')).toBe(LEGACY_CAMPAIGN_ID)

    const report = getMigrationV3Report(db)
    expect(report).not.toBeNull()
    expect(report).toMatchObject({
      version: 3,
      integrityCheck: 'ok',
      legacyWorldId: LEGACY_CAMPAIGN_ID,
      legacyHeroId: 'hero-legacy',
      activeWorldId: LEGACY_CAMPAIGN_ID
    })
    expect(report?.counts).toMatchObject({
      worlds: 1,
      heroes: 1,
      companies: 1,
      companions: 1,
      worldRecaps: 0,
      npcKnowledge: 1,
      npcRevelations: 1,
      journal: before.journal,
      chatMessages: before.chat
    })
    expect(JSON.stringify(report)).not.toContain(SECRET_MARKER)
    expect(campaign?.world_config_json ?? '').not.toContain(SECRET_MARKER)
    expect(hero?.profile_json ?? '').not.toContain(SECRET_MARKER)
    expect(getMigrationReport(db)?.version).toBe(2)

    expect(report?.backupPath).not.toBeNull()
    expect(report?.backupPath).toBeDefined()
    const backupPath = report?.backupPath ?? ''
    expect(existsSync(backupPath)).toBe(true)
    expect(basename(backupPath)).toMatch(/^game\.db\.bak-v3-/u)

    const backup = new Database(backupPath, { readonly: true, fileMustExist: true })
    try {
      expect(backup.pragma('user_version', { simple: true })).toBe(2)
    } finally {
      backup.close()
    }

    expect(db.pragma('foreign_key_check')).toEqual([])
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok')
  })

  it('is idempotent on repeated runs and does not create another backup', () => {
    migrate(db)
    const firstReport = getMigrationV3Report(db)
    const backupsAfterFirst = listBackups(directory)

    expect(migrate(db)).toBe(4)
    expect(migrate(db)).toBe(4)

    expect(listBackups(directory)).toEqual(backupsAfterFirst)
    expect(getMigrationV3Report(db)).toEqual(firstReport)
    expect(count(db, 'heroes')).toBe(1)
    expect(count(db, 'companies')).toBe(1)
    expect(count(db, 'chat_messages')).toBe(1)
  })

  it('rolls back on injected failure at every v3 step', () => {
    for (const step of V3_STEP_IDS) {
      let caught: unknown
      try {
        migrate(db, { failAtStep: step })
      } catch (error) {
        caught = error
      }

      expect(caught, `step ${step} should fail`).toBeInstanceOf(MigrationError)
      expect((caught as MigrationError).stepId).toBe(step)
      expect(db.pragma('user_version', { simple: true })).toBe(2)
      expect(tableExists(db, 'heroes')).toBe(false)
      expect(tableExists(db, 'world_recaps')).toBe(false)
      expect(tableColumns(db, 'journal')).not.toContain('hero_id')
      expect(count(db, 'journal')).toBe(1)
      expect(count(db, 'chat_messages')).toBe(1)
      expect(getMigrationV3Report(db)).toBeNull()
      expect(
        db
          .prepare<[string], { title: string }>('SELECT title FROM journal WHERE id = ?')
          .get('journal-1')?.title
      ).toBe('Ночь в таверне')
    }

    expect(migrate(db)).toBe(4)
    expect(tableExists(db, 'heroes')).toBe(true)
    expect(count(db, 'heroes')).toBe(1)
  })

  it('rejects a future schema version without creating another backup', () => {
    migrate(db)
    const backupsBefore = listBackups(directory)
    db.pragma(`user_version = ${CURRENT_SCHEMA_VERSION + 1}`)

    let caught: unknown
    try {
      migrate(db)
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(MigrationFutureVersionError)
    expect(caught).toBeInstanceOf(MigrationError)
    expect(db.pragma('user_version', { simple: true })).toBe(CURRENT_SCHEMA_VERSION + 1)
    expect(listBackups(directory)).toEqual(backupsBefore)
  })

  it('enforces one active hero per world and nullable male/female gender', () => {
    migrate(db)

    const insertHero = db.prepare(
      `INSERT INTO heroes
         (id, world_id, name, gender, status, profile_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '{}', ?, ?)`
    )

    expect(() =>
      insertHero.run(
        'hero-second-active',
        LEGACY_CAMPAIGN_ID,
        'Второй',
        null,
        'active',
        CREATED_AT,
        CREATED_AT
      )
    ).toThrow(/UNIQUE/u)

    insertHero.run(
      'hero-dead',
      LEGACY_CAMPAIGN_ID,
      'Павший',
      null,
      'dead',
      CREATED_AT,
      CREATED_AT
    )
    expect(
      db
        .prepare<[], { count: number }>(
          `SELECT count(*) AS count FROM heroes WHERE status = 'active'`
        )
        .get()?.count
    ).toBe(1)

    expect(() =>
      insertHero.run(
        'hero-other-gender',
        LEGACY_CAMPAIGN_ID,
        'Неизвестный',
        'other',
        'draft',
        CREATED_AT,
        CREATED_AT
      )
    ).toThrow(/CHECK/u)

    insertHero.run(
      'hero-null-gender',
      LEGACY_CAMPAIGN_ID,
      'Без пола',
      null,
      'draft',
      CREATED_AT,
      CREATED_AT
    )
  })

  it('keeps chat world-scoped with no hero_id column', () => {
    migrate(db)

    db.prepare(
      `INSERT INTO campaigns (id, name, status, created_at, updated_at)
       VALUES (?, 'Второй мир', 'active', ?, ?)`
    ).run(WORLD_B, CREATED_AT, CREATED_AT)
    db.prepare(
      `INSERT INTO heroes
         (id, world_id, name, gender, status, profile_json, created_at, updated_at)
       VALUES ('hero-b', ?, 'Герой Б', 'male', 'active', '{}', ?, ?)`
    ).run(WORLD_B, CREATED_AT, CREATED_AT)

    db.prepare(
      `INSERT INTO chat_messages
         (id, campaign_id, session_id, role, text, created_at, seq)
       VALUES ('chat-b', ?, ?, 'player', 'Привет из мира Б', ?, 1)`
    ).run(WORLD_B, SESSION_ID, CREATED_AT)

    expect(count(db, 'chat_messages')).toBe(2)
    expect(tableColumns(db, 'chat_messages')).not.toContain('hero_id')
    expect(() =>
      db
        .prepare(
          `INSERT INTO chat_messages
             (id, campaign_id, session_id, role, text, created_at, seq)
           VALUES ('chat-duplicate-seq', ?, ?, 'player', 'Дубль', ?, 1)`
        )
        .run(LEGACY_CAMPAIGN_ID, SESSION_ID, CREATED_AT)
    ).toThrow(/UNIQUE/u)
  })

  it('keeps personal keys scoped to the owning hero', () => {
    migrate(db)

    db.prepare(
      `INSERT INTO campaigns (id, name, status, created_at, updated_at)
       VALUES (?, 'Второй мир', 'active', ?, ?)`
    ).run(WORLD_B, CREATED_AT, CREATED_AT)
    db.prepare(
      `INSERT INTO heroes
         (id, world_id, name, gender, status, profile_json, created_at, updated_at)
       VALUES ('hero-b', ?, 'Герой Б', 'male', 'active', '{}', ?, ?)`
    ).run(WORLD_B, CREATED_AT, CREATED_AT)

    const insertJournal = db.prepare(
      `INSERT INTO journal
         (id, campaign_id, hero_id, title, body, stable_key, created_at)
       VALUES (?, ?, ?, 'Запись', 'Текст', 'journal:shared-key', ?)`
    )
    insertJournal.run('journal-legacy-2', LEGACY_CAMPAIGN_ID, 'hero-legacy', CREATED_AT)
    insertJournal.run('journal-b-1', WORLD_B, 'hero-b', CREATED_AT)

    expect(() =>
      insertJournal.run('journal-legacy-3', LEGACY_CAMPAIGN_ID, 'hero-legacy', CREATED_AT)
    ).toThrow(/UNIQUE/u)

    const insertMemory = db.prepare(
      `INSERT INTO memory_records
         (id, campaign_id, hero_id, type, stable_key, source, visibility,
          created_at, updated_at)
       VALUES (?, ?, ?, 'fact', 'fact:shared-key', 'seed', 'player', ?, ?)`
    )
    insertMemory.run('memory-legacy-2', LEGACY_CAMPAIGN_ID, 'hero-legacy', CREATED_AT, CREATED_AT)
    insertMemory.run('memory-b-1', WORLD_B, 'hero-b', CREATED_AT, CREATED_AT)
    expect(() =>
      insertMemory.run(
        'memory-legacy-3',
        LEGACY_CAMPAIGN_ID,
        'hero-legacy',
        CREATED_AT,
        CREATED_AT
      )
    ).toThrow(/UNIQUE/u)
  })

  it('scopes combat result idempotency to the world', () => {
    migrate(db)

    db.prepare(
      `INSERT INTO campaigns (id, name, status, created_at, updated_at)
       VALUES (?, 'Второй мир', 'active', ?, ?)`
    ).run(WORLD_B, CREATED_AT, CREATED_AT)

    const insertResult = db.prepare(
      `INSERT INTO combat_results
         (result_id, combat_id, campaign_id, outcome, payload_json, created_at)
       VALUES (?, ?, ?, 'victory', '{}', ?)`
    )
    insertResult.run('result-a', 'combat-shared', LEGACY_CAMPAIGN_ID, CREATED_AT)
    insertResult.run('result-b', 'combat-shared', WORLD_B, CREATED_AT)

    expect(() =>
      insertResult.run('result-c', 'combat-shared', LEGACY_CAMPAIGN_ID, CREATED_AT)
    ).toThrow(/UNIQUE/u)
  })

  it('stores recaps per world with unique through_seq and cascade delete', () => {
    migrate(db)

    const insertRecap = db.prepare(
      `INSERT INTO world_recaps (world_id, through_seq, text, created_at)
       VALUES (?, ?, ?, ?)`
    )
    insertRecap.run(LEGACY_CAMPAIGN_ID, 1, 'Краткий пересказ.', CREATED_AT)
    expect(() =>
      insertRecap.run(LEGACY_CAMPAIGN_ID, 1, 'Повтор.', CREATED_AT)
    ).toThrow(/UNIQUE|PRIMARY KEY/u)
    insertRecap.run(LEGACY_CAMPAIGN_ID, 2, 'Продолжение.', CREATED_AT)

    db.prepare('DELETE FROM campaigns WHERE id = ?').run(LEGACY_CAMPAIGN_ID)
    expect(count(db, 'world_recaps')).toBe(0)
    expect(count(db, 'chat_messages')).toBe(0)
    expect(count(db, 'heroes')).toBe(0)
  })

  it('has exactly one v3 plan and the expected report key', () => {
    expect(MIGRATION_VERSIONS).toEqual([1, 2, 3, 4])
    expect(new Set(MIGRATION_VERSIONS).size).toBe(MIGRATION_VERSIONS.length)
    expect(new Set(V3_STEP_IDS).size).toBe(V3_STEP_IDS.length)
    expect(V3_STEP_IDS).toContain('v3:finalize')
    expect(MIGRATION_V3_REPORT_SETTING_KEY).toBe('migration.v3.report')
  })
})

function listBackups(directory: string): string[] {
  return readdirSync(directory)
    .filter((name) => name.includes('.bak-v3-'))
    .sort()
}
