import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CURRENT_SCHEMA_VERSION,
  LEGACY_CAMPAIGN_ID,
  MIGRATION_REPORT_SETTING_KEY,
  MIGRATION_VERSIONS,
  MigrationError,
  MigrationFutureVersionError,
  V2_STEP_IDS,
  getMigrationReport,
  migrate,
  openDatabase,
  rebuildMemoryFtsIndex
} from '../../src/storage'

/**
 * Synthetic marker only. It must never leak into snapshots, events, reports or
 * the public NPC contract. It is intentionally present only in the v1 fixture
 * and in the main-only npc_secrets rows created by the migration.
 */
const SECRET_MARKER = 'SECRET_MARKER_V2_MIGRATION_ONLY'

const V1_SCHEMA = `
  CREATE TABLE events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE NOT NULL,
    session_id TEXT,
    type TEXT NOT NULL,
    actor_id TEXT,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE snapshots (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    state_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE journal (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    important INTEGER NOT NULL DEFAULT 0,
    tags_json TEXT NOT NULL DEFAULT '[]',
    session_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE npcs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT '',
    faction TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    attitude INTEGER NOT NULL DEFAULT 0,
    goals_json TEXT NOT NULL DEFAULT '[]',
    fears_json TEXT NOT NULL DEFAULT '[]',
    secrets_json TEXT NOT NULL DEFAULT '[]',
    last_seen TEXT,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX idx_events_session_id ON events(session_id);
  CREATE INDEX idx_events_created_at ON events(created_at);
  CREATE INDEX idx_events_session_seq ON events(session_id, seq);
  CREATE INDEX idx_snapshots_session_seq ON snapshots(session_id, seq DESC);
  CREATE INDEX idx_journal_session_id ON journal(session_id);
  CREATE INDEX idx_journal_created_at ON journal(created_at);
  CREATE INDEX idx_journal_important ON journal(important);
  CREATE INDEX idx_npcs_name ON npcs(name);
`

const CREATED_AT = '2026-11-20T12:00:00.000Z'

