import type { WorldConfigDraft } from '@shared/world'

import type { TranslationKey } from '../../i18n'

/**
 * Pure hardcore-step state for W2.2.
 *
 * The acknowledgement is never stored in `localStorage`: it lives only in the
 * current wizard session and is reset whenever hardcore is switched off or the
 * user leaves the hardcore step. Main repeats the consent check for hardcore
 * creation, so a disabled button is not the only guard.
 */

export const WORLD_HARDCORE_STEP = 5

/** Consequences shown next to the one-life warning. */
export const WORLD_HARDCORE_CONSEQUENCE_KEYS = [
  'wizard.hardcore.consequence.death',
  'wizard.hardcore.consequence.noSuccessor',
  'wizard.hardcore.consequence.ending',
  'wizard.hardcore.consequence.delete',
  'wizard.hardcore.consequence.undo',
  'wizard.hardcore.consequence.purge'
] as const satisfies readonly TranslationKey[]

export const WORLD_HARDCORE_ERROR_KEYS = {
  ackRequired: 'wizard.hardcore.ack.required'
} as const satisfies Record<string, TranslationKey>

export interface WorldHardcoreState {
  readonly hardcore: boolean
  readonly acknowledged: boolean
}

export interface WorldHardcoreValidation {
  readonly valid: boolean
  readonly errorKey: TranslationKey | null
}

/** Default hardcore is off and no acknowledgement is implied. */
export function createWorldHardcoreState(): WorldHardcoreState {
  return { hardcore: false, acknowledged: false }
}

/**
 * Turns hardcore on/off. Switching it off always clears the acknowledgement;
 * switching it on for the first time also requires a fresh acknowledgement.
 */
export function setWorldHardcore(
  state: WorldHardcoreState,
  hardcore: boolean
): WorldHardcoreState {
  if (!hardcore) {
    return createWorldHardcoreState()
  }
  return {
    hardcore: true,
    acknowledged: state.hardcore ? state.acknowledged : false
  }
}

/** Records the consent checkbox; it is ignored while hardcore is off. */
export function acknowledgeWorldHardcore(
  state: WorldHardcoreState,
  acknowledged: boolean
): WorldHardcoreState {
  if (!state.hardcore) {
    return createWorldHardcoreState()
  }
  return { hardcore: true, acknowledged }
}

/**
 * Hardcore requires an explicit acknowledgement. A non-hardcore world needs
 * none, matching the default-off contract.
 */
export function validateWorldHardcore(
  state: WorldHardcoreState
): WorldHardcoreValidation {
  if (state.hardcore && !state.acknowledged) {
    return { valid: false, errorKey: WORLD_HARDCORE_ERROR_KEYS.ackRequired }
  }
  return { valid: true, errorKey: null }
}

/** Create is available only for a complete draft and a valid consent state. */
export function canCreateWorld(
  state: WorldHardcoreState,
  draft: WorldConfigDraft | null
): boolean {
  return draft !== null && validateWorldHardcore(state).valid
}

/** The create payload's hardcore flag is chosen on this step, not in W2.1. */
export function applyWorldHardcore(
  draft: WorldConfigDraft,
  hardcore: boolean
): WorldConfigDraft {
  return { ...draft, hardcore }
}
