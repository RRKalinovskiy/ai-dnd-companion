import { describe, expect, it } from 'vitest'

import {
  ChatMessageSchema,
  GameSnapshotSchema,
  HeroCreateInputSchema,
  HeroSchema,
  PersonalScopeSchema,
  WorldChatSchema,
  WorldRecapSchema,
  WorldRegistrySchema,
  WorldSchema,
  displayHeroGender
} from '@shared/contracts'
import { createInitialSnapshot } from '@content/seed'
import { GameSnapshotV3Schema } from '@shared/phase6'
import {
  LEGACY_CAMPAIGN_ID,
  LEGACY_HERO_ID,
  createLegacyWorldConfig
} from '@shared/world'
import { WorldConfigSchema } from '@shared/world'

const CREATED_AT = '2026-11-21T00:00:00.000Z'
const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1'
const HERO_A = '8c7e7f3e-4a44-4a3f-9f45-7f1a4f1a9b21'
const HERO_B = '2b6c5d8e-6f70-4c52-9d61-1a2b3c4d5e6f'

function world(id: string, name: string) {
  const config = WorldConfigSchema.parse({
    ...createLegacyWorldConfig(),
    id,
    name
  })
  return {
    id,
    name,
    config,
    status: 'active' as const,
    hardcore: false,
    activeHeroId: null,
    archivedAt: null,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  }
}

function hero(id: string, worldId: string, status: 'active' | 'dead' | 'draft' | 'archived' = 'active') {
  return {
    id,
    worldId,
    profile: {
      name: `Герой ${id}`,
      species: 'Human',
      background: 'Folk Hero',
      level: 1,
      classes: [{ classId: 'fighter', level: 1 }],
      bio: ''
    },
    gender: 'female' as const,
    status,
    predecessorHeroId: null,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT
  }
}

describe('World contract', () => {
  it('parses the legacy world with its config and archive flag', () => {
    const parsed = WorldSchema.parse({
      ...world(LEGACY_CAMPAIGN_ID, 'Осколки короны'),
      activeHeroId: LEGACY_HERO_ID,
      archivedAt: null
    })

    expect(parsed.id).toBe(LEGACY_CAMPAIGN_ID)
    expect(parsed.config.id).toBe(parsed.id)
    expect(parsed.activeHeroId).toBe(LEGACY_HERO_ID)
    expect(parsed.hardcore).toBe(false)
    expect(parsed.archivedAt).toBeNull()

    const archived = WorldSchema.parse({
      ...world(WORLD_A, 'Мир А'),
      status: 'archived',
      archivedAt: CREATED_AT
    })
    expect(archived.status).toBe('archived')
    expect(archived.archivedAt).toBe(CREATED_AT)
  })

  it('rejects config/id and hardcore drift', () => {
    expect(
      WorldSchema.safeParse({
        ...world(WORLD_A, 'Мир А'),
        config: { ...world(WORLD_B, 'Мир Б').config }
      }).success
    ).toBe(false)

    expect(
      WorldSchema.safeParse({
        ...world(WORLD_A, 'Мир А'),
        hardcore: true
      }).success
    ).toBe(false)
  })

  it('allows multiple worlds but exactly one active hero per world', () => {
    const valid = WorldRegistrySchema.parse({
      activeWorldId: WORLD_A,
      worlds: [
        {
          ...world(WORLD_A, 'Мир А'),
          activeHeroId: HERO_A,
          heroes: [hero(HERO_A, WORLD_A), hero(HERO_B, WORLD_A, 'dead')]
        },
        {
          ...world(WORLD_B, 'Мир Б'),
          heroes: []
        }
      ]
    })
    expect(valid.worlds).toHaveLength(2)
    expect(valid.worlds[0]?.heroes).toHaveLength(2)

    expect(
      WorldRegistrySchema.safeParse({
        activeWorldId: WORLD_A,
        worlds: [
          {
            ...world(WORLD_A, 'Мир А'),
            heroes: [hero(HERO_A, WORLD_A), hero(HERO_B, WORLD_A)]
          }
        ]
      }).success
    ).toBe(false)
  })

  it('rejects a hero owned by another world and a missing active world', () => {
    expect(
      WorldRegistrySchema.safeParse({
        activeWorldId: WORLD_A,
        worlds: [
          {
            ...world(WORLD_A, 'Мир А'),
            heroes: [hero(HERO_A, WORLD_B)]
          }
        ]
      }).success
    ).toBe(false)

    expect(
      WorldRegistrySchema.safeParse({
        activeWorldId: '1b645389-2473-4d33-8c19-4b4c7e1c8e11',
        worlds: [world(WORLD_A, 'Мир А')]
      }).success
    ).toBe(false)

    expect(
      WorldRegistrySchema.safeParse({
        activeWorldId: null,
        worlds: [world(WORLD_A, 'Мир А')]
      }).success
    ).toBe(false)
  })
})

