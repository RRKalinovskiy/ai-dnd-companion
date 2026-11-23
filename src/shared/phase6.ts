import { z } from 'zod'

import { GameSnapshotSchema } from './contracts'
import { LoadoutTierSchema } from './loadouts'
import { IsoUtcSchema, UuidV4Schema } from './primitives'

export { LoadoutTierSchema }
export type { LoadoutTier } from './loadouts'

export { IsoUtcSchema, UuidV4Schema }
export type { IsoUtc, UuidV4 } from './primitives'

/**
 * World / campaign contracts are defined once in `./world` and re-exported
 * here for the Phase 6 import sites. Do not add a second copy in this file.
 */
export {
  ACTIVE_WORLD_SETTING_KEY,
  ActiveHeroIdSchema,
  ActiveWorldIdSchema,
  CampaignActSchema,
  CampaignDeadlineSchema,
  CampaignEndingCauseSchema,
  CampaignEndingSchema,
  CampaignMilestoneSchema,
  CampaignStageSchema,
  CampaignStateSchema,
  CampaignStatusSchema,
  ChatMessageSchema,
  ChatRoleSchema,
  CompanionRecordSchema,
  CompanionSourceSchema,
  CompanionStatusSchema,
  CompanyStatusSchema,
  ContentBoundariesSchema,
  DEFAULT_COMPANY_CAPACITY,
  DifficultySchema,
  HeroClassLevelSchema,
  HeroCompanySchema,
  HeroCreateInputSchema,
  HeroIdSchema,
  HeroProfileSchema,
  HeroSchema,
  HeroStatusSchema,
  LEGACY_COMPANY_ID,
  LEGACY_HERO_ID,
  PersonalRecordTypeSchema,
  PersonalScopeSchema,
  SessionLengthSchema,
  WorldAggregateSchema,
  WorldChatSchema,
  WorldConfigDraftSchema,
  WorldConfigSchema,
  WorldGenreSchema,
  WorldGoalSchema,
  WorldIdSchema,
  WorldRecapSchema,
  WorldRegistryEntrySchema,
  WorldRegistrySchema,
  WorldSchema,
  WorldStatusSchema,
  WorldToneSchema
} from './world'
export type {
  ActiveHeroId,
  ActiveWorldId,
  CampaignAct,
  CampaignDeadline,
  CampaignEnding,
  CampaignEndingCause,
  CampaignMilestone,
  CampaignStage,
  CampaignState,
  CampaignStatus,
  ChatMessage,
  ChatRole,
  CompanionRecord,
  CompanionSource,
  CompanionStatus,
  CompanyStatus,
  ContentBoundaries,
  Difficulty,
  Hero,
  HeroClassLevel,
  HeroCompany,
  HeroCreateInput,
  HeroId,
  HeroProfile,
  HeroStatus,
  PersonalRecordType,
  PersonalScope,
  SessionLength,
  World,
  WorldAggregate,
  WorldChat,
  WorldConfig,
  WorldConfigDraft,
  WorldGenre,
  WorldGoal,
  WorldId,
  WorldRecap,
  WorldRegistry,
  WorldRegistryEntry,
  WorldStatus,
  WorldTone
} from './world'

export {
  GenderSchema,
  HERO_GENDER_UNSPECIFIED,
  HeroGenderDisplaySchema,
  HeroGenderInputSchema,
  HeroGenderSchema,
  displayHeroGender
} from './identity'
export type { Gender, HeroGender, HeroGenderDisplay, HeroGenderInput } from './identity'

/**
 * Snapshot v3 projection: a `GameSnapshot` with `schemaVersion=3` and the
 * active world/hero identity. A world without an active hero uses the world
 * overview/selection flow, not a hero snapshot (Phase 7 §1).
 */
export const GameSnapshotV3Schema = GameSnapshotSchema.refine(
  (snapshot) =>
    snapshot.schemaVersion === 3 &&
    snapshot.worldId !== undefined &&
    snapshot.heroId !== undefined,
  { message: 'GameSnapshot v3 требует schemaVersion=3, worldId и heroId.' }
)
export type GameSnapshotV3 = z.infer<typeof GameSnapshotV3Schema>

/**
 * Phase 6 frozen contracts (W1 slice).
 *
 * Source of truth: `docs/phase-6-contract-freeze.md`.
 * World/campaign schemas live in `./world`; the snapshot v2 shell now lives in
 * `contracts.ts` because it is the real host snapshot. This file re-exports
 * both so existing Phase 6 imports do not move. The trade slice is authored in
 * `./trade`; the remaining collections (quests, facts, chronicles, `gameClock`)
 * are owned by their tasks.
 *
 * Strictness: every object in this file rejects unknown keys. That is the
 * contract-level part of the "invalid-schema" rule in freeze §2.3/§2.4.
 */

