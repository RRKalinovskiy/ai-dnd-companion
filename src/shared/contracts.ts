import { z } from 'zod'

import { CombatOutcomeSchema, CombatResultSchema } from './combatResult'
import { CurrencySchema, type Currency } from './currency'
import { GenderSchema, type Gender } from './identity'
import { LoadoutTierSchema } from './loadouts'
import { TurnIdSchema, UuidV4Schema } from './primitives'
import {
  TradeCartLineSchema,
  TradeDirectionSchema,
  TradeSliceSchema
} from './trade'
import {
  CampaignStateSchema,
  HeroIdSchema,
  HeroProfileSchema,
  WorldConfigSchema,
  WorldIdSchema,
  createLegacyWorldConfig,
  legacyCampaignStateDefault
} from './world'

/** Re-exported from `./currency` so existing import sites keep working. */
export { CurrencySchema }
export type { Currency }

/** Canonical identity values live in `./identity`; keep the old import path. */
export { GenderSchema }
export type { Gender }

/**
 * Phase 7 world/hero/chat contracts are defined once in `./world` and
 * re-exported here so callers have one shared entry point. No second copy is
 * introduced in this file.
 */
export {
  ACTIVE_WORLD_SETTING_KEY,
  ActiveHeroIdSchema,
  ActiveWorldIdSchema,
  ChatMessageSchema,
  ChatRoleSchema,
  CompanionRecordSchema,
  CompanionSourceSchema,
  CompanionStatusSchema,
  CompanyStatusSchema,
  DEFAULT_COMPANY_CAPACITY,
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
  WorldAggregateSchema,
  WorldChatSchema,
  WorldRecapSchema,
  WorldRegistryEntrySchema,
  WorldRegistrySchema,
  WorldSchema,
  WorldStatusSchema
} from './world'
export type {
  ActiveHeroId,
  ActiveWorldId,
  ChatMessage,
  ChatRole,
  CompanionRecord,
  CompanionSource,
  CompanionStatus,
  CompanyStatus,
  Hero,
  HeroClassLevel,
  HeroCompany,
  HeroCreateInput,
  HeroId,
  HeroProfile,
  HeroStatus,
  PersonalRecordType,
  PersonalScope,
  World,
  WorldAggregate,
  WorldChat,
  WorldRecap,
  WorldRegistry,
  WorldRegistryEntry,
  WorldStatus
} from './world'
export {
  HERO_GENDER_UNSPECIFIED,
  HeroGenderDisplaySchema,
  HeroGenderInputSchema,
  HeroGenderSchema,
  displayHeroGender
} from './identity'
export type {
  HeroGender,
  HeroGenderDisplay,
  HeroGenderInput
} from './identity'

/**
 * Shared contracts are the only stable boundary between the Electron main
 * process, the preload bridge, the renderer, and the pure rules engine.
 *
 * Rules:
 * - The renderer never imports Node/Electron modules.
 * - Core rules never import Electron, React, SQLite, or fetch.
 * - Every value crossing IPC is validated with the schemas in this file.
 */

export const RulesetSchema = z.enum(['5e-2014', '5e-2024', 'homebrew'])
export type Ruleset = z.infer<typeof RulesetSchema>

export const AbilitySchema = z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha'])
export type Ability = z.infer<typeof AbilitySchema>

export const AbilityScoresSchema = z.object({
  str: z.number().int().min(1).max(30),
  dex: z.number().int().min(1).max(30),
  con: z.number().int().min(1).max(30),
  int: z.number().int().min(1).max(30),
  wis: z.number().int().min(1).max(30),
  cha: z.number().int().min(1).max(30)
})
export type AbilityScores = z.infer<typeof AbilityScoresSchema>

export const SkillSchema = z.enum([
  'acrobatics',
  'animal-handling',
  'arcana',
  'athletics',
  'deception',
  'history',
  'insight',
  'intimidation',
  'investigation',
  'medicine',
  'nature',
  'perception',
  'performance',
  'persuasion',
  'religion',
  'sleight-of-hand',
  'stealth',
  'survival'
])
export type Skill = z.infer<typeof SkillSchema>

