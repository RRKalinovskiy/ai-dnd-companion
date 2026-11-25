import type { CharacterBuildInput, GameSnapshot } from '@shared/contracts'
import type { DndApi } from '@shared/ipc'
import type { WorldId } from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'

import type { TranslationKey } from '../../i18n'

/**
 * New-game choice and submit flow (W7).
 *
 * The topbar action first asks where the character belongs: the current world
 * (the existing builder path) or a brand-new world (world wizard -> builder ->
 * `game:start-hero`). Keeping the state transitions pure makes the guard
 * (live combat only) and the IPC handoff testable without mounting React.
 */

export type NewGameMode = 'current-world' | 'new-world'
export type NewGameStage = 'choice' | 'world' | 'hero'

export interface NewGameFlowState {
  readonly stage: NewGameStage
  readonly mode: NewGameMode | null
  readonly world: WorldSummaryView | null
}

export const NEW_GAME_MODE_COPY = {
  'current-world': {
    titleKey: 'newGame.currentWorld.title',
    descriptionKey: 'newGame.currentWorld.description'
  },
  'new-world': {
    titleKey: 'newGame.newWorld.title',
    descriptionKey: 'newGame.newWorld.description'
  }
} as const satisfies Record<
  NewGameMode,
  { titleKey: TranslationKey; descriptionKey: TranslationKey }
>

export const NEW_GAME_SUBMIT_ERROR_KEYS = {
  combat: 'newGame.blockedCombat',
  'world-missing': 'newGame.error.worldMissing',
  'start-hero': 'newGame.error.failed',
  reload: 'newGame.error.reload'
} as const satisfies Record<string, TranslationKey>

export function createNewGameFlow(): NewGameFlowState {
  return { stage: 'choice', mode: null, world: null }
}

/**
 * The current-world option leaves this overlay and opens the legacy builder;
 * the new-world option moves to the world wizard and carries no world yet.
 */
export function chooseNewGameMode(mode: NewGameMode): NewGameFlowState {
  if (mode === 'current-world') {
    return { stage: 'choice', mode, world: null }
  }
  return { stage: 'world', mode, world: null }
}

/** The wizard created and activated a world: continue with its hero builder. */
export function newGameWorldCreated(
  state: NewGameFlowState,
  world: WorldSummaryView
): NewGameFlowState {
  if (state.mode !== 'new-world' || state.stage !== 'world') {
    return state
  }
  return { stage: 'hero', mode: state.mode, world }
}

/**
 * A character/hero switch must never happen while a live combat exists. A
 * finished encounter (`status === 'ended'`) keeps its result in the snapshot
 * for the result window, but it no longer owns the session selection: blocking
 * on it would make a new world impossible forever after the first fight.
 */
export function isNewGameBlocked(
  combat: GameSnapshot['combat'] | null | undefined
): boolean {
  return combat !== null && combat !== undefined && combat.status !== 'ended'
}

export interface SubmitNewWorldHeroOptions {
  /** Renderer API; only `game.startHero` is used. */
  api: Pick<DndApi, 'game'>
  /** Store reload: snapshot plus world-scoped chat. */
  reload: () => Promise<void>
  worldId: WorldId
  build: CharacterBuildInput
  combat: GameSnapshot['combat'] | null | undefined
}

export type NewGameSubmitFailureReason =
  | 'combat'
  | 'world-missing'
  | 'start-hero'
  | 'reload'

export type NewGameSubmitResult =
  | { ok: true }
  | {
      ok: false
      reason: NewGameSubmitFailureReason
      error?: unknown
    }

/**
 * Calls `game:start-hero` and then reloads the authoritative snapshot and chat.
 * Nothing is reloaded when the host rejects the request, so a failed submit
 * keeps the builder values and the current session intact.
 */
export async function submitNewWorldHero(
  options: SubmitNewWorldHeroOptions
): Promise<NewGameSubmitResult> {
  if (isNewGameBlocked(options.combat)) {
    return { ok: false, reason: 'combat' }
  }
  if (options.worldId.trim().length === 0) {
    return { ok: false, reason: 'world-missing' }
  }

  try {
    const result = await options.api.game.startHero({
      worldId: options.worldId,
      build: options.build
    })
    if (result.snapshot.worldId !== options.worldId) {
      return { ok: false, reason: 'start-hero' }
    }
  } catch (error: unknown) {
    return { ok: false, reason: 'start-hero', error }
  }

  try {
    await options.reload()
  } catch (error: unknown) {
    return { ok: false, reason: 'reload', error }
  }

  return { ok: true }
}

/** Human-readable, secret-free failure text for the builder footer. */
export function describeNewGameFailure(
  result: Extract<NewGameSubmitResult, { ok: false }>,
  t: (key: string) => string
): string {
  const fallback = t(NEW_GAME_SUBMIT_ERROR_KEYS[result.reason])
  if (result.error instanceof Error) {
    const message = result.error.message.replace(/\s+/g, ' ').trim()
    if (message.length > 0 && message.length <= 300) {
      return message
    }
  }
  return fallback
}