/** Canonical memory/dedupe key from freeze §4.2 and §2.5. */
export const IdempotencyKeySchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, 'Некорректный idempotency/dedupe key.')
export type IdempotencyKey = z.infer<typeof IdempotencyKeySchema>

export const MemoryStableKeySchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._:-]{0,127}$/, 'Некорректный stableKey.')
export type MemoryStableKey = z.infer<typeof MemoryStableKeySchema>

export const ImportanceSchema = z.number().int().min(0).max(5)
export type Importance = z.infer<typeof ImportanceSchema>

// ---------------------------------------------------------------------------
// Rarity / tiers (freeze §6.1, §6.7, §11.1)
// ---------------------------------------------------------------------------

export { ItemRaritySchema, QualityTierSchema } from './rarity'
export type { ItemRarity, QualityTier } from './rarity'

export const QuestStatusSchema = z.enum([
  'active',
  'completed',
  'failed',
  'paused',
  'abandoned'
])
export type QuestStatus = z.infer<typeof QuestStatusSchema>

export const FactKindSchema = z.enum([
  'location',
  'faction',
  'relationship',
  'event',
  'lore',
  'thread'
])
export type FactKind = z.infer<typeof FactKindSchema>

// ---------------------------------------------------------------------------
// Combat result (freeze §7.2)
// ---------------------------------------------------------------------------

/**
 * Defined in `./combatResult` so `contracts.ts` can embed the result in
 * `CombatState` without importing this module (which imports `contracts.ts`).
 */
export {
  CombatEnemyResultSchema,
  CombatLootLineSchema,
  CombatObjectiveResultSchema,
  CombatOutcomeSchema,
  CombatPartyMemberStateSchema,
  CombatResultSchema
} from './combatResult'
export type {
  CombatEnemyResult,
  CombatLootLine,
  CombatObjectiveResult,
  CombatOutcome,
  CombatPartyMemberState,
  CombatResult
} from './combatResult'

// ---------------------------------------------------------------------------
// Trade (freeze §6.3, Appendix A.3/A.4)
// ---------------------------------------------------------------------------

export {
  TradeCartLineSchema,
  TradeDirectionSchema,
  TradeLineSchema,
  TradeMerchantSchema,
  TradeQuoteSchema,
  TradeResultSchema,
  TradeSliceSchema,
  TradeStockLineSchema,
  TradeTransactionSchema,
  HaggleResultSchema
} from './trade'
export type {
  TradeCartLine,
  TradeDirection,
  TradeLine,
  TradeMerchant,
  TradeQuote,
  TradeResult,
  TradeSlice,
  TradeStockLine,
  TradeTransaction,
  HaggleResult
} from './trade'

// ---------------------------------------------------------------------------
// Notifications (freeze §8.5) — V1 type-only, no integration in W1
// ---------------------------------------------------------------------------

export const NotificationKindSchema = z.enum([
  'ai.push',
  'quest.timer',
  'system',
  'combat.digest',
  'digest',
  'meta.reminder'
])
export type NotificationKind = z.infer<typeof NotificationKindSchema>

export const NotificationStatusSchema = z.enum([
  'pending',
  'deferred',
  'claimed',
  'delivered',
  'expired',
  'cancelled',
  'failed'
])
export type NotificationStatus = z.infer<typeof NotificationStatusSchema>

export const NotificationClockSchema = z.enum(['game', 'real'])
export type NotificationClock = z.infer<typeof NotificationClockSchema>

export const NotificationImportanceSchema = z.enum(['low', 'normal', 'high', 'critical'])
export type NotificationImportance = z.infer<typeof NotificationImportanceSchema>

export const NotificationSourceSchema = z.enum(['ai', 'engine', 'quest', 'user'])
export type NotificationSource = z.infer<typeof NotificationSourceSchema>

export const RelatedEntityKindSchema = z.enum([
  'quest',
  'npc',
  'location',
  'item',
  'journal',
  'combat',
  'encounter',
  'merchant',
  'timer'
])
export type RelatedEntityKind = z.infer<typeof RelatedEntityKindSchema>

export const RelatedEntitySchema = z
  .object({
    kind: RelatedEntityKindSchema,
    id: z.string().min(1).max(100)
  })
  .strict()
export type RelatedEntity = z.infer<typeof RelatedEntitySchema>

export const NotificationRelatedEntitySchema = RelatedEntitySchema.extend({
  label: z.string().max(200).optional()
}).strict()
export type NotificationRelatedEntity = z.infer<typeof NotificationRelatedEntitySchema>

