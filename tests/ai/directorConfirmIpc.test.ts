import { describe, expect, it, vi } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type {
  AiConnectionTest,
  AiNarrationRequest,
  AiNarrationResponse,
  AiSettings,
  DirectorTurnRequest,
  GameIntent,
  GameSnapshot
} from '@shared/contracts'
import type { AiDirectorCompletion, AiDirectorCompletionRequest } from '@shared/ai'
import type { ServerIntent } from '@shared/director'
import { IpcChannels, type IpcChannel } from '@shared/ipc'

import { createDirectorProviderAdapter } from '../../src/main/aiDirector/directorProviderAdapter'
import { AiDirectorService } from '../../src/main/aiDirector/directorService'
import { ProposalStore } from '../../src/main/aiDirector/proposalStore'
import {
  registerIpcHandlers,
  type AiService,
  type GameService,
  type IpcRegistrar,
  type SettingsService
} from '../../src/main/ipc'

const NARRATION =
  'Дорога уходит в сумерки, и впереди слышен хриплый смех. Гоблины выбираются из-за камней, перекрывая путь каравану. Вожак поднимает ржавый клинок и указывает на повозку.'

const ENCOUNTER_DIRECTIVE = {
  type: 'encounter.start',
  encounterId: 'goblin-ambush',
  reason: 'Гоблины перекрыли дорогу',
  scale: 'standard'
} as const

const SETTINGS: AiSettings = {
  providerId: 'test',
  baseUrl: 'https://example.com/v1',
  model: 'test-model',
  headers: {},
  temperature: 0.7,
  maxTokens: 100,
  budgetUsd: 1
}

const CONNECTION: AiConnectionTest = { ok: true, message: 'ok' }

type InvokeHandler = (event: unknown, ...args: unknown[]) => Promise<unknown>

interface IntegrationHarness {
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
  completeDirector: ReturnType<typeof vi.fn>
  dispatch: ReturnType<typeof vi.fn>
  startCombat: ReturnType<typeof vi.fn>
  bumpRevision(): void
  snapshot(): GameSnapshot
}

function createHarness(): IntegrationHarness {
  let current = createInitialSnapshot()
  const handlers = new Map<IpcChannel, InvokeHandler>()

  const completeDirector = vi.fn(
    async (request: AiDirectorCompletionRequest): Promise<AiDirectorCompletion> => {
      const prompt = JSON.parse(request.userPrompt) as {
        turn: { turnId: string; seq: number }
      }

      return {
        raw: JSON.stringify({
          v: 1,
          turnId: prompt.turn.turnId,
          seq: prompt.turn.seq,
          narration: NARRATION,
          addressed: [],
          suggestions: [],
          directives: [ENCOUNTER_DIRECTIVE]
        }),
        usage: { inputTokens: 100, outputTokens: 50, costUsd: 0 }
      }
    }
  )

  const dispatch = vi.fn(async (intent: GameIntent): Promise<GameSnapshot> => {
    if (intent.type !== 'trade.open') {
      throw new Error(`unexpected intent ${intent.type}`)
    }
    throw new Error('trade is not expected in this test')
  })

  const startCombat = vi.fn(async (_intent: ServerIntent): Promise<GameSnapshot> => {
    if (current.combat !== null) {
      throw new Error('combat already started')
    }
    current = { ...current, revision: current.revision + 1 }
    return structuredClone(current)
  })

  const gameService: GameService & {
    startCombat(intent: ServerIntent): Promise<GameSnapshot>
  } = {
    getSnapshot: async () => structuredClone(current),
    dispatch,
    startCombat
  }

  const settingsService: SettingsService = {
    getSettings: async () => SETTINGS,
    saveSettings: async () => SETTINGS,
    hasApiKey: async () => true,
    setApiKey: async () => undefined,
    importOpenCodeKey: async () => undefined
  }

  const aiService: AiService = {
    testConnection: async () => CONNECTION,
    narrate: async (_request: AiNarrationRequest): Promise<AiNarrationResponse> => {
      throw new Error('legacy narration path must not be used')
    }
  }

  const director = new AiDirectorService({
    provider: createDirectorProviderAdapter({ completeDirector }),
    actionPort: {
      applyAction: async (action, sourceDirectiveId) => {
        if (action.type === 'encounter.start') {
          await gameService.startCombat({
            type: 'combat.start',
            encounterId: action.encounterId,
            sourceDirectiveId
          })
          return
        }
        await gameService.dispatch({
          type: 'trade.open',
          merchantId: action.merchantId
        })
      }
    },
    store: new ProposalStore({ now: () => 0 })
  })

  const ipc = {
    handle(channel: IpcChannel, listener: InvokeHandler) {
      handlers.set(channel, listener)
    }
  } as unknown as IpcRegistrar

  registerIpcHandlers({
    ipc,
    gameService,
    settingsService,
    aiService,
    directorService: {
      handleTurn: async (request: DirectorTurnRequest, snapshot: GameSnapshot) =>
        director.handleTurn(request, snapshot),
      confirmProposal: async (proposalId: string, snapshot?: GameSnapshot) =>
        director.confirmProposal(proposalId, snapshot),
      declineProposal: async (proposalId: string) =>
        director.declineProposal(proposalId)
    },
    getVersion: () => 'test'
  })

  return {
    call: async (channel, payload) => {
      const handler = handlers.get(channel)
      if (handler === undefined) {
        throw new Error(`No IPC handler registered for ${channel}`)
      }
      return handler(undefined, payload)
    },
    completeDirector,
    dispatch,
    startCombat,
    bumpRevision: () => {
      current = { ...current, revision: current.revision + 1 }
    },
    snapshot: () => structuredClone(current)
  }
}

