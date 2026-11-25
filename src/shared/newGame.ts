import { z } from 'zod'

import {
  CharacterBuildInputSchema,
  GameSnapshotSchema,
  type CharacterBuildInput,
  type GameSnapshot
} from './contracts'
import { WorldIdSchema, type HeroId, type WorldId } from './world'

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

/** Renderer-facing method exposed as `window.dnd.game.startHero`. */
export interface StartHeroApi {
  startHero(request: StartHeroRequest): Promise<StartHeroResult>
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
  | 'hero-unavailable'
  | 'session-failed'
  | 'storage-failed'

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
