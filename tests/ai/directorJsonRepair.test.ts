import { describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type { AiDirectorCompletionRequest, AiProvider } from '@shared/ai'
import type { AiSettings } from '@shared/contracts'

import {
  AiDirectorService,
  type DirectorProviderCompletionOptions
} from '../../src/main/aiDirector/directorService'
import { createDirectorProviderAdapter } from '../../src/main/aiDirector/directorProviderAdapter'
import {
  buildDirectorTurnContext,
  type DirectorTurnContext
} from '../../src/main/aiDirector/directorTurnContext'
import { AiService } from '../../src/main/services/aiService'

/**
 * The chat failure was `invalid-json` on every director turn: the model wraps
 * or truncates the envelope and the old parser accepted only bare JSON. These
 * tests pin the tolerant extraction, the single repair retry, its sampling
 * parameters and the output-token floor.
 */

const NARRATION =
  'Дорога уходит в сумерки, и впереди слышен хриплый смех. Гоблины выбираются из-за камней, перекрывая путь каравану. Вожак поднимает ржавый клинок и указывает на повозку.'

const PLAYER_INTENT = 'Иду по дороге.'

function envelope(turnId: string): Record<string, unknown> {
  return {
    v: 1,
    turnId,
    seq: 0,
    narration: NARRATION,
    addressed: [],
    suggestions: [],
    directives: []
  }
}

function json(turnId: string): string {
  return JSON.stringify(envelope(turnId))
}

function harness(outputs: readonly (string | Error)[]) {
  const pending = [...outputs]
  const complete = vi.fn(
    async (
      _context: DirectorTurnContext,
      _options?: DirectorProviderCompletionOptions
    ) => {
      const next = pending.shift()
      if (next === undefined) {
        throw new Error('Unexpected extra provider call.')
      }
      if (next instanceof Error) {
        throw next
      }
      return { raw: next }
    }
  )

  const service = new AiDirectorService({
    provider: { complete },
    actionPort: { applyAction: async () => undefined }
  })

  return { service, complete, snapshot: createInitialSnapshot() }
}

describe('director JSON extraction', () => {
  it('accepts a bare JSON envelope without a repair call', async () => {
    const turnId = 'turn-json-direct'
    const { service, complete, snapshot } = harness([json(turnId)])

    const result = await service.handleTurn(
      { playerIntent: PLAYER_INTENT, turnId },
      snapshot
    )

    expect(result.error).toBeUndefined()
    expect(result.narration).toBe(NARRATION)
    expect(complete).toHaveBeenCalledTimes(1)
  })

  it('accepts a ```json fenced envelope without a repair call', async () => {
    const turnId = 'turn-json-fenced'
    const { service, complete, snapshot } = harness([
      '```json\n' + json(turnId) + '\n```'
    ])

    const result = await service.handleTurn(
      { playerIntent: PLAYER_INTENT, turnId },
      snapshot
    )

    expect(result.error).toBeUndefined()
    expect(result.narration).toBe(NARRATION)
    expect(complete).toHaveBeenCalledTimes(1)
  })

  it('accepts prose before and after the JSON object without a repair call', async () => {
    const turnId = 'turn-json-prose'
    const { service, complete, snapshot } = harness([
      `Вот продолжение сцены:\n${json(turnId)}\n\nНадеюсь, этого достаточно.`
    ])

    const result = await service.handleTurn(
      { playerIntent: PLAYER_INTENT, turnId },
      snapshot
    )

    expect(result.error).toBeUndefined()
    expect(result.narration).toBe(NARRATION)
    expect(complete).toHaveBeenCalledTimes(1)
  })

  it('ignores braces inside JSON strings when slicing prose-wrapped JSON', async () => {
    const turnId = 'turn-json-braces'
    const payload = {
      ...envelope(turnId),
      narration: `${NARRATION} Ворота склепа скрипнули: «}» и снова закрылись.`
    }
    const { service, complete, snapshot } = harness([
      `Ответ мастера:\n${JSON.stringify(payload)}\nКонец ответа.`
    ])

    const result = await service.handleTurn(
      { playerIntent: PLAYER_INTENT, turnId },
      snapshot
    )

    expect(result.error).toBeUndefined()
    expect(result.narration).toBe(payload.narration)
    expect(complete).toHaveBeenCalledTimes(1)
  })

  it('accepts a BOM before the JSON object without a repair call', async () => {
    const turnId = 'turn-json-bom'
    const { service, complete, snapshot } = harness([`\uFEFF${json(turnId)}`])

    const result = await service.handleTurn(
      { playerIntent: PLAYER_INTENT, turnId },
      snapshot
    )

    expect(result.error).toBeUndefined()
    expect(result.narration).toBe(NARRATION)
    expect(complete).toHaveBeenCalledTimes(1)
  })
})

describe('director invalid-json repair retry', () => {
  it('retries exactly once on a truncated envelope and accepts the repair', async () => {
    const turnId = 'turn-json-repair-ok'
    const truncated = json(turnId).slice(0, -24)
    const { service, complete, snapshot } = harness([truncated, json(turnId)])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    try {
      const result = await service.handleTurn(
        { playerIntent: PLAYER_INTENT, turnId },
        snapshot
      )

      expect(result.error).toBeUndefined()
      expect(result.narration).toBe(NARRATION)
      expect(complete).toHaveBeenCalledTimes(2)
      expect(warn).toHaveBeenCalledTimes(1)

      const repairCall = complete.mock.calls[1]
      expect(repairCall?.[0].turnId).toBe(turnId)
      expect(repairCall?.[0].userPrompt).toContain('[ИСПРАВЛЕНИЕ JSON]')
      expect(repairCall?.[1]?.temperature).toBe(0.2)
      expect(repairCall?.[1]?.maxOutputTokens).toBeGreaterThanOrEqual(1600)
    } finally {
      warn.mockRestore()
    }
  })

  it('returns the original typed invalid-json when the repair also fails', async () => {
    const turnId = 'turn-json-repair-fail'
    const truncated = json(turnId).slice(0, -24)
    const { service, complete, snapshot } = harness([truncated, truncated])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    try {
      const result = await service.handleTurn(
        { playerIntent: PLAYER_INTENT, turnId },
        snapshot
      )

      expect(result.error?.code).toBe('invalid-json')
      expect(result.narration).toBe('')
      expect(result.receipts).toEqual([])
      expect(complete).toHaveBeenCalledTimes(2)
      expect(warn).toHaveBeenCalledTimes(2)
    } finally {
      warn.mockRestore()
    }
  })

  it('does not retry a schema failure', async () => {
    const turnId = 'turn-json-schema-only'
    const broken = { ...envelope(turnId), extra: true }
    const complete = vi.fn(async () => ({ raw: broken }))
    const service = new AiDirectorService({
      provider: { complete },
      actionPort: { applyAction: async () => undefined }
    })

    const result = await service.handleTurn(
      { playerIntent: PLAYER_INTENT, turnId },
      createInitialSnapshot()
    )

    expect(result.error?.code).toBe('invalid-schema')
    expect(complete).toHaveBeenCalledTimes(1)
  })

  it('logs only rawLength plus 80-character head/tail and never a planted secret', async () => {
    const turnId = 'turn-json-log'
    const secret = 'sk-live-TOPSECRET'
    const broken = `${'a'.repeat(200)}${secret}${'b'.repeat(200)}`
    const { service, snapshot } = harness([broken, broken])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    try {
      const result = await service.handleTurn(
        { playerIntent: PLAYER_INTENT, turnId },
        snapshot
      )

      expect(result.error?.code).toBe('invalid-json')
      expect(warn).toHaveBeenCalledTimes(2)

      for (const call of warn.mock.calls) {
        const line = String(call[0])
        expect(line).toMatch(
          /^\[ai\] director invalid-json rawLength=\d+ head="[^"]*" tail="[^"]*"$/
        )
        expect(line).not.toContain(secret)
        expect(line).not.toContain('Authorization')

        const head = /head="([^"]*)"/.exec(line)?.[1] ?? ''
        const tail = /tail="([^"]*)"/.exec(line)?.[1] ?? ''
        expect(head.length).toBeLessThanOrEqual(80)
        expect(tail.length).toBeLessThanOrEqual(80)
      }
    } finally {
      warn.mockRestore()
    }
  })
})

