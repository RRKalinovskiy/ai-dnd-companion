import { describe, expect, it } from 'vitest'

import type { HeroCardView } from '@shared/worldManagement'
import { HeroCardSchema } from '@shared/worldManagement'

import {
  HERO_GENDER_LABEL_KEYS,
  HERO_STATUS_LABEL_KEYS,
  buildHeroSelectModel,
  canArchiveHero,
  canSwitchHero,
  describeHeroClasses,
  formatClassId,
  heroCompanyModel,
  heroStatusTone,
  isReadOnlyHero,
  sortHeroes
} from '../../src/renderer/components/heroSelectModel'

const T0 = '2026-11-20T10:00:00.000Z'

const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1'

const HERO_A1 = '11111111-1111-4111-8111-111111111111'
const HERO_A2 = '22222222-2222-4222-8222-222222222222'
const HERO_A3 = '33333333-3333-4333-8333-333333333333'
const HERO_A4 = '44444444-4444-4444-8444-444444444444'
const HERO_B1 = '55555555-5555-4555-8555-555555555555'

function makeHero(overrides: Partial<HeroCardView> = {}): HeroCardView {
  return HeroCardSchema.parse({
    id: HERO_A2,
    worldId: WORLD_A,
    name: 'Aelita',
    gender: 'female',
    genderDisplay: 'female',
    species: 'Human',
    background: 'Folk hero',
    level: 3,
    classes: [{ classId: 'fighter', level: 3 }],
    status: 'draft',
    isActive: false,
    predecessorHeroId: null,
    company: null,
    createdAt: T0,
    updatedAt: T0,
    diedAt: null,
    ...overrides
  })
}

function makeCompany(
  overrides: Partial<NonNullable<HeroCardView['company']>> = {}
): NonNullable<HeroCardView['company']> {
  return {
    id: 'company-a',
    name: 'Company',
    capacity: 4,
    status: 'active',
    activeCompanionCount: 0,
    totalCompanionCount: 0,
    ...overrides
  }
}

describe('hero roster sorting', () => {
  it('orders active, draft, dead and archived; newest first inside a rank', () => {
    const heroes = [
      makeHero({
        id: HERO_A4,
        name: 'Archived',
        status: 'archived',
        updatedAt: '2026-11-23T09:00:00.000Z'
      }),
      makeHero({
        id: HERO_A3,
        name: 'Dead',
        status: 'dead',
        diedAt: '2026-11-22T09:00:00.000Z',
        updatedAt: '2026-11-22T09:00:00.000Z'
      }),
      makeHero({
        id: HERO_A1,
        name: 'Active',
        status: 'active',
        isActive: true,
        updatedAt: '2026-11-19T09:00:00.000Z'
      }),
      makeHero({
        id: HERO_A2,
        name: 'Draft',
        status: 'draft',
        updatedAt: '2026-11-23T10:00:00.000Z'
      })
    ]

    expect(sortHeroes(heroes).map((hero) => hero.id)).toEqual([
      HERO_A1,
      HERO_A2,
      HERO_A3,
      HERO_A4
    ])
    // The caller's array is not mutated.
    expect(heroes[0]?.id).toBe(HERO_A4)
  })

  it('breaks ties by name and id', () => {
    const heroes = [
      makeHero({ id: HERO_A2, name: 'beta' }),
      makeHero({ id: HERO_A1, name: 'Alpha' })
    ]

    expect(sortHeroes(heroes).map((hero) => hero.id)).toEqual([HERO_A1, HERO_A2])
  })
})

describe('hero selection model', () => {
  it('keeps only the requested world, deduplicates ids and counts foreign cards', () => {
    const heroes = [
      makeHero({ id: HERO_A1, status: 'active', isActive: true }),
      makeHero({ id: HERO_A2, name: 'Draft' }),
      makeHero({ id: HERO_B1, worldId: WORLD_B, name: 'Foreign' }),
      makeHero({ id: HERO_A2, name: 'Duplicate' })
    ]

    const model = buildHeroSelectModel(WORLD_A, heroes)

    expect(model.worldId).toBe(WORLD_A)
    expect(model.cards.map((card) => card.hero.id)).toEqual([HERO_A1, HERO_A2])
    expect(model.cards[1]?.hero.name).toBe('Draft')
    expect(model.foreignHeroCount).toBe(1)
    expect(model.activeHero?.id).toBe(HERO_A1)
  })

  it('reports empty and non-empty rosters', () => {
    const empty = buildHeroSelectModel(WORLD_A, [])
    expect(empty.isEmpty).toBe(true)
    expect(empty.hasHeroes).toBe(false)
    expect(empty.activeHero).toBeNull()

    const full = buildHeroSelectModel(WORLD_A, [makeHero()])
    expect(full.isEmpty).toBe(false)
    expect(full.hasHeroes).toBe(true)
  })

  it('does not mix a world B hero into a world A model', () => {
    const model = buildHeroSelectModel(WORLD_A, [
      makeHero({ id: HERO_B1, worldId: WORLD_B, name: 'Only B' })
    ])

    expect(model.cards).toEqual([])
    expect(model.isEmpty).toBe(true)
    expect(model.foreignHeroCount).toBe(1)
  })
})

