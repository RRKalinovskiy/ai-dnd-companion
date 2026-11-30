import type {
  AiNarrationResponse,
  DirectorTurnRequest,
  GameSnapshot
} from '@shared/contracts'
import type {
  DirectorConfirmDecision,
  DirectorConfirmResponse,
  DirectorTurnResponse
} from '@shared/ai'

import { toDirectorProposalView } from './directorProposalView'
import type {
  DirectorConfirmationResult,
  DirectorTurnResult
} from './directorService'

/**
 * Small IPC adapter between `ai:director-turn` / `ai:director-confirm` and
 * `AiDirectorService`.
 *
 * The renderer contract is the narration projection plus a safe proposal card
 * (freeze §3.4). Receipts, policies, scene/seq, raw envelopes and directive
 * data remain in main.
 */

export interface DirectorTurnServicePort {
  handleTurn(
    request: DirectorTurnRequest,
    snapshot: GameSnapshot,
    mapBrief?: string
  ): Promise<DirectorTurnResult>
}

export interface DirectorConfirmServicePort {
  confirmProposal(
    proposalId: string,
    snapshot?: GameSnapshot
  ): Promise<DirectorConfirmationResult>
  declineProposal(proposalId: string): Promise<DirectorConfirmationResult>
}

/** Safe error for the IPC layer; it never contains provider/raw envelope text. */
export class DirectorTurnRouteError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'DirectorTurnRouteError'
    this.code = code
  }
}

export function toAiNarrationResponse(result: DirectorTurnResult): AiNarrationResponse {
  const narration = result.narration.trim()
  if (narration.length === 0) {
    throw new DirectorTurnRouteError(
      result.error?.code ?? 'internal',
      result.error?.message ?? 'AI-мастер не вернул текст сцены.'
    )
  }

  return {
    narration,
    addressed: [...result.addressed],
    suggestions: [...result.suggestions],
    ...(result.usage !== undefined ? { usage: { ...result.usage } } : {})
  }
}

/** Narration plus the pending card projection, with no main-owned internals. */
export function toDirectorTurnResponse(result: DirectorTurnResult): DirectorTurnResponse {
  return {
    ...toAiNarrationResponse(result),
    proposal: toDirectorProposalView(result.proposal)
  }
}

export function toDirectorConfirmResponse(
  result: DirectorConfirmationResult,
  decision: DirectorConfirmDecision
): DirectorConfirmResponse {
  if (result.error?.code === 'unknown-id') {
    return {
      ok: false,
      decision,
      applied: 0,
      status: 'unknown',
      message: 'Предложение не найдено или уже неактуально.'
    }
  }

  if (result.error?.code === 'stale-state') {
    return {
      ok: false,
      decision,
      applied: 0,
      status: 'stale',
      message: 'Предложение устарело: сцена или состояние игры изменились.'
    }
  }

  if (!result.ok) {
    return {
      ok: false,
      decision,
      applied: result.applied,
      status: 'rejected',
      message: result.error?.message ?? 'Не удалось применить предложение.'
    }
  }

  return {
    ok: true,
    decision,
    applied: decision === 'decline' ? 0 : result.applied,
    status:
      decision === 'decline' && result.proposal?.status !== 'applied'
        ? 'declined'
        : 'confirmed'
  }
}

export function createDirectorTurnRoute(service: DirectorTurnServicePort): (
  request: DirectorTurnRequest,
  snapshot: GameSnapshot,
  mapBrief?: string
) => Promise<DirectorTurnResponse> {
  return async (request, snapshot, mapBrief) =>
    toDirectorTurnResponse(await service.handleTurn(request, snapshot, mapBrief))
}
