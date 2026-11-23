import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createStorage,
  StorageCorruptionError,
  type Storage
} from '../../src/storage'

describe('journal repository', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createStorage(':memory:')
  })

  afterEach(() => {
    storage.close()
  })

  it('adds entries with generated id and defaults', () => {
    const entry = storage.journal.add({
      title: 'Ночь в таверне',
      body: 'Партия познакомилась с Илирой.',
      important: true,
      tags: ['tavern', 'ilyra']
    })

    expect(entry.id.length).toBeGreaterThan(0)
    expect(entry.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(entry.important).toBe(true)
    expect(entry.tags).toEqual(['tavern', 'ilyra'])
    expect(entry.sessionId).toBeUndefined()
    expect(storage.journal.list()).toEqual([entry])
  })

  it('stores entries per session and filters the list', () => {
    storage.journal.add(
      { title: 'A', body: 'session one', important: false, tags: [] },
      'session-1'
    )
    storage.journal.add(
      { title: 'B', body: 'session two', important: false, tags: [] },
      'session-2'
    )
    storage.journal.add({ title: 'C', body: 'no session', important: false, tags: [] })

    expect(storage.journal.list()).toHaveLength(3)
    expect(storage.journal.list('session-1').map((entry) => entry.title)).toEqual(['A'])
    expect(storage.journal.list('session-2').map((entry) => entry.title)).toEqual(['B'])
    expect(storage.journal.list('missing')).toEqual([])
  })

  it('prefers an explicit session id over the input field', () => {
    const entry = storage.journal.add(
      {
        title: 'Override',
        body: 'explicit argument wins',
        important: false,
        tags: [],
        sessionId: 'from-input'
      },
      'from-argument'
    )

    expect(entry.sessionId).toBe('from-argument')
    expect(storage.journal.list('from-input')).toEqual([])
  })

  it('toggles important and returns null for an unknown id', () => {
    const entry = storage.journal.add({
      title: 'Тайник',
      body: 'Под кроватью.',
      important: false,
      tags: []
    })

    const important = storage.journal.toggleImportant(entry.id)
    expect(important?.important).toBe(true)
    expect(storage.journal.list()[0]?.important).toBe(true)

    const normal = storage.journal.toggleImportant(entry.id)
    expect(normal?.important).toBe(false)
    expect(storage.journal.list()[0]?.important).toBe(false)

    expect(storage.journal.toggleImportant('missing-id')).toBeNull()
  })

  it('reports corrupt tags instead of returning a silent null', () => {
    const entry = storage.journal.add({
      title: 'Corrupt',
      body: 'tags are about to break',
      important: false,
      tags: []
    })

    storage.db
      .prepare<[string, string]>('UPDATE journal SET tags_json = ? WHERE id = ?')
      .run('{"not":"an array"}', entry.id)

    expect(() => storage.journal.list()).toThrow(StorageCorruptionError)
    expect(() => storage.journal.list()).toThrow(/tags_json/)
  })

  it('upserts a seeded entry by id without creating a duplicate', () => {
    const createdAt = new Date().toISOString()
    const seeded = {
      id: 'journal-seed',
      title: 'Пролог',
      body: 'Караван выехал на рассвете.',
      important: false,
      tags: ['prologue'],
      sessionId: 'session-1',
      createdAt
    }

    const inserted = storage.journal.upsert(seeded)
    expect(inserted.id).toBe('journal-seed')

    const updated = storage.journal.upsert({ ...seeded, important: true })
    expect(updated.id).toBe('journal-seed')
    expect(updated.important).toBe(true)
    expect(storage.journal.list()).toHaveLength(1)
  })
})
