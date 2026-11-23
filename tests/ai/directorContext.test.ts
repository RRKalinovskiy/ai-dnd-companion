import { describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import {
  CombatStateSchema,
  DirectorTurnRequestSchema,
  ItemSchema,
  NpcCardSchema,
  type GameSnapshot
} from '@shared/contracts'

import {
  DIRECTOR_REDACTION_ORDER,
  MAX_MEMORY_TOKENS,
  MAX_TOTAL_REQUEST_TOKENS,
  MAX_USER_CONTEXT_TOKENS,
  buildDirectorTurnContext,
  createEmptyDirectorMemory
} from '../../src/main/aiDirector/directorTurnContext'

const CANARY = 'SECRET_MARKER'
const TURN_ID = 'turn-context-test-1'

interface PromptShape {
  turn: { turnId: string; seq: number }
  mode: string
  scene: { summary: string; location: string }
  party: Array<{ name: string; summary: string }>
  journal: string[]
  combat: {
    status: string
    round: number
    activeName: string | null
    enemyCountBand: string
    log: string[]
  } | null
  dice: string[]
  npcs: Array<{ id: string; name: string; role: string; faction: string; location: string }>
  allow: { itemIds: string[]; encounterIds: string[]; npcIds: string[] }
  policy: Record<string, string>
  limits: Record<string, number>
  playerIntent: string
}

function parsePrompt(context: { userPrompt: string }): PromptShape {
  return JSON.parse(context.userPrompt) as PromptShape
}

function inflateSnapshot(): GameSnapshot {
  const snapshot = createInitialSnapshot()

  snapshot.journal = Array.from({ length: 500 }, (_, index) => ({
    id: `journal-${index}`,
    title: `Запись ${index}`,
    body: `${'ж'.repeat(400)} ${index}`,
    important: index % 20 === 0,
    tags: [],
    sessionId: snapshot.sessionId,
    createdAt: '2026-11-21T12:00:00.000Z'
  }))

  snapshot.npcs = Array.from({ length: 200 }, (_, index) =>
    NpcCardSchema.parse({
      id: `npc-${index}`,
      name: `Житель ${'н'.repeat(190)}`.slice(0, 200),
      role: `Роль ${'р'.repeat(190)}`.slice(0, 200),
      faction: `Фракция ${'ф'.repeat(190)}`.slice(0, 200),
      location: `Место ${'м'.repeat(190)}`.slice(0, 200)
    })
  )

  snapshot.character.inventory = Array.from({ length: 100 }, (_, index) =>
    ItemSchema.parse({
      id: `item-${index}-${'x'.repeat(60)}`,
      name: `Предмет ${index}`,
      type: 'misc'
    })
  )

  return snapshot
}

describe('DirectorContextBuilder', () => {
  it('builds scene, party, journal, allow, policy and limits in main', () => {
    const snapshot = createInitialSnapshot()
    const context = buildDirectorTurnContext(snapshot, {
      playerIntent: 'Я внимательно оглядываюсь.',
      turnId: TURN_ID
    })
    const prompt = parsePrompt(context)

    expect(context.turnId).toBe(TURN_ID)
    expect(context.seq).toBe(snapshot.revision)
    expect(context.mode).toBe('exploration')
    expect(context.state).toEqual({ combatActive: false })
    expect(context.policy).toEqual({
      combatPolicy: 'confirm',
      companionPolicy: 'confirm',
      tradePolicy: 'confirm',
      priceAdjustPolicy: 'disabled',
      destructivePolicy: 'disabled',
      notificationPolicy: 'disabled',
      memoryPolicy: 'disabled'
    })

    expect(prompt.turn).toEqual({ turnId: TURN_ID, seq: snapshot.revision })
    expect(prompt.mode).toBe('exploration')
    expect(prompt.scene.summary).toContain(snapshot.world.name)
    expect(prompt.scene.summary).toContain(snapshot.world.setting.region)
    expect(prompt.party[0]?.name).toBe(snapshot.character.name)
    expect(prompt.journal.some((line) => line.includes('Пролог'))).toBe(true)
    expect(prompt.limits.maxDirectives).toBe(3)
    expect(prompt.limits.maxMemoryRecords).toBe(3)
    expect(prompt.playerIntent).toBe('Я внимательно оглядываюсь.')

    expect(context.narration.scene).toContain(snapshot.world.name)
    expect(context.narration.party[0]?.name).toBe(snapshot.character.name)
    expect(context.narration.tone).toBe(snapshot.world.toneId)
    expect(context.narration.facts.some((fact) => fact.includes('Пролог'))).toBe(true)
    expect(context.narration).not.toHaveProperty('allow')
    expect(context.narration).not.toHaveProperty('policy')
  })

  it('keeps the world/campaign system block out of the user prompt', () => {
    const snapshot = createInitialSnapshot()
    const context = buildDirectorTurnContext(snapshot, {
      playerIntent: 'Я слушаю.',
      turnId: TURN_ID
    })

    expect(context.worldPrompt.systemPrefix).toContain('[МИР]')
    expect(context.worldPrompt.systemPrefix).toContain('[КАМПАНИЯ]')
    expect(context.userPrompt).not.toContain('[МИР]')
    expect(context.userPrompt).not.toContain('[КАМПАНИЯ]')
    expect(context.userPrompt).not.toContain('"world"')
    expect(context.userPrompt).not.toContain('"campaign"')
  })

  it('enforces user, memory and total token budgets', () => {
    const snapshot = inflateSnapshot()
    const context = buildDirectorTurnContext(snapshot, {
      playerIntent: 'Я'.repeat(4000),
      turnId: TURN_ID
    })
    const prompt = parsePrompt(context)

    expect(context.budgets.systemChars).toBeLessThanOrEqual(2600)
    expect(context.budgets.worldChars).toBeLessThanOrEqual(1600)
    expect(context.budgets.campaignChars).toBeLessThanOrEqual(400)
    expect(context.budgets.userTokens).toBeLessThanOrEqual(MAX_USER_CONTEXT_TOKENS)
    expect(context.budgets.memoryTokens).toBeLessThanOrEqual(MAX_MEMORY_TOKENS)
    expect(context.budgets.memoryAndNpcTokens).toBeLessThanOrEqual(1200)
    expect(context.budgets.totalTokens).toBeLessThanOrEqual(MAX_TOTAL_REQUEST_TOKENS)

    // The non-trimmable core survives pressure.
    expect(prompt.scene.summary).toContain(snapshot.world.name)
    expect(prompt.party).toHaveLength(3)
    expect(prompt.playerIntent.length).toBe(4000)

    // Facts are trimmed before NPCs, and NPCs before the party/scene.
    expect(prompt.journal.length).toBeLessThan(5)
    if (prompt.npcs.length < 8) {
      expect(prompt.journal).toHaveLength(0)
    }
    expect(prompt.allow.itemIds.length).toBeLessThanOrEqual(32)
  })

  it('reports stable budgets for the empty V0 memory projection', () => {
    const snapshot = createInitialSnapshot()
    const context = buildDirectorTurnContext(snapshot, {
      playerIntent: 'Я жду.',
      turnId: TURN_ID
    })

    expect(context.memory).toEqual(createEmptyDirectorMemory())
    expect(context.memory.worldFacts).toEqual([])
    expect(context.memory.revealedSecrets).toEqual([])
    expect(context.memory.lastSession).toBeNull()
    expect(context.budgets.memoryTokens).toBeLessThanOrEqual(MAX_MEMORY_TOKENS)
  })

  it('adds combat and dice context without HP or stat blocks', () => {
    const snapshot = createInitialSnapshot()
    snapshot.combat = CombatStateSchema.parse({
      id: 'combat-1',
      encounterId: 'goblin-ambush',
      round: 2,
      turnIndex: 0,
      status: 'active',
      combatants: [
        {
          id: 'pc-1',
          name: 'Лиэль',
          kind: 'player',
          hp: { current: 20, max: 24, temp: 0 },
          ac: 15,
          initiative: 12,
          isActive: true
        },
        {
          id: 'enemy-1',
          name: 'Гоблин',
          kind: 'enemy',
          hp: { current: 7, max: 7, temp: 0 },
          ac: 13,
          initiative: 8,
          isActive: false
        }
      ],
      log: ['Гоблин атакует.', 'Лиэль парирует.']
    })
    snapshot.diceHistory = [
      {
        id: 'roll-1',
        expression: '1d20',
        mode: 'normal',
        rolls: [{ sides: 20, value: 12 }],
        kept: [12],
        modifier: 2,
        total: 14,
        timestamp: '2026-11-21T12:00:00.000Z',
        reason: 'Проверка'
      }
    ]

    const context = buildDirectorTurnContext(snapshot, {
      playerIntent: 'Я атакую.',
      turnId: TURN_ID
    })
    const prompt = parsePrompt(context)

    expect(context.mode).toBe('combat')
    expect(context.state).toEqual({ combatActive: true })
    expect(prompt.combat?.status).toBe('active')
    expect(prompt.combat?.round).toBe(2)
    expect(prompt.combat?.activeName).toBe('Лиэль')
    expect(prompt.combat?.enemyCountBand).toBe('few')
    expect(prompt.combat?.log).toEqual(['Гоблин атакует.', 'Лиэль парирует.'])
    expect(prompt.dice[0]).toContain('1d20')
    expect(prompt.dice[0]).toContain('14')

    const combatJson = JSON.stringify(prompt.combat)
    expect(combatJson).not.toContain('"hp"')
    expect(combatJson).not.toContain('"ac"')
    expect(combatJson).not.toContain('"max"')
  })

  it('redacts the canary from system, user, memory and narration', () => {
    const snapshot = createInitialSnapshot()
    snapshot.world = {
      ...snapshot.world,
      toneNotes: `Тон ${CANARY}`
    }
    snapshot.journal[0] = {
      ...snapshot.journal[0]!,
      body: `${snapshot.journal[0]!.body} ${CANARY}`
    }
    snapshot.npcs[0] = {
      ...snapshot.npcs[0]!,
      name: `Селвин ${CANARY}`,
      notes: `Скрытая заметка ${CANARY}`,
      goals: [`Цель ${CANARY}`],
      fears: [`Страх ${CANARY}`]
    }
    // Legacy secret field: the builder must never read it, and the opaque
    // runtime field must not survive into any prompt string.
    const legacySecretField = 'sec' + 'rets'
    Object.assign(snapshot.npcs[0]!, { [legacySecretField]: [{ text: CANARY }] })

    const context = buildDirectorTurnContext(snapshot, {
      playerIntent: `Я спрашиваю про ${CANARY}.`,
      turnId: TURN_ID
    })

    const haystack = JSON.stringify({
      system: context.worldPrompt.systemPrefix,
      user: context.userPrompt,
      memory: context.memory,
      narration: context.narration
    })

    expect(haystack).not.toContain(CANARY)
    expect(JSON.stringify(context)).not.toContain(CANARY)
    expect(context.worldPrompt.systemPrefix).not.toContain(CANARY)
    expect(context.userPrompt).not.toContain(CANARY)
    expect(JSON.stringify(context.memory)).not.toContain(CANARY)
    expect(JSON.stringify(context.narration)).not.toContain(CANARY)
    expect(context.userPrompt).not.toContain('"secrets":')
  })

  it('accepts a legacy snapshot without world/campaign and strips legacy secrets', () => {
    const base = createInitialSnapshot()
    const legacy = { ...base } as Record<string, unknown>
    delete legacy.schemaVersion
    delete legacy.revision
    delete legacy.world
    delete legacy.campaign
    legacy.snapshotVersion = 1

    const legacyNpc: Record<string, unknown> = {
      ...(base.npcs[0] as unknown as Record<string, unknown>),
      name: `Селвин ${CANARY}`
    }
    const legacySecretField = 'sec' + 'rets'
    legacyNpc[legacySecretField] = [{ text: CANARY }]
    legacy.npcs = [legacyNpc]

    const context = buildDirectorTurnContext(legacy as unknown as GameSnapshot, {
      playerIntent: 'Я оглядываюсь.',
      turnId: TURN_ID
    })

    expect(context.seq).toBe(0)
    expect(context.worldPrompt.systemPrefix).toContain('Осколки короны')
    expect(context.worldPrompt.systemPrefix).not.toContain(CANARY)
    expect(context.userPrompt).not.toContain(CANARY)
  })

  it('produces a deterministic prompt for identical input and replay', () => {
    const snapshot = createInitialSnapshot()
    const first = buildDirectorTurnContext(snapshot, {
      playerIntent: 'Я осматриваю прилавок.',
      turnId: TURN_ID
    })
    const second = buildDirectorTurnContext(structuredClone(snapshot), {
      playerIntent: 'Я осматриваю прилавок.',
      turnId: TURN_ID
    })

    expect(second).toEqual(first)
    expect(second.userPrompt).toBe(first.userPrompt)
    expect(second.worldPrompt).toEqual(first.worldPrompt)

    const replayed = buildDirectorTurnContext(structuredClone(snapshot), {
      playerIntent: 'Я осматриваю прилавок.'
    })
    const replayedAgain = buildDirectorTurnContext(structuredClone(snapshot), {
      playerIntent: 'Я осматриваю прилавок.'
    })
    expect(replayed.turnId).toBe(replayedAgain.turnId)
    expect(replayed.turnId).toMatch(/^turn-[A-Za-z0-9-]{1,40}$/)
  })

  it('keeps DirectorTurnRequest strict and host-owned', () => {
    expect(
      DirectorTurnRequestSchema.safeParse({ playerIntent: 'Я оглядываюсь.' }).success
    ).toBe(true)
    expect(
      DirectorTurnRequestSchema.safeParse({
        playerIntent: 'Я оглядываюсь.',
        turnId: TURN_ID
      }).success
    ).toBe(true)

    for (const forbidden of [
      { scene: 'Поддельная сцена' },
      { party: [{ name: 'Самозванец', summary: '' }] },
      { facts: ['Поддельный факт'] },
      { tone: 'grim' },
      { allow: { encounterIds: ['fake-encounter'] } },
      { policy: { combatPolicy: 'auto' } },
      { world: { id: 'fake-world' } },
      { campaign: { status: 'ended' } }
    ]) {
      expect(
        DirectorTurnRequestSchema.safeParse({
          playerIntent: 'Я оглядываюсь.',
          ...forbidden
        }).success
      ).toBe(false)
    }
  })

  it('documents the frozen overflow order', () => {
    expect(DIRECTOR_REDACTION_ORDER).toEqual([
      'facts.journal',
      'facts.combatLog',
      'facts.dice',
      'memory.worldFacts',
      'memory.lastSession',
      'npcs',
      'allow.tradeItems',
      'allow.encounters',
      'memory.revealedSecretsOutsideScene'
    ])
  })
})
