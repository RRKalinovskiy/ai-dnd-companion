import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CURRENT_SCHEMA_VERSION,
  createStorage,
  migrate,
  openDatabase
} from '../../src/storage'

describe('storage migrations', () => {
  it('applies the schema once and is idempotent', () => {
    const db = openDatabase(':memory:')
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(0)

      expect(migrate(db)).toBe(CURRENT_SCHEMA_VERSION)
      expect(migrate(db)).toBe(CURRENT_SCHEMA_VERSION)
      expect(db.pragma('user_version', { simple: true })).toBe(CURRENT_SCHEMA_VERSION)

      const tables = db
        .prepare<[], { name: string }>(
          `SELECT name FROM sqlite_master
           WHERE type = 'table'
             AND name NOT LIKE 'sqlite_%'
             AND name NOT LIKE 'memory_fts_%'
           ORDER BY name`
        )
        .all()
        .map((row) => row.name)

      expect(tables).toEqual([
        'campaign_facts',
        'campaign_state',
        'campaigns',
        'chat_messages',
        'combat_results',
        'companies',
        'companions',
        'events',
        'hero_npc_knowledge',
        'hero_npc_revelations',
        'heroes',
        'inventory_ledger',
        'journal',
        'map_edges',
        'map_merchants',
        'map_nodes',
        'map_templates',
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
        'trade_offers',
        'world_maps',
        'world_recaps'
      ])

      const indexes = db
        .prepare<[], { name: string }>(
          `SELECT name FROM sqlite_master
           WHERE type = 'index' AND name LIKE 'idx_%'
           ORDER BY name`
        )
        .all()
        .map((row) => row.name)

      expect(indexes).toEqual(
        expect.arrayContaining([
          'idx_campaigns_active_hero',
          'idx_campaigns_archived_at',
          'idx_campaigns_status',
          'idx_chat_messages_campaign_created_at',
          'idx_chat_messages_campaign_seq',
          'idx_combat_results_campaign_created_at',
          'idx_companies_hero',
          'idx_companies_world',
          'idx_companions_company',
          'idx_companions_hero',
          'idx_companions_world',
          'idx_events_campaign_created_at',
          'idx_events_campaign_hero_seq',
          'idx_events_created_at',
          'idx_events_session_id',
          'idx_events_session_seq',
          'idx_hero_npc_knowledge_npc',
          'idx_hero_npc_knowledge_world',
          'idx_hero_npc_revelations_secret',
          'idx_heroes_one_active_per_world',
          'idx_heroes_predecessor',
          'idx_heroes_world_status',
          'idx_inventory_ledger_kind_created_at',
          'idx_journal_campaign_created_at',
          'idx_journal_created_at',
          'idx_journal_hero_created_at',
          'idx_journal_important',
          'idx_journal_origin_hero',
          'idx_journal_session_id',
          'idx_memory_records_campaign_type_status',
          'idx_memory_records_hero_type_status',
          'idx_memory_revisions_record',
          'idx_npc_secrets_npc_id',
          'idx_npcs_campaign_updated_at',
          'idx_npcs_name',
          'idx_npcs_stable_key',
          'idx_scheduled_notifications_session_dedupe',
          'idx_scheduled_notifications_status_due_at',
          'idx_scheduled_notifications_status_due_game',
          'idx_snapshots_campaign_created_at',
          'idx_snapshots_campaign_seq',
          'idx_snapshots_session_seq',
          'idx_trade_ledger_campaign_created_at',
          'idx_world_recaps_world_created_at'
        ])
      )
    } finally {
      db.close()
    }
  })

  it('configures WAL, foreign keys and busy timeout', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dnd-storage-'))
    const db = openDatabase(join(directory, 'app.db'))
    try {
      expect(db.pragma('journal_mode', { simple: true })).toBe('wal')
      expect(db.pragma('foreign_keys', { simple: true })).toBe(1)
      expect(db.pragma('busy_timeout', { simple: true })).toBe(5000)
    } finally {
      db.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('refuses a schema version newer than the app supports', () => {
    const db = openDatabase(':memory:')
    try {
      db.pragma(`user_version = ${CURRENT_SCHEMA_VERSION + 1}`)
      expect(() => migrate(db)).toThrow(/newer than supported/)
    } finally {
      db.close()
    }
  })

  it('createStorage migrates the database and closes idempotently', () => {
    const storage = createStorage(':memory:')
    expect(storage.db.pragma('user_version', { simple: true })).toBe(CURRENT_SCHEMA_VERSION)

    storage.close()
    storage.close()
    expect(storage.db.open).toBe(false)
  })

  it('rejects an empty database path', () => {
    expect(() => openDatabase('   ')).toThrow(/path must not be empty/)
  })
})
