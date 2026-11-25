import { afterEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type { AiTextCompletionRequest } from '@shared/ai'
import type { CharacterBuildInput } from '@shared/contracts'
import type { WorldConfigDraft } from '@shared/world'

import {
  GameService, INTRO_MAX_CHARS, INTRO_MIN_CHARS, buildFallbackIntro, buildIntroContext,
  createCampaignService, createChatService, createHeroService, createNewGameService,
  createWorldIntroService, normalizeIntroText, worldIntroMessageId,
  type WorldIntroAiPort, type WorldIntroChatPort
} from '../../src/main/services'
import { createStorage, type Storage } from '../../src/storage'
import { WORLD_A, makeWorldDraft } from './campaignServicesFixture'

const START = '2026-11-25T12:00:00.000Z'
const SECRET_MARKER = 'SECRET_MARKER'
const AI_INTRO = [
  'Аэлита прибыла в Ольховый Брод на исходе дня, когда туман поднимался над рекой, а вывески трактиров гасли одна за другой. Она не искала славы — только следы старой карты, оставленной наставником перед исчезновением.',
  'Теперь ей предстоит понять, кто в городе хранит молчание и почему древняя реликвия снова упоминается в разговорах. Дорога ведёт вглубь земель, где каждый союзник может оказаться врагом, а цель — вернуть Солнечный диск — становится всё ближе.'
].join('\n\n')

function makeBuild(): CharacterBuildInput {
  return {
    name: 'Аэлита',
    species: 'Elf',
    background: 'Noble',
    gender: 'female',
    classes: [{ classId: 'fighter', level: 1 }],
    abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
    skillChoices: ['athletics', 'perception']
  }
}
function paragraphs(text: string): string[] {
  return text.split(/\n\s*\n/)
}

let activeStorage: Storage | null = null

afterEach(() => {
  activeStorage?.close()
  activeStorage = null
})

async function createFixture(
  options: {
    ai?: WorldIntroAiPort | null
    draft?: WorldConfigDraft
    chatPort?: WorldIntroChatPort
    timeoutMs?: number
  } = {}
) {
  const storage = createStorage(':memory:')
  activeStorage = storage
  const campaigns = createCampaignService({
    storage,
    newId: () => WORLD_A,
    newSeed: () => 'seed-intro-test'
  })
  const heroes = createHeroService({ storage })
  const game = new GameService(storage, createInitialSnapshot())
  const chat = createChatService({ storage })
  const intro = createWorldIntroService({
    chat: options.chatPort ?? chat,
    ai: options.ai ?? null,
    now: () => new Date(START),
    timeoutMs: options.timeoutMs ?? 500
  })
  const newGame = createNewGameService({
    storage,
    heroes,
    game,
    intro,
    now: () => new Date(START)
  })
  await campaigns.createWorld(options.draft ?? makeWorldDraft('Мир А'), { activate: true })
  return { storage, newGame, chat }
}

describe('world intro after hero creation', () => {
  it('appends one assistant intro with the deterministic id and is idempotent', async () => {
    let calls = 0
    const fixture = await createFixture({
      ai: {
        completeText: async () => {
          calls += 1
          return { text: AI_INTRO }
        }
      }
    })
    await fixture.newGame.startHeroSession(WORLD_A, makeBuild())
    await fixture.newGame.startHeroSession(WORLD_A, makeBuild())
    const messages = await fixture.chat.list(WORLD_A)
    expect(calls).toBe(1)
    expect(messages).toHaveLength(1)
    expect(messages[0]?.id).toBe(worldIntroMessageId(WORLD_A))
    expect(messages[0]?.role).toBe('assistant')
    expect(messages[0]?.worldId).toBe(WORLD_A)
    expect(messages[0]?.sessionId).toBe(WORLD_A)
    expect(messages[0]?.text).toBe(AI_INTRO)
    expect(paragraphs(messages[0]?.text ?? '')).toHaveLength(2)
    expect(messages[0]?.text.length).toBeGreaterThanOrEqual(INTRO_MIN_CHARS)
    expect(messages[0]?.text.length).toBeLessThanOrEqual(INTRO_MAX_CHARS)
  })

  it('falls back deterministically when the provider fails or times out', async () => {
    const failing = await createFixture({
      ai: {
        completeText: async () => {
          throw new Error('provider is down')
        }
      }
    })
    const snapshot = await failing.newGame.startHeroSession(WORLD_A, makeBuild())
    const world = failing.storage.worlds.get(WORLD_A)
    expect(world).not.toBeNull()
    const expected = buildFallbackIntro(buildIntroContext(world!, snapshot.character))
    const [message] = await failing.chat.list(WORLD_A)
    expect(message?.text).toBe(expected)
    const hanging = await createFixture({
      ai: { completeText: () => new Promise<never>(() => undefined) },
      timeoutMs: 20
    })
    await hanging.newGame.startHeroSession(WORLD_A, makeBuild())
    const [timedOut] = await hanging.chat.list(WORLD_A)
    expect(timedOut?.text.length).toBeGreaterThanOrEqual(INTRO_MIN_CHARS)
    expect(paragraphs(timedOut?.text ?? '')).toHaveLength(2)
  })

  it('keeps hero creation successful when chat cannot store the intro', async () => {
    const fixture = await createFixture({
      chatPort: {
        list: async () => [],
        appendAssistant: async () => {
          throw new Error('disk full')
        }
      }
    })
    const snapshot = await fixture.newGame.startHeroSession(WORLD_A, makeBuild())
    expect(snapshot.heroId).toBeDefined()
    expect(await fixture.chat.list(WORLD_A)).toEqual([])
  })

  it('scopes the prompt to public fields and redacts a secret marker', async () => {
    const draft = makeWorldDraft('Мир А')
    draft.contentBoundaries = {
      lines: [],
      veils: [],
      notes: 'SECRET_MARKER: скрытая заметка мастера'
    }
    const calls: AiTextCompletionRequest[] = []
    const fixture = await createFixture({
      draft,
      ai: {
        completeText: async (request) => {
          calls.push(request)
          return { text: `${AI_INTRO} SECRET_MARKER` }
        }
      }
    })
    const snapshot = await fixture.newGame.startHeroSession(WORLD_A, makeBuild())
    const world = fixture.storage.worlds.get(WORLD_A)
    const prompt =
      calls[0] === undefined ? '' : `${calls[0].systemPrompt}\n${calls[0].userPrompt}`
    const [message] = await fixture.chat.list(WORLD_A)

    expect(snapshot.worldId).toBe(WORLD_A)
    expect(prompt).toContain('Мир А')
    expect(prompt).toContain('Аэлита')
    expect(prompt).toContain('Ольховый Брод')
    expect(prompt).not.toContain(world!.config.seed)
    expect(prompt).not.toContain(WORLD_A)
    expect(prompt).not.toContain(SECRET_MARKER)
    expect(prompt).not.toContain('скрытая заметка')
    expect(message?.text).not.toContain(SECRET_MARKER)
    expect(message?.text.length).toBeLessThanOrEqual(INTRO_MAX_CHARS)
  })
})

describe('intro text normalization', () => {
  it('cleans markdown, rejects JSON and clips a too-long answer', () => {
    const [first, second] = AI_INTRO.split('\n\n')
    const normalized = normalizeIntroText(`## Начало\n${first}\n\n- ${second}`)
    expect(normalized).not.toBeNull()
    expect(paragraphs(normalized ?? '')).toHaveLength(2)
    expect(normalized).not.toContain('#')
    expect(normalized).not.toContain('- ')

    expect(normalizeIntroText('```json\n{"narration":"не показывать"}\n```')).toBeNull()
    expect(normalizeIntroText('Слишком коротко.')).toBeNull()

    const longFirst = `${'Слово '.repeat(140)}Конец.`
    const longSecond = `${'Другое '.repeat(140)}Финал.`
    const clipped = normalizeIntroText(`${longFirst}\n\n${longSecond}`)
    expect(clipped).not.toBeNull()
    expect(clipped!.length).toBeLessThanOrEqual(INTRO_MAX_CHARS)
    expect(paragraphs(clipped!)).toHaveLength(2)
  })
})
