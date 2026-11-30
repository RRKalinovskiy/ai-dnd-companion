import { z } from 'zod'

import { IsoUtcSchema } from './primitives'
import {
  ContentBoundariesSchema,
  DifficultySchema,
  HeroIdSchema,
  SessionLengthSchema,
  WorldConfigDraftSchema,
  WorldGenreSchema,
  WorldGoalSchema,
  WorldIdSchema,
  WorldStatusSchema,
  WorldToneSchema
} from './world'

/**
 * World creation IPC contract (Phase 7 W2.2).
 *
 * The renderer sends a `WorldConfigDraft` and nothing else that identifies a
 * world. `id`, `seed`, `createdAt` and `schemaVersion` are owned by main. Both
 * request schemas are strict, so a renderer-supplied `worldId`, `id` or any
 * other unknown field is rejected before a service is touched.
 */

/** `world:preview` request. The draft may carry a seed, but main ignores it. */
export const WorldPreviewRequestSchema = z
  .object({
    draft: WorldConfigDraftSchema
  })
  .strict()
export type WorldPreviewRequest = z.infer<typeof WorldPreviewRequestSchema>

/**
 * Compiled prompt projection returned by `world:preview`. The limits mirror
 * `worldPrompt.ts`; the compiler remains the only place that builds them.
 */
export const CompiledWorldPromptSchema = z
  .object({
    worldBlock: z.string().max(1600),
    campaignBlock: z.string().max(400),
    systemPrefix: z.string().max(2600),
    worldChars: z.number().int().min(0).max(1600),
    campaignChars: z.number().int().min(0).max(400),
    systemChars: z.number().int().min(0).max(2600),
    truncated: z
      .object({
        world: z.boolean(),
        campaign: z.boolean(),
        system: z.boolean()
      })
      .strict()
  })
  .strict()
export type CompiledWorldPromptView = z.infer<typeof CompiledWorldPromptSchema>

/**
 * Renderer-safe preview of one draft. It contains no `id`, `seed`, `createdAt`
 * or prompt hash. `prompt` is produced by the same main compiler used at
 * runtime; the structured fields are a convenience for the wizard summary.
 */
export const WorldPreviewSchema = z
  .object({
    name: z.string().min(1).max(80),
    genreId: WorldGenreSchema,
    customGenre: z.string().min(2).max(60).optional(),
    toneId: WorldToneSchema,
    toneNotes: z.string().max(200).optional(),
    setting: z
      .object({
        region: z.string().min(1).max(80),
        description: z.string().max(600).optional()
      })
      .strict(),
    sessionLength: SessionLengthSchema,
    goal: WorldGoalSchema,
    difficulty: DifficultySchema,
    hardcore: z.boolean(),
    contentBoundaries: ContentBoundariesSchema,
    prompt: CompiledWorldPromptSchema
  })
  .strict()
export type WorldPreview = z.infer<typeof WorldPreviewSchema>

/**
 * `world:create` request. `hardcore` is an explicit create-time choice; main
 * overrides `draft.hardcore` with it. A hardcore request without the user's
 * acknowledgement is rejected in main, not only disabled in the UI.
 */
export const WorldCreateRequestSchema = z
  .object({
    draft: WorldConfigDraftSchema,
    hardcore: z.boolean(),
    hardcoreAcknowledged: z.boolean().default(false),
    /** Bundled region template selected in the wizard; main owns validation. */
    mapTemplateId: z.string().min(1).max(100).optional()
  })
  .strict()
export type WorldCreateRequest = z.infer<typeof WorldCreateRequestSchema>

/** Renderer-safe world card returned by `world:create` (no config or seed). */
export const WorldSummarySchema = z
  .object({
    id: WorldIdSchema,
    name: z.string().min(1).max(80),
    genreId: WorldGenreSchema,
    customGenre: z.string().min(2).max(60).optional(),
    toneId: WorldToneSchema,
    sessionLength: SessionLengthSchema,
    difficulty: DifficultySchema,
    hardcore: z.boolean(),
    status: WorldStatusSchema,
    isActive: z.boolean(),
    activeHeroId: HeroIdSchema.nullable(),
    archivedAt: IsoUtcSchema.nullable(),
    createdAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema,
    lastPlayedAt: IsoUtcSchema,
    heroCount: z.number().int().min(0)
  })
  .strict()
export type WorldSummaryView = z.infer<typeof WorldSummarySchema>

/**
 * `world:create` response. The new world must be the single active world; a
 * service result that is not active is treated as an invalid response.
 */
export const WorldCreateResultSchema = z
  .object({
    world: WorldSummarySchema
  })
  .strict()
export type WorldCreateResult = z.infer<typeof WorldCreateResultSchema>

/** Preload surface exposed as `window.dnd.worlds`. */
export interface WorldsApi {
  /** Compiles the draft in main with the runtime compiler; no AI call. */
  preview(request: WorldPreviewRequest): Promise<WorldPreview>
  /** Creates the world in main and activates it. */
  create(request: WorldCreateRequest): Promise<WorldCreateResult>
}

/**
 * Stable world failure codes. Main logs the code; the renderer receives only a
 * short secret-free message through Electron's invoke rejection.
 */
export type WorldIpcErrorCode =
  | 'invalid-world-input'
  | 'invalid-world-response'
  | 'hardcore-ack-required'
  | 'world-create-failed'
  | 'world-preview-failed'
  | 'world-service-unavailable'

/** Typed main-side world failure. */
export class WorldIpcError extends Error {
  readonly code: WorldIpcErrorCode

  constructor(code: WorldIpcErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'WorldIpcError'
    this.code = code
  }
}