describe('director repair provider options', () => {
  it('forwards temperature 0.2 and the 1600-token floor to the provider request', async () => {
    const completeDirector = vi.fn(
      async (_request: AiDirectorCompletionRequest) => ({
        raw: json('turn-adapter')
      })
    )
    const adapter = createDirectorProviderAdapter({ completeDirector })
    const context = buildDirectorTurnContext(createInitialSnapshot(), {
      playerIntent: PLAYER_INTENT,
      turnId: 'turn-adapter'
    })

    await adapter.complete(context, {
      temperature: 0.2,
      maxOutputTokens: 1600
    })

    const request = completeDirector.mock.calls[0]?.[0]
    expect(request?.temperature).toBe(0.2)
    expect(request?.maxOutputTokens).toBe(1600)
  })
})

describe('director output-token floor', () => {
  function settingsWith(maxTokens: number): AiSettings {
    return {
      providerId: 'opencode-go',
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      model: 'deepseek-v4.1-flash',
      headers: {},
      temperature: 0.7,
      maxTokens,
      budgetUsd: 0.5
    }
  }

  async function captureDirectorRequest(
    maxTokens: number
  ): Promise<{ request: AiDirectorCompletionRequest | undefined; settings: AiSettings }> {
    const settings = settingsWith(maxTokens)
    let request: AiDirectorCompletionRequest | undefined

    const provider: AiProvider = {
      async testConnection() {
        return { ok: true, message: 'ok' }
      },
      async narrate() {
        return { narration: NARRATION, addressed: [], suggestions: [] }
      },
      async completeDirector(input) {
        request = input
        return { raw: json('turn-token-floor') }
      }
    }

    const service = new AiService(
      {
        getSettings: async () => settings,
        getApiKey: async () => 'sk-test-key'
      },
      () => provider
    )

    await service.completeDirector({ systemPrompt: 'system', userPrompt: 'user' })
    return { request, settings }
  }

  it('raises a saved 600-token setting to 1600 for director turns only', async () => {
    const { request, settings } = await captureDirectorRequest(600)

    expect(request?.maxOutputTokens).toBe(1600)
    expect(settings.maxTokens).toBe(600)
  })

  it('keeps a higher user value above the floor', async () => {
    const { request } = await captureDirectorRequest(2000)
    expect(request?.maxOutputTokens).toBe(2000)
  })

  it('clamps to the host request schema upper bound', async () => {
    const { request } = await captureDirectorRequest(8192)
    expect(request?.maxOutputTokens).toBe(4000)
  })
})
