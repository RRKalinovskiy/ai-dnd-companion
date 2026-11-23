import { afterEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type { AiDirectorCompletion, AiDirectorCompletionRequest } from '@shared/ai'

import { createDirectorService, createGameService } from '../../src/main/services'
import type { AiService } from '../../src/main/services'
import { createStorage, type Storage } from '@storage/index'

const NARRATION =
  'Мирта откладывает тряпку и поднимает глаза от прилавка. В лавке пахнет воском и дорожной пылью, а на полке позвякивают склянки. Она ждёт, что скажет путник.'

let openStorage: Storage | null = null

function storage(): Storage {
  openStorage = createStorage(':memory:')
  return openStorage
}

afterEach(() => {
  openStorage?.close()
  openStorage = null
})

describe('AI trade.open → director confirm → GameService snapshot', () => {
  it('dispatches trade.open once and exposes the open trade slice for TradeWindow', async () => {
    const db = storage()
    const initial = createInitialSnapshot()
    const game = createGameService({ storage: db, initialSnapshot: initial })
    let completions = 0
    const ai = {
      completeDirector: async (
        request: AiDirectorCompletionRequest
      ): Promise<AiDirectorCompletion> => {
        completions += 1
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
            directives: [
              {
                type: 'trade.open',
                merchantId: 'merchant-mirta',
                greeting: 'Мирта кивает и приглашает войти в лавку.'
              }
            ]
          })
        }
      }
    } as unknown as AiService
    const director = createDirectorService(ai, game)

    const turn = await director.handleTurn(
      { playerIntent: 'Захожу в лавку Мирты.' },
      await game.getSnapshot()
    )

    expect(completions).toBe(1)
    expect(turn.proposal?.status).toBe('pending')
    expect(turn.receipts[0]).toMatchObject({
      type: 'trade.open',
      status: 'pending',
      entityId: 'merchant-mirta'
    })
    expect((await game.getSnapshot()).trade).toBeNull()

    const confirmed = await director.confirmProposal(
      turn.turnId,
      await game.getSnapshot()
    )

    expect(confirmed.ok).toBe(true)
    expect(confirmed.applied).toBe(1)

    const opened = await game.getSnapshot()
    expect(opened.revision).toBe(1)
    expect(opened.trade?.merchant.merchantId).toBe('merchant-mirta')
    expect(opened.trade?.merchant.name).toBe('Мирта')
    expect(opened.trade?.visitId).toBeTruthy()

    const repeated = await director.confirmProposal(
      turn.turnId,
      await game.getSnapshot()
    )
    expect(repeated.applied).toBe(0)
    expect((await game.getSnapshot()).revision).toBe(1)
    expect(db.events.list(initial.sessionId, 0).map((event) => event.type)).toEqual([
      'trade.open'
    ])
    expect(db.snapshots.latest(initial.sessionId)?.snapshot.trade?.merchant.merchantId).toBe(
      'merchant-mirta'
    )
  })
})