describe('ai:director-turn → raw envelope → validator → proposal → confirm', () => {
  it('returns a safe proposal projection and starts combat exactly once', async () => {
    const harness = createHarness()

    const turn = (await harness.call(IpcChannels.aiDirectorTurn, {
      playerIntent: 'Иду по дороге.'
    })) as {
      narration: string
      proposal: {
        proposalId: string
        kind: string
        title: string
        encounterId?: string
        expiresAt: string
      } | null
    }

    expect(turn.narration).toBe(NARRATION)
    expect(turn.proposal).not.toBeNull()
    expect(turn.proposal?.kind).toBe('encounter')
    expect(turn.proposal?.title).toBe('Засада гоблинов')
    expect(turn.proposal?.encounterId).toBe('goblin-ambush')
    expect(turn.proposal?.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(harness.completeDirector).toHaveBeenCalledTimes(1)

    const completionRequest = harness.completeDirector.mock.calls[0]?.[0] as
      | AiDirectorCompletionRequest
      | undefined
    expect(completionRequest?.systemPrompt).toContain('[МИР]')
    expect(completionRequest?.systemPrompt).toContain('[ФОРМАТ ОТВЕТА]')
    expect(completionRequest?.systemPrompt).toContain('turnId')
    expect(completionRequest?.maxOutputTokens).toBe(1000)

    const first = await harness.call(IpcChannels.aiDirectorConfirm, {
      proposalId: turn.proposal?.proposalId,
      decision: 'confirm'
    })

    expect(first).toMatchObject({
      ok: true,
      decision: 'confirm',
      applied: 1,
      status: 'confirmed'
    })
    expect(harness.startCombat).toHaveBeenCalledTimes(1)
    expect(harness.startCombat).toHaveBeenCalledWith({
      type: 'combat.start',
      encounterId: 'goblin-ambush',
      sourceDirectiveId: expect.stringMatching(/^turn-[A-Za-z0-9-]+:0$/)
    })

    const repeated = await harness.call(IpcChannels.aiDirectorConfirm, {
      proposalId: turn.proposal?.proposalId,
      decision: 'confirm'
    })

    expect(repeated).toMatchObject({
      ok: true,
      decision: 'confirm',
      applied: 0,
      status: 'confirmed'
    })
    expect(harness.startCombat).toHaveBeenCalledTimes(1)
  })

  it('rejects a stale card with zero dispatch after the revision changed', async () => {
    const harness = createHarness()

    const turn = (await harness.call(IpcChannels.aiDirectorTurn, {
      playerIntent: 'Иду по дороге.'
    })) as { proposal: { proposalId: string } | null }

    harness.bumpRevision()

    const stale = await harness.call(IpcChannels.aiDirectorConfirm, {
      proposalId: turn.proposal?.proposalId,
      decision: 'confirm'
    })

    expect(stale).toMatchObject({
      ok: false,
      decision: 'confirm',
      applied: 0,
      status: 'stale'
    })
    expect(harness.startCombat).not.toHaveBeenCalled()
    expect(harness.dispatch).not.toHaveBeenCalled()
  })

  it('declines without dispatch', async () => {
    const harness = createHarness()

    const turn = (await harness.call(IpcChannels.aiDirectorTurn, {
      playerIntent: 'Иду по дороге.'
    })) as { proposal: { proposalId: string } | null }

    const declined = await harness.call(IpcChannels.aiDirectorConfirm, {
      proposalId: turn.proposal?.proposalId,
      decision: 'decline'
    })

    expect(declined).toMatchObject({
      ok: true,
      decision: 'decline',
      applied: 0,
      status: 'declined'
    })
    expect(harness.startCombat).not.toHaveBeenCalled()
    expect(harness.dispatch).not.toHaveBeenCalled()
  })

  it('rejects renderer-supplied confirm context before the service is called', async () => {
    const harness = createHarness()

    await expect(
      harness.call(IpcChannels.aiDirectorConfirm, {
        proposalId: 'turn-abc123',
        decision: 'confirm',
        revision: 0
      })
    ).rejects.toThrow(/Некорректные данные/)
    expect(harness.startCombat).not.toHaveBeenCalled()
    expect(harness.dispatch).not.toHaveBeenCalled()
  })
})