export const ProficiencyLevelSchema = z.enum(['none', 'proficient', 'expertise'])
export type ProficiencyLevel = z.infer<typeof ProficiencyLevelSchema>

export const DiceModeSchema = z.enum(['normal', 'advantage', 'disadvantage'])
export type DiceMode = z.infer<typeof DiceModeSchema>

export const DiceRollRequestSchema = z.object({
  expression: z.string().min(1).max(64),
  mode: DiceModeSchema.default('normal'),
  actorId: z.string().max(100).optional(),
  reason: z.string().max(300).optional()
})
export type DiceRollRequest = z.infer<typeof DiceRollRequestSchema>

export const DiceRollResultSchema = z.object({
  id: z.string(),
  expression: z.string(),
  mode: DiceModeSchema,
  rolls: z.array(z.object({ sides: z.number().int(), value: z.number().int() })),
  kept: z.array(z.number().int()),
  modifier: z.number().int(),
  total: z.number().int(),
  timestamp: z.string(),
  actorId: z.string().optional(),
  reason: z.string().optional()
})
export type DiceRollResult = z.infer<typeof DiceRollResultSchema>

export const CombatEconomySchema = z.object({
  actionUsed: z.boolean().default(false),
  bonusActionUsed: z.boolean().default(false),
  reactionUsed: z.boolean().default(false),
  attacksRemaining: z.number().int().min(0).default(0),
  movementUsed: z.number().int().min(0).default(0),
  /** A spell with a bonus-action casting time was cast this turn. */
  bonusActionSpellCast: z.boolean().default(false),
  /** A leveled spell (not a cantrip) was cast this turn. */
  leveledSpellCast: z.boolean().default(false)
})
export type CombatEconomy = z.infer<typeof CombatEconomySchema>

export const EMPTY_COMBAT_ECONOMY: CombatEconomy = {
  actionUsed: false,
  bonusActionUsed: false,
  reactionUsed: false,
  attacksRemaining: 0,
  movementUsed: 0,
  bonusActionSpellCast: false,
  leveledSpellCast: false
}

export const FeatureSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  source: z.string(),
  level: z.number().int().min(1).max(30).optional(),
  classId: z.string().max(100).optional(),
  subclassId: z.string().max(100).optional(),
  action: z.enum(['action', 'bonus', 'reaction', 'passive', 'free']).default('passive'),
  resourceId: z.string().optional(),
  icon: z.string().optional(),
  automation: z.enum(['full', 'guided', 'reference']).default('reference')
})
export type Feature = z.infer<typeof FeatureSchema>

export const SpellEffectSchema = z.object({
  kind: z.enum(['attack', 'save', 'heal', 'condition', 'utility']),
  target: z.enum(['self', 'one', 'all-enemies']).default('one'),
  saveAbility: AbilitySchema.optional(),
  damage: z.string().max(32).optional(),
  damageType: z.string().max(40).optional(),
  halfOnSave: z.boolean().default(false),
  heal: z.string().max(32).optional(),
  /** Dice added per slot level above the spell's base level. */
  upcastDice: z.string().max(32).optional(),
  condition: z.string().max(60).optional(),
  conditionDuration: z.enum(['turn', 'round', 'minute', 'until-save']).optional(),
  automation: z.enum(['full', 'guided', 'reference']).default('guided')
})
export type SpellEffect = z.infer<typeof SpellEffectSchema>

export const SpellSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  level: z.number().int().min(0).max(9),
  school: z.string().max(60),
  castingTime: z.string().max(60),
  range: z.string().max(60),
  components: z.array(z.string().max(20)).max(6),
  duration: z.string().max(100),
  concentration: z.boolean().default(false),
  description: z.string().max(10_000),
  automation: z.enum(['full', 'guided', 'reference']).default('reference'),
  effect: SpellEffectSchema.optional(),
  /** Class ids whose spell list contains this spell. */
  classes: z.array(z.string().max(100)).max(20).default([])
})
export type Spell = z.infer<typeof SpellSchema>

export const SpellcastingProgressionSchema = z.enum(['full', 'half', 'pact', 'none'])
export type SpellcastingProgression = z.infer<typeof SpellcastingProgressionSchema>