describe('migration v2', () => {
  let directory: string
  let databasePath: string
  let db: Database.Database

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'dnd-migration-v2-'))
    databasePath = join(directory, 'game.db')
    db = createV1Fixture(databasePath)
  })

  afterEach(async () => {
    if (db !== undefined && db.open) {
      db.close()
    }
    await rm(directory, { recursive: true, force: true })
  })

  it('migrates v1 to v2, backfills campaigns and cleans legacy secrets', () => {
    const version = migrate(db, { targetVersion: 2 })

    expect(version).toBe(2)
    expect(CURRENT_SCHEMA_VERSION).toBe(4)
    expect(db.pragma('user_version', { simple: true })).toBe(2)

    const tables = listTables(db)
    expect(tables).toEqual(
      expect.arrayContaining([
        'campaigns',
        'campaign_state',
        'campaign_facts',
        'chat_messages',
        'combat_results',
        'events',
        'inventory_ledger',
        'journal',
        'memory_fts',
        'memory_proposals',
        'memory_records',
        'memory_revisions',
        'npc_secrets',
        'npcs',
        'quests',
        'scheduled_notifications',
        'session_chronicles',
        'settings',
        'snapshots',
        'trade_ledger',
        'trade_merchants',
        'trade_offers'
      ])
    )

    for (const table of ['events', 'snapshots', 'journal', 'npcs']) {
      expect(tableColumns(db, table)).toContain('campaign_id')
    }
    expect(tableColumns(db, 'journal')).toEqual(
      expect.arrayContaining([
        'stable_key',
        'source',
        'visibility',
        'importance',
        'status',
        'revision',
        'locked_fields_json',
        'deleted_by_player',
        'origin_directive_id',
        'updated_at'
      ])
    )
    expect(tableColumns(db, 'npcs')).toEqual(
      expect.arrayContaining([
        'stable_key',
        'source',
        'visibility',
        'importance',
        'status',
        'revision',
        'locked_fields_json',
        'deleted_by_player',
        'origin_directive_id'
      ])
    )

    const indexNames = listIndexes(db)
    expect(indexNames).toEqual(
      expect.arrayContaining([
        'idx_campaigns_status',
        'idx_chat_messages_campaign_seq',
        'idx_combat_results_campaign_created_at',
        'idx_events_campaign_created_at',
        'idx_inventory_ledger_kind_created_at',
        'idx_journal_campaign_created_at',
        'idx_journal_stable_key',
        'idx_memory_records_campaign_type_status',
        'idx_memory_revisions_record',
        'idx_npc_secrets_npc_id',
        'idx_npcs_campaign_updated_at',
        'idx_npcs_stable_key',
        'idx_scheduled_notifications_session_dedupe',
        'idx_scheduled_notifications_status_due_at',
        'idx_scheduled_notifications_status_due_game',
        'idx_snapshots_campaign_created_at',
        'idx_trade_ledger_campaign_created_at'
      ])
    )

    const legacyCampaign = db
      .prepare<[string], { id: string; status: string }>(
        'SELECT id, status FROM campaigns WHERE id = ?'
      )
      .get(LEGACY_CAMPAIGN_ID)
    expect(legacyCampaign).toEqual({ id: LEGACY_CAMPAIGN_ID, status: 'active' })

    const campaignState = db
      .prepare<[string], { status: string; stage: string; last_session_id: string }>(
        'SELECT status, stage, last_session_id FROM campaign_state WHERE campaign_id = ?'
      )
      .get(LEGACY_CAMPAIGN_ID)
    expect(campaignState).toEqual({
      status: 'active',
      stage: 'act-1',
      last_session_id: 'session-phase-0'
    })

    const backfilled = db
      .prepare<[string, string, string, string], { table_name: string; count: number }>(
        `SELECT 'events' AS table_name, count(*) AS count FROM events WHERE campaign_id <> ?
         UNION ALL
         SELECT 'snapshots', count(*) FROM snapshots WHERE campaign_id <> ?
         UNION ALL
         SELECT 'journal', count(*) FROM journal WHERE campaign_id <> ?
         UNION ALL
         SELECT 'npcs', count(*) FROM npcs WHERE campaign_id <> ?`
      )
      .all(LEGACY_CAMPAIGN_ID, LEGACY_CAMPAIGN_ID, LEGACY_CAMPAIGN_ID, LEGACY_CAMPAIGN_ID)
    expect(backfilled.every((row) => row.count === 0)).toBe(true)

    const secrets = db
      .prepare<[], { npc_id: string; text: string; visibility: string; source: string; revealed_at: string | null }>(
        'SELECT npc_id, text, visibility, source, revealed_at FROM npc_secrets ORDER BY id'
      )
      .all()
    expect(secrets).toHaveLength(2)
    expect(secrets.map((row) => row.text)).toEqual([SECRET_MARKER, 'Второй секрет'])
    expect(
      secrets.every(
        (row) =>
          row.npc_id === 'npc-1' &&
          row.visibility === 'secret' &&
          row.source === 'seed' &&
          row.revealed_at === null
      )
    ).toBe(true)

    const npcRow = db
      .prepare<[string], { secrets_json: string }>('SELECT secrets_json FROM npcs WHERE id = ?')
      .get('npc-1')
    expect(npcRow?.secrets_json).toBe('[]')

    const snapshotJson = db
      .prepare<[string], { state_json: string }>('SELECT state_json FROM snapshots WHERE id = ?')
      .get('snap-1')?.state_json
    expect(snapshotJson).toBeDefined()
    expect(snapshotJson).not.toContain(SECRET_MARKER)
    expect(snapshotJson).not.toContain('"secrets"')
    expect(snapshotJson).toContain('visible-snapshot')
    expect(snapshotJson).toContain('keep-nested')

    const eventJson = db
      .prepare<[string], { payload_json: string }>('SELECT payload_json FROM events WHERE id = ?')
      .get('evt-1')?.payload_json
    expect(eventJson).toBeDefined()
    expect(eventJson).not.toContain(SECRET_MARKER)
    expect(eventJson).not.toContain('"secrets"')
    expect(eventJson).toContain('visible-event')
    expect(eventJson).toContain('keep-event-nested')

    const report = getMigrationReport(db)
    expect(report).not.toBeNull()
    expect(report).toMatchObject({
      version: 2,
      integrityCheck: 'ok',
      legacyCampaignId: LEGACY_CAMPAIGN_ID
    })
    expect(report?.counts.npcSecrets).toBe(2)
    expect(report?.redactions).toMatchObject({
      npcSecretsMigrated: 2,
      snapshotRowsScrubbed: 1,
      eventRowsScrubbed: 1,
      snapshotSecretKeysRemoved: 2,
      eventSecretKeysRemoved: 2
    })
    expect(JSON.stringify(report)).not.toContain(SECRET_MARKER)

    expect(report?.backupPath).not.toBeNull()
    expect(report?.backupPath).toBeDefined()
    const backupPath = report?.backupPath ?? ''
    expect(existsSync(backupPath)).toBe(true)
    expect(basename(backupPath)).toMatch(/^game\.db\.bak-v2-/u)

    const backup = new Database(backupPath, { readonly: true, fileMustExist: true })
    try {
      expect(backup.pragma('user_version', { simple: true })).toBe(1)
    } finally {
      backup.close()
    }

    expect(db.pragma('foreign_key_check')).toEqual([])
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok')
  })

  it('is idempotent on repeated runs and does not create another backup', () => {
    migrate(db, { targetVersion: 2 })
    const firstReport = getMigrationReport(db)
    const backupsAfterFirst = listBackups(directory)

    expect(migrate(db, { targetVersion: 2 })).toBe(2)
    expect(migrate(db, { targetVersion: 2 })).toBe(2)

    expect(listBackups(directory)).toEqual(backupsAfterFirst)
    expect(getMigrationReport(db)).toEqual(firstReport)
    expect(
      db.prepare<[], { count: number }>('SELECT count(*) AS count FROM npc_secrets').get()?.count
    ).toBe(2)
  })

  it('rolls back on injected failure at every v2 step', () => {
    for (const step of V2_STEP_IDS) {
      let caught: unknown
      try {
        migrate(db, { failAtStep: step })
      } catch (error) {
        caught = error
      }

      expect(caught, `step ${step} should fail`).toBeInstanceOf(MigrationError)
      expect((caught as MigrationError).stepId).toBe(step)
      expect(db.pragma('user_version', { simple: true })).toBe(1)
      expect(tableExists(db, 'campaigns')).toBe(false)
      expect(tableExists(db, 'npc_secrets')).toBe(false)
      expect(getMigrationReport(db)).toBeNull()
      expect(
        db.prepare<[string], { secrets_json: string }>('SELECT secrets_json FROM npcs WHERE id = ?')
          .get('npc-1')?.secrets_json
      ).toBe(JSON.stringify([SECRET_MARKER, 'Второй секрет']))
      expect(
        db.prepare<[string], { title: string }>('SELECT title FROM journal WHERE id = ?')
          .get('journal-1')?.title
      ).toBe('Ночь в таверне')
    }

    expect(migrate(db, { targetVersion: 2 })).toBe(2)
    expect(tableExists(db, 'campaigns')).toBe(true)
    expect(
      db.prepare<[], { count: number }>('SELECT count(*) AS count FROM npc_secrets').get()?.count
    ).toBe(2)
  })

  it('rejects a future schema version without creating a backup', () => {
    db.pragma(`user_version = ${CURRENT_SCHEMA_VERSION + 1}`)

    let caught: unknown
    try {
      migrate(db)
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(MigrationFutureVersionError)
    expect(caught).toBeInstanceOf(MigrationError)
    expect((caught as Error).message).toMatch(/newer than supported/u)
    expect(db.pragma('user_version', { simple: true })).toBe(CURRENT_SCHEMA_VERSION + 1)
    expect(listBackups(directory)).toEqual([])
  })

  it('has exactly one v2 plan with unique step ids', () => {
    expect(MIGRATION_VERSIONS).toEqual([1, 2, 3, 4])
    expect(MIGRATION_VERSIONS.filter((version) => version === 2)).toHaveLength(1)
    expect(new Set(MIGRATION_VERSIONS).size).toBe(MIGRATION_VERSIONS.length)
    expect(CURRENT_SCHEMA_VERSION).toBe(4)
    expect(V2_STEP_IDS).toContain('finalize')
    expect(new Set(V2_STEP_IDS).size).toBe(V2_STEP_IDS.length)
  })

  it('migrates an empty v1 database and still creates the legacy campaign', () => {
    const emptyPath = join(directory, 'empty.db')
    const empty = openDatabase(emptyPath)
    try {
      empty.exec(V1_SCHEMA)
      empty.pragma('user_version = 1')
      expect(migrate(empty, { targetVersion: 2 })).toBe(2)
      expect(
        empty.prepare<[], { count: number }>('SELECT count(*) AS count FROM campaigns').get()?.count
      ).toBe(1)
      expect(
        empty.prepare<[], { count: number }>('SELECT count(*) AS count FROM campaign_state').get()
          ?.count
      ).toBe(1)
    } finally {
      empty.close()
    }
  })

  it('rebuilds the memory FTS index from memory_records', () => {
    migrate(db, { targetVersion: 2 })

    db.prepare(
      `INSERT INTO memory_records
         (id, type, stable_key, source, visibility, title, body, tags_json, created_at, updated_at)
       VALUES (?, 'fact', 'lore:dragon', 'seed', 'player', ?, ?, ?, ?, ?)`
    ).run('memory-1', 'Dragon hoard', 'Ancient dragon hoard beneath the keep', '["dragon"]', CREATED_AT, CREATED_AT)

    expect(searchFts(db, 'hoard')).toEqual([])
    rebuildMemoryFtsIndex(db)
    expect(searchFts(db, 'hoard')).toEqual(['memory-1'])
    expect(searchFts(db, 'dragon')).toEqual(['memory-1'])

    db.prepare(
      "UPDATE memory_records SET title = ?, body = ?, tags_json = '[]' WHERE id = ?"
    ).run('Quiet forest', 'A quiet forest with old pines', 'memory-1')
    rebuildMemoryFtsIndex(db)
    expect(searchFts(db, 'hoard')).toEqual([])
    expect(searchFts(db, 'forest')).toEqual(['memory-1'])

    db.prepare('DELETE FROM memory_fts').run()
    expect(searchFts(db, 'forest')).toEqual([])
    rebuildMemoryFtsIndex(db)
    expect(searchFts(db, 'forest')).toEqual(['memory-1'])

    db.prepare('DELETE FROM memory_records WHERE id = ?').run('memory-1')
    rebuildMemoryFtsIndex(db)
    expect(searchFts(db, 'forest')).toEqual([])
  })

  it('enforces v2 uniqueness constraints', () => {
    migrate(db, { targetVersion: 2 })

    const tradeLedger = db.prepare(
      `INSERT INTO trade_ledger
         (id, campaign_id, offer_id, merchant_id, direction, total_cp,
          wallet_after_json, merchant_gold_after, payload_json, created_at)
       VALUES (?, ?, ?, 'merchant-1', 'buy', 10, '{}', 90, '{}', ?)`
    )
    tradeLedger.run('trade-1', LEGACY_CAMPAIGN_ID, 'offer-1', CREATED_AT)
    expect(() => tradeLedger.run('trade-2', LEGACY_CAMPAIGN_ID, 'offer-1', CREATED_AT)).toThrow(
      /UNIQUE/u
    )

    const inventoryLedger = db.prepare(
      `INSERT INTO inventory_ledger
         (id, command_id, kind, item_id, before_json, after_json, reason, policy, created_at)
       VALUES (?, ?, 'inventory.break', 'item-1', '{}', '{}', 'test', 'confirm', ?)`
    )
    inventoryLedger.run('inv-1', 'command-1', CREATED_AT)
    expect(() => inventoryLedger.run('inv-2', 'command-1', CREATED_AT)).toThrow(/UNIQUE/u)

    const combatResults = db.prepare(
      `INSERT INTO combat_results
         (result_id, combat_id, campaign_id, outcome, payload_json, created_at)
       VALUES (?, ?, ?, 'victory', '{}', ?)`
    )
    combatResults.run('result-1', 'combat-1', LEGACY_CAMPAIGN_ID, CREATED_AT)
    expect(() =>
      combatResults.run('result-2', 'combat-1', LEGACY_CAMPAIGN_ID, CREATED_AT)
    ).toThrow(/UNIQUE/u)

    const memoryRecord = db.prepare(
      `INSERT INTO memory_records
         (id, campaign_id, type, stable_key, source, visibility, created_at, updated_at)
       VALUES (?, ?, 'fact', 'lore:duplicate', 'seed', 'player', ?, ?)`
    )
    memoryRecord.run('memory-a', LEGACY_CAMPAIGN_ID, CREATED_AT, CREATED_AT)
    expect(() =>
      memoryRecord.run('memory-b', LEGACY_CAMPAIGN_ID, CREATED_AT, CREATED_AT)
    ).toThrow(/UNIQUE/u)

    const chat = db.prepare(
      `INSERT INTO chat_messages
         (id, campaign_id, session_id, role, text, seq, created_at)
       VALUES (?, ?, 'session-1', 'user', 'hello', 1, ?)`
    )
    chat.run('chat-1', LEGACY_CAMPAIGN_ID, CREATED_AT)
    expect(() => chat.run('chat-2', LEGACY_CAMPAIGN_ID, CREATED_AT)).toThrow(/UNIQUE/u)

    expect(() =>
      db
        .prepare(
          `INSERT INTO npc_secrets
             (id, npc_id, campaign_id, text, visibility, source, created_at)
           VALUES ('secret-orphan', 'missing-npc', ?, 'x', 'secret', 'seed', ?)`
        )
        .run(LEGACY_CAMPAIGN_ID, CREATED_AT)
    ).toThrow(/FOREIGN KEY/u)
  })

  it('stores the v2 report under a single settings key', () => {
    migrate(db, { targetVersion: 2 })

    const rows = db
      .prepare<[string], { key: string }>('SELECT key FROM settings WHERE key = ?')
      .all(MIGRATION_REPORT_SETTING_KEY)
    expect(rows).toEqual([{ key: MIGRATION_REPORT_SETTING_KEY }])

    const report = getMigrationReport(db)
    expect(report).not.toBeNull()
    expect(report?.version).toBe(2)
  })
})

