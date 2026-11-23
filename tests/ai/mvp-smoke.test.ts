import { afterEach, describe, expect, it, vi } from 'vitest'

import { createMockAiProvider } from '@ai/mockProvider'
import { srd2014Pack } from '@content/srd'
import { buildCharacter } from '@core/characterBuilder'
import {
  CharacterSheetSchema,
  GameSnapshotSchema
} from '@shared/contracts'
import type {
  AiNarrationRequest,
  CharacterBuildInput,
  GameSnapshot
} from '@shared/contracts'
import { FEATURE_FLAGS } from '@shared/features'

const REQUEST: AiNarrationRequest = {
  scene: 'Таверна «Медный кот», поздний вечер.',
  playerIntent: 'Оглядеться и прислушаться к разговорам.',
  party: [
    { name: 'Лиара', summary: 'бард, внимательная к деталям' },
    { name: 'Кай', summary: 'плут, держится в тени' }
  ],
  facts: ['Дверь на втором этаже заперта.', 'Трактирщик нервничает.'],
  tone: 'mysterious'
}

function buildTestCharacter(): ReturnType<typeof buildCharacter> {
  const bard = srd2014Pack.classes.find((candidate) => candidate.id === 'bard')
  if (bard === undefined) {
    throw new Error('SRD bard class is missing from the content pack.')
  }

  const build: CharacterBuildInput = {
    name: 'Смоук-тест',
    species: 'Human',
    background: 'Folk Hero',
    gender: 'female',
    classes: [{ classId: bard.id, level: 1 }],
    abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 12, cha: 15 },
    skillChoices: bard.skillChoices.options.slice(0, bard.skillChoices.count)
  }

  return buildCharacter(build)
}

function emptySnapshot(character: ReturnType<typeof buildCharacter>): GameSnapshot {
  return GameSnapshotSchema.parse({
    sessionId: 'session-mvp-smoke',
    character,
    companions: [],
    combat: null,
    journal: [],
    npcs: [],
    diceHistory: []
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('MVP AI smoke (mock provider)', () => {
  it('narrates offline and returns usage without touching fetch', async () => {
    const fetchMock = vi.fn(() => {
      throw new Error('network must not be used in the offline MVP')
    })
    vi.stubGlobal('fetch', fetchMock)
    const provider = createMockAiProvider({ model: 'mvp-smoke', latencyMs: 7 })

    const response = await provider.narrate(REQUEST)
    const health = await provider.testConnection()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(response.narration).toContain('[mock]')
    expect(response.narration).toContain(REQUEST.scene)
    expect(response.narration).toContain(REQUEST.playerIntent)
    expect(response.addressed).toEqual(REQUEST.party.map((member) => member.name))
    expect(response.suggestions.length).toBeGreaterThan(0)
    expect(response.usage).toBeDefined()
    expect(response.usage?.inputTokens).toBeGreaterThan(0)
    expect(response.usage?.outputTokens).toBeGreaterThan(0)
    expect(response.usage?.costUsd).toBe(0)
    expect(health).toEqual({
      ok: true,
      message: expect.stringContaining('mvp-smoke'),
      model: 'mvp-smoke',
      latencyMs: 7
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('turns a built character into a schema-valid game snapshot', async () => {
    const provider = createMockAiProvider()
    const narration = await provider.narrate(REQUEST)
    const sheet = buildTestCharacter()
    const snapshot = emptySnapshot(sheet)

    expect(CharacterSheetSchema.parse(sheet)).toEqual(sheet)
    expect(sheet.spells.length).toBeGreaterThan(0)
    expect(snapshot.character.id).toBe(sheet.id)
    expect(snapshot.character.name).toBe('Смоук-тест')
    expect(snapshot.combat).toBeNull()
    expect(narration.narration.length).toBeGreaterThan(0)
  })

  it('keeps the network transport off in this MVP build', () => {
    expect(FEATURE_FLAGS.network).toBe(false)
  })
})