export const ClassSpellcastingSchema = z.object({
  ability: AbilitySchema,
  progression: SpellcastingProgressionSchema
})
export type ClassSpellcasting = z.infer<typeof ClassSpellcastingSchema>

export const ClassFeatureSchema = FeatureSchema.extend({
  level: z.number().int().min(1).max(20),
  classId: z.string().min(1).max(100),
  subclassId: z.string().min(1).max(100).optional()
})
export type ClassFeature = z.infer<typeof ClassFeatureSchema>

export const SubclassDefinitionSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  classId: z.string().min(1).max(100),
  source: z.string().max(200),
  license: z.string().max(100),
  features: z.array(ClassFeatureSchema).max(30)
})
export type SubclassDefinition = z.infer<typeof SubclassDefinitionSchema>

export const ClassDefinitionSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  ruleset: RulesetSchema,
  source: z.string().max(200),
  license: z.string().max(100),
  hitDie: z.number().int().min(4).max(12),
  savingThrows: z.array(AbilitySchema).max(2),
  armorProficiencies: z.array(z.string().max(100)).max(50),
  weaponProficiencies: z.array(z.string().max(100)).max(50),
  toolProficiencies: z.array(z.string().max(100)).max(50),
  skillChoices: z.object({
    count: z.number().int().min(0).max(8),
    options: z.array(SkillSchema).max(18)
  }),
  spellcasting: ClassSpellcastingSchema.optional(),
  features: z.array(ClassFeatureSchema).max(80),
  subclasses: z.array(SubclassDefinitionSchema).max(40)
})
export type ClassDefinition = z.infer<typeof ClassDefinitionSchema>

export const ContentPackSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  ruleset: RulesetSchema,
  source: z.string().max(200),
  license: z.string().max(100),
  attribution: z.string().max(1000),
  classes: z.array(ClassDefinitionSchema).max(40),
  spells: z.array(SpellSchema).max(2000)
})
export type ContentPack = z.infer<typeof ContentPackSchema>

export const CharacterClassBuildSchema = z.object({
  classId: z.string().min(1).max(100),
  level: z.number().int().min(1).max(20),
  subclassId: z.string().min(1).max(100).optional()
})
export type CharacterClassBuild = z.infer<typeof CharacterClassBuildSchema>

export const CharacterBuildInputSchema = z.object({
  name: z.string().min(1).max(200),
  species: z.string().min(1).max(100),
  background: z.string().min(1).max(100),
  /** Required for every new character; legacy sheets may omit it. */
  gender: GenderSchema,
  classes: z.array(CharacterClassBuildSchema).min(1).max(4),
  abilities: AbilityScoresSchema,
  skillChoices: z.array(SkillSchema).max(8),
  preparedSpellIds: z.array(z.string().max(100)).max(500).optional(),
  /**
   * Starting wealth tier (freeze §11.1). Mutually exclusive with
   * `equipmentIds`: the builder rejects a build that sends both. Omitted means
   * the legacy path (class kit, 0 gp) so old clients keep working.
   */
  loadoutTier: LoadoutTierSchema.optional(),
  equipmentIds: z.array(z.string().max(100)).max(30).optional()
})
export type CharacterBuildInput = z.infer<typeof CharacterBuildInputSchema>

export const ItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  quantity: z.number().int().min(0).default(1),
  equipped: z.boolean().default(false),
  description: z.string().default(''),
  properties: z.record(z.string(), z.unknown()).default({})
})
export type Item = z.infer<typeof ItemSchema>

export const ClassLevelSchema = z.object({
  classId: z.string(),
  subclassId: z.string().optional(),
  level: z.number().int().min(1).max(30)
})
export type ClassLevel = z.infer<typeof ClassLevelSchema>

export const HitPointsSchema = z.object({
  current: z.number().int(),
  max: z.number().int(),
  temp: z.number().int().default(0)
})
export type HitPoints = z.infer<typeof HitPointsSchema>

export const ResourceSchema = z.object({
  max: z.number().int().min(0),
  used: z.number().int().min(0).default(0),
  recharge: z.enum(['short', 'long', 'turn', 'none']).default('long')
})
export type Resource = z.infer<typeof ResourceSchema>

