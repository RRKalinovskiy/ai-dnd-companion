import { describe, expect, it } from 'vitest'

import type { GameSnapshot } from '@shared/contracts'
import type { WorldSummaryView } from '@shared/worldIpc'
import { HeroCardSchema, type HeroCardView } from '@shared/worldManagement'
import type { WorldId } from '@shared/world'

import {
  NEW_GAME_HERO_STATUS_KEYS,
  NEW_GAME_MENU_PRESET,
  buildNewGameMenuModel,
  buildPresetWorldWizardDraft,
  heroSessionKey,
  isPlayableWorld,
  planNewGameMenuSelection
} from '../../src/renderer/components/newGameMenuModel'
import { isNewGameBlocked } from '../../src/renderer/components/newGameFlow'

const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301' as WorldId
const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1' as WorldId
const HERO_A1 = '11111111-1111-4111-8111-111111111111'
const HERO_A2 = '22222222-2222-4222-8222-222222222222'
const HERO_B1 = '33333333-3333-4333-8333-333333333333'

function makeWorld(
  id: WorldId,
  name: string,
  options: { active?: boolean; status?: WorldSummaryView['status'] } = {}
): WorldSummaryView {
  return {
    id,
    name,
    genreId: 'heroic',
    toneId: 'hopeful',
    sessionLength: 'campaign',
    difficulty: 'balanced',
    hardcore: false,
    status: options.status ?? 'active',
    isActive: options.active ?? false,
    activeHeroId: null,
    archivedAt: null,
    createdAt: '2026-11-25T12:00:00.000Z',
    updatedAt: '2026-11-25T12:00:00.000Z',
    lastPlayedAt: '2026-11-25T12:00:00.000Z',
    heroCount: 0
  }
}

function makeHero(
  id: string,
  worldId: WorldId,
  options: {
    name: string
    active?: boolean
    status?: HeroCardView['status']
    species?: string
    background?: string
    classes?: HeroCardView['classes']
  }
): HeroCardView {
  const gender = 'female'
  return HeroCardSchema.parse({
    id,
    worldId,
    name: options.name,
    gender,
    genderDisplay: 'female',
    species: options.species ?? 'Elf',
    background: options.background ?? 'Entertainer',
    level: 9,
    classes: options.classes ?? [{ classId: 'bard', level: 9 }],
    status: options.status ?? (options.active === true ? 'active' : 'draft'),
    isActive: options.active ?? false,
    predecessorHeroId: null,
    company: null,
    createdAt: '2026-11-25T12:00:00.000Z',
    updatedAt: '2026-11-25T12:00:00.000Z',
    diedAt: null
  })
}

describe('new game menu preset', () => {
  it('authored standard preset has the requested world settings and no seed', () => {
    expect(NEW_GAME_MENU_PRESET.labelKey).toBe('newGame.menu.preset.standard')
    expect(NEW_GAME_MENU_PRESET.draft).toMatchObject({
      genreId: 'heroic',
      toneId: 'hopeful',
      sessionLength: 'campaign',
      difficulty: 'balanced',
      goal: { kind: 'preset', presetId: 'avert-catastrophe' }
    })
    expect(NEW_GAME_MENU_PRESET.draft).not.toHaveProperty('seed')
  })

  it('prefills the wizard only with authored settings', () => {
    const draft = buildPresetWorldWizardDraft()

    expect(draft.genreId).toBe('heroic')
    expect(draft.toneId).toBe('hopeful')
    expect(draft.sessionLength).toBe('campaign')
    expect(draft.difficulty).toBe('balanced')
    expect(draft.goalKind).toBe('preset')
    expect(draft.goalPresetId).toBe('avert-catastrophe')
    expect(draft.name).toBe('')
    expect(draft.region).toBe('')
    expect(draft).not.toHaveProperty('seed')
  })
})