describe('Hero contract and gender', () => {
  it('parses male, female and legacy NULL gender', () => {
    expect(HeroSchema.parse(hero(HERO_A, WORLD_A)).gender).toBe('female')
    expect(
      HeroSchema.parse({
        ...hero(HERO_A, WORLD_A),
        gender: 'male',
        predecessorHeroId: LEGACY_HERO_ID
      }).gender
    ).toBe('male')

    const legacy = HeroSchema.parse({
      ...hero(LEGACY_HERO_ID, LEGACY_CAMPAIGN_ID),
      gender: null
    })
    expect(legacy.gender).toBeNull()
    expect(legacy.predecessorHeroId).toBeNull()
    expect(displayHeroGender(legacy.gender)).toBe('unspecified')
  })

  it('requires a concrete gender for a new hero', () => {
    const base = {
      name: 'Новая героиня',
      gender: 'female',
      species: 'Elf',
      background: 'Sage',
      classes: [{ classId: 'wizard', level: 1 }]
    }

    expect(HeroCreateInputSchema.safeParse(base).success).toBe(true)
    expect(
      HeroCreateInputSchema.safeParse({ ...base, gender: 'male' }).success
    ).toBe(true)

    const { gender: _gender, ...withoutGender } = base
    expect(HeroCreateInputSchema.safeParse(withoutGender).success).toBe(false)
    expect(
      HeroCreateInputSchema.safeParse({ ...base, gender: null }).success
    ).toBe(false)
    expect(
      HeroCreateInputSchema.safeParse({ ...base, gender: 'other' }).success
    ).toBe(false)
  })

  it('requires heroId in every personal scope', () => {
    const scope = PersonalScopeSchema.parse({
      worldId: WORLD_A,
      heroId: HERO_A
    })
    expect(scope.originHeroId).toBeNull()

    expect(
      PersonalScopeSchema.safeParse({
        worldId: WORLD_A,
        heroId: HERO_A,
        originHeroId: LEGACY_HERO_ID
      }).success
    ).toBe(true)

    expect(
      PersonalScopeSchema.safeParse({ worldId: WORLD_A }).success
    ).toBe(false)
    expect(
      PersonalScopeSchema.safeParse({
        worldId: WORLD_A,
        heroId: HERO_A,
        hero_id: HERO_B
      }).success
    ).toBe(false)
  })
})