export const CharacterSheetSchema = z.object({
  id: z.string(),
  name: z.string(),
  ruleset: RulesetSchema,
  species: z.string(),
  background: z.string(),
  /**
   * Optional in the sheet contract so characters saved before the gender field
   * (and the empty fallback sheet) keep parsing. New sheets always set it.
   */
  gender: GenderSchema.optional(),
  classes: z.array(ClassLevelSchema),
  /**
   * Total earned experience. Older sheets and snapshots omit it; the default
   * keeps them readable without a migration. `classes[].level` remains the
   * authoritative level for rules and UI until the next level-up.
   */
  experience: z.number().int().min(0).default(0),
  abilities: AbilityScoresSchema,
  proficiencyBonus: z.number().int().min(2).max(9),
  hp: HitPointsSchema,
  ac: z.number().int(),
  speed: z.number().int().default(30),
  initiativeBonus: z.number().int().default(0),
  savingThrowProficiencies: z.array(AbilitySchema),
  skillProficiencies: z.record(SkillSchema, ProficiencyLevelSchema),
  features: z.array(FeatureSchema),
  spells: z.array(SpellSchema),
  /** Spell ids currently prepared/known for casting. Absent means legacy allow-all. */
  preparedSpellIds: z.array(z.string().max(100)).max(500).optional(),
  spellSlots: z.record(z.string(), ResourceSchema),
  resources: z.record(z.string(), ResourceSchema),
  inventory: z.array(ItemSchema),
  currency: CurrencySchema,
  conditions: z.array(z.string()).default([]),
  notes: z.string().default('')
})
export type CharacterSheet = z.infer<typeof CharacterSheetSchema>

export const CompanionProfileSchema = z.object({
  characterId: z.string(),
  personality: z.string(),
  goals: z.array(z.string()).default([]),
  loyalty: z.number().int().min(-5).max(5).default(0),
  controlMode: z.enum(['ai', 'orders', 'manual']).default('ai'),
  tactics: z.enum(['aggressive', 'balanced', 'defensive', 'support']).default('balanced')
})
export type CompanionProfile = z.infer<typeof CompanionProfileSchema>

export const CompanionSchema = z.object({
  sheet: CharacterSheetSchema,
  profile: CompanionProfileSchema
})
export type Companion = z.infer<typeof CompanionSchema>

export const CombatantKindSchema = z.enum(['player', 'companion', 'enemy', 'npc'])
export type CombatantKind = z.infer<typeof CombatantKindSchema>

/** Grid coordinate. The origin is the top-left cell of the battle map. */
export const CellSchema = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0)
})
export type Cell = z.infer<typeof CellSchema>

/**
 * A combatant's projection onto the battle grid. V0 uses one token per
 * combatant, a top-left cell, and a square footprint (`size` cells per side).
 */
export const CombatTokenSchema = z.object({
  combatantId: z.string().min(1).max(100),
  cell: CellSchema,
  size: z.number().int().min(1).max(4).default(1)
})
export type CombatToken = z.infer<typeof CombatTokenSchema>

/** Authored grid metadata kept in `CombatState` for the whole combat. */
export const CombatSetupSchema = z.object({
  mapId: z.string().min(1).max(100),
  width: z.number().int().min(1).max(100),
  height: z.number().int().min(1).max(100),
  objective: z.string().max(300).optional()
})
export type CombatSetup = z.infer<typeof CombatSetupSchema>

/** One announced, not-yet-resolved boss ability (telegraph). */
export const CombatTelegraphSchema = z.object({
  abilityId: z.string().min(1).max(100),
  name: z.string().min(1).max(120),
  announcement: z.string().min(1).max(400),
  announcedAtRound: z.number().int().min(1),
  readyAtRound: z.number().int().min(1)
})
export type CombatTelegraph = z.infer<typeof CombatTelegraphSchema>

/**
 * Boss phase runtime. V0 has exactly one two-phase boss per combat; the state
 * lives here so the phase transition and its telegraph survive a snapshot.
 */
