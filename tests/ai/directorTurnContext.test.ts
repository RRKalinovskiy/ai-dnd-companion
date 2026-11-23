import { describe, expect, it, vi } from 'vitest'

import {
  CampaignStateSchema,
  ChatMessageSchema,
  HeroCompanySchema,
  HeroSchema,
  WorldConfigSchema,
  WorldRecapSchema,
  WorldSchema,
  type CampaignState,
  type ChatMessage,
  type Hero,
  type HeroCompany,
  type HeroId,
  type World,
  type WorldId,
  type WorldRecap,
  type WorldStatus
} from '@shared/world'

import {
  SCOPED_CAMPAIGN_MAX_CHARS,
  SCOPED_CHAT_MAX_TOKENS,
  SCOPED_HERO_COMPANY_MAX_TOKENS,
  SCOPED_MEMORY_MAX_TOKENS,
  SCOPED_RECAP_MAX_TOKENS,
  SCOPED_TOTAL_MAX_TOKENS,
  SCOPED_USER_MAX_TOKENS,
  SCOPED_WORLD_MAX_CHARS,
  ScopedDirectorContextError,
  buildScopedDirectorTurnContext,
  buildScopedDirectorTurnContextFromPort,
  tryBuildScopedDirectorTurnContext,
  type ScopedCompanionView,
  type ScopedDirectorContextData,
  type ScopedDirectorContextInput,
  type ScopedDirectorScope,
  type ScopedMemoryInput
} from '../../src/main/aiDirector/directorTurnContext'

const ISO = '2026-11-21T12:00:00.000Z'
const CANARY = 'SECRET_MARKER'

const WORLD_A = '11111111-1111-4111-8111-111111111111' as WorldId
const WORLD_B = '22222222-2222-4222-8222-222222222222' as WorldId
const HERO_A = '33333333-3333-4333-8333-333333333333' as HeroId
const HERO_B = '44444444-4444-4444-8444-444444444444' as HeroId

function makeWorld(
  id: WorldId,
  name: string,
  activeHeroId: HeroId | null,
  options: {
    status?: WorldStatus
    huge?: boolean
  } = {}
): World {
  const config = WorldConfigSchema.parse({
    schemaVersion: 1,
    id,
    name: name.slice(0, 80),
    genreId: 'dark-fantasy',
    toneId: 'grim',
    setting: {
      region: 'Ольховый Брод',
      ...(options.huge
        ? {
            description: 'Б'.repeat(600)
          }
        : {})
    },
    sessionLength: 'campaign',
    goal: { kind: 'preset', presetId: 'return-the-sun-disc' },
    difficulty: 'balanced',
    hardcore: false,
    contentBoundaries: options.huge
      ? {
          lines: Array.from({ length: 8 }, () => 'Г'.repeat(80)),
          veils: Array.from({ length: 8 }, () => 'В'.repeat(80)),
          notes: 'П'.repeat(300)
        }
      : { lines: [], veils: [] },
    seed: '0123456789abcdef',
    createdAt: ISO,
    ...(options.huge ? { toneNotes: 'Т'.repeat(200) } : {})
  })

  return WorldSchema.parse({
    id,
    name: name.slice(0, 80),
    config,
    status: options.status ?? 'active',
    hardcore: false,
    activeHeroId,
    archivedAt: null,
    createdAt: ISO,
    updatedAt: ISO
  })
}

function makeHero(
  id: HeroId,
  worldId: WorldId,
  name: string,
  options: {
    status?: Hero['status']
    huge?: boolean
  } = {}
): Hero {
  return HeroSchema.parse({
    id,
    worldId,
    profile: {
      name: name.slice(0, 200),
      species: options.huge ? 'С'.repeat(100) : 'Эльф',
      background: options.huge ? 'Ф'.repeat(100) : 'Скиталец',
      level: 3,
      classes: options.huge
        ? Array.from({ length: 4 }, (_, index) => ({
            classId: `class-${index}-${'c'.repeat(90)}`.slice(0, 100),
            subclassId: `subclass-${index}-${'s'.repeat(80)}`.slice(0, 100),
            level: 3
          }))
        : [{ classId: 'ranger', level: 3 }],
      bio: options.huge ? 'Б'.repeat(4000) : 'Следопыт из пограничья.'
    },
    gender: 'female',
    status: options.status ?? 'active',
    predecessorHeroId: null,
    createdAt: ISO,
    updatedAt: ISO
  })
}

