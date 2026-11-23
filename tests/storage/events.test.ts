import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createStorage,
  StorageCorruptionError,
  type Storage
} from '../../src/storage'
import type { GameEvent } from '../../src/shared/contracts'

function makeEvent(id: string, type: string, payload: Record<string, unknown>): GameEvent {
  return {
    id,
    seq: 0,
    type,
    payload,
    timestamp: '2026-11-20T12:00:00.000Z'
  }
}

describe('event repository', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createStorage(':memory:')
  })

  afterEach(() => {
    storage.close()
  })

  it('appends events and lists them in storage-assigned seq order', () => {
    storage.events.append(makeEvent('evt-1', 'session.start', { note: 'start' }), 'session-1')
    storage.events.append(
      { ...makeEvent('evt-2', 'dice.roll', { total: 17 }), seq: 999, actorId: 'player' },
      'session-1'
    )
    storage.events.append(makeEvent('evt-3', 'session.start', {}), 'session-2')

    const events = storage.events.list('session-1')
    expect(events.map((event) => event.id)).toEqual(['evt-1', 'evt-2'])
    expect(events.map((event) => event.seq)).toEqual([1, 2])
    expect(events[0]?.payload).toEqual({ note: 'start' })
    expect(events[1]?.actorId).toBe('player')

    expect(storage.events.list('session-2').map((event) => event.id)).toEqual(['evt-3'])
    expect(storage.events.list('missing')).toEqual([])
  })

  it('lists events after a given seq', () => {
    storage.events.append(makeEvent('evt-1', 'session.start', {}), 'session-1')
    storage.events.append(makeEvent('evt-2', 'journal.add', {}), 'session-1')
    storage.events.append(makeEvent('evt-3', 'combat.start', {}), 'session-1')

    expect(storage.events.list('session-1', 1).map((event) => event.id)).toEqual([
      'evt-2',
      'evt-3'
    ])
    expect(storage.events.list('session-1', 3)).toEqual([])
  })

  it('rejects a duplicate event id', () => {
    storage.events.append(makeEvent('evt-1', 'session.start', {}), 'session-1')
    expect(() =>
      storage.events.append(makeEvent('evt-1', 'session.start', {}), 'session-1')
    ).toThrow(/UNIQUE constraint failed: events.id/)
  })

  it('reports corrupt event payloads', () => {
    storage.events.append(makeEvent('evt-1', 'session.start', {}), 'session-1')

    storage.db
      .prepare<[string, string]>('UPDATE events SET payload_json = ? WHERE id = ?')
      .run('[]', 'evt-1')

    expect(() => storage.events.list('session-1')).toThrow(StorageCorruptionError)
    expect(() => storage.events.list('session-1')).toThrow(/payload_json/)
  })
})