const NotificationPayloadSchema = z
  .record(z.string(), z.unknown())
  .default({})
  .refine(
    (payload) => {
      try {
        return JSON.stringify(payload).length <= 4096
      } catch {
        return false
      }
    },
    { message: 'payload не должен превышать 4 КБ.' }
  )

/**
 * Shared notification row (freeze §8.5). AI-created rows are limited to
 * `clock=game` and `importance<=high`; those limits live in the AI schema and
 * validator, not only here.
 */
export const ScheduledNotificationSchema = z
  .object({
    id: UuidV4Schema,
    sessionId: z.string().min(1).max(100),
    kind: NotificationKindSchema,
    title: z.string().min(1).max(80),
    body: z.string().min(1).max(1000),
    clock: NotificationClockSchema,
    dueGameMinute: z.number().int().min(0).nullable(),
    dueAtUtc: IsoUtcSchema.nullable(),
    status: NotificationStatusSchema,
    importance: NotificationImportanceSchema,
    dedupeKey: IdempotencyKeySchema,
    expiresAt: IsoUtcSchema.nullable(),
    relatedEntity: NotificationRelatedEntitySchema.optional(),
    payload: NotificationPayloadSchema,
    source: NotificationSourceSchema,
    directiveId: z.string().min(1).max(100).optional(),
    createdAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema,
    claimExpiresAt: IsoUtcSchema.nullable().optional(),
    deliveredChannel: z.string().max(50).optional(),
    deliveredAtUtc: IsoUtcSchema.nullable().optional(),
    readAtUtc: IsoUtcSchema.nullable().optional(),
    acknowledgedAtUtc: IsoUtcSchema.nullable().optional(),
    attempts: z.number().int().min(0).default(0),
    deferredByCombatId: z.string().min(1).max(100).nullable().optional(),
    digestId: z.string().min(1).max(100).nullable().optional()
  })
  .strict()
export type ScheduledNotification = z.infer<typeof ScheduledNotificationSchema>

// ---------------------------------------------------------------------------
// Memory (freeze §4.2) — V1 type-only, no integration in W1
// ---------------------------------------------------------------------------

export const MemoryRecordTypeSchema = z.enum(['journal', 'quest', 'npc', 'fact', 'chronicle'])
export type MemoryRecordType = z.infer<typeof MemoryRecordTypeSchema>

export const MemorySourceSchema = z.enum(['player', 'ai', 'seed', 'engine'])
export type MemorySource = z.infer<typeof MemorySourceSchema>

export const MemoryVisibilitySchema = z.enum(['player', 'secret', 'gm'])
export type MemoryVisibility = z.infer<typeof MemoryVisibilitySchema>

export const RecordStatusSchema = z.enum(['active', 'archived', 'deleted'])
export type RecordStatus = z.infer<typeof RecordStatusSchema>

export const MemoryRecordSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1).max(100),
    type: MemoryRecordTypeSchema,
    stableKey: MemoryStableKeySchema,
    source: MemorySourceSchema,
    visibility: MemoryVisibilitySchema,
    status: RecordStatusSchema,
    importance: ImportanceSchema,
    revision: z.number().int().min(1),
    title: z.string().max(200).optional(),
    body: z.string().max(4000).optional(),
    tags: z.array(z.string().min(1).max(40)).max(20).default([]),
    lockedFields: z.array(z.string().min(1).max(100)).max(50).default([]),
    deletedByPlayer: z.boolean().default(false),
    originDirectiveId: z.string().min(1).max(100).optional(),
    createdAt: IsoUtcSchema,
    updatedAt: IsoUtcSchema
  })
  .strict()
export type MemoryRecord = z.infer<typeof MemoryRecordSchema>

// ---------------------------------------------------------------------------
// Snapshot v2 (freeze §3.3)
// ---------------------------------------------------------------------------

/**
 * Snapshot v2 is the real `GameSnapshot` from `contracts.ts`: it now carries
 * `schemaVersion`, `revision`, `world`, `campaign` and the optional `trade`
 * slice. The alias stays for existing Phase 6 imports; there is no second
 * snapshot schema.
 *
 * Parsing an old snapshot without those fields injects the frozen legacy
 * defaults (schemaVersion 2, revision 0, `campaign-legacy` world/campaign,
 * `trade: null`). Remaining Phase 6 collections (quests, facts, chronicles,
 * `gameClock`) still land with their own owners.
 */
export const GameSnapshotV2Schema = GameSnapshotSchema
export type GameSnapshotV2 = z.infer<typeof GameSnapshotV2Schema>
