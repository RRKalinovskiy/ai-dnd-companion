import { describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { GameSnapshotSchema } from '@shared/contracts'
import {
  AiDirectorResponseSchema,
  AiSuccessorCreateDirectiveSchema,
  type DirectorSuccessorState,
  type TurnId
} from '@shared/director'

import { DIRECTOR_RESPONSE_RULES } from '../../src/main/aiDirector/directorPrompt'
import { AiDirectorService } from '../../src/main/aiDirector/directorService'
import { toDirectorProposalView } from '../../src/main/aiDirector/directorProposalView'
import type { ProposalRecord } from '../../src/main/aiDirector/proposalStore'
import {
  V0_DIRECTOR_POLICIES,
  validateDirectorResponse,
  type AiDirectorContext
} from '../../src/main/aiDirector/validator'

const TURN = 'turn-successor-1' as TurnId
const NARRATION =
  'Мгла сгущается над башней, и ветер приносит далёкий звон клинков. Герой стоит на пороге последнего зала, а за спиной стихает дыхание спутников.'

function response(directives: unknown[]): unknown {
  return { v: 1, turnId: TURN, seq: 1, narration: NARRATION, addressed: [], suggestions: [], directives }
}

function context(successor: DirectorSuccessorState | undefined): AiDirectorContext {
  return {
    turnId: TURN, seq: 1, mode: 'epilogue', party: [],
    allow: { encounterIds: [], authoredMerchantIds: [], merchantTemplates: [], itemIds: [], timerIds: [] },
    policy: V0_DIRECTOR_POLICIES,
    state: { combatActive: false, ...(successor === undefined ? {} : { successor }) }
  }
}

const READY: DirectorSuccessorState = { heroDead: true, worldEnding: true, hardcore: false, canCreate: true }
const DIRECTIVE = { type: 'successor.create', reason: 'Пора выбрать наследника.' }

function rejectCode(successor: DirectorSuccessorState | undefined): string | undefined {
  const result = validateDirectorResponse(response([DIRECTIVE]), context(successor))
  if (!result.ok) throw new Error(`unexpected envelope failure: ${result.code}`)
  return result.receipts[0]?.code
}

describe('successor.create directive', () => {
  it('is strict and needs a 1–200 character reason', () => {
    expect(AiSuccessorCreateDirectiveSchema.parse(DIRECTIVE)).toEqual(DIRECTIVE)
    for (const invalid of [
      { type: 'successor.create' },
      { type: 'successor.create', reason: '' },
      { type: 'successor.create', reason: 'x'.repeat(201) },
      { ...DIRECTIVE, name: 'Бран' }
    ]) {
      expect(AiSuccessorCreateDirectiveSchema.safeParse(invalid).success).toBe(false)
    }
  })

  it('accepts only a dead hero, ending world, non-hardcore and no successor', () => {
    const accepted = validateDirectorResponse(response([DIRECTIVE]), context(READY))
    expect(accepted.ok).toBe(true)
    if (!accepted.ok) return
    expect(accepted.proposalDomain).toBe('successor')
    expect(accepted.directives[0]).toMatchObject({
      type: 'successor.create', decision: 'confirm', receipt: { status: 'pending' }
    })
  })

  it('rejects alive, hardcore, duplicate and non-ending states with typed codes', () => {
    expect(rejectCode(undefined)).toBe('policy-denied')
    expect(rejectCode({ ...READY, heroDead: false, canCreate: false })).toBe('no-active-hero')
    expect(rejectCode({ ...READY, hardcore: true, canCreate: false })).toBe('policy-denied')
    expect(rejectCode({ ...READY, canCreate: false })).toBe('conflict')
    expect(rejectCode({ ...READY, worldEnding: false })).toBe('stale-state')
  })

  it('is solo in the envelope and in the validator batch rules', () => {
    const mixed = response([
      DIRECTIVE,
      { type: 'notification.push', title: 'Слух', body: 'Говорят о наследнике.', delayMinutes: 0, importance: 'low', dedupeKey: 'successor-test' }
    ])
    expect(AiDirectorResponseSchema.safeParse(mixed).success).toBe(false)
    expect(validateDirectorResponse(mixed, context(READY))).toMatchObject({ ok: false, code: 'invalid-schema' })
  })

  it('allows the rule in the prompt only with canCreate=true', () => {
    expect(DIRECTOR_RESPONSE_RULES).toContain('successor.create')
    expect(DIRECTOR_RESPONSE_RULES).toContain('successor.canCreate=true')
    expect(DIRECTOR_RESPONSE_RULES).toContain('canCreate=false')
    expect(DIRECTOR_RESPONSE_RULES).toContain('Имя и пол наследника выбирает игрок')
  })

  it('projects a pending proposal as a successor action, never a create', () => {
    const proposal: ProposalRecord = {
      proposalId: TURN, turnId: TURN, seq: 1, scene: '', domain: 'successor',
      status: 'pending', createdAtMs: 0, expiresAtMs: 600_000,
      receipts: [{ directiveId: `${TURN}:0`, type: 'successor.create', status: 'pending' }]
    }
    expect(toDirectorProposalView(proposal)).toMatchObject({
      kind: 'successor', action: { type: 'successor' }
    })
  })

  it('works through the director turn response for a death snapshot', async () => {
    const base = createInitialSnapshot()
    const worldId = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
    const heroId = '11111111-1111-4111-8111-111111111111'
    const snapshot = GameSnapshotSchema.parse({
      ...base, schemaVersion: 3, sessionId: 'session-successor-test', revision: 7,
      world: { ...base.world, hardcore: false }, worldId, heroId,
      heroProfile: { name: base.character.name, species: base.character.species, background: base.character.background, level: 1, classes: base.character.classes, bio: '' },
      companyId: `company-${heroId}`,
      campaign: {
        status: 'ending', stage: 'act-1', arcNumber: 1, milestones: [],
        deadline: { kind: 'milestones', remaining: 0 },
        ending: { cause: 'character-death', at: '2026-11-25T12:00:00.000Z', title: 'Смерть героя', summary: '', epitaph: '', hardcore: false, finalSeq: 0 },
        startedAt: '2026-11-25T12:00:00.000Z', lastSessionId: 'session-successor-test'
      },
      character: { ...base.character, id: heroId, hp: { ...base.character.hp, current: 0, temp: 0 }, conditions: ['dead'] },
      combat: null
    })

    const service = new AiDirectorService({
      provider: {
        complete: async (turn) => ({
          raw: { ...(response([DIRECTIVE]) as object), turnId: turn.turnId, seq: turn.seq }
        })
      },
      actionPort: { applyAction: async () => undefined }
    })
    const result = await service.handleTurn({ playerIntent: 'Я опускаюсь рядом с павшим героем.' }, snapshot)

    expect(result.error).toBeUndefined()
    expect(result.proposal?.domain).toBe('successor')
    expect(toDirectorProposalView(result.proposal)).toMatchObject({
      kind: 'successor', action: { type: 'successor' }
    })
  })
})