function makeCompany(
  worldId: WorldId,
  heroId: HeroId,
  options: {
    id?: string
    name?: string
    capacity?: number
    status?: HeroCompany['status']
  } = {}
): HeroCompany {
  return HeroCompanySchema.parse({
    id: options.id ?? 'company-a',
    worldId,
    heroId,
    name: options.name ?? 'Спутники',
    capacity: options.capacity ?? 4,
    status: options.status ?? 'active',
    createdAt: ISO,
    updatedAt: ISO
  })
}

function makeCampaign(
  options: {
    huge?: boolean
  } = {}
): CampaignState {
  return CampaignStateSchema.parse({
    status: 'active',
    stage: 'act-1',
    arcNumber: 1,
    milestones: options.huge
      ? Array.from({ length: 12 }, (_, index) => ({
          id: `milestone-${index}`,
          title: 'М'.repeat(200),
          act: 'act-1',
          kind: 'main',
          status: index % 2 === 0 ? 'done' : 'pending'
        }))
      : [],
    deadline: { kind: 'milestones', remaining: 0 },
    ending: null,
    startedAt: ISO,
    lastSessionId: 'session-a'
  })
}

function makeChat(
  worldId: WorldId,
  index: number,
  text: string,
  role: ChatMessage['role'] = 'assistant'
): ChatMessage {
  return ChatMessageSchema.parse({
    id: `message-${worldId}-${index}`,
    worldId,
    sessionId: 'session-a',
    role,
    text: text.slice(0, 4000),
    addressed: [],
    suggestions: [],
    seq: index + 1,
    createdAt: ISO
  })
}

function makeRecap(
  worldId: WorldId,
  throughSeq: number,
  text: string
): WorldRecap {
  return WorldRecapSchema.parse({
    worldId,
    throughSeq,
    text,
    createdAt: ISO
  })
}

function baseCompanion(
  worldId: WorldId = WORLD_A,
  heroId: HeroId = HERO_A,
  companyId = 'company-a'
): ScopedCompanionView {
  return {
    id: 'companion-1',
    worldId,
    heroId,
    companyId,
    name: 'Брин',
    role: 'разведчик',
    status: 'active'
  }
}

function baseInput(
  overrides: Partial<ScopedDirectorContextInput> = {}
): ScopedDirectorContextInput {
  const world = overrides.world ?? makeWorld(WORLD_A, 'Мир A', HERO_A)
  const hero = overrides.hero ?? makeHero(HERO_A, world.id, 'Лиэль')
  const company =
    overrides.company !== undefined
      ? overrides.company
      : makeCompany(world.id, hero.id)

  return {
    world,
    campaign: overrides.campaign ?? makeCampaign(),
    recentChat: overrides.recentChat ?? [],
    recap: overrides.recap ?? null,
    memory:
      overrides.memory !== undefined
        ? overrides.memory
        : {
            worldId: world.id,
            heroId: hero.id,
            items: [
              { kind: 'journal', text: 'Нашли следы у реки.', importance: 2 },
              { kind: 'quest', text: 'Вернуть солнечный диск.', importance: 3 }
            ]
          },
    hero,
    company,
    companions: overrides.companions ?? [baseCompanion(world.id, hero.id, company?.id ?? 'company-a')],
    ...(overrides.combatActive !== undefined
      ? { combatActive: overrides.combatActive }
      : {}),
    userMessage: overrides.userMessage ?? 'Я оглядываюсь.',
    expectedScope: overrides.expectedScope ?? {
      worldId: world.id,
      heroId: hero.id,
      revision: 7
    }
  }
}

function scope(worldId: WorldId, heroId: HeroId): ScopedDirectorScope {
  return { worldId, heroId }
}

