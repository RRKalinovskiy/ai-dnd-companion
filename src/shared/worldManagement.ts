import { z } from 'zod'

import {
  HeroGenderDisplaySchema,
  HeroGenderSchema,
  displayHeroGender
} from './identity'
import { IsoUtcSchema } from './primitives'
import {
  CompanyStatusSchema,
  HeroClassLevelSchema,
  HeroIdSchema,
  HeroStatusSchema,
  WorldIdSchema
} from './world'
import type { HeroCreateRequest, SuccessorCreateRequest } from './heroCreation'
import { WorldSummarySchema, type WorldSummaryView } from './worldIpc'

/**
 * World switcher and hero selection IPC contracts (Phase 7 W3.1).
 *
 * These channels are the management surface used before a game snapshot is
 * loaded. Unlike the chat and AI routes, the renderer does name the world it is
 * browsing: the switcher lists every world and the hero screen belongs to one
 * world. Main therefore validates both ids against the strict schemas below and
 * the services re-check ownership, so a hero paired with a foreign world is a
 * typed `hero-cross-world` denial, never a mixed list.
 *
 * Every response is revalidated in main before it crosses the bridge. The
 * overview schema additionally proves that all heroes belong to the named
 * world, that at most one is active and that the active pointer agrees with the
 * active card. A service bug cannot leak one world's roster into another.
 */

// ---------------------------------------------------------------------------
// Hero cards
// ---------------------------------------------------------------------------

/** Company summary embedded in a hero card. No companion profile is exposed. */
export const HeroCompanySummarySchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().max(200),
    capacity: z.number().int().min(0).max(20),
    status: CompanyStatusSchema,
    activeCompanionCount: z.number().int().min(0),
    totalCompanionCount: z.number().int().min(0)
  })
  .strict()
  .superRefine((company, ctx) => {
    if (company.activeCompanionCount > company.totalCompanionCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeCompanionCount'],
        message: 'Активных компаньонов не может быть больше, чем всего.'
      })
    }
  })
export type HeroCompanySummaryView = z.infer<typeof HeroCompanySummarySchema>

/**
 * Renderer-safe hero selection card. Personal memory, journal and the combat
 * sheet stay behind; the card only carries public identity and company counts.
 */
export const HeroCardSchema = z
  .object({
    id: HeroIdSchema,
    worldId: WorldIdSchema,
    name: z.string().trim().min(1).max(200),
    gender: HeroGenderSchema,
    genderDisplay: HeroGenderDisplaySchema,
    portrait: z.string().max(500).optional(),
    species: z.string().max(100),
    background: z.string().max(100),
    level: z.number().int().min(1).max(20),
    classes: z.array(HeroClassLevelSchema).max(4),
    status: HeroStatusSchema,
    isActive: z.boolean(),
    predecessorHeroId: HeroIdSchema.nullable(),
    company: HeroCompanySummarySchema.nullable(),
    createdAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema,
    diedAt: IsoUtcSchema.nullable()
  })
  .strict()
  .superRefine((hero, ctx) => {
    if (hero.genderDisplay !== displayHeroGender(hero.gender)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['genderDisplay'],
        message: 'genderDisplay не соответствует сохранённому полу.'
      })
    }
    if (hero.isActive && hero.status !== 'active') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isActive'],
        message: 'Только active hero может быть активным.'
      })
    }
  })
export type HeroCardView = z.infer<typeof HeroCardSchema>

/** Hero list for one world. Cross-world membership is checked by `worldId`. */
export const HeroCardListSchema = z
  .array(HeroCardSchema)
  .max(200)
  .superRefine((heroes, ctx) => {
    const ids = new Set<string>()
    let activeCount = 0
    for (let index = 0; index < heroes.length; index += 1) {
      const hero = heroes[index]
      if (hero === undefined) {
        continue
      }
      if (ids.has(hero.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, 'id'],
          message: 'Идентификатор героя повторяется.'
        })
      }
      ids.add(hero.id)
      if (hero.isActive) {
        activeCount += 1
      }
    }
    if (activeCount > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [],
        message: 'В мире не может быть больше одного активного героя.'
      })
    }
  })

/** `hero:active` returns the selected hero card or `null`. */
export const HeroActiveResponseSchema = HeroCardSchema.nullable()

// ---------------------------------------------------------------------------
// World list and overview
// ---------------------------------------------------------------------------

/**
 * `world:list` response. Exactly one world may be active for a non-empty list;
 * an active world can never be archived, ended or soft-deleted.
 */
