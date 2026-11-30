import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  LEGACY_CAMPAIGN_ID,
  LEGACY_HERO_ID,
  getMigrationV3Report,
  migrate
} from '../../src/storage'
import {
  SECRET_MARKER,
  count,
  createV2Fixture,
  tableColumns
} from './v3Fixture'

describe('migration v3 legacy mapping', () => {
  let directory: string
  let db: Database.Database

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'dnd-migration-v3-legacy-'))
    db = createV2Fixture(join(directory, 'game.db'))
  })

  afterEach(async () => {
    if (db !== undefined && db.open) {
      db.close()
    }
    await rm(directory, { recursive: true, force: true })
  })

  it('maps campaign-legacy to one world and hero-legacy without losing data', () => {
    const v2Counts = {
      journal: count(db, 'journal'),
      npcs: count(db, 'npcs'),
      quests: count(db, 'quests'),
      facts: count(db, 'campaign_facts'),
      memory: count(db, 'memory_records'),
      chronicles: count(db, 'session_chronicles'),
      chat: count(db, 'chat_messages'),
      events: count(db, 'events'),
      snapshots: count(db, 'snapshots')
    }

    expect(migrate(db)).toBe(4)

    expect(count(db, 'campaigns')).toBe(1)
    expect(count(db, 'heroes')).toBe(1)
    expect(count(db, 'companies')).toBe(1)

    const world = db
      .prepare<[], { id: string; active_hero_id: string; hardcore: number }>(
        'SELECT id, active_hero_id, hardcore FROM campaigns'
      )
      .get()
    expect(world).toEqual({
      id: LEGACY_CAMPAIGN_ID,
      active_hero_id: LEGACY_HERO_ID,
      hardcore: 0
    })

    const hero = db
      .prepare<[], {
        id: string
        world_id: string
        gender: string | null
        status: string
        predecessor_hero_id: string | null
      }>('SELECT id, world_id, gender, status, predecessor_hero_id FROM heroes')
      .get()
    expect(hero).toEqual({
      id: LEGACY_HERO_ID,
      world_id: LEGACY_CAMPAIGN_ID,
      gender: 'female',
      status: 'active',
      predecessor_hero_id: null
    })

    const personalScopes = db
      .prepare<[], { table_name: string; count: number }>(
        `SELECT 'journal' AS table_name, count(*) AS count FROM journal
           WHERE hero_id <> 'hero-legacy'
         UNION ALL
         SELECT 'quests', count(*) FROM quests WHERE hero_id <> 'hero-legacy'
         UNION ALL
         SELECT 'campaign_facts', count(*) FROM campaign_facts
           WHERE hero_id <> 'hero-legacy'
         UNION ALL
         SELECT 'session_chronicles', count(*) FROM session_chronicles
           WHERE hero_id <> 'hero-legacy'
         UNION ALL
         SELECT 'memory_records', count(*) FROM memory_records
           WHERE hero_id <> 'hero-legacy'`
      )
      .all()
    expect(personalScopes.every((row) => row.count === 0)).toBe(true)

    const knowledge = db
      .prepare<[], {
        hero_id: string
        npc_id: string
        attitude: number
        goals_json: string
        fears_json: string
        notes: string
      }>(
        `SELECT hero_id, npc_id, attitude, goals_json, fears_json, notes
         FROM hero_npc_knowledge`
      )
      .get()
    expect(knowledge).toMatchObject({
      hero_id: LEGACY_HERO_ID,
      npc_id: 'npc-1',
      attitude: 2,
      notes: 'Говорит быстро.'
    })
    expect(JSON.parse(knowledge?.goals_json ?? '[]')).toEqual(['сохранить таверну'])
    expect(JSON.parse(knowledge?.fears_json ?? '[]')).toEqual(['пожар'])

    const revelation = db
      .prepare<[], { hero_id: string; text: string }>(
        `SELECT r.hero_id, s.text
         FROM hero_npc_revelations r
         JOIN npc_secrets s ON s.id = r.secret_id`
      )
      .get()
    expect(revelation).toEqual({ hero_id: LEGACY_HERO_ID, text: SECRET_MARKER })
    expect(count(db, 'npc_secrets')).toBe(2)
    expect(count(db, 'hero_npc_revelations')).toBe(1)

    const companion = db
      .prepare<[], { id: string; hero_id: string; company_id: string }>(
        'SELECT id, hero_id, company_id FROM companions'
      )
      .get()
    expect(companion).toEqual({
      id: 'comp-dorna',
      hero_id: LEGACY_HERO_ID,
      company_id: 'company-legacy'
    })

    expect(tableColumns(db, 'chat_messages')).not.toContain('hero_id')
    const chat = db
      .prepare<[], { campaign_id: string; hero_id?: string }>(
        'SELECT campaign_id FROM chat_messages'
      )
      .all()
    expect(chat).toEqual([{ campaign_id: LEGACY_CAMPAIGN_ID }])

    expect(count(db, 'journal')).toBe(v2Counts.journal)
    expect(count(db, 'npcs')).toBe(v2Counts.npcs)
    expect(count(db, 'quests')).toBe(v2Counts.quests)
    expect(count(db, 'campaign_facts')).toBe(v2Counts.facts)
    expect(count(db, 'memory_records')).toBe(v2Counts.memory)
    expect(count(db, 'session_chronicles')).toBe(v2Counts.chronicles)
    expect(count(db, 'chat_messages')).toBe(v2Counts.chat)
    expect(count(db, 'events')).toBe(v2Counts.events)
    expect(count(db, 'snapshots')).toBe(v2Counts.snapshots)

    const reportJson = JSON.stringify(getMigrationV3Report(db))
    expect(reportJson).not.toContain(SECRET_MARKER)
    const worldConfigJson =
      db
        .prepare<[], { world_config_json: string }>(
          'SELECT world_config_json FROM campaigns'
        )
        .get()?.world_config_json ?? ''
    expect(worldConfigJson).not.toContain(SECRET_MARKER)
    const profileJson =
      db
        .prepare<[], { profile_json: string }>(
          'SELECT profile_json FROM heroes'
        )
        .get()?.profile_json ?? ''
    expect(profileJson).not.toContain(SECRET_MARKER)

    expect(db.pragma('foreign_key_check')).toEqual([])
  })
})