export const CombatPhaseSchema = z.object({
  combatantId: z.string().min(1).max(100),
  index: z.number().int().min(1).max(9),
  name: z.string().min(1).max(120),
  phase2Name: z.string().min(1).max(120),
  atHpPercent: z.number().int().min(1).max(99),
  changedAtRound: z.number().int().min(1).nullable(),
  telegraph: CombatTelegraphSchema.nullable()
})
export type CombatPhase = z.infer<typeof CombatPhaseSchema>

/**
 * Simplified demo death saves (Phase 8 W8.1).
 *
 * Only player combatants use this state. An absent value means the combatant
 * has no pending death saves (alive, stable, or not a player). `successes` and
 * `failures` are reset when the combatant stabilizes, is healed above 0 HP, or
 * the combat is explicitly ended; `stable` marks three successful saves.
 */
export const DeathSavesSchema = z.object({
  successes: z.number().int().min(0).max(3).default(0),
  failures: z.number().int().min(0).max(3).default(0),
  stable: z.boolean().default(false)
})
export type DeathSaves = z.infer<typeof DeathSavesSchema>

export const CombatantSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: CombatantKindSchema,
  characterId: z.string().optional(),
  hp: HitPointsSchema,
  ac: z.number().int(),
  initiative: z.number().int().default(0),
  conditions: z.array(z.string()).default([]),
  isActive: z.boolean().default(false),
  economy: CombatEconomySchema.default({
    actionUsed: false,
    bonusActionUsed: false,
    reactionUsed: false,
    attacksRemaining: 0,
    movementUsed: 0,
    bonusActionSpellCast: false,
    leveledSpellCast: false
  }),
  concentrationSpellId: z.string().max(100).optional(),
  /** Remaining rounds per condition; absent means no timed expiry. */
  conditionTimers: z.record(z.string(), z.number().int().min(0)).optional(),
  /** Source spell id per condition, used to clean up concentration effects. */
  conditionSources: z.record(z.string(), z.string().max(100)).optional(),
  /**
   * Combatant id that applied the condition, used by control effects such as
   * charmed/dominated (the charmed creature must not attack its charmer).
   */
  conditionCasterIds: z.record(z.string(), z.string().max(100)).optional(),
  /** Walking speed in feet; absent means the V0 default of 30. */
  speed: z.number().int().min(0).max(120).optional(),
  /** Initiative modifier used by `combat.begin`; absent means +0. */
  initiativeBonus: z.number().int().min(-10).max(20).optional(),
  /** Dexterity score used only as an initiative tie-breaker. */
  dexterity: z.number().int().min(1).max(30).optional(),
  /** Authored monster profile id (content lookup); absent for player sheets. */
  archetypeId: z.string().min(1).max(100).optional(),
  /**
   * Optional innate spell save DC for a sheet-less caster (enemy profiles).
   * Control spells fall back to 13 when this is absent.
   */
  spellSaveDc: z.number().int().min(1).max(40).optional(),
  /** Simplified demo death saves; absent when no save is pending. */
  deathSaves: DeathSavesSchema.optional()
})
export type Combatant = z.infer<typeof CombatantSchema>

export const CombatStatusSchema = z.enum(['setup', 'active', 'ended'])
export type CombatStatus = z.infer<typeof CombatStatusSchema>

export const CombatStateSchema = z.object({
  id: z.string(),
  encounterId: z.string(),
  round: z.number().int().min(1).default(1),
  turnIndex: z.number().int().min(0).default(0),
  status: CombatStatusSchema.default('setup'),
  combatants: z.array(CombatantSchema),
  log: z.array(z.string()).default([]),
  /**
   * Starting combatants captured by the engine at the internal combat start.
   * The host uses them for `CombatResult.partyBefore`; absent on legacy
   * snapshots.
   */
  beforeCombatants: z.array(CombatantSchema).optional(),
  /** Grid map metadata; absent on legacy Phase 0 states. */
  setup: CombatSetupSchema.optional(),
  /** Token projection; absent on legacy Phase 0 states. */
  tokens: z.array(CombatTokenSchema).optional(),
  /** Boss phase runtime; null/absent when the encounter has no boss. */
  phase: CombatPhaseSchema.nullable().optional(),
  /**
   * Enables the simplified demo death saves for this fight (Phase 8 W8.1).
   * Absent/false keeps the legacy V0 rule: 0 HP is immediately out of the
   * fight and the combat can end in `defeat`.
   */
  deathSavesEnabled: z.boolean().optional(),
  /** Built exactly once by the host when this combat reaches `ended`. */
  result: CombatResultSchema.nullable().optional()
})
export type CombatState = z.infer<typeof CombatStateSchema>