export const WorldSummaryListSchema = z
  .array(WorldSummarySchema)
  .max(200)
  .superRefine((worlds, ctx) => {
    const ids = new Set<string>()
    let activeCount = 0

    for (let index = 0; index < worlds.length; index += 1) {
      const world = worlds[index]
      if (world === undefined) {
        continue
      }
      if (ids.has(world.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, 'id'],
          message: 'Идентификатор мира повторяется.'
        })
      }
      ids.add(world.id)

      if (world.isActive) {
        activeCount += 1
        if (
          world.status === 'archived' ||
          world.status === 'ended' ||
          world.status === 'deleted'
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index, 'isActive'],
            message: 'Архивный, завершённый или удалённый мир не может быть активным.'
          })
        }
      }
    }

    if (worlds.length > 0 && activeCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [],
        message:
          activeCount > 1
            ? 'Активным может быть только один мир.'
            : 'Для непустого списка требуется активный мир.'
      })
    }
  })

/**
 * `world:overview` / `world:switch` response: the world card plus its hero
 * selection cards. The refinement is the no-mixing invariant at the IPC edge.
 */
export const WorldOverviewResponseSchema = z
  .object({
    world: WorldSummarySchema,
    activeHeroId: HeroIdSchema.nullable(),
    activeHero: HeroCardSchema.nullable(),
    heroes: z.array(HeroCardSchema).max(200)
  })
  .strict()
  .superRefine((overview, ctx) => {
    if (overview.activeHeroId !== overview.world.activeHeroId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeHeroId'],
        message: 'activeHeroId не совпадает с карточкой мира.'
      })
    }

    const ids = new Set<string>()
    let activeCards = 0
    for (let index = 0; index < overview.heroes.length; index += 1) {
      const hero = overview.heroes[index]
      if (hero === undefined) {
        continue
      }
      if (hero.worldId !== overview.world.id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['heroes', index, 'worldId'],
          message: 'Герой принадлежит другому миру.'
        })
      }
      if (ids.has(hero.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['heroes', index, 'id'],
          message: 'Идентификатор героя повторяется.'
        })
      }
      ids.add(hero.id)

      const expectedActive =
        hero.id === overview.activeHeroId && hero.status === 'active'
      if (hero.isActive !== expectedActive) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['heroes', index, 'isActive'],
          message: 'Маркер активного героя не совпадает с activeHeroId.'
        })
      }
      if (hero.isActive) {
        activeCards += 1
      }
    }

    if (activeCards > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['heroes'],
        message: 'В мире не может быть больше одного активного героя.'
      })
    }

    if (overview.activeHeroId === null) {
      if (overview.activeHero !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['activeHero'],
          message: 'Без activeHeroId активной карточки быть не может.'
        })
      }
      return
    }

    if (overview.activeHero === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeHero'],
        message: 'Активный герой отсутствует в overview.'
      })
      return
    }

    if (overview.activeHero.id !== overview.activeHeroId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeHero', 'id'],
        message: 'Активная карточка не совпадает с activeHeroId.'
      })
    }
    if (!overview.activeHero.isActive || overview.activeHero.status !== 'active') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activeHero', 'isActive'],
        message: 'Активная карточка должна быть active и isActive.'
      })
    }
  })
export type WorldOverviewView = z.infer<typeof WorldOverviewResponseSchema>

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/** `world:list` takes no arguments; an extra field is rejected. */
export const WorldListRequestSchema = z.object({}).strict()
export type WorldListRequest = z.infer<typeof WorldListRequestSchema>

/** `world:switch` / `world:overview` / `world:archive` / `world:unarchive`. */
export const WorldIdRequestSchema = z
  .object({
    worldId: WorldIdSchema
  })
  .strict()
export type WorldIdRequest = z.infer<typeof WorldIdRequestSchema>
export type WorldSwitchRequest = WorldIdRequest
export type WorldOverviewRequest = WorldIdRequest
export type WorldArchiveRequest = WorldIdRequest
export type WorldUnarchiveRequest = WorldIdRequest

/** `hero:list` / `hero:active` are scoped to one world. */
export type HeroListRequest = WorldIdRequest
export type HeroActiveRequest = WorldIdRequest

/** `hero:switch` / `hero:archive` name both ids; ownership is denied in main. */
export const HeroTargetRequestSchema = z
  .object({
    worldId: WorldIdSchema,
    heroId: HeroIdSchema
  })
  .strict()
export type HeroTargetRequest = z.infer<typeof HeroTargetRequestSchema>
export type HeroSwitchRequest = HeroTargetRequest
export type HeroArchiveRequest = HeroTargetRequest