describe('hero action rules', () => {
  it('lets only a draft switch and archive', () => {
    const draft = makeHero({ status: 'draft' })
    expect(canSwitchHero(draft)).toBe(true)
    expect(canArchiveHero(draft)).toBe(true)
    expect(isReadOnlyHero(draft)).toBe(false)
  })

  it('treats the active hero as a continue-only card', () => {
    const active = makeHero({ status: 'active', isActive: true })
    expect(canSwitchHero(active)).toBe(false)
    expect(canArchiveHero(active)).toBe(false)
    expect(isReadOnlyHero(active)).toBe(false)
  })

  it('makes dead and archived heroes read-only', () => {
    const dead = makeHero({
      status: 'dead',
      diedAt: '2026-11-22T09:00:00.000Z'
    })
    expect(canSwitchHero(dead)).toBe(false)
    expect(canArchiveHero(dead)).toBe(false)
    expect(isReadOnlyHero(dead)).toBe(true)

    const archived = makeHero({ status: 'archived' })
    expect(canSwitchHero(archived)).toBe(false)
    expect(canArchiveHero(archived)).toBe(false)
    expect(isReadOnlyHero(archived)).toBe(true)
  })

  it('maps statuses and genders to translation keys and tones', () => {
    expect(HERO_STATUS_LABEL_KEYS.draft).toBe('heroSelect.status.draft')
    expect(HERO_STATUS_LABEL_KEYS.active).toBe('heroSelect.status.active')
    expect(HERO_STATUS_LABEL_KEYS.dead).toBe('heroSelect.status.dead')
    expect(HERO_STATUS_LABEL_KEYS.archived).toBe('heroSelect.status.archived')

    expect(HERO_GENDER_LABEL_KEYS.male).toBe('heroSelect.gender.male')
    expect(HERO_GENDER_LABEL_KEYS.female).toBe('heroSelect.gender.female')
    expect(HERO_GENDER_LABEL_KEYS.unspecified).toBe(
      'heroSelect.gender.unspecified'
    )

    expect(heroStatusTone('active')).toBe('success')
    expect(heroStatusTone('draft')).toBe('info')
    expect(heroStatusTone('dead')).toBe('danger')
    expect(heroStatusTone('archived')).toBe('muted')
  })
})

describe('hero company and class formatting', () => {
  it('shows capacity, active count and free slots', () => {
    const company = heroCompanyModel(
      makeHero({
        company: makeCompany({
          capacity: 4,
          activeCompanionCount: 2,
          totalCompanionCount: 3
        })
      })
    )

    expect(company).toEqual({
      capacity: 4,
      activeCount: 2,
      totalCount: 3,
      availableSlots: 2,
      isFull: false,
      isEmpty: false
    })
  })

  it('marks a full company and an empty company', () => {
    expect(
      heroCompanyModel(
        makeHero({
          company: makeCompany({
            capacity: 2,
            activeCompanionCount: 2,
            totalCompanionCount: 2
          })
        })
      )?.isFull
    ).toBe(true)

    expect(heroCompanyModel(makeHero({ company: makeCompany() }))?.isEmpty).toBe(
      true
    )
    expect(heroCompanyModel(makeHero())).toBeNull()
  })

  it('formats classes high level first with an injected label resolver', () => {
    const line = describeHeroClasses(
      [
        { classId: 'wizard', level: 1 },
        { classId: 'fighter', level: 5 }
      ],
      (classId) => (classId === 'fighter' ? 'Fighter' : 'Wizard')
    )

    expect(line).toBe('Fighter 5 · Wizard 1')
    expect(describeHeroClasses([])).toBe('')
    expect(formatClassId('battle-master')).toBe('Battle Master')
  })

  it('exposes the class line on the card and falls back to an empty string', () => {
    const withClasses = buildHeroSelectModel(WORLD_A, [
      makeHero({ classes: [{ classId: 'rogue', level: 2 }] })
    ])
    expect(withClasses.cards[0]?.classLine).toBe('Rogue 2')

    const withoutClasses = buildHeroSelectModel(WORLD_A, [makeHero({ classes: [] })])
    expect(withoutClasses.cards[0]?.classLine).toBe('')
  })

  it('keeps the legacy unspecified gender display', () => {
    const legacy = makeHero({ gender: null, genderDisplay: 'unspecified' })
    const model = buildHeroSelectModel(WORLD_A, [legacy])

    expect(model.cards[0]?.genderLabelKey).toBe('heroSelect.gender.unspecified')
    expect(model.cards[0]?.hero.genderDisplay).toBe('unspecified')
  })
})
