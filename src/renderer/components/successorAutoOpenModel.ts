import type { DndApi } from '@shared/ipc'
import type { SuccessorStateView } from '@shared/successor'
import type { HeroCardView } from '@shared/worldManagement'
import type { WorldSummaryView } from '@shared/worldIpc'

/**
 * Pure renderer model for the AI-master successor hand-off (W6.3).
 *
 * The dialog is player-owned: only `successor:create` creates a hero. This
 * model decides when the post-death snapshot should raise the dialog once,
 * keeps a cancelled hero dismissed for the session, and lets an explicit
 * `successor.create` proposal card re-open it. No React or IPC side effect is
 * hidden here; the App shell owns mounting and `gameStore.load()`.
 */

export interface SuccessorAutoOpenState {
  /** Hero for which the automatic prompt already fired in this session. */
  readonly autoOpenedHeroId: string | null
  /** Heroes whose dialog the player dismissed; auto-open never retries them. */
  readonly dismissedHeroIds: readonly string[]
  /** Currently open dialog hero, or `null`. */
  readonly dialogHeroId: string | null
}

export interface SuccessorAutoOpenInput {
  readonly heroId: string | null
  readonly canCreate: boolean
}

export interface SuccessorAutoOpenResult {
  readonly state: SuccessorAutoOpenState
  readonly open: boolean
}

export function createSuccessorAutoOpenState(): SuccessorAutoOpenState {
  return { autoOpenedHeroId: null, dismissedHeroIds: [], dialogHeroId: null }
}

function isDismissed(state: SuccessorAutoOpenState, heroId: string): boolean {
  return state.dismissedHeroIds.includes(heroId)
}

function withDialog(
  state: SuccessorAutoOpenState,
  heroId: string,
  autoOpenedHeroId: string | null
): SuccessorAutoOpenState {
  return { ...state, autoOpenedHeroId, dialogHeroId: heroId }
}

/** One automatic attempt per hero, skipped after a cancel or a negative gate. */
export function syncSuccessorAutoOpen(
  state: SuccessorAutoOpenState,
  input: SuccessorAutoOpenInput
): SuccessorAutoOpenResult {
  const heroId = input.heroId
  if (!input.canCreate || heroId === null) {
    return { state, open: false }
  }
  if (state.autoOpenedHeroId === heroId || isDismissed(state, heroId)) {
    return { state, open: false }
  }
  return { state: withDialog(state, heroId, heroId), open: true }
}

/**
 * The proposal card is an explicit player action, so it opens even after the
 * automatic prompt was dismissed. It never creates a hero by itself.
 */
export function openSuccessorFromProposal(
  state: SuccessorAutoOpenState,
  heroId: string
): SuccessorAutoOpenResult {
  return { state: withDialog(state, heroId, state.autoOpenedHeroId), open: true }
}

export function closeSuccessorDialog(
  state: SuccessorAutoOpenState,
  heroId: string | null
): SuccessorAutoOpenState {
  const dismissed =
    heroId === null || isDismissed(state, heroId)
      ? state.dismissedHeroIds
      : [...state.dismissedHeroIds, heroId]
  return { ...state, dismissedHeroIds: dismissed, dialogHeroId: null }
}

/** After a successful successor the dialog is closed and never re-prompts. */
export function completeSuccessorDialog(
  state: SuccessorAutoOpenState
): SuccessorAutoOpenState {
  return closeSuccessorDialog(state, state.dialogHeroId)
}

/**
 * Success path: keep the dialog from re-opening, then reload the authoritative
 * snapshot/chat from main. The caller passes `gameStore.load` in production.
 */
export async function finishSuccessorCreation(
  state: SuccessorAutoOpenState,
  reload: () => Promise<void>
): Promise<SuccessorAutoOpenState> {
  const next = completeSuccessorDialog(state)
  try {
    await reload()
  } catch {
    // The successor already exists; a failed refresh must not reopen the dialog.
  }
  return next
}

export interface SuccessorPromptTarget {
  readonly state: SuccessorStateView
  readonly world: WorldSummaryView
  readonly predecessor: HeroCardView
}

export interface SuccessorPromptApi {
  readonly game: Pick<DndApi['game'], 'successorState'>
  readonly worlds: Pick<DndApi['worlds'], 'list'>
  readonly heroes: Pick<DndApi['heroes'], 'list'>
}

/**
 * Resolves the dialog inputs from main-owned state. A negative gate returns
 * `null` before any roster read, so a hardcore/living hero cannot leak a card.
 */
export async function loadSuccessorPromptTarget(
  api: SuccessorPromptApi
): Promise<SuccessorPromptTarget | null> {
  const state = await api.game.successorState()
  if (!state.canCreate || state.heroId === null) {
    return null
  }

  const worlds = await api.worlds.list()
  const world = worlds.find((candidate) => candidate.isActive)
  if (world === undefined) {
    return null
  }

  const heroes = await api.heroes.list({ worldId: world.id })
  const predecessor = heroes.find(
    (hero) => hero.id === state.heroId && hero.status === 'dead'
  )
  if (predecessor === undefined) {
    return null
  }

  return { state, world, predecessor }
}