export const JournalEntrySchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
  body: z.string().max(20_000),
  important: z.boolean().default(false),
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
  sessionId: z.string().max(100).optional(),
  createdAt: z.string()
})
export type JournalEntry = z.infer<typeof JournalEntrySchema>

export const JournalEntryInputSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().max(20_000),
  important: z.boolean().default(false),
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
  sessionId: z.string().max(100).optional()
})
export type JournalEntryInput = z.infer<typeof JournalEntryInputSchema>

/**
 * Public NPC card (read model). This type crosses IPC and is stored inside
 * `GameSnapshot`, so it must never contain GM-only material.
 *
 * NPC secrets are intentionally absent. The read schema stays tolerant on
 * purpose: old Phase 0 snapshots that still carry `secrets` must parse, and Zod
 * strips the unknown key before the value can reach the renderer. The write
 * schema below is strict and owns a separate allowlist.
 */
export const NpcCardSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  role: z.string().max(200).default(''),
  faction: z.string().max(200).default(''),
  location: z.string().max(200).default(''),
  /** Engine-owned relationship value; never accepted from `npc.upsert`. */
  attitude: z.number().int().min(-5).max(5).default(0),
  goals: z.array(z.string().max(500)).max(20).default([]),
  fears: z.array(z.string().max(500)).max(20).default([]),
  lastSeen: z.string().max(100).optional(),
  notes: z.string().max(10_000).default('')
})
export type NpcCard = z.infer<typeof NpcCardSchema>

/**
 * Strict write contract for `npc.upsert` / `NpcRepository.upsert`.
 *
 * Only player-visible authored fields are writable. Secrets, visibility,
 * attitude, source, revision, lockedFields, status and every other unknown key
 * are rejected instead of silently stripped (freeze P0-03).
 */
export const NpcCardInputSchema = z
  .object({
    id: z.string().min(1).max(100).optional(),
    name: z.string().min(1).max(200),
    role: z.string().max(200).default(''),
    faction: z.string().max(200).default(''),
    location: z.string().max(200).default(''),
    goals: z.array(z.string().max(500)).max(20).default([]),
    fears: z.array(z.string().max(500)).max(20).default([]),
    lastSeen: z.string().max(100).optional(),
    notes: z.string().max(10_000).default('')
  })
  .strict()
export type NpcCardInput = z.infer<typeof NpcCardInputSchema>

const FORBIDDEN_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'token',
  'secret',
  'cookie',
  'set-cookie'
])

function isSafeProviderUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:') {
      return true
    }
    return (
      url.protocol === 'http:' &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1')
    )
  } catch {
    return false
  }
}

export const AiSettingsSchema = z.object({
  providerId: z.string().min(1).max(100).default('opencode-go'),
  baseUrl: z
    .string()
    .url()
    .max(500)
    .refine(isSafeProviderUrl, {
      message: 'Base URL должен использовать HTTPS или localhost (http).'
    })
    .default('https://opencode.ai/inference/go/openai/v1'),
  model: z.string().min(1).max(200).default('deepseek-v4.1-flash'),
  headers: z
    .record(z.string().max(100), z.string().max(1000))
    .default({})
    .refine(
      (headers) =>
        Object.keys(headers).every(
          (key) => !FORBIDDEN_HEADER_NAMES.has(key.trim().toLowerCase())
        ),
      { message: 'Секретные заголовки (Authorization, API key, token и т.п.) запрещены.' }
    ),
  temperature: z.number().min(0).max(2).default(0.7),
  maxTokens: z.number().int().min(1).max(8192).default(600),
  budgetUsd: z.number().min(0).default(0.5)
})
export type AiSettings = z.infer<typeof AiSettingsSchema>

export const AiPartyMemberSchema = z.object({
  name: z.string().min(1).max(100),
  summary: z.string().max(1000)
})
export type AiPartyMember = z.infer<typeof AiPartyMemberSchema>

