import { describe, expect, it, vi } from 'vitest'

import type { HeroCardView } from '@shared/worldManagement'
import type { WorldSummaryView } from '@shared/worldIpc'

import {
  closeSuccessorDialog,
  createSuccessorAutoOpenState,
  finishSuccessorCreation,
  loadSuccessorPromptTarget,
  openSuccessorFromProposal,
  syncSuccessorAutoOpen,
  type SuccessorPromptTarget
} from '../../src/renderer/components/successorAutoOpenModel'

const HERO = '11111111-1111-4111-8111-111111111111'
const WORLD = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const TS = '2026-11-25T12:00:00.000Z'

function makeWorld(): WorldSummaryView {
  return {
    id: WORLD,
    name: 'Мир',
    genreId: 'heroic',
    toneId: 'hopeful',
    sessionLength: 'campaign',
    difficulty: 'balanced',
    hardcore: false,
    status: 'ending',
    isActive: true,
    activeHeroId: null,
    archivedAt: null,
    createdAt: TS,
    updatedAt: TS,
    lastPlayedAt: TS,
    heroCount: 1
  }
}

function makeHero(): HeroCardView {
  return {
    id: HERO,
    worldId: WORLD,
    name: 'Аэлита',
    gender: 'female',
    genderDisplay: 'female',
    species: 'Human',
    background: 'Folk hero',
    level: 5,
    classes: [{ classId: 'fighter', level: 5 }],
    status: 'dead',
    isActive: false,
    predecessorHeroId: null,
    company: null,
    createdAt: TS,
    updatedAt: TS,
    diedAt: TS
  }
}

function makeTarget(): SuccessorPromptTarget {
  return {
    state: {
      canCreate: true,
      heroId: HERO,
      heroName: 'Аэлита',
      hardcore: false,
      reason: 'ready'
    },
    world: makeWorld(),
    predecessor: makeHero()
  }
}

function makeApi(target: SuccessorPromptTarget | null) {
  return {
    game: {
      successorState: vi.fn(async () =>
        target === null
          ? {
              canCreate: false as const,
              heroId: null,
              heroName: null,
              hardcore: true,
              reason: 'hardcore' as const
            }
          : target.state
      )
    },
    worlds: { list: vi.fn(async () => (target === null ? [] : [target.world])) },
    heroes: {
      list: vi.fn(async () => (target === null ? [] : [target.predecessor]))
    }
  }
}

describe('successor auto-open model', () => {
  it('opens once per hero and never reopens automatically after cancel', () => {
    const first = syncSuccessorAutoOpen(createSuccessorAutoOpenState(), {
      heroId: HERO,
      canCreate: true
    })
    expect(first.open).toBe(true)
    expect(first.state.dialogHeroId).toBe(HERO)

    const second = syncSuccessorAutoOpen(first.state, {
      heroId: HERO,
      canCreate: true
    })
    expect(second.open).toBe(false)

    const cancelled = closeSuccessorDialog(second.state, HERO)
    expect(cancelled.dialogHeroId).toBeNull()
    expect(cancelled.dismissedHeroIds).toContain(HERO)

    const afterCancel = syncSuccessorAutoOpen(cancelled, {
      heroId: HERO,
      canCreate: true
    })
    expect(afterCancel.open).toBe(false)
    expect(afterCancel.state).toEqual(cancelled)
  })

  it('ignores a negative gate and keeps a dismissed hero closed for auto-open', () => {
    const closed = syncSuccessorAutoOpen(createSuccessorAutoOpenState(), {
      heroId: HERO,
      canCreate: false
    })
    expect(closed.open).toBe(false)
    expect(closed.state.dialogHeroId).toBeNull()
    expect(closed.state.autoOpenedHeroId).toBeNull()

    const dismissed = closeSuccessorDialog(createSuccessorAutoOpenState(), HERO)
    expect(
      syncSuccessorAutoOpen(dismissed, { heroId: HERO, canCreate: true }).open
    ).toBe(false)
  })

  it('lets the proposal card open the same dialog after a cancel', () => {
    const cancelled = closeSuccessorDialog(createSuccessorAutoOpenState(), HERO)
    const opened = openSuccessorFromProposal(cancelled, HERO)

    expect(opened.open).toBe(true)
    expect(opened.state.dialogHeroId).toBe(HERO)
    expect(opened.state.dismissedHeroIds).toContain(HERO)
  })

  it('loads target data only for a positive canCreate state', async () => {
    const target = makeTarget()
    await expect(loadSuccessorPromptTarget(makeApi(target))).resolves.toMatchObject({
      predecessor: { id: HERO },
      world: { id: WORLD }
    })
    await expect(loadSuccessorPromptTarget(makeApi(null))).resolves.toBeNull()
  })

  it('closes after success, then reloads the store once', async () => {
    const opened = syncSuccessorAutoOpen(createSuccessorAutoOpenState(), {
      heroId: HERO,
      canCreate: true
    })
    const reload = vi.fn(async () => undefined)

    const next = await finishSuccessorCreation(opened.state, reload)

    expect(reload).toHaveBeenCalledTimes(1)
    expect(next.dialogHeroId).toBeNull()
    expect(next.dismissedHeroIds).toContain(HERO)
  })
})
