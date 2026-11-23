import Database from 'better-sqlite3'

import { createLegacyWorldConfig } from '../../src/shared/world'
import { migrate, openDatabase } from '../../src/storage'

/**
 * Synthetic canary. It exists only in main-only `npc_secrets` and the legacy
 * v1 bytes; it must never reach a snapshot, report, world config or hero
 * profile after the v3 migration.
 */
export const SECRET_MARKER = 'SECRET_MARKER_V3_MIGRATION_ONLY'

export const CREATED_AT = '2026-11-20T12:00:00.000Z'
export const SESSION_ID = 'session-phase-0'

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

/**
 * Builds a real v2 database: the v1 fixture is migrated with
 * `targetVersion: 2`, then v2-only rows (chat, quests, facts, memory) are
 * inserted before the caller migrates to v3.
 */
export function createV2Fixture(databasePath: string): Database.Database {
  const db = openDatabase(databasePath)
  db.exec(V1_SCHEMA)
  db.pragma('user_version = 1')

  db.prepare(
    `INSERT INTO journal (id, title, body, important, tags_json, session_id, created_at)
     VALUES (?, ?, ?, 1, ?, ?, ?)`
  ).run(
    'journal-1',
    'Ночь в таверне',
    'Партия познакомилась с Илирой.',
    '["tavern"]',
    SESSION_ID,
    CREATED_AT
  )

  db.prepare(
    `INSERT INTO npcs
       (id, name, role, faction, location, attitude, goals_json, fears_json,
        secrets_json, last_seen, notes, updated_at)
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
    SESSION_ID,
    'npc.upsert',
    JSON.stringify({
      note: 'visible-event',
      secrets: [SECRET_MARKER],
      nested: { keep: 'keep-event-nested' }
    }),
    CREATED_AT
  )

  const world = createLegacyWorldConfig()
  db.prepare(
    `INSERT INTO snapshots (id, session_id, seq, state_json, created_at)
     VALUES (?, ?, 1, ?, ?)`
  ).run(
    'snap-1',
    SESSION_ID,
    JSON.stringify({
      sessionId: SESSION_ID,
      world,
      character: {
        id: 'pc-liyel',
        name: 'Лиэль Ветрокрылая',
        gender: 'female',
        species: 'Elf',
        background: 'Noble',
        classes: [{ classId: 'fighter', level: 3 }],
        notes: 'Личные заметки героя.'
      },
      companions: [
        {
          sheet: {
            id: 'comp-dorna',
            name: 'Дорна Камневер',
            gender: 'female',
            species: 'Dwarf'
          },
          profile: {
            personality: 'Прямолинейная и верная.',
            goals: ['Защитить отряд'],
            loyalty: 1,
            controlMode: 'ai',
            tactics: 'support'
          }
        }
      ],
      // Legacy secret bytes; v2 must scrub them before v3 reads the snapshot.
      npcs: [{ id: 'npc-1', name: 'Илира', secrets: [SECRET_MARKER] }],
      nested: { keep: 'keep-snapshot-nested', secrets: ['nested-marker'] }
    }),
    CREATED_AT
  )

  db.prepare('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)').run(
    'activeSession',
    JSON.stringify(SESSION_ID),
    CREATED_AT
  )

  const version = migrate(db, { targetVersion: 2 })
  if (version !== 2) {
    throw new Error(`v2 fixture expected schema 2, got ${version}`)
  }

  const insertQuest = db.prepare(
    `INSERT INTO quests
       (id, campaign_id, stable_key, title, body, quest_status, importance,
        session_id, visibility, source, status, revision, created_at, updated_at)
     VALUES (?, 'campaign-legacy', ?, ?, '', 'active', 2, ?, 'player',
             'seed', 'active', 1, ?, ?)`
  )
  insertQuest.run('quest-1', 'quest:sun-disc', 'Вернуть Солнечный диск', SESSION_ID, CREATED_AT, CREATED_AT)

  const insertFact = db.prepare(
    `INSERT INTO campaign_facts
       (id, campaign_id, stable_key, kind, subject_key, predicate, value,
        object_key, thread_status, visibility, source, status, importance,
        revision, created_at, updated_at)
     VALUES (?, 'campaign-legacy', ?, 'location', 'olhovy-brod', 'state',
             'тревога', NULL, 'open', 'player', 'seed', 'active', 3, 1, ?, ?)`
  )
  insertFact.run('fact-1', 'fact:olhovy-brod:state', CREATED_AT, CREATED_AT)

  db.prepare(
    `INSERT INTO memory_records
       (id, campaign_id, type, stable_key, source, visibility, status,
        importance, revision, title, body, tags_json, created_at, updated_at)
     VALUES (?, 'campaign-legacy', 'journal', ?, 'player', 'player', 'active',
             4, 1, ?, ?, '[]', ?, ?)`
  ).run(
    'memory-1',
    'journal:night',
    'Ночь в таверне',
    'Партия познакомилась с Илирой.',
    CREATED_AT,
    CREATED_AT
  )

  db.prepare(
    `INSERT INTO session_chronicles
       (id, campaign_id, session_id, stable_key, summary, highlights_json,
        open_thread_keys_json, ended_at, previous_chronicle_id, visibility,
        source, status, importance, revision, created_at, updated_at)
     VALUES (?, 'campaign-legacy', ?, ?, ?, '[]', '[]', ?, NULL, 'player',
             'engine', 'active', 2, 1, ?, ?)`
  ).run(
    'chronicle-1',
    SESSION_ID,
    'chronicle:session-0',
    'Партия прибыла в Ольховый Брод.',
    CREATED_AT,
    CREATED_AT,
    CREATED_AT
  )

  db.prepare(
    `INSERT INTO chat_messages
       (id, campaign_id, session_id, role, text, addressed_json,
        suggestions_json, created_at, seq)
     VALUES (?, 'campaign-legacy', ?, 'player', ?, '[]', '[]', ?, 1)`
  ).run('chat-1', SESSION_ID, 'Я спрашиваю трактирщицу о диске.', CREATED_AT)

  // The legacy hero knows one revealed secret and one still-secret row.
  db.prepare(
    `UPDATE npc_secrets SET revealed_at = ?
     WHERE npc_id = 'npc-1' AND text = ?`
  ).run(CREATED_AT, SECRET_MARKER)

  return db
}

export function tableColumns(db: Database.Database, table: string): string[] {
  const quoted = `"${table.replace(/"/g, '""')}"`
  return db
    .prepare<[], { name: string }>(`PRAGMA table_info(${quoted})`)
    .all()
    .map((row) => row.name)
}

export function tableExists(db: Database.Database, table: string): boolean {
  const row = db
    .prepare<[string], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    )
    .get(table)
  return row !== undefined
}

export function count(db: Database.Database, table: string): number {
  const quoted = `"${table.replace(/"/g, '""')}"`
  return (
    db.prepare<[], { count: number }>(`SELECT count(*) AS count FROM ${quoted}`).get()
      ?.count ?? 0
  )
}
