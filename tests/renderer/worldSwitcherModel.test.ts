import { describe, expect, it } from 'vitest'

import { WorldSummarySchema, type WorldSummaryView } from '@shared/worldIpc'

import {
  buildWorldSwitcherModel,
  canArchiveWorld,
  canSwitchWorld,
  canUnarchiveWorld,
  describeWorldLastPlayed,
  formatWorldDate,
  sortWorlds,
  worldGenreText,
  worldStatusTone
} from '../../src/renderer/components/worldSwitcherModel'

const T0 = '2026-11-20T10:00:00.000Z'

const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1'
const WORLD_C = '7d3d3e8a-6f6b-4df0-8a0c-2a9a5f6a1b2c'
const WORLD_D = 'c1f0f9c2-6f5e-4a1b-9d3f-8e2b7a6c5d4e'
const WORLD_E = 'e9b7a6c5-4d3e-4f2a-8b1c-0d9e8f7a6b5c'

function makeWorld(overrides: Partial<WorldSummaryView> = {}): WorldSummaryView {
  return WorldSummarySchema.parse({
    id: WORLD_A,
    name: 'Ashen Crown',
    genreId: 'dark-fantasy',
    toneId: 'grim',
    sessionLength: 'campaign',
    difficulty: 'balanced',
    hardcore: false,
    status: 'active',
    isActive: false,
    activeHeroId: null,
    archivedAt: null,
    createdAt: T0,
    updatedAt: T0,
    lastPlayedAt: T0,
    heroCount: 0,
    ...overrides
  })
}

describe('world switcher sorting', () => {
  it('orders active first, then playable, archived and ended; newest first inside a rank', () => {
    const worlds = [
      makeWorld({
        id: WORLD_E,
        name: 'Ended',
        status: 'ended',
        lastPlayedAt: '2026-11-23T09:00:00.000Z'
      }),
      makeWorld({
        id: WORLD_C,
        name: 'Archived',
        status: 'archived',
        archivedAt: '2026-11-22T09:00:00.000Z',
        lastPlayedAt: '2026-11-22T09:00:00.000Z'
      }),
      makeWorld({
        id: WORLD_B,
        name: 'Older playable',
        status: 'active',
        lastPlayedAt: '2026-11-21T09:00:00.000Z'
      }),
      makeWorld({
        id: WORLD_A,
        name: 'Active',
        status: 'active',
        isActive: true,
        lastPlayedAt: '2026-11-19T09:00:00.000Z'
      }),
      makeWorld({
        id: WORLD_D,
        name: 'Newer playable',
        status: 'active',
        lastPlayedAt: '2026-11-22T09:00:00.000Z'
      })
    ]

    expect(sortWorlds(worlds).map((world) => world.id)).toEqual([
      WORLD_A,
      WORLD_D,
      WORLD_B,
      WORLD_C,
      WORLD_E
    ])
    // The caller's array is not mutated.
    expect(worlds[0]?.id).toBe(WORLD_E)
  })

  it('breaks ties by name and id deterministically', () => {
    const worlds = [
      makeWorld({ id: WORLD_C, name: 'beta', status: 'active' }),
      makeWorld({ id: WORLD_B, name: 'Alpha', status: 'active' }),
      makeWorld({ id: WORLD_A, name: 'alpha', status: 'active' })
    ]

    expect(sortWorlds(worlds).map((world) => world.id)).toEqual([
      WORLD_B,
      WORLD_A,
      WORLD_C
    ])
  })

  it('builds a model with the active marker and hides soft-deleted rows', () => {
    const worlds = [
      makeWorld({ id: WORLD_A, isActive: true }),
      makeWorld({ id: WORLD_B, status: 'active' }),
      makeWorld({ id: WORLD_C, status: 'deleted' })
    ]

    const model = buildWorldSwitcherModel(worlds, new Date('2026-11-20T10:05:00.000Z'))

    expect(model.cards).toHaveLength(2)
    expect(model.cards[0]?.world.id).toBe(WORLD_A)
    expect(model.cards[0]?.isActive).toBe(true)
    expect(model.activeWorld?.id).toBe(WORLD_A)
    expect(model.hiddenWorldCount).toBe(1)
    expect(model.hasWorlds).toBe(true)
    expect(model.isEmpty).toBe(false)
  })

  it('reports an empty registry', () => {
    const model = buildWorldSwitcherModel([])

    expect(model.cards).toEqual([])
    expect(model.activeWorld).toBeNull()
    expect(model.hasWorlds).toBe(false)
    expect(model.isEmpty).toBe(true)
    expect(model.hiddenWorldCount).toBe(0)
  })
})

