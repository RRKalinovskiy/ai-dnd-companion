import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createStorage,
  StorageCorruptionError,
  StorageValidationError,
  type Storage
} from '../../src/storage'

describe('settings repository', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createStorage(':memory:')
  })

  afterEach(() => {
    storage.close()
  })

  it('returns undefined for a missing key', () => {
    expect(storage.settings.get('ai')).toBeUndefined()
  })

  it('stores and reads JSON values', () => {
    storage.settings.set('ai', {
      providerId: 'opencode-go',
      model: 'deepseek-v4.1-flash',
      temperature: 0.7,
      headers: { 'X-Title': 'DnD' }
    })
    storage.settings.set('lastSession', ['session-1', 'session-2'])
    storage.settings.set('enabled', false)

    expect(storage.settings.get('ai')).toEqual({
      providerId: 'opencode-go',
      model: 'deepseek-v4.1-flash',
      temperature: 0.7,
      headers: { 'X-Title': 'DnD' }
    })
    expect(storage.settings.get('lastSession')).toEqual(['session-1', 'session-2'])
    expect(storage.settings.get('enabled')).toBe(false)
  })

  it('overwrites an existing key', () => {
    storage.settings.set('budget', { usd: 0.5 })
    storage.settings.set('budget', { usd: 0.15 })

    expect(storage.settings.get('budget')).toEqual({ usd: 0.15 })
  })

  it('rejects non-JSON values', () => {
    expect(() => storage.settings.set('undefined', undefined)).toThrow(StorageValidationError)

    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(() => storage.settings.set('cyclic', cyclic)).toThrow(StorageValidationError)
  })

  it('reports corrupt stored JSON', () => {
    storage.settings.set('ai', { model: 'test' })

    storage.db
      .prepare<[string]>("UPDATE settings SET value_json = '{broken' WHERE key = ?")
      .run('ai')

    expect(() => storage.settings.get('ai')).toThrow(StorageCorruptionError)
    expect(() => storage.settings.get('ai')).toThrow(/value_json/)
  })
})