export const AiNarrationRequestSchema = z.object({
  scene: z.string().max(4000),
  playerIntent: z.string().min(1).max(4000),
  party: z.array(AiPartyMemberSchema).max(8).default([]),
  facts: z.array(z.string().max(1000)).max(50).default([]),
  tone: z.string().max(40).default('heroic')
})
export type AiNarrationRequest = z.infer<typeof AiNarrationRequestSchema>

/**
 * Renderer -> main AI trust boundary (freeze §3.4, P0-02).
 *
 * The renderer may send only the player's intent and an optional idempotency
 * turn id. `scene`, `party`, `facts`, `tone`, `allow`, `policy`, world or
 * campaign projections are built by main from the authoritative snapshot.
 * The schema is strict: any attempt to supply host-owned context is rejected,
 * not stripped.
 */
export const DirectorTurnRequestSchema = z
  .object({
    playerIntent: z.string().trim().min(1).max(4000),
    turnId: TurnIdSchema.optional()
  })
  .strict()
export type DirectorTurnRequest = z.infer<typeof DirectorTurnRequestSchema>

export const AiUsageSchema = z.object({
  inputTokens: z.number().int().min(0).default(0),
  outputTokens: z.number().int().min(0).default(0),
  costUsd: z.number().min(0).default(0)
})
export type AiUsage = z.infer<typeof AiUsageSchema>

export const AiNarrationResponseSchema = z.object({
  narration: z.string(),
  addressed: z.array(z.string()).default([]),
  suggestions: z.array(z.string()).default([]),
  usage: AiUsageSchema.optional()
})
export type AiNarrationResponse = z.infer<typeof AiNarrationResponseSchema>

export const AiConnectionTestSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  model: z.string().optional(),
  latencyMs: z.number().int().min(0).optional()
})
export type AiConnectionTest = z.infer<typeof AiConnectionTestSchema>

/**
 * Known retired root keys. They are deliberately dropped before the strict
 * root parse so old snapshots remain readable; every other unknown root key is
 * a contract error. Legacy `secrets` inside an NPC card are still stripped by
 * the tolerant `NpcCardSchema` read model.
 */
const RETIRED_SNAPSHOT_ROOT_KEYS = [
  'snapshotVersion',
  'campaignRevision',
  'secrets'
] as const

const GameSnapshotObjectSchema = z
  .object({
    /**
     * v2 snapshots remain readable (legacy rows get `hero-legacy` during the
     * storage migration). v3 adds the active world/hero projection below.
     */
    schemaVersion: z.union([z.literal(2), z.literal(3)]).default(2),
    sessionId: z.string(),
    revision: z.number().int().min(0).default(0),
    world: WorldConfigSchema.default(() => createLegacyWorldConfig()),
    /**
     * Active world/hero projection (Phase 7 §1). Optional so v2 snapshots and
     * the seed keep parsing; v3 snapshots carry them.
     */
    worldId: WorldIdSchema.optional(),
    heroId: HeroIdSchema.optional(),
    heroProfile: HeroProfileSchema.optional(),
    companyId: z.string().min(1).max(100).optional(),
    campaign: CampaignStateSchema.default(() => legacyCampaignStateDefault()),
    character: CharacterSheetSchema,
    companions: z.array(CompanionSchema),
    combat: CombatStateSchema.nullable(),
    /**
     * Active trade session. `null` is the legacy/default state: no window and
     * no merchant runtime. The host owns prices and the ledger.
     */
    trade: TradeSliceSchema.nullable().default(null),
    journal: z.array(JournalEntrySchema),
    npcs: z.array(NpcCardSchema),
    diceHistory: z.array(DiceRollResultSchema)
  })
  .strict()

/**
 * Canonical game snapshot (freeze §3.3).
 *
 * The snapshot version name is `schemaVersion` (2 or 3). Old Phase 0 snapshots
 * have no `world`/`campaign`, so parsing injects the authored legacy defaults
 * (`campaign-legacy`) instead of failing. A v3 snapshot additionally carries
 * `worldId`, `heroId`, `heroProfile` and `companyId` as an optional projection;
 * `GameSnapshotV3Schema` requires them. `revision` is the monotonic host
 * revision and the AI `seq`. Only the explicitly retired root keys above are
 * dropped; arbitrary unknown root fields are rejected.
 */