describe('world switcher action rules', () => {
  it('never archives or switches the active world', () => {
    const active = makeWorld({ isActive: true })

    expect(canSwitchWorld(active)).toBe(false)
    expect(canArchiveWorld(active)).toBe(false)
    expect(canUnarchiveWorld(active)).toBe(false)
  })

  it('allows switching a playable world and archiving it in the same state', () => {
    for (const status of ['setup', 'active'] as const) {
      const world = makeWorld({ status })
      expect(canSwitchWorld(world)).toBe(true)
      expect(canArchiveWorld(world)).toBe(true)
      expect(canUnarchiveWorld(world)).toBe(false)
    }
  })

  it('keeps an ending world selectable but not archiveable', () => {
    const world = makeWorld({ status: 'ending' })

    expect(canSwitchWorld(world)).toBe(true)
    expect(canArchiveWorld(world)).toBe(false)
  })

  it('offers only unarchive for an archived world', () => {
    const world = makeWorld({ status: 'archived', archivedAt: T0 })

    expect(canSwitchWorld(world)).toBe(false)
    expect(canArchiveWorld(world)).toBe(false)
    expect(canUnarchiveWorld(world)).toBe(true)
  })

  it('treats ended and deleted worlds as read-only summaries', () => {
    for (const status of ['ended', 'deleted'] as const) {
      const world = makeWorld({ status })
      expect(canSwitchWorld(world)).toBe(false)
      expect(canArchiveWorld(world)).toBe(false)
      expect(canUnarchiveWorld(world)).toBe(false)
    }
  })

  it('maps lifecycle statuses to distinct badge tones', () => {
    expect(worldStatusTone('active')).toBe('success')
    expect(worldStatusTone('setup')).toBe('info')
    expect(worldStatusTone('ending')).toBe('warning')
    expect(worldStatusTone('archived')).toBe('muted')
    expect(worldStatusTone('ended')).toBe('muted')
    expect(worldStatusTone('deleted')).toBe('danger')
  })
})

describe('last played formatting', () => {
  const now = new Date('2026-11-23T12:00:00.000Z')

  it('describes recent activity relative to now', () => {
    expect(describeWorldLastPlayed('2026-11-23T11:59:30.000Z', now)).toEqual({
      kind: 'justNow'
    })
    expect(describeWorldLastPlayed('2026-11-23T11:55:00.000Z', now)).toEqual({
      kind: 'minutes',
      count: 5
    })
    expect(describeWorldLastPlayed('2026-11-23T09:00:00.000Z', now)).toEqual({
      kind: 'hours',
      count: 3
    })
    expect(describeWorldLastPlayed('2026-11-21T12:00:00.000Z', now)).toEqual({
      kind: 'days',
      count: 2
    })
  })

  it('treats a future timestamp as just now and invalid input as unknown', () => {
    expect(describeWorldLastPlayed('2026-11-24T12:00:00.000Z', now)).toEqual({
      kind: 'justNow'
    })
    expect(describeWorldLastPlayed('not-a-date', now)).toEqual({ kind: 'unknown' })
  })

  it('falls back to a date after a week', () => {
    expect(
      describeWorldLastPlayed('2026-11-01T12:00:00.000Z', now)
    ).toEqual({ kind: 'date', iso: '2026-11-01T12:00:00.000Z' })
  })

  it('formats a safe short date and rejects invalid input', () => {
    expect(formatWorldDate('not-a-date', 'en')).toBe('')
    const text = formatWorldDate('2026-11-23T12:00:00.000Z', 'en')
    expect(text).not.toBe('')
    expect(text).toContain('2026')
  })
})

describe('world genre text', () => {
  it('uses the mapped label for a known genre', () => {
    const world = makeWorld({ genreId: 'heroic' })

    expect(worldGenreText(world, (key) => key)).toBe('wizard.genre.heroic')
  })

  it('uses the custom genre when it is present and falls back when blank', () => {
    const custom = makeWorld({ genreId: 'custom', customGenre: '  Sword and sorcery  ' })
    expect(worldGenreText(custom, (key) => key)).toBe('Sword and sorcery')

    const blank = makeWorld({ genreId: 'custom', customGenre: '   ' })
    expect(worldGenreText(blank, (key) => key)).toBe('wizard.genre.custom')
  })
})
