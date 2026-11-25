import { z } from 'zod'

import {
  CharacterBuildInputSchema,
  GameSnapshotSchema,
  type CharacterBuildInput,
  type GameSnapshot
} from './contracts'
import {
  HeroIdSchema,
  WorldIdSchema,
  type HeroId,
  type WorldId
} from './world'

/**
 * `game:start-hero` contract (Phase 7 W7).
 *
 * A new game session is created from a world id and one builder payload. The
 * renderer never sends a hero id, a sheet, stats, level, inventory or a session
 * id: main builds the sheet with the canonical `buildCharacter`, creates the
 * hero and owns the deterministic session id.
 *
 * `CharacterBuildInputSchema` is strict here in addition to the root object, so
 * unknown builder fields (for example `stats`, `level`, `inventory`) are
 * rejected before any service is touched. `gender` is already required by the
 * shared builder schema.
 */
export const StartHeroRequestSchema = z
  .object({
    worldId: WorldIdSchema,
    build: CharacterBuildInputSchema.strict()
  })
  .strict()
export type StartHeroRequest = z.infer<typeof StartHeroRequestSchema>

/** `game:start-hero` response: the persisted v3 snapshot loaded by the host. */
export const StartHeroResultSchema = z
  .object({
    snapshot: GameSnapshotSchema
  })
  .strict()
export type StartHeroResult = z.infer<typeof StartHeroResultSchema>

/**
 * `game:load-hero-session` contract (W7.2).
 *
 * The renderer names one hero of one world. Main verifies the pair,
 * reads the latest hero-scoped snapshot and activates both pointers before the
 * session is swapped. A hero without a persisted session is a typed
 * `session-not-found`, never an empty or foreign session.
 */
export const LoadHeroSessionRequestSchema = z
  .object({
    worldId: WorldIdSchema,
    heroId: HeroIdSchema
  })
  .strict()
export type LoadHeroSessionRequest = z.infer<typeof LoadHeroSessionRequestSchema>

/** `game:load-hero-session` response: the persisted v3 snapshot. */
export const LoadHeroSessionResultSchema = z
  .object({
    snapshot: GameSnapshotSchema
  })
  .strict()
export type LoadHeroSessionResult = z.infer<typeof LoadHeroSessionResultSchema>

/** Renderer-facing methods exposed as `window.dnd.game`. */
export interface StartHeroApi {
  startHero(request: StartHeroRequest): Promise<StartHeroResult>
  loadHeroSession(request: LoadHeroSessionRequest): Promise<LoadHeroSessionResult>
}

/**
 * Stable, renderer-safe new-game failure codes. Main logs only the code; the
 * renderer receives a short message without a stack trace, seed or sheet data.
 */
export type NewGameIpcErrorCode =
  | 'invalid-new-game-input'
  | 'invalid-new-game-response'
  | 'new-game-unavailable'
  | 'world-not-found'
  | 'world-archived'
  | 'world-ending'
  | 'world-ended'
  | 'hero-name-conflict'
  | 'hero-not-found'
  | 'hero-cross-world'
  | 'hero-unavailable'
  | 'session-not-found'
  | 'session-invalid'
  | 'session-failed'
  | 'storage-failed'

/**
 * Stable message for a hero without a persisted session.
 *
 * Electron serializes a rejected handler as an `Error` that keeps only the
 * message, so the renderer classifies this expected outcome by this constant
 * instead of a non-serializable `code` property.
 */
export const NEW_GAME_SESSION_NOT_FOUND_MESSAGE = 'У героя нет сохранённой сессии.'

/** True when a bridge rejection is the expected "no saved session" result. */
export function isSessionNotFoundFailure(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : ''
  return message.includes(NEW_GAME_SESSION_NOT_FOUND_MESSAGE)
}

/** Typed main-side new-game failure. */
export class NewGameIpcError extends Error {
  readonly code: NewGameIpcErrorCode

  constructor(
    code: NewGameIpcErrorCode,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options)
    this.name = 'NewGameIpcError'
    this.code = code
  }
}

/** Deterministic session id for the new-game flow. */
export function newGameSessionId(worldId: WorldId, heroId: HeroId): string {
  return `session-${worldId}-${heroId}`
}

/** Convenience type used by tests and renderer adapters. */
export interface StartHeroBuildInput {
  worldId: WorldId
  build: CharacterBuildInput
}

export type StartHeroSnapshot = GameSnapshot