export const GameSnapshotSchema = z.preprocess((value) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value
  }

  const record = value as Record<string, unknown>
  let cleaned: Record<string, unknown> | null = null

  for (const key of RETIRED_SNAPSHOT_ROOT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      if (cleaned === null) {
        cleaned = { ...record }
      }
      delete cleaned[key]
    }
  }

  return cleaned ?? value
}, GameSnapshotObjectSchema)
export type GameSnapshot = z.infer<typeof GameSnapshotSchema>

export const GameIntentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('dice.roll'), request: DiceRollRequestSchema }),
  z.object({ type: z.literal('journal.add'), entry: JournalEntryInputSchema }),
  z.object({ type: z.literal('journal.toggle-important'), id: z.string() }),
  /** Removes one owned journal entry from the snapshot and storage mirror. */
  z.object({ type: z.literal('journal.delete'), id: z.string().min(1).max(100) }),
  /** Confirms a `setup` combat: rolls initiative and opens round 1. */
  z.object({ type: z.literal('combat.begin') }),
  z.object({
    type: z.literal('combat.move'),
    combatantId: z.string().min(1).max(100),
    to: CellSchema,
    /** Optional pre-computed steps excluding the start cell. */
    path: z.array(CellSchema).max(100).optional()
  }),
  z.object({
    type: z.literal('combat.attack'),
    actorId: z.string().min(1).max(100),
    targetId: z.string().min(1).max(100),
    weaponId: z.string().min(1).max(100).optional(),
    mode: DiceModeSchema.optional()
  }),
  z.object({ type: z.literal('combat.next-turn') }),
  /**
   * Explicit close. The optional engine outcome distinguishes a retreat and
   * enemies fleeing from a plain defeat; omitted means the mechanical default.
   * It never ends, deletes or rewrites a campaign.
   */
  z.object({ type: z.literal('combat.end'), outcome: CombatOutcomeSchema.optional() }),
  z.object({
    type: z.literal('spell.cast'),
    actorId: z.string().min(1).max(100),
    spellId: z.string().min(1).max(100),
    targetIds: z.array(z.string().min(1).max(100)).max(8).default([]),
    slotLevel: z.number().int().min(0).max(9).optional(),
    mode: DiceModeSchema.optional()
  }),
  z.object({ type: z.literal('character.create'), build: CharacterBuildInputSchema }),
  z.object({
    type: z.literal('inventory.toggle-equip'),
    itemId: z.string().min(1).max(100)
  }),
  /**
   * Opens an authored merchant visit. Route owner is the AI director / test
   * harness; the renderer has no manual "open shop" button in V0.
   */
  z.object({
    type: z.literal('trade.open'),
    merchantId: z.string().min(1).max(100),
    visitId: z.string().min(1).max(100).optional()
  }),
  z.object({
    type: z.literal('trade.quote'),
    merchantId: z.string().min(1).max(100),
    direction: TradeDirectionSchema,
    lines: z.array(TradeCartLineSchema).min(1).max(8),
    offerId: UuidV4Schema.optional()
  }),
  z.object({
    type: z.literal('trade.commit'),
    offerId: UuidV4Schema,
    direction: TradeDirectionSchema,
    lines: z.array(TradeCartLineSchema).min(1).max(8),
    expectedTotalCp: z.number().int().min(0)
  }),
  z.object({ type: z.literal('trade.close') }),
  z.object({ type: z.literal('npc.upsert'), npc: NpcCardInputSchema })
])
export type GameIntent = z.infer<typeof GameIntentSchema>

export const GameEventSchema = z.object({
  id: z.string().min(1).max(100),
  seq: z.number().int().min(0),
  type: z.string().min(1).max(100),
  actorId: z.string().max(100).optional(),
  sessionId: z.string().max(100).optional(),
  payload: z.record(z.string(), z.unknown()),
  timestamp: z.string()
})
export type GameEvent = z.infer<typeof GameEventSchema>

export const SessionSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  startedAt: z.string(),
  endedAt: z.string().optional()
})
export type SessionSummary = z.infer<typeof SessionSummarySchema>