function createV1Fixture(path: string): Database.Database {
  const db = openDatabase(path)
  db.exec(V1_SCHEMA)
  db.pragma('user_version = 1')

  db.prepare(
    `INSERT INTO journal (id, title, body, important, tags_json, session_id, created_at)
     VALUES (?, ?, ?, 1, ?, ?, ?)`
  ).run('journal-1', 'Ночь в таверне', 'Партия познакомилась с Илирой.', '["tavern"]', 'session-phase-0', CREATED_AT)

  db.prepare(
    `INSERT INTO npcs
       (id, name, role, faction, location, attitude, goals_json, fears_json, secrets_json,
        last_seen, notes, updated_at)
     VALUES (?, ?, ?, '', ?, 2, ?, ?, ?, NULL, ?, ?)`
  ).run(
    'npc-1',
    'Илира',
    'трактирщица',
    'Медный котёл',
    '["сохранить таверну"]',
    '["пожар"]',
    JSON.stringify([SECRET_MARKER, 'Второй секрет']),
    'Говорит быстро.',
    CREATED_AT
  )

  db.prepare(
    `INSERT INTO events (id, session_id, type, actor_id, payload_json, created_at)
     VALUES (?, ?, ?, NULL, ?, ?)`
  ).run(
    'evt-1',
    'session-phase-0',
    'npc.upsert',
    JSON.stringify({
      note: 'visible-event',
      secrets: [SECRET_MARKER],
      nested: { keep: 'keep-event-nested', secrets: ['nested-marker'] }
    }),
    CREATED_AT
  )

  db.prepare(
    `INSERT INTO snapshots (id, session_id, seq, state_json, created_at)
     VALUES (?, ?, 1, ?, ?)`
  ).run(
    'snap-1',
    'session-phase-0',
    JSON.stringify({
      sessionId: 'session-phase-0',
      note: 'visible-snapshot',
      npcs: [{ id: 'npc-1', name: 'Илира', secrets: [SECRET_MARKER] }],
      nested: { keep: 'keep-nested', secrets: ['nested-marker'] }
    }),
    CREATED_AT
  )

  db.prepare('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)').run(
    'activeSession',
    JSON.stringify('session-phase-0'),
    CREATED_AT
  )

  return db
}

