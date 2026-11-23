import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createStorage,
  StorageCorruptionError,
  type Storage
} from '../../src/storage'
import type { NpcCardInput } from '../../src/shared/contracts'

const ILYRA: NpcCardInput = {
  name: 'Илира',
  role: 'трактирщица',
  faction: '',
  location: 'Медный котёл',
  goals: ['сохранить таверну'],
  fears: ['пожар'],
  notes: 'Говорит быстро.'
}

describe('npc repository', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createStorage(':memory:')
  })

  afterEach(() => {
    storage.close()
  })

  it('inserts a card and lists it', () => {
    const npc = storage.npcs.upsert(ILYRA)

    expect(npc.id.length).toBeGreaterThan(0)
    expect(npc).toEqual({ ...ILYRA, id: npc.id, attitude: 0 })
    expect(storage.npcs.list()).toEqual([npc])
  })

  it('updates an existing card by name without duplicating it', () => {
    const created = storage.npcs.upsert(ILYRA)

    const updated = storage.npcs.upsert({
      ...ILYRA,
      role: 'жрица',
      lastSeen: '2026-11-20T18:00:00.000Z'
    })

    expect(updated.id).toBe(created.id)
    expect(updated.role).toBe('жрица')
    // Attitude is engine-owned and is not part of the write contract.
    expect(updated.attitude).toBe(0)
    expect(updated.lastSeen).toBe('2026-11-20T18:00:00.000Z')
    expect(storage.npcs.list()).toHaveLength(1)
  })

  it('updates by an explicit id', () => {
    const created = storage.npcs.upsert({ ...ILYRA, id: 'npc-ilyra' })
    expect(created.id).toBe('npc-ilyra')

    const updated = storage.npcs.upsert({
      ...ILYRA,
      id: 'npc-ilyra',
      name: 'Илира Светлая',
      faction: 'Храм'
    })

    expect(updated.id).toBe('npc-ilyra')
    expect(updated.name).toBe('Илира Светлая')
    expect(storage.npcs.list()).toHaveLength(1)
  })

  it('lists cards sorted by name', () => {
    storage.npcs.upsert({ ...ILYRA, name: 'Борин' })
    storage.npcs.upsert({ ...ILYRA, name: 'Алиса' })

    expect(storage.npcs.list().map((npc) => npc.name)).toEqual(['Алиса', 'Борин'])
  })

  it('reports corrupt JSON fields instead of dropping the card', () => {
    const npc = storage.npcs.upsert(ILYRA)

    storage.db
      .prepare<[string, string]>('UPDATE npcs SET goals_json = ? WHERE id = ?')
      .run('not-json', npc.id)

    expect(() => storage.npcs.list()).toThrow(StorageCorruptionError)
    expect(() => storage.npcs.list()).toThrow(/goals_json/)
  })

  it('does not expose legacy secrets stored in the npcs table', () => {
    const npc = storage.npcs.upsert(ILYRA)
    const CANARY_SECRET = 'CANARY_NPC_SECRET_DO_NOT_SHIP'

    storage.db
      .prepare<[string, string]>('UPDATE npcs SET secrets_json = ? WHERE id = ?')
      .run(JSON.stringify([CANARY_SECRET]), npc.id)

    const listed = storage.npcs.list()[0]
    expect(listed).not.toHaveProperty('secrets')
    expect(JSON.stringify(listed)).not.toContain(CANARY_SECRET)
  })
})
