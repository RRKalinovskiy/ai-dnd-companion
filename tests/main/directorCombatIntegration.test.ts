import { afterEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type { AiDirectorCompletion, AiDirectorCompletionRequest } from '@shared/ai'

import { createDirectorService, createGameService } from '../../src/main/services'
import type { AiService } from '../../src/main/services'
import { createStorage, type Storage } from '@storage/index'

const NARRATION =
  'Дорога уходит в сумерки, и впереди слышен хриплый смех. Гоблины выбираются из-за камней, перекрывая путь каравану. Вожак поднимает ржавый клинок и указывает на повозку.'

let openStorage: Storage | null = null

function storage(): Storage {
  openStorage = createStorage(':memory:')
  return openStorage
}

afterEach(() => {
  openStorage?.close()
  openStorage = null
})

describe('AI encounter.start → director confirm → GameService.startCombat', () => {
  it('creates one setup combat through the internal ServerIntent port', async () => {
    const db = storage()
    const initial = createInitialSnapshot()
    const game = createGameService({
      storage: db,
      initialSnapshot: initial,
      rng: () => 0.5
    })
    const ai = {
      completeDirector: async (
        request: AiDirectorCompletionRequest
      ): Promise<AiDirectorCompletion> => {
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
                type: 'encounter.start',
                encounterId: 'goblin-ambush',
                reason: 'Гоблины перекрыли дорогу'
              }
            ]
          })
        }
      }
    } as unknown as AiService
    const director = createDirectorService(ai, game)

    const turn = await director.handleTurn(
      { playerIntent: 'Иду по дороге.' },
      await game.getSnapshot()
    )
    expect(turn.proposal?.status).toBe('pending')
    expect((await game.getSnapshot()).combat).toBeNull()

    const confirmed = await director.confirmProposal(
      turn.turnId,
      await game.getSnapshot()
    )

    expect(confirmed.ok).toBe(true)
    expect(confirmed.applied).toBe(1)
    const started = await game.getSnapshot()
    expect(started.revision).toBe(1)
    expect(started.combat?.status).toBe('setup')
    expect(started.combat?.encounterId).toBe('goblin-ambush')

    const repeated = await director.confirmProposal(
      turn.turnId,
      await game.getSnapshot()
    )
    expect(repeated.applied).toBe(0)
    expect((await game.getSnapshot()).revision).toBe(1)

    const events = db.events.list(initial.sessionId, 0)
    expect(events.map((event) => event.type)).toEqual(['combat.start'])
    expect(events[0]?.payload).toMatchObject({
      encounterId: 'goblin-ambush',
      sourceDirectiveId: `${turn.turnId}:0`
    })
  })
})
