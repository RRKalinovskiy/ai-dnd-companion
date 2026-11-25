import { afterEach, describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type { DirectorTurnRequest, GameSnapshot } from '@shared/contracts'

import { buildDirectorSystemPrompt } from '../../src/main/aiDirector/directorPrompt'
import {
  AiDirectorService,
  type DirectorProviderOutput
} from '../../src/main/aiDirector/directorService'
import type { DirectorTurnContext } from '../../src/main/aiDirector/directorTurnContext'
import {
  NARRATION_STYLE_REWRITE_INSTRUCTION,
  NARRATION_STYLE_RULES,
  analyzeNarrationStyle,
  buildNarrationRewritePrompt,
  getNarrationStyleRewriteCounters,
  isNarrationStyleValid,
  shouldRewriteStyle,
  type NarrationTellCode
} from '../../src/main/aiDirector/narrationStyle'
import { ProposalStore } from '../../src/main/aiDirector/proposalStore'

const BAD_NARRATION =
  'Старый клинок символизирует память рода и играет важную роль в судьбе деревни. Герой стоит у ворот, ветер треплет плащ, и никто не решается заговорить первым.'

const CLEAN_NARRATION =
  'Дождь бьёт по крыше. Трактирщик ставит кружку, вытирает руки о фартук. «Дорога закрыта», — говорит он и кивает на тёмное окно. За столом кто-то роняет ложку.'

const MONOTONE_NARRATION =
  'Ветер гонит пыль по дороге. Путник идёт мимо старых ворот. Собака спит у тёплой печи. Женщина ставит хлеб на стол. Мальчик прячет монету в рукав.'

const TELL_SAMPLES: ReadonlyArray<{ code: NarrationTellCode; text: string }> = [
  { code: 'significance', text: 'Старый клинок символизирует память рода.' },
  { code: 'notJustBut', text: 'Это не просто меч, а память о погибшем брате.' },
  { code: 'triad', text: 'Ему нужны сила, ловкость и выносливость.' },
  { code: 'vagueAuthority', text: 'По словам очевидцев, в лесу видели волка.' },
  { code: 'didactic', text: 'Стоит отметить, что дорога опасна.' },
  { code: 'summaryTone', text: 'В итоге путники возвращаются домой.' },
  { code: 'promo', text: 'Перед ними открывается захватывающий вид.' },
  { code: 'dashOveruse', text: 'Он вошёл — и остановился — у самого порога.' },
  {
    code: 'metaphorOveruse',
    text: 'Снег лежит словно пепел, а крыши будто покрыты солью.'
  },
  { code: 'cliffhanger', text: 'Что же будет дальше?' },
  { code: 'latinMarkdown', text: 'Это **важно** для всех.' },
  { code: 'nameSubstitution', text: 'Главный герой входит в зал.' },
  { code: 'longMonotone', text: MONOTONE_NARRATION }
]

function envelope(
  turnId: string,
  narration: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    v: 1,
    turnId,
    seq: 0,
    narration,
    addressed: [],
    suggestions: [],
    directives: [],
    ...overrides
  }
}