describe('new game menu hero grouping', () => {
  it('groups heroes by world, active world first, and keeps active markers', () => {
    const model = buildNewGameMenuModel(
      [
        makeHero(HERO_A1, WORLD_A, {
          name: 'Аэлита',
          active: true,
          species: 'Shadow Elf',
          background: 'Entertainer'
        }),
        makeHero(HERO_B1, WORLD_B, { name: 'Вейла' }),
        makeHero(HERO_A2, WORLD_A, { name: 'Бран' })
      ],
      [
        makeWorld(WORLD_A, 'Мир А', { active: true }),
        makeWorld(WORLD_B, 'Мир Б')
      ]
    )

    expect(model.groups.map((group) => group.worldId)).toEqual([WORLD_A, WORLD_B])
    expect(model.groups[0]?.cards.map((card) => card.hero.name)).toEqual([
      'Аэлита',
      'Бран'
    ])
    expect(model.showWorldBadge).toBe(true)
    expect(model.cards.find((card) => card.hero.id === HERO_A1)?.isActiveHero).toBe(true)
    expect(
      model.cards.find((card) => card.hero.id === HERO_A1)?.classLine
    ).toBe('Bard 9')
    expect(model.activeWorldId).toBe(WORLD_A)
    expect(model.totalHeroCount).toBe(3)
  })

  it('searches name, species, background, class and world name', () => {
    const heroes = [
      makeHero(HERO_A1, WORLD_A, {
        name: 'Аэлита',
        active: true,
        species: 'Shadow Elf',
        background: 'Entertainer',
        classes: [{ classId: 'bard', level: 9 }]
      }),
      makeHero(HERO_B1, WORLD_B, {
        name: 'Грим',
        species: 'Dwarf',
        background: 'Soldier',
        classes: [{ classId: 'fighter', level: 4 }]
      })
    ]
    const worlds = [makeWorld(WORLD_A, 'Мир А', { active: true }), makeWorld(WORLD_B, 'Мир Б')]

    expect(
      buildNewGameMenuModel(heroes, worlds, { query: 'entertainer' }).cards.map(
        (card) => card.hero.id
      )
    ).toEqual([HERO_A1])
    expect(
      buildNewGameMenuModel(heroes, worlds, { query: 'мир б' }).cards.map(
        (card) => card.hero.id
      )
    ).toEqual([HERO_B1])
    expect(
      buildNewGameMenuModel(heroes, worlds, { query: 'fighter' }).cards.map(
        (card) => card.hero.id
      )
    ).toEqual([HERO_B1])
    expect(buildNewGameMenuModel(heroes, worlds, { query: 'нет никого' }).noMatches).toBe(
      true
    )
  })

  it('reports an empty world list separately from an empty search', () => {
    const empty = buildNewGameMenuModel([], [makeWorld(WORLD_A, 'Мир А', { active: true })])
    expect(empty.isEmpty).toBe(true)
    expect(empty.noMatches).toBe(false)

    const hero = makeHero(HERO_A1, WORLD_A, { name: 'Аэлита' })
    const noMatch = buildNewGameMenuModel([hero], [makeWorld(WORLD_A, 'Мир А', { active: true })], {
      query: 'zzz'
    })
    expect(noMatch.isEmpty).toBe(false)
    expect(noMatch.noMatches).toBe(true)
    expect(noMatch.visibleHeroCount).toBe(0)
  })

  it('hides archived and ended worlds from the browsable list', () => {
    expect(isPlayableWorld(makeWorld(WORLD_A, 'Активный', { active: true }))).toBe(true)
    expect(isPlayableWorld(makeWorld(WORLD_A, 'Архив', { status: 'archived' }))).toBe(false)
    expect(isPlayableWorld(makeWorld(WORLD_A, 'Финал', { status: 'ended' }))).toBe(false)
  })
})

describe('new game menu selection', () => {
  const hero = makeHero(HERO_A1, WORLD_A, { name: 'Аэлита', active: true })
  const world = makeWorld(WORLD_A, 'Мир А', { active: true })

  it('continues a hero with a saved session', () => {
    const card = buildNewGameMenuModel([hero], [world]).cards[0]
    expect(card).toBeDefined()
    if (card === undefined) return

    expect(card.canContinue).toBe(true)
    expect(card.sessionUnavailable).toBe(false)
    expect(planNewGameMenuSelection(card)).toEqual({
      kind: 'continue',
      request: { worldId: WORLD_A, heroId: HERO_A1 }
    })
  })

  it('disables a hero whose session was not found and explains why', () => {
    const unavailable = new Set([heroSessionKey(WORLD_A, HERO_A1)])
    const card = buildNewGameMenuModel([hero], [world], {
      unavailableSessionKeys: unavailable
    }).cards[0]
    expect(card).toBeDefined()
    if (card === undefined) return

    expect(card.sessionUnavailable).toBe(true)
    expect(card.canContinue).toBe(false)
    expect(card.hintKey).toBe('newGame.menu.hero.noSession')
    expect(planNewGameMenuSelection(card)).toEqual({
      kind: 'blocked',
      hintKey: 'newGame.menu.hero.noSession'
    })
    expect(NEW_GAME_HERO_STATUS_KEYS[hero.status]).toBe('newGame.menu.hero.status.active')
  })

  it('does not offer a terminal hero even when its last session exists', () => {
    const dead = makeHero(HERO_A1, WORLD_A, { name: 'Пала', status: 'dead' })
    const card = buildNewGameMenuModel([dead], [world]).cards[0]
    expect(card).toBeDefined()
    if (card === undefined) return

    expect(card.canContinue).toBe(false)
    expect(card.sessionUnavailable).toBe(false)
    expect(card.hintKey).toBe('newGame.menu.hero.deadHint')
    expect(planNewGameMenuSelection(card).kind).toBe('blocked')
  })
})

describe('new game combat guard', () => {
  it('blocks setup and active combat but not an ended encounter', () => {
    expect(isNewGameBlocked(null)).toBe(false)
    expect(isNewGameBlocked(undefined)).toBe(false)
    expect(isNewGameBlocked({ status: 'setup' } as GameSnapshot['combat'])).toBe(true)
    expect(isNewGameBlocked({ status: 'active' } as GameSnapshot['combat'])).toBe(true)
    expect(isNewGameBlocked({ status: 'ended' } as GameSnapshot['combat'])).toBe(false)
  })

  it('keeps the unknown/legacy combat shape blocked', () => {
    expect(isNewGameBlocked({} as GameSnapshot['combat'])).toBe(true)
  })
})