describe('scoped director turn context (W4.1)', () => {
  it('builds world/chat/hero/company/memory with explicit units', () => {
    const input = baseInput()
    const context = buildScopedDirectorTurnContext(input)

    expect(context.worldId).toBe(WORLD_A)
    expect(context.heroId).toBe(HERO_A)
    expect(context.revision).toBe(7)
    expect(context.systemPrefix).toContain('[МИР]')
    expect(context.systemPrefix).toContain('[КАМПАНИЯ]')
    expect(context.systemPrefix).toContain('Мир A')
    expect(context.systemPrefix).not.toContain(input.world.config.seed)
    expect(context.userPrompt).not.toContain(input.world.config.seed)

    expect(context.chat.recent).toHaveLength(0)
    expect(context.chat.message).toBe('Я оглядываюсь.')
    expect(context.memory.items).toHaveLength(2)
    expect(context.heroCompany.hero.name).toBe('Лиэль')
    expect(context.heroCompany.company?.companions[0]?.name).toBe('Брин')

    expect(context.budgets.worldChars).toBeLessThanOrEqual(SCOPED_WORLD_MAX_CHARS)
    expect(context.budgets.campaignChars).toBeLessThanOrEqual(SCOPED_CAMPAIGN_MAX_CHARS)
    expect(context.budgets.chatTokens).toBeLessThanOrEqual(SCOPED_CHAT_MAX_TOKENS)
    expect(context.budgets.memoryTokens).toBeLessThanOrEqual(SCOPED_MEMORY_MAX_TOKENS)
    expect(context.budgets.recapTokens).toBeLessThanOrEqual(SCOPED_RECAP_MAX_TOKENS)
    expect(context.budgets.heroCompanyTokens).toBeLessThanOrEqual(
      SCOPED_HERO_COMPANY_MAX_TOKENS
    )
    expect(context.budgets.heroTokens).toBeLessThanOrEqual(
      SCOPED_HERO_COMPANY_MAX_TOKENS
    )
    expect(context.budgets.companyTokens).toBeLessThanOrEqual(
      SCOPED_HERO_COMPANY_MAX_TOKENS
    )
    expect(context.budgets.userTokens).toBeLessThanOrEqual(SCOPED_USER_MAX_TOKENS)
    expect(context.budgets.totalTokens).toBeLessThanOrEqual(SCOPED_TOTAL_MAX_TOKENS)

    const prompt = JSON.parse(context.userPrompt) as Record<string, unknown>
    expect(prompt).toHaveProperty('chat')
    expect(prompt).toHaveProperty('memory')
    expect(prompt).toHaveProperty('hero')
    expect(prompt).toHaveProperty('company')
    expect(context.userPrompt).not.toContain('[МИР]')
    expect(context.userPrompt).not.toContain('"worldId"')
    expect(context.budget).toEqual([])
  })

  it('enforces every field budget and keeps memory explicit at saturation', () => {
    const world = makeWorld(WORLD_A, 'М'.repeat(80), HERO_A, { huge: true })
    const hero = makeHero(HERO_A, WORLD_A, 'Х'.repeat(200), { huge: true })
    const company = makeCompany(WORLD_A, HERO_A, {
      name: 'К'.repeat(200),
      capacity: 20
    })
    const companions = Array.from({ length: 20 }, (_, index) => ({
      id: `companion-${index}`,
      worldId: WORLD_A,
      heroId: HERO_A,
      companyId: company.id,
      name: 'С'.repeat(200),
      role: 'Р'.repeat(120),
      status: 'active' as const
    }))
    const recentChat = Array.from({ length: 20 }, (_, index) =>
      makeChat(WORLD_A, index, 'Ч'.repeat(4000))
    )
    const memory: ScopedMemoryInput = {
      worldId: WORLD_A,
      heroId: HERO_A,
      items: Array.from({ length: 40 }, (_, index) => ({
        kind: 'fact',
        text: 'П'.repeat(1000),
        importance: index % 3
      }))
    }

    const context = buildScopedDirectorTurnContext(
      baseInput({
        world,
        hero,
        company,
        companions,
        recentChat,
        recap: makeRecap(WORLD_A, 20, 'Р'.repeat(8000)),
        memory,
        userMessage: 'Я'.repeat(4000),
        campaign: makeCampaign({ huge: true }),
        expectedScope: scope(WORLD_A, HERO_A)
      })
    )

    expect(context.budgets.worldChars).toBeLessThanOrEqual(SCOPED_WORLD_MAX_CHARS)
    expect(context.budgets.campaignChars).toBeLessThanOrEqual(SCOPED_CAMPAIGN_MAX_CHARS)
    expect(context.budgets.chatTokens).toBeLessThanOrEqual(SCOPED_CHAT_MAX_TOKENS)
    expect(context.budgets.memoryTokens).toBeLessThanOrEqual(SCOPED_MEMORY_MAX_TOKENS)
    expect(context.budgets.recapTokens).toBeLessThanOrEqual(SCOPED_RECAP_MAX_TOKENS)
    expect(context.budgets.heroCompanyTokens).toBeLessThanOrEqual(
      SCOPED_HERO_COMPANY_MAX_TOKENS
    )
    expect(context.budgets.heroTokens).toBeLessThanOrEqual(
      SCOPED_HERO_COMPANY_MAX_TOKENS
    )
    expect(context.budgets.companyTokens).toBeLessThanOrEqual(
      SCOPED_HERO_COMPANY_MAX_TOKENS
    )
    expect(context.budgets.userTokens).toBeLessThanOrEqual(SCOPED_USER_MAX_TOKENS)
    expect(context.budgets.totalTokens).toBeLessThanOrEqual(SCOPED_TOTAL_MAX_TOKENS)

    expect(context.chat.recent.length).toBeLessThan(20)
    expect(context.memory.items.length).toBeGreaterThan(0)
    expect(context.heroCompany.hero.name.length).toBeGreaterThan(0)

    expect(context.trimmed.world).toBe(true)
    expect(context.trimmed.campaign).toBe(true)
    expect(context.trimmed.chat).toBe(true)
    expect(context.trimmed.recap).toBe(true)
    expect(context.trimmed.memory).toBe(true)
    expect(context.trimmed.heroCompany).toBe(true)
    expect(context.budget.some((event) => event.block === 'chat')).toBe(true)
    expect(context.budget.some((event) => event.block === 'recap')).toBe(true)
    expect(context.budget.some((event) => event.block === 'memory')).toBe(true)
  })

  it('trims oldest chat first, then recap, and preserves memory items', () => {
    const recentChat = Array.from({ length: 5 }, (_, index) =>
      makeChat(WORLD_A, index, 'Ч'.repeat(4000))
    )
    const memory: ScopedMemoryInput = {
      worldId: WORLD_A,
      heroId: HERO_A,
      items: Array.from({ length: 5 }, (_, index) => ({
        kind: 'journal',
        text: `Запись ${index} ${'Ж'.repeat(280)}`,
        importance: 2
      }))
    }

    const context = buildScopedDirectorTurnContext(
      baseInput({
        recentChat,
        recap: makeRecap(WORLD_A, 5, 'Р'.repeat(1200)),
        memory,
        userMessage: 'Я слушаю.',
        expectedScope: scope(WORLD_A, HERO_A)
      })
    )

    expect(context.chat.recent.length).toBeLessThan(5)
    expect(context.memory.items).toHaveLength(5)
    expect(context.memory.recap.length).toBeGreaterThan(0)
    expect(context.budgets.memoryTokens).toBeLessThanOrEqual(SCOPED_MEMORY_MAX_TOKENS)

    const chatEvent = context.budget.find((event) => event.block === 'chat')
    const recapEvent = context.budget.find((event) => event.block === 'recap')
    const memoryEvent = context.budget.find((event) => event.block === 'memory')
    expect(chatEvent).toBeDefined()
    expect(recapEvent).toBeDefined()
    expect(memoryEvent).toBeUndefined()
    expect(context.budget[0]?.block).toBe('chat')
  })

  it('caps recap at 400 tokens inside the 800-token memory block', () => {
    const context = buildScopedDirectorTurnContext(
      baseInput({
        recap: makeRecap(WORLD_A, 5, 'Р'.repeat(8000)),
        memory: {
          worldId: WORLD_A,
          heroId: HERO_A,
          items: [{ kind: 'chronicle', text: 'Короткая хроника.', importance: 3 }]
        },
        expectedScope: scope(WORLD_A, HERO_A)
      })
    )

    expect(context.memory.recap.length).toBeGreaterThan(0)
    expect(context.budgets.recapTokens).toBeLessThanOrEqual(SCOPED_RECAP_MAX_TOKENS)
    expect(context.budgets.memoryTokens).toBeLessThanOrEqual(SCOPED_MEMORY_MAX_TOKENS)
    expect(context.trimmed.recap).toBe(true)
    expect(
      context.budget.some(
        (event) => event.block === 'recap' && event.reason === 'recap-budget'
      )
    ).toBe(true)
  })

  it('drops low-importance memory only with an explicit budget event', () => {
    const memory: ScopedMemoryInput = {
      worldId: WORLD_A,
      heroId: HERO_A,
      items: Array.from({ length: 10 }, (_, index) => ({
        kind: 'fact',
        text: `Факт ${index} ${'Ф'.repeat(1000)}`,
        importance: index
      }))
    }

    const context = buildScopedDirectorTurnContext(
      baseInput({
        memory,
        recap: null,
        expectedScope: scope(WORLD_A, HERO_A)
      })
    )

    expect(context.memory.items.length).toBeLessThan(10)
    expect(context.memory.items.length).toBeGreaterThan(0)
    expect(context.budgets.memoryTokens).toBeLessThanOrEqual(SCOPED_MEMORY_MAX_TOKENS)
    expect(context.trimmed.memory).toBe(true)
    const memoryEvent = context.budget.find((event) => event.block === 'memory')
    expect(memoryEvent).toBeDefined()
    expect(memoryEvent?.count).toBeGreaterThan(0)
  })

  it('denies cross-world hero, company, companion, chat, recap and memory', () => {
    const foreignHero = makeHero(HERO_B, WORLD_B, 'Чужой')
    const foreignCompany = makeCompany(WORLD_B, HERO_A, { id: 'company-b' })
    const foreignCompanion = baseCompanion(WORLD_B, HERO_A, 'company-a')
    const foreignChat = makeChat(WORLD_B, 1, 'Чужое сообщение.')
    const foreignRecap = makeRecap(WORLD_B, 1, 'Чужой recap.')
    const foreignMemory: ScopedMemoryInput = {
      worldId: WORLD_B,
      heroId: HERO_A,
      items: []
    }

    const cases: Array<[string, Partial<ScopedDirectorContextInput>]> = [
      ['hero', { hero: foreignHero }],
      ['company', { company: foreignCompany }],
      ['companion', { companions: [foreignCompanion] }],
      ['chat', { recentChat: [foreignChat] }],
      ['recap', { recap: foreignRecap }],
      ['memory', { memory: foreignMemory }]
    ]

    for (const [label, override] of cases) {
      const result = tryBuildScopedDirectorTurnContext(baseInput(override))
      expect(result.ok, label).toBe(false)
      if (!result.ok) {
        expect(result.error.code, label).toBe('cross-world')
      }
    }
  })

  it('discards a stale active world or hero and inactive lifecycle states', () => {
    const staleWorld = tryBuildScopedDirectorTurnContext(
      baseInput({ expectedScope: scope(WORLD_B, HERO_A) })
    )
    expect(staleWorld.ok).toBe(false)
    if (!staleWorld.ok) {
      expect(staleWorld.error.code).toBe('stale-active-world')
    }

    const staleHero = tryBuildScopedDirectorTurnContext(
      baseInput({ expectedScope: scope(WORLD_A, HERO_B) })
    )
    expect(staleHero.ok).toBe(false)
    if (!staleHero.ok) {
      expect(staleHero.error.code).toBe('stale-active-hero')
    }

    const otherActiveHero = tryBuildScopedDirectorTurnContext(
      baseInput({
        world: makeWorld(WORLD_A, 'Мир A', HERO_B),
        expectedScope: scope(WORLD_A, HERO_A)
      })
    )
    expect(otherActiveHero.ok).toBe(false)
    if (!otherActiveHero.ok) {
      expect(otherActiveHero.error.code).toBe('stale-active-hero')
    }

    const archivedWorld = tryBuildScopedDirectorTurnContext(
      baseInput({
        world: makeWorld(WORLD_A, 'Мир A', HERO_A, { status: 'archived' }),
        expectedScope: scope(WORLD_A, HERO_A)
      })
    )
    expect(archivedWorld.ok).toBe(false)
    if (!archivedWorld.ok) {
      expect(archivedWorld.error.code).toBe('world-not-active')
    }

    for (const status of ['dead', 'archived'] as const) {
      const inactiveHero = tryBuildScopedDirectorTurnContext(
        baseInput({
          hero: makeHero(HERO_A, WORLD_A, 'Лиэль', { status }),
          expectedScope: scope(WORLD_A, HERO_A)
        })
      )
      expect(inactiveHero.ok).toBe(false)
      if (!inactiveHero.ok) {
        expect(inactiveHero.error.code).toBe('hero-not-active')
      }
    }

    expect(() =>
      buildScopedDirectorTurnContext(
        baseInput({ expectedScope: scope(WORLD_B, HERO_A) })
      )
    ).toThrow(ScopedDirectorContextError)
  })

  it('never serializes npc secrets, GM-only fields, keys or passwords', () => {
    const world = makeWorld(WORLD_A, 'Мир A', HERO_A)
    const hero = makeHero(HERO_A, WORLD_A, `Лиэль ${CANARY}`)
    const company = makeCompany(WORLD_A, HERO_A, { name: `Спутники ${CANARY}` })
    const companion: ScopedCompanionView = {
      ...baseCompanion(),
      role: `разведчик ${CANARY}`
    }

    Object.assign(hero.profile, {
      npcSecrets: [{ text: CANARY }],
      gmNotes: CANARY,
      password: CANARY,
      apiKey: CANARY
    })
    Object.assign(company, {
      npcSecrets: [{ text: CANARY }],
      gmNotes: CANARY,
      password: CANARY
    })
    Object.assign(companion, {
      profile: { secret: CANARY, password: CANARY }
    })

    const context = buildScopedDirectorTurnContext(
      baseInput({
        world: {
          ...world,
          config: {
            ...world.config,
            toneNotes: `Тон ${CANARY}`
          }
        },
        hero,
        company,
        companions: [companion],
        recentChat: [makeChat(WORLD_A, 1, `Чат ${CANARY}`)],
        recap: makeRecap(WORLD_A, 1, `Recap ${CANARY}`),
        memory: {
          worldId: WORLD_A,
          heroId: HERO_A,
          items: [{ kind: 'journal', text: `Память ${CANARY}`, importance: 3 }]
        },
        userMessage: `Сообщение ${CANARY}`,
        expectedScope: scope(WORLD_A, HERO_A)
      })
    )

    const serialized = JSON.stringify(context)
    expect(serialized).not.toContain(CANARY)
    expect(context.systemPrefix).not.toContain(CANARY)
    expect(context.userPrompt).not.toContain(CANARY)

    for (const forbiddenKey of [
      'npcSecrets',
      'npc_secrets',
      'gmNotes',
      'gm_only',
      'password',
      'apiKey'
    ]) {
      expect(context.userPrompt).not.toContain(forbiddenKey)
      expect(serialized).not.toContain(forbiddenKey)
    }

    expect(context.heroCompany.hero).not.toHaveProperty('bio')
    expect(context.heroCompany.hero).not.toHaveProperty('portrait')
    expect(context.heroCompany.company).not.toHaveProperty('profile')
  })

  it('handles empty chat, recap, memory and company without inventing blocks', () => {
    const context = buildScopedDirectorTurnContext(
      baseInput({
        recentChat: [],
        recap: null,
        memory: null,
        company: null,
        companions: [],
        userMessage: 'Я молчу.',
        expectedScope: scope(WORLD_A, HERO_A)
      })
    )

    expect(context.chat.recent).toEqual([])
    expect(context.memory.recap).toBe('')
    expect(context.memory.items).toEqual([])
    expect(context.heroCompany.company).toBeNull()
    expect(context.budget).toEqual([])
    expect(context.trimmed.chat).toBe(false)
    expect(context.trimmed.recap).toBe(false)
    expect(context.trimmed.memory).toBe(false)
    expect(context.budgets.chatRecentTokens).toBeLessThanOrEqual(1)
    expect(context.budgets.recapTokens).toBeLessThanOrEqual(1)
    expect(JSON.parse(context.userPrompt)).toMatchObject({
      chat: { message: 'Я молчу.', recent: [] },
      memory: { recap: '', items: [] },
      company: null
    })
  })

  it('projects company capacity, active templates and combat for companion.add', () => {
    const company = makeCompany(WORLD_A, HERO_A, { capacity: 2 })
    const companions: ScopedCompanionView[] = [
      { ...baseCompanion(), templateId: 'comp-dorna' },
      {
        id: 'companion-2',
        worldId: WORLD_A,
        heroId: HERO_A,
        companyId: company.id,
        name: 'Кай',
        role: 'вор',
        status: 'active',
        templateId: 'comp-kai'
      },
      {
        id: 'companion-3',
        worldId: WORLD_A,
        heroId: HERO_A,
        companyId: company.id,
        name: 'Павший',
        status: 'dead',
        templateId: 'comp-dead'
      }
    ]

    const context = buildScopedDirectorTurnContext(
      baseInput({
        company,
        companions,
        combatActive: true,
        expectedScope: scope(WORLD_A, HERO_A)
      })
    )

    expect(context.directorState).toMatchObject({
      combatActive: true,
      companion: {
        heroActive: true,
        companyId: company.id,
        companyStatus: 'active',
        capacity: 2,
        activeCount: 2,
        activeTemplateIds: ['comp-dorna', 'comp-kai']
      }
    })
    expect(context.userPrompt).not.toContain('comp-dorna')
    expect(JSON.parse(context.userPrompt)).not.toHaveProperty('directorState')

    const solo = buildScopedDirectorTurnContext(
      baseInput({
        company: null,
        companions: [],
        expectedScope: scope(WORLD_A, HERO_A)
      })
    )
    expect(solo.directorState.combatActive).toBe(false)
    expect(solo.directorState.companion).toMatchObject({
      heroActive: true,
      activeCount: 0,
      activeTemplateIds: []
    })
    expect(solo.directorState.companion?.companyId).toBeUndefined()
  })

  it('loads ready data through the injected port without provider calls', async () => {
    const data: ScopedDirectorContextData = {
      world: makeWorld(WORLD_A, 'Мир A', HERO_A),
      campaign: makeCampaign(),
      recentChat: [makeChat(WORLD_A, 1, 'Мы у костра.')],
      recap: makeRecap(WORLD_A, 1, 'Короткий recap.'),
      memory: {
        worldId: WORLD_A,
        heroId: HERO_A,
        items: [{ kind: 'fact', text: 'Факт.', importance: 1 }]
      },
      hero: makeHero(HERO_A, WORLD_A, 'Лиэль'),
      company: makeCompany(WORLD_A, HERO_A),
      companions: [baseCompanion()],
      userMessage: 'Я греюсь.'
    }
    const load = vi.fn(() => data)
    const context = await buildScopedDirectorTurnContextFromPort(
      { load },
      { worldId: WORLD_A, heroId: HERO_A, revision: 3 }
    )

    expect(load).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledWith({ worldId: WORLD_A, heroId: HERO_A, revision: 3 })
    expect(context.revision).toBe(3)
    expect(context.chat.recent).toHaveLength(1)
  })
})