function listTables(db: Database.Database): string[] {
  return db
    .prepare<[], { name: string }>(
      `SELECT name FROM sqlite_master
       WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%'
         AND name NOT LIKE 'memory_fts_%'
       ORDER BY name`
    )
    .all()
    .map((row) => row.name)
}

function listIndexes(db: Database.Database): string[] {
  return db
    .prepare<[], { name: string }>(
      `SELECT name FROM sqlite_master
       WHERE type = 'index' AND name LIKE 'idx_%'
       ORDER BY name`
    )
    .all()
    .map((row) => row.name)
}

function tableColumns(db: Database.Database, table: string): string[] {
  const quoted = `"${table.replace(/"/g, '""')}"`
  return db
    .prepare<[], { name: string }>(`PRAGMA table_info(${quoted})`)
    .all()
    .map((row) => row.name)
}

function tableExists(db: Database.Database, table: string): boolean {
  const row = db
    .prepare<[string], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    )
    .get(table)
  return row !== undefined
}

function listBackups(directory: string): string[] {
  return readdirSync(directory)
    .filter((name) => name.includes('.bak-v2-'))
    .sort()
}

function searchFts(db: Database.Database, query: string): string[] {
  return db
    .prepare<[string], { record_id: string }>(
      'SELECT record_id FROM memory_fts WHERE memory_fts MATCH ? ORDER BY record_id'
    )
    .all(query)
    .map((row) => row.record_id)
}
