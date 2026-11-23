import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  CampaignStateSchema,
  createLegacyWorldConfig,
  WorldConfigSchema,
  type WorldConfig,
  type WorldId
} from '../../src/shared/world'
import {
  StorageConflictError,
  StorageScopeError,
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

describe('world repositories', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createStorage(':memory:')
  })

  afterEach(() => {
    storage.close()
  })

  function seedWorlds(): void {
    storage.worlds.create({ config: worldConfig(WORLD_A, 'Мир А'), activate: true })
    storage.worlds.create({ config: worldConfig(WORLD_B, 'Мир Б') })
  }

  it('creates a world shell and exposes it through the registry', () => {
    seedWorlds()

    const worldA = storage.worlds.require(WORLD_A)
    expect(worldA.id).toBe(WORLD_A)
    expect(worldA.name).toBe('Мир А')
    expect(worldA.config.id).toBe(WORLD_A)
    expect(worldA.status).toBe('active')
    expect(worldA.activeHeroId).toBeNull()
    expect(worldA.archivedAt).toBeNull()

    expect(storage.worlds.get(WORLD_MISSING)).toBeNull()
    expect(storage.worlds.getActive()?.id).toBe(WORLD_A)

    const registry = storage.worlds.registry()
    expect(registry.activeWorldId).toBe(WORLD_A)
    expect(registry.worlds.map((entry) => entry.id)).toEqual(
      expect.arrayContaining([WORLD_A, WORLD_B])
    )
    expect(registry.worlds.find((entry) => entry.id === WORLD_A)?.heroes).toEqual([])

    expect(storage.worlds.list().map((world) => world.id)).toEqual(
      expect.arrayContaining([WORLD_A, WORLD_B])
    )
  })

  it('switches the active world in one transaction and keeps one active id', () => {
    seedWorlds()

    expect(storage.worlds.switchActive(WORLD_B).id).toBe(WORLD_B)
    expect(storage.worlds.getActive()?.id).toBe(WORLD_B)
    expect(storage.worlds.registry().activeWorldId).toBe(WORLD_B)

    storage.worlds.switchActive(WORLD_A)
    expect(storage.worlds.getActive()?.id).toBe(WORLD_A)

    const setting = storage.db
      .prepare<[string], { value_json: string }>(
        'SELECT value_json FROM settings WHERE key = ?'
      )
      .get('activeWorldId')
    expect(JSON.parse(setting?.value_json ?? 'null')).toBe(WORLD_A)

    expect(() => storage.worlds.switchActive(WORLD_MISSING as WorldId)).toThrow(
      StorageScopeError
    )
  })

  it('rejects archiving the active world and does not select archived worlds', () => {
    seedWorlds()

    expect(() => storage.worlds.archive(WORLD_A)).toThrow(StorageConflictError)
    expect(storage.worlds.getActive()?.id).toBe(WORLD_A)

    storage.worlds.switchActive(WORLD_B)
    const archived = storage.worlds.archive(WORLD_A)
    expect(archived.status).toBe('archived')
    expect(archived.archivedAt).not.toBeNull()
    expect(storage.worlds.get(WORLD_A)?.status).toBe('archived')
    expect(storage.worlds.getActive()?.id).toBe(WORLD_B)

    expect(() => storage.worlds.switchActive(WORLD_A)).toThrow(StorageConflictError)
    expect(storage.worlds.list().some((world) => world.id === WORLD_A)).toBe(true)
    expect(
      storage.worlds.list({ includeArchived: false }).some((world) => world.id === WORLD_A)
    ).toBe(false)

    const restored = storage.worlds.unarchive(WORLD_A)
    expect(restored.status).toBe('active')
    expect(restored.archivedAt).toBeNull()
    expect(storage.worlds.switchActive(WORLD_A).id).toBe(WORLD_A)
  })

  it('rejects duplicate ids and shells that cannot become active', () => {
    seedWorlds()

    expect(() =>
      storage.worlds.create({ config: worldConfig(WORLD_A, 'Дубль') })
    ).toThrow(StorageConflictError)

    const setupShell = CampaignStateSchema.parse({
      status: 'setup',
      stage: 'prologue',
      arcNumber: 1,
      milestones: [],
      deadline: { kind: 'milestones', remaining: 0 },
      ending: null,
      startedAt: '2026-11-21T00:00:00.000Z',
      lastSessionId: 'session-setup'
    })
    expect(() =>
      storage.worlds.create({
        config: worldConfig(WORLD_MISSING, 'Новый мир'),
        shell: setupShell,
        activate: true
      })
    ).toThrow(/active/u)
  })
})