function serviceWith(
  complete: (context: DirectorTurnContext) => Promise<DirectorProviderOutput>,
  snapshot: GameSnapshot
) {
  const applyAction = vi.fn(async () => undefined)
  const service = new AiDirectorService({
    provider: { complete },
    actionPort: { applyAction },
    store: new ProposalStore({ now: () => 0 })
  })
  const request: DirectorTurnRequest = {
    playerIntent: 'Осматриваюсь.',
    turnId: 'turn-style-1'
  }

  return { service, request, snapshot, applyAction }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('narration style rules', () => {
  it('keeps the prompt block compact and bans the generated tells', () => {
    const lines = NARRATION_STYLE_RULES.split('\n')
    expect(lines.length).toBeGreaterThanOrEqual(10)
    expect(lines.length).toBeLessThanOrEqual(18)
    expect(NARRATION_STYLE_RULES).toContain('символизирует')
    expect(NARRATION_STYLE_RULES).toContain('не просто X, а Y')
    expect(NARRATION_STYLE_RULES).toContain('markdown')
    expect(NARRATION_STYLE_RULES).toContain('одну точную физическую деталь')
    expect(NARRATION_STYLE_RULES).toContain('перебиваниями')
  })

  it('appends the style block to the system prompt before the JSON contract', () => {
    const prompt = buildDirectorSystemPrompt({
      worldPrompt: { systemPrefix: '[МИР] Ольховый Брод' },
      turnId: 'turn-style-1',
      seq: 0
    } as Parameters<typeof buildDirectorSystemPrompt>[0])

    expect(prompt).toContain('[МИР] Ольховый Брод')
    expect(prompt).toContain('[СТИЛЬ СЦЕНЫ]')
    expect(prompt).toContain('[ФОРМАТ ОТВЕТА]')
    expect(prompt.indexOf('[СТИЛЬ СЦЕНЫ]')).toBeLessThan(
      prompt.indexOf('[ФОРМАТ ОТВЕТА]')
    )
    expect(prompt).toContain('"narration"')
  })

  it('keeps the rewrite instruction focused on narration only', () => {
    const prompt = buildNarrationRewritePrompt('{"turn":{"turnId":"t"}}', BAD_NARRATION)
    expect(prompt).toContain(NARRATION_STYLE_REWRITE_INSTRUCTION)
    expect(prompt).toContain(BAD_NARRATION)
    expect(NARRATION_STYLE_REWRITE_INSTRUCTION).toContain('Не меняй')
    expect(NARRATION_STYLE_REWRITE_INSTRUCTION).toContain('тот же JSON')
  })
})

describe('analyzeNarrationStyle', () => {
  it.each(TELL_SAMPLES)('detects $code', ({ code, text }) => {
    const analysis = analyzeNarrationStyle(text)
    expect(analysis.tells.map((entry) => entry.code)).toContain(code)
    expect(analysis.tells.find((entry) => entry.code === code)?.sample.length).toBeGreaterThan(0)
  })

  it('scores a clean living scene at zero', () => {
    const analysis = analyzeNarrationStyle(CLEAN_NARRATION)
    expect(analysis.tells).toEqual([])
    expect(analysis.score).toBe(0)
    expect(shouldRewriteStyle(analysis)).toBe(false)
  })

  it('uses hard tells and a score threshold for rewrites', () => {
    const hard = analyzeNarrationStyle('Клинок символизирует власть.')
    expect(hard.score).toBeLessThan(3)
    expect(shouldRewriteStyle(hard)).toBe(true)

    const soft = analyzeNarrationStyle(
      'В итоге они возвращаются. По словам очевидцев, дорога пуста.'
    )
    expect(soft.score).toBeGreaterThanOrEqual(3)
    expect(shouldRewriteStyle(soft)).toBe(true)

    const singleSoft = analyzeNarrationStyle('В итоге они возвращаются домой.')
    expect(singleSoft.score).toBeLessThan(3)
    expect(shouldRewriteStyle(singleSoft)).toBe(false)
  })

  it('accepts only contract-valid rewritten text', () => {
    expect(isNarrationStyleValid(CLEAN_NARRATION)).toBe(true)
    expect(isNarrationStyleValid('Коротко.')).toBe(false)
    expect(isNarrationStyleValid(`${CLEAN_NARRATION} **жирный**`)).toBe(false)
    expect(isNarrationStyleValid('а'.repeat(1801))).toBe(false)
  })
})

describe('AiDirectorService style rewrite', () => {
  it('does not rewrite a clean scene', async () => {
    const snapshot = createInitialSnapshot()
    const complete = vi.fn(async (context: DirectorTurnContext) => ({
      raw: envelope(context.turnId, CLEAN_NARRATION)
    }))
    const { service, request } = serviceWith(complete, snapshot)

    const result = await service.handleTurn(request, snapshot)

    expect(result.narration).toBe(CLEAN_NARRATION)
    expect(complete).toHaveBeenCalledTimes(1)
  })

  it('rewrites once and replaces the narration when the score improves', async () => {
    const snapshot = createInitialSnapshot()
    const before = getNarrationStyleRewriteCounters().applied
    const complete = vi
      .fn<(context: DirectorTurnContext) => Promise<DirectorProviderOutput>>()
      .mockImplementationOnce(async (context) => ({
        raw: envelope(context.turnId, BAD_NARRATION)
      }))
      .mockImplementationOnce(async (context) => ({
        raw: envelope(context.turnId, CLEAN_NARRATION)
      }))
    const { service, request } = serviceWith(complete, snapshot)

    const result = await service.handleTurn(request, snapshot)

    expect(complete).toHaveBeenCalledTimes(2)
    expect(result.narration).toBe(CLEAN_NARRATION)
    expect(getNarrationStyleRewriteCounters().applied).toBe(before + 1)
    expect(complete.mock.calls[1]?.[0].userPrompt).toContain(
      NARRATION_STYLE_REWRITE_INSTRUCTION
    )
    expect(complete.mock.calls[1]?.[0].userPrompt).toContain(BAD_NARRATION)
  })

  it('keeps the original when the rewrite is not better', async () => {
    const snapshot = createInitialSnapshot()
    const complete = vi
      .fn<(context: DirectorTurnContext) => Promise<DirectorProviderOutput>>()
      .mockImplementation(async (context) => ({
        raw: envelope(context.turnId, BAD_NARRATION)
      }))
    const { service, request } = serviceWith(complete, snapshot)

    const result = await service.handleTurn(request, snapshot)

    expect(complete).toHaveBeenCalledTimes(2)
    expect(result.narration).toBe(BAD_NARRATION)
  })

  it('keeps the original when the rewrite changes directives or suggestions', async () => {
    const snapshot = createInitialSnapshot()
    const complete = vi
      .fn<(context: DirectorTurnContext) => Promise<DirectorProviderOutput>>()
      .mockImplementationOnce(async (context) => ({
        raw: envelope(context.turnId, BAD_NARRATION)
      }))
      .mockImplementationOnce(async (context) => ({
        raw: envelope(context.turnId, CLEAN_NARRATION, {
          suggestions: ['Осмотреть ворота']
        })
      }))
    const { service, request } = serviceWith(complete, snapshot)

    const result = await service.handleTurn(request, snapshot)

    expect(complete).toHaveBeenCalledTimes(2)
    expect(result.narration).toBe(BAD_NARRATION)
    expect(result.suggestions).toEqual([])
  })

  it('keeps the original when the rewrite provider throws', async () => {
    const snapshot = createInitialSnapshot()
    const complete = vi
      .fn<(context: DirectorTurnContext) => Promise<DirectorProviderOutput>>()
      .mockImplementationOnce(async (context) => ({
        raw: envelope(context.turnId, BAD_NARRATION)
      }))
      .mockImplementationOnce(async () => {
        throw new Error('provider down')
      })
    const { service, request } = serviceWith(complete, snapshot)

    const result = await service.handleTurn(request, snapshot)

    expect(complete).toHaveBeenCalledTimes(2)
    expect(result.narration).toBe(BAD_NARRATION)
    expect(result.error).toBeUndefined()
  })

  it('logs the event with scores and codes but never the narration', async () => {
    const snapshot = createInitialSnapshot()
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const complete = vi
      .fn<(context: DirectorTurnContext) => Promise<DirectorProviderOutput>>()
      .mockImplementationOnce(async (context) => ({
        raw: envelope(context.turnId, BAD_NARRATION)
      }))
      .mockImplementationOnce(async (context) => ({
        raw: envelope(context.turnId, CLEAN_NARRATION)
      }))
    const { service, request } = serviceWith(complete, snapshot)

    await service.handleTurn(request, snapshot)

    const event = info.mock.calls.find(([label]) => label === 'narration.style.rewrite')
    expect(event).toBeDefined()
    const payload = JSON.stringify(event?.[1] ?? {})
    expect(payload).toContain('significance')
    expect(payload).not.toContain('символизирует')
    expect(payload).not.toContain('трактирщик')
  })
})
