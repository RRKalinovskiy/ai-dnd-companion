import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  createLegacyWorldConfig,
  WorldChatSchema,
  WorldConfigSchema,
  type WorldConfig,
  type WorldId
} from '../../src/shared/world'
import {
  StorageConflictError,
  StorageScopeError,
  StorageValidationError,
  createStorage,
  type Storage
} from '../../src/storage'

const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1'
const WORLD_MISSING = '1b645389-2473-4d33-8c19-4b4c7e1c8e11'

function worldConfig(id: WorldId, name: string): WorldConfig {
  return WorldConfigSchema.parse({
    ...createLegacyWorldConfig(),
    id,
    name
  })
}

describe('world chat and recap repositories', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createStorage(':memory:')
    storage.worlds.create({ config: worldConfig(WORLD_A, 'Мир А'), activate: true })
    storage.worlds.create({ config: worldConfig(WORLD_B, 'Мир Б') })
  })

  afterEach(() => {
    storage.close()
  })

  function append(worldId: WorldId, text: string, id?: string) {
    return storage.chat.append(worldId, {
      ...(id === undefined ? {} : { id }),
      sessionId: 'session-1',
      role: 'player',
      text
    })
  }

  it('keeps chat world-scoped with monotonic seq and no hero attribution', () => {
    const first = append(WORLD_A, 'Первый ход', 'chat-a-1')
    const second = append(WORLD_A, 'Второй ход')
    const third = append(WORLD_A, 'Третий ход')
    const other = append(WORLD_B, 'Чужой мир')

    expect([first.seq, second.seq, third.seq]).toEqual([1, 2, 3])
    expect(other.seq).toBe(1)
    expect(first.worldId).toBe(WORLD_A)
    expect('heroId' in first).toBe(false)

    expect(storage.chat.list(WORLD_A).map((message) => message.text)).toEqual([
      'Первый ход',
      'Второй ход',
      'Третий ход'
    ])
    const bMessages = storage.chat.list(WORLD_B)
    expect(bMessages).toHaveLength(1)
    expect(bMessages[0]?.text).toBe('Чужой мир')
    expect(bMessages.some((message) => message.text === 'Первый ход')).toBe(false)

    expect(storage.chat.latestSeq(WORLD_A)).toBe(3)
    expect(storage.chat.getBySeq(WORLD_A, 2)?.text).toBe('Второй ход')
    expect(storage.chat.getBySeq(WORLD_B, 2)).toBeNull()
  })

  it('is idempotent by message id and pages in ascending order', () => {
    const first = append(WORLD_A, 'Первый ход', 'chat-a-1')
    append(WORLD_A, 'Второй ход')
    append(WORLD_A, 'Третий ход')

    const repeated = append(WORLD_A, 'Другой текст', 'chat-a-1')
    expect(repeated.seq).toBe(first.seq)
    expect(repeated.text).toBe('Первый ход')
    expect(storage.chat.list(WORLD_A)).toHaveLength(3)

    expect(storage.chat.latest(WORLD_A, 2).map((message) => message.seq)).toEqual([2, 3])
    expect(storage.chat.page(WORLD_A, { limit: 2 }).map((message) => message.seq)).toEqual([
      2, 3
    ])
    expect(
      storage.chat.page(WORLD_A, { beforeSeq: 3, limit: 1 }).map((message) => message.seq)
    ).toEqual([2])
  })

  it('scopes every chat call to a known world', () => {
    expect(() => storage.chat.list(WORLD_MISSING as WorldId)).toThrow(StorageScopeError)
    expect(() => storage.chat.latest(WORLD_MISSING as WorldId)).toThrow(StorageScopeError)
    expect(() => storage.chat.latestSeq(WORLD_MISSING as WorldId)).toThrow(
      StorageScopeError
    )
    expect(() => storage.chat.page(WORLD_MISSING as WorldId)).toThrow(StorageScopeError)
    expect(() => storage.chat.getBySeq(WORLD_MISSING as WorldId, 1)).toThrow(
      StorageScopeError
    )
    expect(() =>
      storage.chat.append(WORLD_MISSING as WorldId, {
        sessionId: 'session-1',
        role: 'player',
        text: 'Некуда'
      })
    ).toThrow(StorageScopeError)
  })

  it('stores one recap per world and through_seq, returning the latest', () => {
    append(WORLD_A, 'Первый ход')
    append(WORLD_A, 'Второй ход')
    append(WORLD_A, 'Третий ход')

    const recapTwo = storage.worldRecaps.insert(WORLD_A, 2, 'Краткий пересказ.')
    expect(recapTwo.worldId).toBe(WORLD_A)
    expect(recapTwo.throughSeq).toBe(2)
    expect(storage.worldRecaps.latest(WORLD_A)?.throughSeq).toBe(2)

    const repeated = storage.worldRecaps.insert(WORLD_A, 2, 'Краткий пересказ.')
    expect(repeated.createdAt).toBe(recapTwo.createdAt)
    expect(() =>
      storage.worldRecaps.insert(WORLD_A, 2, 'Другой пересказ.')
    ).toThrow(StorageConflictError)

    storage.worldRecaps.insert(WORLD_A, 3, 'Полный пересказ.')
    expect(storage.worldRecaps.list(WORLD_A).map((recap) => recap.throughSeq)).toEqual([
      2, 3
    ])
    expect(storage.worldRecaps.latest(WORLD_A)?.throughSeq).toBe(3)

    expect(() => storage.worldRecaps.insert(WORLD_A, 4, 'Слишком далеко.')).toThrow(
      StorageValidationError
    )

    const chat = WorldChatSchema.parse({
      worldId: WORLD_A,
      messages: storage.chat.list(WORLD_A),
      recap: storage.worldRecaps.latest(WORLD_A),
      latestSeq: storage.chat.latestSeq(WORLD_A)
    })
    expect(chat.recap?.throughSeq).toBe(3)
  })

  it('purges messages and recaps for one world only', () => {
    append(WORLD_A, 'Первый ход')
    append(WORLD_A, 'Второй ход')
    append(WORLD_B, 'Чужой ход')
    storage.worldRecaps.insert(WORLD_A, 2, 'Пересказ А.')
    storage.worldRecaps.insert(WORLD_B, 1, 'Пересказ Б.')

    const purged = storage.chat.purge(WORLD_A)
    expect(purged).toEqual({ messages: 2, recaps: 1 })
    expect(storage.chat.list(WORLD_A)).toEqual([])
    expect(storage.worldRecaps.list(WORLD_A)).toEqual([])
    expect(storage.chat.latestSeq(WORLD_A)).toBe(0)

    expect(storage.chat.list(WORLD_B)).toHaveLength(1)
    expect(storage.worldRecaps.latest(WORLD_B)?.text).toBe('Пересказ Б.')
  })
})