describe('WorldChat contract', () => {
  const message = {
    id: 'chat-1',
    worldId: WORLD_A,
    sessionId: 'session-1',
    role: 'player' as const,
    text: 'Иду к трактирщице.',
    addressed: [],
    suggestions: [],
    seq: 1,
    createdAt: CREATED_AT
  }

  it('keeps one chat per world and rejects hero attribution', () => {
    const chat = WorldChatSchema.parse({
      worldId: WORLD_A,
      messages: [message],
      recap: {
        worldId: WORLD_A,
        throughSeq: 1,
        text: 'Герой вошёл в таверну.',
        createdAt: CREATED_AT
      },
      latestSeq: 1
    })
    expect(chat.messages).toHaveLength(1)
    expect(chat.recap?.throughSeq).toBe(1)

    expect(
      ChatMessageSchema.safeParse({ ...message, heroId: HERO_A }).success
    ).toBe(false)
  })

  it('rejects foreign-world messages, duplicate seq and oversized text', () => {
    expect(
      WorldChatSchema.safeParse({
        worldId: WORLD_A,
        messages: [{ ...message, worldId: WORLD_B }],
        recap: null,
        latestSeq: 1
      }).success
    ).toBe(false)

    expect(
      WorldChatSchema.safeParse({
        worldId: WORLD_A,
        messages: [message, { ...message, id: 'chat-2', text: 'Ещё' }],
        recap: null,
        latestSeq: 1
      }).success
    ).toBe(false)

    expect(
      ChatMessageSchema.safeParse({ ...message, text: 'x'.repeat(4001) }).success
    ).toBe(false)
  })

  it('rejects a recap from another world or past latestSeq', () => {
    expect(
      WorldChatSchema.safeParse({
        worldId: WORLD_A,
        messages: [message],
        recap: { worldId: WORLD_B, throughSeq: 1, text: 'Чужой recap.', createdAt: CREATED_AT },
        latestSeq: 1
      }).success
    ).toBe(false)

    expect(
      WorldChatSchema.safeParse({
        worldId: WORLD_A,
        messages: [message],
        recap: { worldId: WORLD_A, throughSeq: 2, text: 'Слишком далеко.', createdAt: CREATED_AT },
        latestSeq: 1
      }).success
    ).toBe(false)

    expect(
      WorldRecapSchema.safeParse({
        worldId: WORLD_A,
        throughSeq: 0,
        text: '',
        createdAt: CREATED_AT
      }).success
    ).toBe(true)
    expect(
      WorldRecapSchema.safeParse({
        worldId: WORLD_A,
        throughSeq: 0,
        text: 'x'.repeat(8001),
        createdAt: CREATED_AT
      }).success
    ).toBe(false)
  })
})

describe('GameSnapshot v2/v3 compatibility', () => {
  it('still parses a legacy v2 snapshot and keeps its world id', () => {
    const snapshot = createInitialSnapshot()
    const parsed = GameSnapshotSchema.parse(snapshot)

    expect(parsed.schemaVersion).toBe(2)
    expect(parsed.world.id).toBe(LEGACY_CAMPAIGN_ID)
    expect(parsed.heroId).toBeUndefined()
  })

  it('parses a v3 projection with heroId, heroProfile and companyId', () => {
    const snapshot = createInitialSnapshot()
    const parsed = GameSnapshotSchema.parse({
      ...snapshot,
      schemaVersion: 3,
      worldId: LEGACY_CAMPAIGN_ID,
      heroId: LEGACY_HERO_ID,
      heroProfile: {
        name: snapshot.character.name,
        species: snapshot.character.species,
        background: snapshot.character.background,
        level: 3,
        classes: [{ classId: 'fighter', level: 3 }],
        bio: ''
      },
      companyId: 'company-legacy'
    })

    expect(parsed.schemaVersion).toBe(3)
    expect(parsed.heroId).toBe(LEGACY_HERO_ID)
    expect(parsed.companyId).toBe('company-legacy')
    expect(parsed.heroProfile?.level).toBe(3)

    const v3 = {
      ...snapshot,
      schemaVersion: 3,
      worldId: LEGACY_CAMPAIGN_ID,
      heroId: LEGACY_HERO_ID
    }
    expect(GameSnapshotV3Schema.safeParse(v3).success).toBe(true)
    expect(GameSnapshotV3Schema.safeParse(snapshot).success).toBe(false)
  })

  it('rejects an unknown hero projection field under strict snapshot parsing', () => {
    const snapshot = createInitialSnapshot()
    expect(
      GameSnapshotSchema.safeParse({
        ...snapshot,
        schemaVersion: 3,
        heroProfile: {
          name: 'Лиэль',
          species: 'Elf',
          background: '',
          level: 3,
          classes: [],
          bio: '',
          secrets: ['canary']
        }
      }).success
    ).toBe(false)
  })
})