/** `world:delete` / `hero:delete` share one strict acknowledgement envelope. */
export const DeleteResultSchema = z.object({ deleted: z.boolean() }).strict()
export type DeleteResultView = z.infer<typeof DeleteResultSchema>
export type WorldDeleteRequest = WorldIdRequest
export type WorldDeleteResult = DeleteResultView
export type HeroDeleteRequest = HeroTargetRequest
export type HeroDeleteResult = DeleteResultView

// ---------------------------------------------------------------------------
// Preload surface
// ---------------------------------------------------------------------------

/** `window.dnd.worlds` management methods (creation lives in `WorldsApi`). */
export interface WorldManagementApi {
  /** Every visible world with exactly one `isActive` marker. */
  list(): Promise<WorldSummaryView[]>
  /** Switches the single active world and returns its overview. */
  switch(request: WorldSwitchRequest): Promise<WorldOverviewView>
  /** World plus its hero selection cards; no game snapshot is loaded. */
  overview(request: WorldOverviewRequest): Promise<WorldOverviewView>
  /** Archives a non-active world. The active world is rejected. */
  archive(request: WorldArchiveRequest): Promise<WorldSummaryView>
  /** Restores an archived world. Repeating the call is a no-op. */
  unarchive(request: WorldUnarchiveRequest): Promise<WorldSummaryView>
  /**
   * Hard-deletes a world in any state without a backup. Main moves the active
   * pointer when needed; repeating the call reports `{ deleted: false }`.
   */
  delete(request: WorldDeleteRequest): Promise<WorldDeleteResult>
}

/** `window.dnd.heroes` selection methods for one world. */
export interface HeroesApi {
  /** All hero cards of the world, including dead and archived summaries. */
  list(request: HeroListRequest): Promise<HeroCardView[]>
  /**
   * Creates a draft hero from the strict builder projection. Main never
   * activates it; the caller then uses `switch` so the new hero is explicit.
   */
  create(request: HeroCreateRequest): Promise<HeroCardView>
  /**
   * Non-hardcore successor. Main performs the full transfer through the death
   * lifecycle and returns the active successor; the predecessor stays dead and
   * read-only.
   */
  createSuccessor(request: SuccessorCreateRequest): Promise<HeroCardView>
  /** Makes a draft/active hero the one active hero of its world. */
  switch(request: HeroSwitchRequest): Promise<HeroCardView>
  /** Archives a draft hero only. */
  archive(request: HeroArchiveRequest): Promise<HeroCardView>
  /** The active hero of the world, or `null` when none is selected. */
  active(request: HeroActiveRequest): Promise<HeroCardView | null>
  /**
   * Hard-deletes a hero and every hero-scoped aggregate. The world chat and
   * world-level NPC secrets stay. Repeating the call reports `{ deleted: false }`.
   */
  delete(request: HeroDeleteRequest): Promise<HeroDeleteResult>
}

// ---------------------------------------------------------------------------
// Typed, secret-free failures
// ---------------------------------------------------------------------------

/**
 * Stable failure codes for the switcher/hero screens. Main logs only the code;
 * the renderer receives a short message without config, seeds or personal data.
 */
export type WorldsHeroesIpcErrorCode =
  | 'invalid-world-input'
  | 'invalid-hero-input'
  | 'invalid-world-response'
  | 'invalid-hero-response'
  | 'world-not-found'
  | 'world-archived'
  | 'world-ending'
  | 'world-ended'
  | 'world-active-archive'
  | 'world-state-invalid'
  | 'world-service-unavailable'
  | 'hero-not-found'
  | 'hero-cross-world'
  | 'hero-create-requires-successor'
  | 'hero-unavailable'
  | 'hero-active-archive'
  | 'hero-dead-archive'
  | 'hero-state-invalid'
  | 'hero-service-unavailable'
  | 'storage-failed'
  | 'world-list-failed'
  | 'world-switch-failed'
  | 'world-overview-failed'
  | 'world-archive-failed'
  | 'world-unarchive-failed'
  | 'world-delete-failed'
  | 'hero-list-failed'
  | 'hero-create-failed'
  | 'hero-switch-failed'
  | 'hero-archive-failed'
  | 'hero-active-failed'
  | 'hero-delete-failed'
  | 'successor-create-failed'
  | 'successor-predecessor-not-dead'
  | 'successor-hardcore-forbidden'
  | 'successor-state-invalid'

/** Typed main-side world/hero management failure. */
export class WorldsHeroesIpcError extends Error {
  readonly code: WorldsHeroesIpcErrorCode

  constructor(
    code: WorldsHeroesIpcErrorCode,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options)
    this.name = 'WorldsHeroesIpcError'
    this.code = code
  }
}
