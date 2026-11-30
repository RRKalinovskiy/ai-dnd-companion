import type { WorldConfigDraft } from '@shared/world'
import {
  WorldCreateRequestSchema,
  WorldCreateResultSchema,
  WorldPreviewRequestSchema,
  type WorldCreateRequest,
  type WorldCreateResult,
  type WorldPreview,
  type WorldPreviewRequest,
  type WorldsApi
} from '@shared/worldIpc'

import {
  clearStoredDraft,
  type WorldDraftStorage
} from './worldWizardModel'

/**
 * Renderer helpers for W2.2 preview and creation.
 *
 * This module contains no prompt rules. It forwards a strict request to main,
 * which compiles the preview with the same `compileWorldPrompt` used at runtime
 * and creates the world through `CampaignService`. The only local decisions are
 * renderer concerns: stripping a stray draft seed, enforcing the hardcore
 * acknowledgement before the call, and keeping `localStorage` until success.
 */

/** Removes the optional seed so the renderer cannot suggest one. */
export function stripDraftSeed(draft: WorldConfigDraft): WorldConfigDraft {
  const safe = { ...draft }
  delete safe.seed
  return safe
}

/** Strict `world:preview` payload; `hardcore` is kept in sync with the step. */
export function buildWorldPreviewRequest(
  draft: WorldConfigDraft,
  hardcore: boolean
): WorldPreviewRequest {
  return WorldPreviewRequestSchema.parse({
    draft: { ...stripDraftSeed(draft), hardcore }
  })
}

/** Strict `world:create` payload; no id/worldId can enter this object. */
export function buildWorldCreateRequest(
  draft: WorldConfigDraft,
  hardcore: boolean,
  acknowledged: boolean,
  mapTemplateId?: string
): WorldCreateRequest {
  return WorldCreateRequestSchema.parse({
    draft: { ...stripDraftSeed(draft), hardcore },
    hardcore,
    hardcoreAcknowledged: acknowledged,
    ...(mapTemplateId === undefined ? {} : { mapTemplateId })
  })
}

export type WorldPreviewOutcome =
  | { readonly ok: true; readonly preview: WorldPreview }
  | { readonly ok: false; readonly message: string }

/** Requests the main-compiled preview. Never throws into React. */
export async function loadWorldPreview(
  api: Pick<WorldsApi, 'preview'>,
  draft: WorldConfigDraft,
  hardcore: boolean
): Promise<WorldPreviewOutcome> {
  try {
    const request = buildWorldPreviewRequest(draft, hardcore)
    return { ok: true, preview: await api.preview(request) }
  } catch (error: unknown) {
    return { ok: false, message: errorMessage(error) }
  }
}

export type WorldCreateFailureCode =
  | 'invalid-input'
  | 'hardcore-ack-required'
  | 'create-failed'

export type WorldCreateOutcome =
  | { readonly ok: true; readonly result: WorldCreateResult }
  | {
      readonly ok: false
      readonly code: WorldCreateFailureCode
      readonly message: string
    }

export interface WorldCreateSubmission {
  readonly draft: WorldConfigDraft
  readonly hardcore: boolean
  readonly acknowledged: boolean
  readonly mapTemplateId?: string
}

export interface WorldCreateDependencies {
  readonly api: Pick<WorldsApi, 'create'>
  /** The same storage instance W2.1 writes; cleared only after success. */
  readonly storage?: WorldDraftStorage | null
}

/**
 * Creates the world and clears the stored draft only after a valid success
 * response. Every failure leaves the draft untouched and returns a typed
 * outcome so the component can keep the user on the hardcore step.
 */
export async function createWorldFromDraft(
  submission: WorldCreateSubmission,
  dependencies: WorldCreateDependencies
): Promise<WorldCreateOutcome> {
  let request: WorldCreateRequest
  try {
    request = buildWorldCreateRequest(
      submission.draft,
      submission.hardcore,
      submission.acknowledged,
      submission.mapTemplateId
    )
    // Re-parse to make the local gate independent from the caller's object.
    request = WorldCreateRequestSchema.parse(request)
  } catch (error: unknown) {
    return {
      ok: false,
      code: 'invalid-input',
      message: errorMessage(error)
    }
  }

  if (request.hardcore && !request.hardcoreAcknowledged) {
    return {
      ok: false,
      code: 'hardcore-ack-required',
      message: ''
    }
  }

  try {
    const result = await dependencies.api.create(request)
    const parsed = WorldCreateResultSchema.safeParse(result)
    if (!parsed.success) {
      return {
        ok: false,
        code: 'create-failed',
        message: ''
      }
    }
    if (
      !parsed.data.world.isActive ||
      parsed.data.world.status !== 'active' ||
      parsed.data.world.hardcore !== request.hardcore
    ) {
      return {
        ok: false,
        code: 'create-failed',
        message: ''
      }
    }

    clearStoredDraft(dependencies.storage)
    return { ok: true, result: parsed.data }
  } catch (error: unknown) {
    return {
      ok: false,
      code: 'create-failed',
      message: errorMessage(error)
    }
  }
}

/** Normalizes a failure message for display; never includes a stack trace. */
function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/\s+/g, ' ').trim().slice(0, 300)
  }
  return ''
}
