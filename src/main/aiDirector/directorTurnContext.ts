import { createHash } from 'node:crypto'

import {
  AiNarrationRequestSchema,
  GameSnapshotSchema,
  type AiNarrationRequest,
  type AiPartyMember,
  type CharacterSheet,
  type DirectorTurnRequest,
  type GameSnapshot
} from '@shared/contracts'
import { TurnIdSchema, type DirectorSuccessorState, type TurnId } from '@shared/director'
import type { FactKind } from '@shared/phase6'
import {
  createLegacyCampaignState,
  createLegacyWorldConfig,
  type CampaignState,
  type ChatMessage,
  type ChatRole,
  type CompanionStatus,
  type Hero,
  type HeroCompany,
  type HeroId,
  type PersonalRecordType,
  type World,
  type WorldId,
  type WorldRecap
} from '@shared/world'
import { encounterIds as authoredEncounterIds } from '@content/encounters'
import { authoredMerchantIds as contentMerchantIds } from '@content/merchants'

import {
  compileWorldPrompt,
  redactPromptText,
  type CompiledWorldPrompt
} from '../ai/worldPrompt'
import {
  V0_DIRECTOR_POLICIES,
  type DirectorAllowlist,
  type DirectorMode,
  type DirectorPolicies,
  type DirectorState
} from './validator'

/**
 * Full main-owned director context (V0 plan E4.2, freeze §3.5/§4.5).
 *
 * Trust boundary: the renderer sends only `DirectorTurnRequest`
 * (`playerIntent` + optional `turnId`). Scene, party, journal, combat, dice,
 * allowlists, policies, limits and memory are built here from the
 * authoritative `GameSnapshot`. A compromised renderer cannot inject a fact,
 * an allowlist entry or a policy.
 *
 * Prompt split:
 * - `worldPrompt.systemPrefix` — immutable world + campaign state (E4.1);
 * - `userPrompt` — scene/party/journal/combat/dice/allow/policy/limits/intent;
 * - `memory` — public memory projection (empty in V0).
 *
 * Budgets (freeze §3.5): user <= 3k tokens, memory <= 1200 tokens, total
 * request <= 6.5k tokens. Token counts use the deterministic
 * `ceil(chars / 3)` estimate, which is deliberately conservative for Russian
 * text; the builder keeps the structural limits below the real provider
 * context so a tokenizer difference cannot overflow the request.
 *
 * No module in this file invokes `AiDirectorService`, the validator or a
 * provider. It only builds context.
 */

export const MAX_USER_CONTEXT_TOKENS = 3000
export const MAX_MEMORY_TOKENS = 1200
export const MAX_MEMORY_AND_NPCS_TOKENS = 1200
export const MAX_TOTAL_REQUEST_TOKENS = 6500
/**
 * Requested director output budget hint. `AiService.completeDirector` raises
 * it to at least `DIRECTOR_MIN_OUTPUT_TOKENS` (1600) using the saved settings,
 * because 600–1000 tokens truncate an 1800-character narration envelope. The
 * adapter itself has no access to user settings.
 */
export const MAX_OUTPUT_TOKENS = 1000

const MAX_PARTY_MEMBERS = 8
const MAX_PARTY_SUMMARY_CHARS = 240
const MAX_COMPANION_PERSONALITY_CHARS = 120
const MAX_SCENE_CHARS = 1200
const MAX_JOURNAL_FACTS = 5
const MAX_JOURNAL_LINE_CHARS = 260
const MAX_COMBAT_LOG_LINES = 4
const MAX_COMBAT_LOG_LINE_CHARS = 220
const MAX_DICE_FACTS = 3
const MAX_DICE_LINE_CHARS = 180
const MAX_FACT_LENGTH = 1000
const MAX_NPCS = 8
const MAX_NPC_FIELD_CHARS = 120
const MAX_PROMPT_ITEM_IDS = 32
const MAX_PROMPT_ALLOW_IDS = 16
const MAX_PLAYER_INTENT_CHARS = 4000
const MAX_MAP_BRIEF_CHARS = 1600

/**
 * Overflow trimming order from freeze §3.5. The required fields (`turn`,
 * world/campaign, `policy`, `limits`, `party`, `scene`, `mode`, `playerIntent`)
 * are never trimmed.
 */
export const DIRECTOR_REDACTION_ORDER = [
  'facts.journal',
  'facts.combatLog',
  'facts.dice',
  'memory.worldFacts',
  'memory.lastSession',
  'npcs',
  'allow.tradeItems',
  'allow.encounters',
  'memory.revealedSecretsOutsideScene'
] as const

export type DirectorEnemyCountBand = 'none' | 'few' | 'several' | 'many'

export interface DirectorSceneView {
  summary: string
  location: string
}

export interface DirectorCombatView {
  status: 'setup' | 'active' | 'ended'
  round: number
  activeName: string | null
  enemyCountBand: DirectorEnemyCountBand
  log: string[]
}

export interface DirectorNpcView {
  id: string
  name: string
  role: string
  faction: string
  location: string
}

export interface DirectorMemoryFact {
  id: string
  kind: FactKind
  title: string
  summary: string
}

export interface DirectorRevealedSecret {
  npcId: string
  text: string
  revealedAt?: string
}

export interface DirectorLastSession {
  number: number
  summary: string
}

/**
 * Public memory projection. V0 has no memory tables in the snapshot, so the
 * builder returns the empty projection. The shape is frozen now so the later
 * MemoryService integration cannot add a second prompt contract.
 */
export interface DirectorMemoryContext {
  summary: string
  lastSession: DirectorLastSession | null
  worldFacts: DirectorMemoryFact[]
  revealedSecrets: DirectorRevealedSecret[]
}

export interface DirectorPromptAllowlist {
  encounterIds: string[]
  authoredMerchantIds: string[]
  merchantTemplateIds: string[]
  /** Authored companion templates the model may name (W5.2). */
  companionTemplateIds: string[]
  itemIds: string[]
  timerIds: string[]
  npcIds: string[]
  questIds: string[]
  factIds: string[]
  journalIds: string[]
}

/**
 * Main-owned active world/hero projection captured with the turn. `null` means
 * the snapshot is a legacy v2 projection and cannot prove companion ownership.
 */
export interface DirectorTurnScope {
  worldId: WorldId
  heroId: HeroId
}

export interface DirectorLimits {
  maxDirectives: number
  maxMemoryRecords: number
  maxPendingNotifications: number
  maxRawResponseBytes: number
}

export const DIRECTOR_LIMITS: DirectorLimits = {
  maxDirectives: 3,
  maxMemoryRecords: 3,
  maxPendingNotifications: 5,
  maxRawResponseBytes: 24 * 1024
}

export interface DirectorUserContext {
  turn: {
    turnId: TurnId
    seq: number
  }
  mode: DirectorMode
  scene: DirectorSceneView
  party: AiPartyMember[]
  journal: string[]
  combat: DirectorCombatView | null
  dice: string[]
  npcs: DirectorNpcView[]
  allow: DirectorPromptAllowlist
  policy: DirectorPolicies
  limits: DirectorLimits
  playerIntent: string
  /** Host-owned successor availability; the model may not invent it. */
  successor: DirectorSuccessorState
  /** Precomputed map/distances brief; empty when no map is initialized. */
  mapBrief: string
}

export interface DirectorContextBudgets {
  worldChars: number
  campaignChars: number
  systemChars: number
  userTokens: number
  memoryTokens: number
  memoryAndNpcTokens: number
  totalTokens: number
  maxUserTokens: number
  maxMemoryTokens: number
  maxTotalTokens: number
}

export interface DirectorTurnContext {
  turnId: TurnId
  seq: number
  /**
   * Stable scene identity for proposal invalidation: region in exploration,
   * combat id/status while a combat exists.
   */
  sceneKey: string
  /** Active world/hero needed by `companion.add`; null on a legacy snapshot. */
  scope: DirectorTurnScope | null
  mode: DirectorMode
  party: readonly string[]
  allow: DirectorAllowlist
  policy: DirectorPolicies
  state: DirectorState
  /** Compiled system prefix (world + campaign + static director rules). */
  worldPrompt: CompiledWorldPrompt
  /** Public memory projection, empty in V0. */
  memory: DirectorMemoryContext
  /** Structured user context; the same object serialized into `userPrompt`. */
  userContext: DirectorUserContext
  /** Deterministic compact JSON sent as the user message. */
  userPrompt: string
  budgets: DirectorContextBudgets
  /** Host-built legacy narration request; never accepted from the renderer. */
  narration: AiNarrationRequest
}

/**
 * Trusted main-process overrides for the context builder. They exist so
 * `AiDirectorService` can assemble one context from settings/content without
 * creating a second builder. Renderer input never reaches this type.
 */
export interface DirectorTurnContextOptions {
  policy?: Partial<DirectorPolicies>
  allow?: Partial<DirectorAllowlist>
  /** Authoritative successor availability from main; defaults from the snapshot. */
  successor?: DirectorSuccessorState
  /** Precomputed map brief; main-owned and never accepted from the renderer. */
  mapBrief?: string
}

/**
 * Spread only explicitly provided overrides. `exactOptionalPropertyTypes` is
 * off in this project, so a caller could otherwise write `{ combatPolicy:
 * undefined }` and disable the V0 default by accident.
 */
function withDefined<T extends object>(base: T, overrides: Partial<T> | undefined): T {
  if (overrides === undefined) {
    return base
  }

  const defined = Object.fromEntries(
    Object.entries(overrides).filter(([, value]) => value !== undefined)
  ) as Partial<T>

  return { ...base, ...defined }
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3)
}

export function createEmptyDirectorMemory(): DirectorMemoryContext {
  return {
    summary: '',
    lastSession: null,
    worldFacts: [],
    revealedSecrets: []
  }
}

function clipText(value: string, maxChars: number): string {
  if (maxChars <= 0) {
    return ''
  }
  if (value.length <= maxChars) {
    return value
  }
  if (maxChars === 1) {
    return '…'
  }
  return `${value.slice(0, maxChars - 1)}…`
}

/** Plain single-line prompt text with the canary permanently removed. */
function safeLine(value: string, maxChars: number): string {
  const clean = redactPromptText(value).replace(/\s+/g, ' ').trim()
  return clipText(clean, maxChars)
}

function uniqueIds(values: readonly string[]): string[] {
  return [...new Set(values)]
}

function humanizeId(value: string): string {
  return value
    .split('-')
    .map((part) => (part.length > 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(' ')
}

function describeCharacter(sheet: CharacterSheet): string {
  const classes = sheet.classes
    .map((entry) => {
      const subclass = entry.subclassId ? ` (${humanizeId(entry.subclassId)})` : ''
      return `${humanizeId(entry.classId)}${subclass} ${entry.level}`
    })
    .join(' / ')
  return safeLine(`${sheet.species}, ${classes}`, MAX_PARTY_SUMMARY_CHARS)
}

function buildParty(snapshot: GameSnapshot): AiPartyMember[] {
  const player: AiPartyMember = {
    name: safeLine(snapshot.character.name, 100),
    summary: describeCharacter(snapshot.character)
  }

  const companions: AiPartyMember[] = snapshot.companions.map((companion) => {
    const personality = safeLine(
      companion.profile.personality,
      MAX_COMPANION_PERSONALITY_CHARS
    )
    const summary = `${describeCharacter(companion.sheet)}. ${personality}`
      .replace(/\s+/g, ' ')
      .trim()
    return {
      name: safeLine(companion.sheet.name, 100),
      summary: safeLine(summary, MAX_PARTY_SUMMARY_CHARS)
    }
  })

  return [player, ...companions].slice(0, MAX_PARTY_MEMBERS)
}

function directorMode(snapshot: GameSnapshot): DirectorMode {
  if (snapshot.combat === null) {
    return 'exploration'
  }
  if (snapshot.combat.status === 'ended') {
    return 'aftermath'
  }
  return 'combat'
}

/**
 * Snapshot-only fallback for successor availability. A dead hero is the death
 * trigger, so it also marks the ending state; the authoritative world/hero
 * status and the existing-successor check are supplied by main when available.
 */
function deriveSuccessorState(snapshot: GameSnapshot): DirectorSuccessorState {
  const heroDead =
    snapshot.character.hp.current <= 0 || snapshot.character.conditions.includes('dead')
  const worldEnding = snapshot.campaign.status === 'ending' || heroDead
  const hardcore = snapshot.world.hardcore
  return {
    heroDead,
    worldEnding,
    hardcore,
    canCreate: heroDead && worldEnding && !hardcore
  }
}

/**
 * Stable scene key stored with a proposal. A confirm is rejected when the
 * current snapshot points at another scene or another combat.
 */
export function directorSceneKey(snapshot: GameSnapshot): string {
  const combat = snapshot.combat
  if (combat !== null) {
    return `combat:${combat.id}:${combat.status}`
  }
  return `scene:${snapshot.world?.setting.region ?? ''}`
}

function describeScene(snapshot: GameSnapshot): string {
  const setting = `${snapshot.world.name}. ${snapshot.world.setting.region}.`
  const combat = snapshot.combat

  if (combat === null) {
    return safeLine(
      `${setting} Исследование и социальное взаимодействие.`,
      MAX_SCENE_CHARS
    )
  }

  if (combat.status === 'active') {
    const active = combat.combatants.find((combatant) => combatant.isActive)
    const turn = active
      ? `Бой, раунд ${combat.round}. Ход: ${active.name}.`
      : `Бой, раунд ${combat.round}.`
    return safeLine(`${setting} ${turn}`, MAX_SCENE_CHARS)
  }

  if (combat.status === 'setup') {
    return safeLine(
      `${setting} Бой готовится: стороны занимают позиции.`,
      MAX_SCENE_CHARS
    )
  }

  return safeLine(
    `${setting} Бой завершён; персонажи переводят дыхание.`,
    MAX_SCENE_CHARS
  )
}

function enemyCountBand(enemiesAlive: number): DirectorEnemyCountBand {
  if (enemiesAlive === 0) {
    return 'none'
  }
  if (enemiesAlive <= 2) {
    return 'few'
  }
  if (enemiesAlive <= 5) {
    return 'several'
  }
  return 'many'
}

function buildCombatView(
  combat: NonNullable<GameSnapshot['combat']>
): DirectorCombatView {
  const active = combat.combatants.find((combatant) => combatant.isActive)
  const enemiesAlive = combat.combatants.filter(
    (combatant) => combatant.kind === 'enemy' && combatant.hp.current > 0
  ).length

  return {
    status: combat.status,
    round: combat.round,
    activeName: active ? safeLine(active.name, MAX_NPC_FIELD_CHARS) : null,
    enemyCountBand: enemyCountBand(enemiesAlive),
    log: combat.log
      .slice(-MAX_COMBAT_LOG_LINES)
      .map((line) => safeLine(line, MAX_COMBAT_LOG_LINE_CHARS))
  }
}

function buildJournalFacts(snapshot: GameSnapshot): string[] {
  return snapshot.journal.slice(-MAX_JOURNAL_FACTS).map((entry) => {
    const title = safeLine(entry.title, 120)
    const body = safeLine(entry.body, 200)
    return safeLine(body.length > 0 ? `${title}: ${body}` : title, MAX_JOURNAL_LINE_CHARS)
  })
}

function buildDiceFacts(snapshot: GameSnapshot): string[] {
  return snapshot.diceHistory.slice(-MAX_DICE_FACTS).map((roll) => {
    const reason = roll.reason ? ` (${roll.reason})` : ''
    return safeLine(
      `Бросок ${roll.expression}: ${roll.total}${reason}`,
      MAX_DICE_LINE_CHARS
    )
  })
}

/**
 * Only player-visible card fields are sent. `notes`, `goals`, `fears` and
 * `attitude` stay out of the prompt even though the NpcCard read model holds
 * them; legacy `secrets` fields are never read at all.
 */
function buildNpcViews(snapshot: GameSnapshot): DirectorNpcView[] {
  return snapshot.npcs.slice(0, MAX_NPCS).map((npc) => ({
    id: safeLine(npc.id, MAX_NPC_FIELD_CHARS),
    name: safeLine(npc.name, MAX_NPC_FIELD_CHARS),
    role: safeLine(npc.role, MAX_NPC_FIELD_CHARS),
    faction: safeLine(npc.faction, MAX_NPC_FIELD_CHARS),
    location: safeLine(npc.location, MAX_NPC_FIELD_CHARS)
  }))
}

/**
 * Validator allowlist. Encounter and authored-merchant ids come from the
 * main-owned content registries; the renderer never supplies them. Timer ids
 * stay empty until that owner ships.
 */
function buildAllowlist(snapshot: GameSnapshot): DirectorAllowlist {
  const itemIds = uniqueIds(
    [
      ...snapshot.character.inventory.map((item) => item.id),
      ...snapshot.companions.flatMap((companion) =>
        companion.sheet.inventory.map((item) => item.id)
      )
    ].map((id) => redactPromptText(id))
  )

  return {
    encounterIds: [...authoredEncounterIds],
    authoredMerchantIds: [...contentMerchantIds],
    merchantTemplates: [],
    itemIds,
    timerIds: [],
    npcIds: snapshot.npcs.map((npc) => redactPromptText(npc.id)),
    journalIds: snapshot.journal.map((entry) => redactPromptText(entry.id))
  }
}

function promptIds(values: readonly string[], max: number): string[] {
  return values.slice(0, max).map((value) => safeLine(value, 100))
}

function buildPromptAllowlist(allow: DirectorAllowlist): DirectorPromptAllowlist {
  return {
    encounterIds: promptIds(allow.encounterIds, MAX_PROMPT_ALLOW_IDS),
    authoredMerchantIds: promptIds(allow.authoredMerchantIds, MAX_PROMPT_ALLOW_IDS),
    merchantTemplateIds: promptIds(
      allow.merchantTemplates.map((template) => template.id),
      MAX_PROMPT_ALLOW_IDS
    ),
    companionTemplateIds: promptIds(
      (allow.companionTemplates ?? []).map((template) => template.id),
      MAX_PROMPT_ALLOW_IDS
    ),
    itemIds: promptIds(allow.itemIds, MAX_PROMPT_ITEM_IDS),
    timerIds: promptIds(allow.timerIds, MAX_PROMPT_ALLOW_IDS),
    npcIds: promptIds(allow.npcIds ?? [], MAX_PROMPT_ALLOW_IDS),
    questIds: promptIds(allow.questIds ?? [], MAX_PROMPT_ALLOW_IDS),
    factIds: promptIds(allow.factIds ?? [], MAX_PROMPT_ALLOW_IDS),
    journalIds: promptIds(allow.journalIds ?? [], MAX_PROMPT_ALLOW_IDS)
  }
}

function buildUserContext(args: {
  turnId: TurnId
  seq: number
  mode: DirectorMode
  scene: DirectorSceneView
  party: AiPartyMember[]
  journal: string[]
  combat: DirectorCombatView | null
  dice: string[]
  npcs: DirectorNpcView[]
  allow: DirectorPromptAllowlist
  policy: DirectorPolicies
  playerIntent: string
  successor: DirectorSuccessorState
  mapBrief: string
}): DirectorUserContext {
  return {
    turn: { turnId: args.turnId, seq: args.seq },
    mode: args.mode,
    scene: args.scene,
    party: args.party,
    journal: args.journal,
    combat: args.combat,
    dice: args.dice,
    npcs: args.npcs,
    allow: args.allow,
    policy: { ...args.policy },
    limits: { ...DIRECTOR_LIMITS },
    playerIntent: args.playerIntent,
    successor: { ...args.successor },
    mapBrief: args.mapBrief
  }
}

function serializeUserContext(context: DirectorUserContext): string {
  return JSON.stringify(context)
}

function userTokensOf(context: DirectorUserContext): number {
  return estimateTokens(serializeUserContext(context))
}

/**
 * Trims only optional user-context sections in the frozen order. The loop is
 * guaranteed to terminate: each branch removes at least one element, and the
 * non-trimmable core (turn/mode/scene/party/playerIntent/policy/limits) is
 * bounded by construction.
 */
function fitUserContext(context: DirectorUserContext): void {
  while (userTokensOf(context) > MAX_USER_CONTEXT_TOKENS) {
    if (context.journal.length > 0) {
      context.journal.shift()
      continue
    }
    if (context.combat !== null && context.combat.log.length > 0) {
      context.combat.log.shift()
      continue
    }
    if (context.dice.length > 0) {
      context.dice.shift()
      continue
    }
    if (context.npcs.length > 0) {
      context.npcs.pop()
      continue
    }
    if (context.mapBrief.length > 0) {
      context.mapBrief =
        context.mapBrief.length > 240
          ? `${context.mapBrief.slice(0, context.mapBrief.length - 160).trimEnd()}…`
          : ''
      continue
    }
    if (context.allow.itemIds.length > 0) {
      context.allow.itemIds.shift()
      continue
    }
    if (context.allow.encounterIds.length > 0) {
      context.allow.encounterIds.shift()
      continue
    }
    if (context.allow.authoredMerchantIds.length > 0) {
      context.allow.authoredMerchantIds.shift()
      continue
    }
    if (context.allow.merchantTemplateIds.length > 0) {
      context.allow.merchantTemplateIds.shift()
      continue
    }
    if (context.allow.companionTemplateIds.length > 0) {
      context.allow.companionTemplateIds.shift()
      continue
    }
    if (context.allow.timerIds.length > 0) {
      context.allow.timerIds.shift()
      continue
    }
    if (context.allow.questIds.length > 0) {
      context.allow.questIds.shift()
      continue
    }
    if (context.allow.factIds.length > 0) {
      context.allow.factIds.shift()
      continue
    }
    if (context.allow.npcIds.length > 0) {
      context.allow.npcIds.shift()
      continue
    }
    if (context.allow.journalIds.length > 0) {
      context.allow.journalIds.shift()
      continue
    }
    break
  }
}

function memoryAndNpcsTokens(
  memory: DirectorMemoryContext,
  npcs: readonly DirectorNpcView[]
): number {
  return estimateTokens(JSON.stringify(memory)) + estimateTokens(JSON.stringify(npcs))
}

/**
 * Enforces the 1200-token memory + quests/npcs budget. V0 memory is empty;
 * the loop exists so the later MemoryService cannot accidentally bypass it.
 * Order: old worldFacts -> lastSession -> less relevant NPCs -> revealed
 * secrets outside the scene.
 */
function fitMemoryAndNpcs(
  memory: DirectorMemoryContext,
  npcs: DirectorNpcView[]
): void {
  while (memoryAndNpcsTokens(memory, npcs) > MAX_MEMORY_AND_NPCS_TOKENS) {
    if (memory.worldFacts.length > 0) {
      memory.worldFacts.shift()
      continue
    }
    if (memory.lastSession !== null) {
      memory.lastSession = null
      continue
    }
    if (npcs.length > 0) {
      npcs.pop()
      continue
    }
    if (memory.revealedSecrets.length > 0) {
      memory.revealedSecrets.pop()
      continue
    }
    if (memory.summary.length > 0) {
      memory.summary = ''
      continue
    }
    break
  }
}

function totalTokensOf(
  systemPrefix: string,
  user: DirectorUserContext,
  memory: DirectorMemoryContext
): number {
  return (
    estimateTokens(systemPrefix) +
    userTokensOf(user) +
    estimateTokens(JSON.stringify(memory))
  )
}

/**
 * Final whole-request guard. With the current caps this is unreachable
 * (2600-char system + 3k user + 1200 memory is below 6.5k), but the guard keeps
 * the invariant true if a future memory projection is larger.
 */
function fitTotalBudget(
  systemPrefix: string,
  user: DirectorUserContext,
  memory: DirectorMemoryContext
): void {
  while (totalTokensOf(systemPrefix, user, memory) > MAX_TOTAL_REQUEST_TOKENS) {
    if (memory.worldFacts.length > 0) {
      memory.worldFacts.shift()
      continue
    }
    if (memory.lastSession !== null) {
      memory.lastSession = null
      continue
    }
    if (memory.summary.length > 0) {
      memory.summary = ''
      continue
    }
    if (user.journal.length > 0) {
      user.journal.shift()
      continue
    }
    if (user.combat !== null && user.combat.log.length > 0) {
      user.combat.log.shift()
      continue
    }
    if (user.dice.length > 0) {
      user.dice.shift()
      continue
    }
    if (user.npcs.length > 0) {
      user.npcs.pop()
      continue
    }
    if (user.allow.itemIds.length > 0) {
      user.allow.itemIds.shift()
      continue
    }
    if (user.allow.encounterIds.length > 0) {
      user.allow.encounterIds.shift()
      continue
    }
    if (user.allow.companionTemplateIds.length > 0) {
      user.allow.companionTemplateIds.shift()
      continue
    }
    if (memory.revealedSecrets.length > 0) {
      memory.revealedSecrets.pop()
      continue
    }
    break
  }
}

function deriveTurnId(snapshot: GameSnapshot, request: DirectorTurnRequest): TurnId {
  if (request.turnId !== undefined) {
    return TurnIdSchema.parse(request.turnId)
  }

  // Deterministic host fallback: the same snapshot revision and intent replay
  // to the same turn id, which is also the idempotency key for the response.
  const digest = createHash('sha256')
    .update(`${snapshot.sessionId}\u0000${snapshot.revision}\u0000${request.playerIntent}`)
    .digest('hex')
    .slice(0, 16)
  return TurnIdSchema.parse(`turn-${digest}`)
}

function buildNarrationRequest(
  snapshot: GameSnapshot,
  user: DirectorUserContext
): AiNarrationRequest {
  const facts = [
    ...user.journal,
    ...(user.combat?.log ?? []),
    ...user.dice
  ]
    .slice(0, 50)
    .map((fact) => safeLine(fact, MAX_FACT_LENGTH))

  return AiNarrationRequestSchema.parse({
    scene: user.scene.summary,
    playerIntent: user.playerIntent,
    party: user.party,
    facts,
    tone: snapshot.world.toneId
  })
}

/**
 * Legacy Phase 0 snapshots omit `world`/`campaign`. The canonical schema
 * injects the authored legacy defaults; if a caller hands us an older shape
 * that no longer validates, the same defaults are applied explicitly so the
 * builder remains usable and deterministic for migration tests.
 */
function normalizeSnapshot(snapshot: GameSnapshot): GameSnapshot {
  const parsed = GameSnapshotSchema.safeParse(snapshot)
  if (parsed.success) {
    return parsed.data
  }

  const partial = snapshot as Partial<GameSnapshot>
  const sessionId =
    typeof partial.sessionId === 'string' && partial.sessionId.length > 0
      ? partial.sessionId
      : 'session-legacy'

  return {
    ...snapshot,
    schemaVersion: 2,
    sessionId,
    revision: typeof partial.revision === 'number' ? partial.revision : 0,
    world: partial.world ?? createLegacyWorldConfig(),
    campaign: partial.campaign ?? createLegacyCampaignState(sessionId)
  } as GameSnapshot
}

export function buildDirectorTurnContext(
  snapshotInput: GameSnapshot,
  request: DirectorTurnRequest,
  options: DirectorTurnContextOptions = {}
): DirectorTurnContext {
  const snapshot = normalizeSnapshot(snapshotInput)
  const turnId = deriveTurnId(snapshot, request)
  const mode = directorMode(snapshot)
  const party = buildParty(snapshot)
  const allow: DirectorAllowlist = withDefined(buildAllowlist(snapshot), options.allow)
  const policy: DirectorPolicies = withDefined(
    { ...V0_DIRECTOR_POLICIES },
    options.policy
  )
  const worldPrompt = compileWorldPrompt(snapshot.world, snapshot.campaign)
  const memory = createEmptyDirectorMemory()
  const successor = options.successor ?? deriveSuccessorState(snapshot)

  const playerIntent = clipText(
    redactPromptText(request.playerIntent).trim(),
    MAX_PLAYER_INTENT_CHARS
  )

  const userContext = buildUserContext({
    turnId,
    seq: snapshot.revision,
    mode,
    scene: {
      summary: describeScene(snapshot),
      location: safeLine(snapshot.world.setting.region, MAX_NPC_FIELD_CHARS)
    },
    party,
    journal: buildJournalFacts(snapshot),
    combat: snapshot.combat === null ? null : buildCombatView(snapshot.combat),
    dice: buildDiceFacts(snapshot),
    npcs: buildNpcViews(snapshot),
    allow: buildPromptAllowlist(allow),
    policy,
    playerIntent,
    successor,
    mapBrief: clipText(redactPromptText(options.mapBrief ?? ''), MAX_MAP_BRIEF_CHARS)
  })

  fitUserContext(userContext)
  fitMemoryAndNpcs(memory, userContext.npcs)
  fitTotalBudget(worldPrompt.systemPrefix, userContext, memory)

  const userPrompt = serializeUserContext(userContext)
  const memoryTokens = estimateTokens(JSON.stringify(memory))
  const scope: DirectorTurnScope | null =
    snapshot.worldId !== undefined && snapshot.heroId !== undefined
      ? { worldId: snapshot.worldId, heroId: snapshot.heroId }
      : null

  return {
    turnId,
    seq: snapshot.revision,
    sceneKey: directorSceneKey(snapshot),
    scope,
    mode,
    party: party.map((member) => member.name),
    allow,
    policy,
    state: { combatActive: mode === 'combat', successor },
    worldPrompt,
    memory,
    userContext,
    userPrompt,
    budgets: {
      worldChars: worldPrompt.worldChars,
      campaignChars: worldPrompt.campaignChars,
      systemChars: worldPrompt.systemChars,
      userTokens: estimateTokens(userPrompt),
      memoryTokens,
      memoryAndNpcTokens:
        memoryTokens + estimateTokens(JSON.stringify(userContext.npcs)),
      totalTokens:
        estimateTokens(worldPrompt.systemPrefix) + estimateTokens(userPrompt) + memoryTokens,
      maxUserTokens: MAX_USER_CONTEXT_TOKENS,
      maxMemoryTokens: MAX_MEMORY_TOKENS,
      maxTotalTokens: MAX_TOTAL_REQUEST_TOKENS
    },
    narration: buildNarrationRequest(snapshot, userContext)
  }
}

/** Alias used by the W2/E4.2 plan wording (`DirectorContextBuilder`). */
export const buildDirectorContext = buildDirectorTurnContext

// ---------------------------------------------------------------------------
// Phase 8 W4.1 — scoped world/chat/hero/company/memory context
// ---------------------------------------------------------------------------

/**
 * Scoped builder (Phase 8 W4.1, freeze amendment §5).
 *
 * Unlike the V0 snapshot builder above, this builder never reads storage and
 * never accepts a renderer snapshot. The caller (W4.3 chat/service wiring)
 * loads exactly one world-scoped chat, one recap, one active hero, one company
 * and that hero's personal memory, then hands the ready data to this pure
 * function. The builder only performs scoping, redaction, trimming and
 * deterministic serialization; it never calls a provider or a tokenizer.
 *
 * Explicit units:
 * - `world` and `campaign` are character-limited (1600 / 400 chars), because
 *   `WorldPromptCompiler` owns that contract;
 * - `chat`, `memory`, `recap`, `hero + company`, `userPrompt` and the total
 *   request are token-limited.
 *
 * Token estimator: `ceil(text.length / 3)` over deterministic `JSON.stringify`
 * output. `.length` is UTF-16 code units; JSON quoting/escaping is included, so
 * the estimate is conservative for Russian prose and never model-dependent.
 * This is the same estimator as the V0 builder.
 *
 * Overflow order (amendment §5): oldest chat messages, then recap, then (only
 * if the recap is already empty) low-importance memory items. Every memory
 * removal is reported in `budget`; memory is never dropped silently. World,
 * campaign, hero identity and the current user message are not part of the
 * discard order.
 */

export const SCOPED_WORLD_MAX_CHARS = 1600
export const SCOPED_CAMPAIGN_MAX_CHARS = 400
export const SCOPED_CHAT_MAX_TOKENS = 1800
export const SCOPED_MEMORY_MAX_TOKENS = 800
export const SCOPED_RECAP_MAX_TOKENS = 400
export const SCOPED_HERO_COMPANY_MAX_TOKENS = 400
export const SCOPED_USER_MAX_TOKENS = 3000
export const SCOPED_TOTAL_MAX_TOKENS = 6500
/** The persisted `ChatMessage.text` contract maximum, kept as a safety cap. */
export const SCOPED_USER_MESSAGE_MAX_CHARS = 4000

export type ScopedContextBudgetBlock =
  | 'chat'
  | 'userMessage'
  | 'recap'
  | 'memory'
  | 'heroCompany'

export type ScopedContextBudgetAction =
  | 'dropped-oldest-chat'
  | 'clipped-user-message'
  | 'clipped-recap'
  | 'dropped-memory'
  | 'clipped-memory'
  | 'clipped-hero-company'

export type ScopedContextBudgetReason =
  | 'chat-budget'
  | 'recap-budget'
  | 'memory-budget'
  | 'hero-company-budget'
  | 'user-budget'
  | 'total-budget'

/**
 * A trim that actually happened. `tokensBefore` / `tokensAfter` use the
 * deterministic estimator; the event is the explicit budget record required
 * for memory (never remove memory without one).
 */
export interface ScopedContextBudgetEvent {
  block: ScopedContextBudgetBlock
  action: ScopedContextBudgetAction
  reason: ScopedContextBudgetReason
  /** Removed messages/items/fields; at least 1 for a recorded event. */
  count: number
  tokensBefore: number
  tokensAfter: number
}

export interface ScopedContextTrimmed {
  world: boolean
  campaign: boolean
  system: boolean
  chat: boolean
  recap: boolean
  memory: boolean
  heroCompany: boolean
  userMessage: boolean
}

/**
 * The world/hero the caller intended to build for. A stale active world or
 * hero is rejected before any prompt text is produced, so an in-flight turn
 * cannot leak a switched world into the provider call.
 */
export interface ScopedDirectorScope {
  worldId: WorldId
  heroId: HeroId
  /** Optional snapshot revision owned by the caller; echoed in the result. */
  revision?: number
}

/** One already player-visible memory record. Never pass secret/GM rows. */
export interface ScopedMemoryItem {
  kind: PersonalRecordType
  text: string
  /**
   * 0 = lowest, 3 = highest. Used only for deterministic overflow order
   * (lowest importance first, then oldest). Not serialized into the prompt.
   */
  importance?: number
}

/**
 * Personal memory scoped to one hero. `worldId`/`heroId` are optional because
 * W4.2 can hand a pre-scoped projection; when present they are verified.
 *
 * A bare `readonly ScopedMemoryItem[]` is also accepted for callers that have
 * already enforced the hero scope (the builder then has no ids to verify).
 */
export interface ScopedMemoryInput {
  worldId?: WorldId
  heroId?: HeroId
  items: readonly ScopedMemoryItem[]
}

export type ScopedMemorySource = ScopedMemoryInput | readonly ScopedMemoryItem[]

/**
 * Public companion projection. `profile`, sheet, stats, loyalty and other
 * arbitrary record data are intentionally absent; W4.3 maps a
 * `CompanionRecord` to these fields only.
 */
export interface ScopedCompanionView {
  id: string
  worldId: WorldId
  heroId: HeroId
  companyId: string
  name: string
  role?: string
  status?: CompanionStatus
  /**
   * Authored template id for duplicate detection. `null`/absent means a
   * legacy/manual companion. It is validator state only and is never written
   * into `userPrompt`.
   */
  templateId?: string | null
}

export interface ScopedDirectorContextInput {
  world: World
  campaign: CampaignState
  /** Newest-last messages for this world; the current user message may be included. */
  recentChat?: readonly ChatMessage[]
  recap?: WorldRecap | null
  memory?: ScopedMemorySource | null
  hero: Hero
  company?: HeroCompany | null
  companions?: readonly ScopedCompanionView[]
  /**
   * Authoritative combat flag for this turn. The W4.1 chat context has no
   * combat block, so the host passes it explicitly from the same snapshot that
   * produced the world/hero scope. Omitted means "no combat".
   */
  combatActive?: boolean
  /**
   * Host-owned successor availability. Omitted means the pure builder derives
   * it from the active hero/world status (fail closed for a living hero).
   */
  successor?: DirectorSuccessorState
  userMessage: string
  /** Mandatory compare-and-swap guard against a stale active selection. */
  expectedScope: ScopedDirectorScope
}

/** Ready data returned by a host-owned loader/port; scope is supplied by the caller. */
export type ScopedDirectorContextData = Omit<ScopedDirectorContextInput, 'expectedScope'>

/**
 * Narrow loader port for W4.3. The builder itself is pure; this adapter only
 * lets the host inject the storage-backed loader without importing storage here.
 */
export interface ScopedDirectorContextPort {
  load(
    scope: ScopedDirectorScope
  ): Promise<ScopedDirectorContextData> | ScopedDirectorContextData
}

export interface ScopedChatTurn {
  role: ChatRole
  text: string
}

export interface ScopedChatBlock {
  /** Current player message. It is part of the 1800-token chat allocation. */
  message: string
  /** Oldest-first; trimmed from the front when the chat budget overflows. */
  recent: ScopedChatTurn[]
}

export interface ScopedMemoryBlock {
  /** Recap is inside memory and has its own 400-token cap. */
  recap: string
  items: Array<{
    kind: PersonalRecordType
    text: string
  }>
}

export interface ScopedHeroView {
  name: string
  gender: string
  species: string
  background: string
  level: number
  classes: Array<{
    classId: string
    subclassId?: string
    level: number
  }>
  status: string
}

export interface ScopedCompanionContext {
  name: string
  role?: string
  status: CompanionStatus
}

export interface ScopedCompanyView {
  name: string
  capacity: number
  status: string
  companions: ScopedCompanionContext[]
}

export interface ScopedHeroCompanyBlock {
  hero: ScopedHeroView
  company: ScopedCompanyView | null
}

export interface ScopedDirectorUserContext {
  chat: ScopedChatBlock
  memory: ScopedMemoryBlock
  hero: ScopedHeroView
  company: ScopedCompanyView | null
  /** Availability only; the validator owns the full director state. */
  successor: DirectorSuccessorState
}

export interface ScopedDirectorContextBudgets {
  worldChars: number
  campaignChars: number
  systemChars: number
  chatTokens: number
  chatRecentTokens: number
  memoryTokens: number
  recapTokens: number
  heroCompanyTokens: number
  heroTokens: number
  companyTokens: number
  userTokens: number
  totalTokens: number
  maxWorldChars: number
  maxCampaignChars: number
  maxChatTokens: number
  maxMemoryTokens: number
  maxRecapTokens: number
  maxHeroCompanyTokens: number
  maxUserTokens: number
  maxTotalTokens: number
}

export interface ScopedDirectorTurnContext {
  worldId: WorldId
  heroId: HeroId
  revision: number | null
  /** Compiled world + campaign system prefix, <=2600 chars. */
  worldPrompt: CompiledWorldPrompt
  /** Alias of `worldPrompt.systemPrefix` for provider-facing callers. */
  systemPrefix: string
  chat: ScopedChatBlock
  memory: ScopedMemoryBlock
  heroCompany: ScopedHeroCompanyBlock
  userContext: ScopedDirectorUserContext
  /**
   * Validator state projection for this scoped turn (W5.1): combat flag plus
   * company capacity/count and active template ids for `companion.add`.
   * Never serialized into `userPrompt`.
   */
  directorState: DirectorState
  /** Deterministic compact JSON; only chat/memory/hero/company + intent. */
  userPrompt: string
  budgets: ScopedDirectorContextBudgets
  /** Explicit overflow records; empty when nothing was trimmed. */
  budget: ScopedContextBudgetEvent[]
  trimmed: ScopedContextTrimmed
}

export type ScopedDirectorContextErrorCode =
  | 'invalid-world'
  | 'invalid-hero'
  | 'invalid-company'
  | 'cross-world'
  | 'stale-active-world'
  | 'stale-active-hero'
  | 'world-not-active'
  | 'hero-not-active'
  | 'budget-exhausted'

/** Typed fail-closed errors. Messages contain ids only, never record bodies. */
export class ScopedDirectorContextError extends Error {
  readonly code: ScopedDirectorContextErrorCode

  constructor(code: ScopedDirectorContextErrorCode, message: string) {
    super(message)
    this.name = 'ScopedDirectorContextError'
    this.code = code
  }
}

export type ScopedDirectorContextResult =
  | { ok: true; context: ScopedDirectorTurnContext }
  | {
      ok: false
      error: {
        code: ScopedDirectorContextErrorCode
        message: string
      }
    }

/** Stable token estimator over a JSON-serializable value. */
export function estimateScopedJsonTokens(value: unknown): number {
  const serialized = JSON.stringify(value)
  return estimateTokens(typeof serialized === 'string' ? serialized : '')
}

/** Stable token estimator over plain text (same formula as V0). */
export function estimateScopedTextTokens(text: string): number {
  return estimateTokens(text)
}

function scopedText(value: string): string {
  return redactPromptText(value).replace(/\s+/g, ' ').trim()
}

function scopedTextClipped(value: string, maxChars: number): string {
  return clipText(scopedText(value), maxChars)
}

function scopedJsonTokens(value: unknown): number {
  return estimateScopedJsonTokens(value)
}

/**
 * Clips text until `JSON.stringify(text)` fits `maxTokens`. The binary search
 * keeps the operation deterministic and avoids calling any tokenizer.
 */
function clipTextToTokenBudget(value: string, maxTokens: number): string {
  if (maxTokens <= 0 || value.length === 0) {
    return ''
  }
  if (scopedJsonTokens(value) <= maxTokens) {
    return value
  }

  let low = 0
  let high = value.length
  let best = ''

  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const candidate =
      middle >= value.length
        ? value
        : `${value.slice(0, Math.max(0, middle - 1))}…`
    if (scopedJsonTokens(candidate) <= maxTokens) {
      best = candidate
      low = middle + 1
    } else {
      high = middle - 1
    }
  }

  return best
}

function failScoped(
  code: ScopedDirectorContextErrorCode,
  message: string
): never {
  throw new ScopedDirectorContextError(code, message)
}

function compareChatMessages(left: ChatMessage, right: ChatMessage): number {
  if (left.seq !== right.seq) {
    return left.seq - right.seq
  }
  if (left.id === right.id) {
    return 0
  }
  return left.id < right.id ? -1 : 1
}

/**
 * Cross-world + stale guard. Runs before any text is built, so a rejected
 * context has produced no prompt and no provider-visible content.
 */
function assertScopedDirectorInput(input: ScopedDirectorContextInput): void {
  const { world, hero, expectedScope } = input

  if (world.id !== world.config.id) {
    failScoped('invalid-world', 'World.config.id не совпадает с World.id.')
  }
  if (hero.worldId !== world.id) {
    failScoped('cross-world', 'Hero.worldId не совпадает с активным миром.')
  }
  if (expectedScope.worldId !== world.id) {
    failScoped(
      'stale-active-world',
      'Ожидаемый activeWorldId не совпадает с переданным миром.'
    )
  }
  if (expectedScope.heroId !== hero.id) {
    failScoped(
      'stale-active-hero',
      'Ожидаемый activeHeroId не совпадает с переданным героем.'
    )
  }
  if (world.status !== 'active') {
    failScoped('world-not-active', 'AI-контекст не собирается для неактивного мира.')
  }
  if (hero.status !== 'active') {
    failScoped('hero-not-active', 'AI-контекст не собирается для неактивного героя.')
  }
  if (world.activeHeroId !== hero.id) {
    failScoped(
      'stale-active-hero',
      'Герой не является active hero переданного мира.'
    )
  }

  const company = input.company ?? null
  if (company !== null) {
    if (company.worldId !== world.id) {
      failScoped('cross-world', 'Company.worldId не совпадает с активным миром.')
    }
    if (company.heroId !== hero.id) {
      failScoped('cross-world', 'Company.heroId не совпадает с активным героем.')
    }
  }

  for (const companion of input.companions ?? []) {
    if (companion.worldId !== world.id) {
      failScoped('cross-world', 'Companion.worldId не совпадает с активным миром.')
    }
    if (companion.heroId !== hero.id) {
      failScoped('cross-world', 'Companion.heroId не совпадает с активным героем.')
    }
    if (company === null || companion.companyId !== company.id) {
      failScoped(
        'cross-world',
        'Companion.companyId не совпадает с активной компанией героя.'
      )
    }
  }

  for (const message of input.recentChat ?? []) {
    if (message.worldId !== world.id) {
      failScoped('cross-world', 'ChatMessage.worldId не совпадает с активным миром.')
    }
  }

  if (input.recap !== undefined && input.recap !== null) {
    if (input.recap.worldId !== world.id) {
      failScoped('cross-world', 'WorldRecap.worldId не совпадает с активным миром.')
    }
  }

  if (input.memory !== undefined && input.memory !== null) {
    const memory = input.memory
    if (isScopedMemoryRecord(memory)) {
      if (memory.worldId !== undefined && memory.worldId !== world.id) {
        failScoped('cross-world', 'Memory.worldId не совпадает с активным миром.')
      }
      if (memory.heroId !== undefined && memory.heroId !== hero.id) {
        failScoped('cross-world', 'Memory.heroId не совпадает с активным героем.')
      }
    }
  }
}

function buildScopedChatBlock(
  input: ScopedDirectorContextInput,
  events: ScopedContextBudgetEvent[],
  trimmed: ScopedContextTrimmed
): { block: ScopedChatBlock; tokens: number } {
  const rawMessage = input.userMessage ?? ''
  const wasCharClipped = scopedText(rawMessage).length > SCOPED_USER_MESSAGE_MAX_CHARS
  let message = scopedTextClipped(rawMessage, SCOPED_USER_MESSAGE_MAX_CHARS)

  const sorted = [...(input.recentChat ?? [])].sort(compareChatMessages)
  const recent: ScopedChatTurn[] = []
  for (const entry of sorted) {
    const text = scopedText(entry.text)
    if (text.length === 0) {
      continue
    }
    recent.push({ role: entry.role, text })
  }

  // The persisted player message is usually already the newest chat row.
  // Keep one copy: `message` remains the current intent field.
  const last = recent[recent.length - 1]
  if (last !== undefined && last.role === 'player' && last.text === message) {
    recent.pop()
  }

  let tokens = scopedJsonTokens({ message, recent })
  const tokensBefore = tokens
  let dropped = 0

  while (tokens > SCOPED_CHAT_MAX_TOKENS && recent.length > 0) {
    recent.shift()
    dropped += 1
    tokens = scopedJsonTokens({ message, recent })
  }

  if (dropped > 0) {
    trimmed.chat = true
    events.push({
      block: 'chat',
      action: 'dropped-oldest-chat',
      reason: 'chat-budget',
      count: dropped,
      tokensBefore,
      tokensAfter: tokens
    })
  }

  if (tokens > SCOPED_CHAT_MAX_TOKENS) {
    const beforeMessageClip = tokens
    const emptyChatTokens = scopedJsonTokens({ message: '', recent })
    const room = SCOPED_CHAT_MAX_TOKENS - emptyChatTokens
    const clipped = clipTextToTokenBudget(message, Math.max(0, room))
    if (clipped !== message) {
      trimmed.userMessage = true
      events.push({
        block: 'userMessage',
        action: 'clipped-user-message',
        reason: 'chat-budget',
        count: 1,
        tokensBefore: beforeMessageClip,
        tokensAfter: scopedJsonTokens({ message: clipped, recent })
      })
    }
    message = clipped
    tokens = scopedJsonTokens({ message, recent })
  }

  if (wasCharClipped && !trimmed.userMessage) {
    trimmed.userMessage = true
    events.push({
      block: 'userMessage',
      action: 'clipped-user-message',
      reason: 'chat-budget',
      count: 1,
      tokensBefore,
      tokensAfter: tokens
    })
  }

  return {
    block: {
      message,
      recent
    },
    tokens
  }
}

interface WorkingMemoryItem {
  kind: PersonalRecordType
  text: string
  importance: number
}

function scopedMemoryItems(
  memory: ScopedMemorySource | null | undefined
): readonly ScopedMemoryItem[] {
  if (memory === null || memory === undefined) {
    return []
  }
  return isScopedMemoryRecord(memory) ? memory.items : memory
}

function isScopedMemoryRecord(
  memory: ScopedMemorySource
): memory is ScopedMemoryInput {
  return !Array.isArray(memory)
}

function memoryItemsForPrompt(
  items: readonly WorkingMemoryItem[]
): ScopedMemoryBlock['items'] {
  return items.map((item) => ({ kind: item.kind, text: item.text }))
}

function buildScopedMemoryBlock(
  input: ScopedDirectorContextInput,
  events: ScopedContextBudgetEvent[],
  trimmed: ScopedContextTrimmed
): { block: ScopedMemoryBlock; tokens: number; recapTokens: number } {
  const recapInput = input.recap ?? null
  const initialRecap = recapInput === null ? '' : scopedText(recapInput.text)
  const initialRecapTokens = scopedJsonTokens(initialRecap)
  let recap = initialRecap

  if (
    recap.length > 0 &&
    scopedJsonTokens(recap) > SCOPED_RECAP_MAX_TOKENS
  ) {
    recap = clipTextToTokenBudget(recap, SCOPED_RECAP_MAX_TOKENS)
  }

  const items: WorkingMemoryItem[] = []
  for (const item of scopedMemoryItems(input.memory)) {
    const text = scopedText(item.text)
    if (text.length === 0) {
      continue
    }
    const rawImportance =
      typeof item.importance === 'number' && Number.isFinite(item.importance)
        ? Math.floor(item.importance)
        : 2
    items.push({
      kind: item.kind,
      text,
      importance: Math.max(0, Math.min(3, rawImportance))
    })
  }

  let block: ScopedMemoryBlock = {
    recap,
    items: memoryItemsForPrompt(items)
  }
  let tokens = scopedJsonTokens(block)
  const memoryEvents: ScopedContextBudgetEvent[] = []
  let recapTrimmed = recap !== initialRecap
  const recapBeforeFinal = recap
  let recapReason: ScopedContextBudgetReason = initialRecapTokens > SCOPED_RECAP_MAX_TOKENS
    ? 'recap-budget'
    : 'memory-budget'

  if (tokens > SCOPED_MEMORY_MAX_TOKENS) {
    // 1. Recap yields before any memory item.
    if (recap.length > 0) {
      const itemsOnly = scopedJsonTokens({
        recap: '',
        items: memoryItemsForPrompt(items)
      })
      const room = SCOPED_MEMORY_MAX_TOKENS - itemsOnly
      if (room <= 0) {
        recap = ''
      } else {
        recap = clipTextToTokenBudget(
          recap,
          Math.min(SCOPED_RECAP_MAX_TOKENS, room)
        )
      }
      block = { recap, items: memoryItemsForPrompt(items) }
      tokens = scopedJsonTokens(block)

      while (tokens > SCOPED_MEMORY_MAX_TOKENS && recap.length > 0) {
        recap = clipTextToTokenBudget(
          recap,
          Math.max(0, scopedJsonTokens(recap) - 1)
        )
        block = { recap, items: memoryItemsForPrompt(items) }
        tokens = scopedJsonTokens(block)
      }
      recapTrimmed = recap !== initialRecap
      if (recap.length < recapBeforeFinal.length) {
        recapReason = 'memory-budget'
      }
    }

    // 2. Low-importance memory items, oldest first within one importance band.
    const beforeDrop = tokens
    let dropped = 0
    while (tokens > SCOPED_MEMORY_MAX_TOKENS && items.length > 1) {
      let dropIndex = 0
      for (let index = 1; index < items.length; index += 1) {
        const candidate = items[index]
        const current = items[dropIndex]
        if (candidate !== undefined && current !== undefined && candidate.importance < current.importance) {
          dropIndex = index
        }
      }
      items.splice(dropIndex, 1)
      dropped += 1
      block = { recap, items: memoryItemsForPrompt(items) }
      tokens = scopedJsonTokens(block)
    }

    if (dropped > 0) {
      trimmed.memory = true
      memoryEvents.push({
        block: 'memory',
        action: 'dropped-memory',
        reason: 'memory-budget',
        count: dropped,
        tokensBefore: beforeDrop,
        tokensAfter: tokens
      })
    }

    // 3. The final item is clipped, not silently removed, so a huge record
    //    cannot wipe the memory block without an explicit budget event.
    const lastItem = items[0]
    if (tokens > SCOPED_MEMORY_MAX_TOKENS && lastItem !== undefined) {
      const beforeClip = tokens
      const emptyItem = scopedJsonTokens({
        recap,
        items: [{ kind: lastItem.kind, text: '' }]
      })
      const room = SCOPED_MEMORY_MAX_TOKENS - emptyItem
      lastItem.text = clipTextToTokenBudget(lastItem.text, Math.max(0, room))
      block = { recap, items: memoryItemsForPrompt(items) }
      tokens = scopedJsonTokens(block)
      trimmed.memory = true
      memoryEvents.push({
        block: 'memory',
        action: 'clipped-memory',
        reason: 'memory-budget',
        count: 1,
        tokensBefore: beforeClip,
        tokensAfter: tokens
      })
    }

    // Fail closed only if even the minimal block cannot fit; this should be
    // unreachable because the empty memory block is far below 800 tokens.
    if (tokens > SCOPED_MEMORY_MAX_TOKENS) {
      failScoped(
        'budget-exhausted',
        'Не удалось уложить memory в 800 токенов без потери обязательных полей.'
      )
    }
  }

  if (recapTrimmed) {
    trimmed.recap = true
    events.push({
      block: 'recap',
      action: 'clipped-recap',
      reason: recapReason,
      count: 1,
      tokensBefore: initialRecapTokens,
      tokensAfter: scopedJsonTokens(recap)
    })
  }
  events.push(...memoryEvents)

  return {
    block,
    tokens,
    recapTokens: scopedJsonTokens(recap)
  }
}

function buildScopedHeroView(hero: Hero): ScopedHeroView {
  const classes: ScopedHeroView['classes'] = []
  for (const entry of hero.profile.classes.slice(0, 4)) {
    const classId = humanizeId(scopedTextClipped(entry.classId, 100))
    const subclassId =
      entry.subclassId === undefined
        ? undefined
        : humanizeId(scopedTextClipped(entry.subclassId, 100))
    classes.push({
      classId,
      ...(subclassId !== undefined && subclassId.length > 0 ? { subclassId } : {}),
      level: entry.level
    })
  }

  return {
    name: scopedTextClipped(hero.profile.name, 200),
    gender: hero.gender ?? 'unspecified',
    species: scopedTextClipped(hero.profile.species, 100),
    background: scopedTextClipped(hero.profile.background, 100),
    level: hero.profile.level,
    classes,
    status: hero.status
  }
}

function buildScopedCompanyView(
  company: HeroCompany | null,
  companions: readonly ScopedCompanionView[]
): ScopedCompanyView | null {
  if (company === null || company.status !== 'active') {
    return null
  }

  const activeCompanions: ScopedCompanionContext[] = []
  for (const companion of companions) {
    if (companion.status !== undefined && companion.status !== 'active') {
      continue
    }
    if (activeCompanions.length >= Math.max(0, company.capacity)) {
      break
    }
    const name = scopedTextClipped(companion.name, 200)
    if (name.length === 0) {
      continue
    }
    const role =
      companion.role === undefined ? '' : scopedTextClipped(companion.role, 120)
    activeCompanions.push({
      name,
      ...(role.length > 0 ? { role } : {}),
      status: companion.status ?? 'active'
    })
  }

  return {
    name: scopedTextClipped(company.name, 200),
    capacity: company.capacity,
    status: company.status,
    companions: activeCompanions
  }
}

function buildScopedHeroCompanyBlock(
  input: ScopedDirectorContextInput,
  events: ScopedContextBudgetEvent[],
  trimmed: ScopedContextTrimmed
): { block: ScopedHeroCompanyBlock; tokens: number } {
  const hero = buildScopedHeroView(input.hero)
  const company = buildScopedCompanyView(
    input.company ?? null,
    input.companions ?? []
  )

  const block: ScopedHeroCompanyBlock = { hero, company }
  let tokens = scopedJsonTokens(block)
  if (tokens <= SCOPED_HERO_COMPANY_MAX_TOKENS) {
    return { block, tokens }
  }

  const tokensBefore = tokens
  let removed = 0

  while (
    tokens > SCOPED_HERO_COMPANY_MAX_TOKENS &&
    block.company !== null &&
    block.company.companions.length > 0
  ) {
    block.company.companions.pop()
    removed += 1
    tokens = scopedJsonTokens(block)
  }

  if (
    tokens > SCOPED_HERO_COMPANY_MAX_TOKENS &&
    block.hero.background.length > 0
  ) {
    block.hero.background = ''
    removed += 1
    tokens = scopedJsonTokens(block)
  }

  if (
    tokens > SCOPED_HERO_COMPANY_MAX_TOKENS &&
    block.hero.species.length > 0
  ) {
    block.hero.species = ''
    removed += 1
    tokens = scopedJsonTokens(block)
  }

  if (tokens > SCOPED_HERO_COMPANY_MAX_TOKENS && block.company !== null) {
    block.company = null
    removed += 1
    tokens = scopedJsonTokens(block)
  }

  while (
    tokens > SCOPED_HERO_COMPANY_MAX_TOKENS &&
    block.hero.classes.length > 1
  ) {
    block.hero.classes.pop()
    removed += 1
    tokens = scopedJsonTokens(block)
  }

  if (tokens > SCOPED_HERO_COMPANY_MAX_TOKENS) {
    const beforeNameClip = tokens
    const emptyHero = scopedJsonTokens({
      hero: { ...block.hero, name: '' },
      company: block.company
    })
    const room = SCOPED_HERO_COMPANY_MAX_TOKENS - emptyHero
    const clippedName = clipTextToTokenBudget(
      block.hero.name,
      Math.max(0, room)
    )
    if (clippedName !== block.hero.name) {
      block.hero.name = clippedName
      removed += 1
      tokens = scopedJsonTokens(block)
      if (tokens > SCOPED_HERO_COMPANY_MAX_TOKENS) {
        failScoped(
          'budget-exhausted',
          `Hero/company не укладываются в бюджет (${beforeNameClip} токенов).`
        )
      }
    }
  }

  if (tokens > SCOPED_HERO_COMPANY_MAX_TOKENS) {
    failScoped(
      'budget-exhausted',
      `Hero/company не укладываются в бюджет (${tokens} токенов).`
    )
  }

  if (removed > 0) {
    trimmed.heroCompany = true
    events.push({
      block: 'heroCompany',
      action: 'clipped-hero-company',
      reason: 'hero-company-budget',
      count: removed,
      tokensBefore,
      tokensAfter: tokens
    })
  }

  return { block, tokens }
}

function fitScopedUserBudget(
  context: ScopedDirectorUserContext,
  events: ScopedContextBudgetEvent[],
  trimmed: ScopedContextTrimmed
): number {
  let tokens = scopedJsonTokens(context)
  if (tokens <= SCOPED_USER_MAX_TOKENS) {
    return tokens
  }

  const tokensBeforeChat = tokens
  let droppedChat = 0
  while (
    tokens > SCOPED_USER_MAX_TOKENS &&
    context.chat.recent.length > 0
  ) {
    context.chat.recent.shift()
    droppedChat += 1
    tokens = scopedJsonTokens(context)
  }
  if (droppedChat > 0) {
    trimmed.chat = true
    events.push({
      block: 'chat',
      action: 'dropped-oldest-chat',
      reason: 'user-budget',
      count: droppedChat,
      tokensBefore: tokensBeforeChat,
      tokensAfter: tokens
    })
  }

  if (tokens > SCOPED_USER_MAX_TOKENS && context.memory.recap.length > 0) {
    const beforeRecap = tokens
    context.memory.recap = ''
    tokens = scopedJsonTokens(context)
    trimmed.recap = true
    events.push({
      block: 'recap',
      action: 'clipped-recap',
      reason: 'user-budget',
      count: 1,
      tokensBefore: beforeRecap,
      tokensAfter: tokens
    })
  }

  if (tokens > SCOPED_USER_MAX_TOKENS) {
    const beforeMessage = tokens
    const emptyMessageContext: ScopedDirectorUserContext = {
      ...context,
      chat: { message: '', recent: [] }
    }
    const room = SCOPED_USER_MAX_TOKENS - scopedJsonTokens(emptyMessageContext)
    const clipped = clipTextToTokenBudget(
      context.chat.message,
      Math.max(0, room)
    )
    if (clipped !== context.chat.message) {
      context.chat.message = clipped
      trimmed.userMessage = true
      tokens = scopedJsonTokens(context)
      events.push({
        block: 'userMessage',
        action: 'clipped-user-message',
        reason: 'user-budget',
        count: 1,
        tokensBefore: beforeMessage,
        tokensAfter: tokens
      })
    }
  }

  if (tokens > SCOPED_USER_MAX_TOKENS) {
    failScoped(
      'budget-exhausted',
      'User-контекст не укладывается в 3000 токенов без потери memory.'
    )
  }

  return tokens
}

/**
 * Validator state projection for the scoped turn. Reads only the already
 * loaded hero/company/companions and the host combat flag; no storage call and
 * no service construction. A missing company stays explicit (`companyId`
 * absent) so the W5.1 validator can deny `companion.add` for a solo hero.
 */
function buildScopedDirectorState(
  input: ScopedDirectorContextInput
): DirectorState {
  const company = input.company ?? null
  const activeCompanions = (input.companions ?? []).filter(
    (companion) => companion.status === undefined || companion.status === 'active'
  )
  const successor: DirectorSuccessorState = input.successor ?? {
    heroDead: input.hero.status === 'dead',
    worldEnding: input.world.status === 'ending',
    hardcore: input.world.config.hardcore,
    canCreate:
      input.hero.status === 'dead' &&
      !input.world.config.hardcore &&
      (input.world.status === 'ending' || input.world.status === 'active')
  }

  const activeTemplateIds: string[] = []
  for (const companion of activeCompanions) {
    if (
      typeof companion.templateId === 'string' &&
      companion.templateId.length > 0 &&
      !activeTemplateIds.includes(companion.templateId)
    ) {
      activeTemplateIds.push(companion.templateId)
    }
  }

  return {
    combatActive: input.combatActive === true,
    successor,
    companion: {
      heroActive: input.hero.status === 'active',
      ...(company === null
        ? {}
        : {
            companyId: company.id,
            companyStatus: company.status,
            capacity: company.capacity
          }),
      activeCount: activeCompanions.length,
      activeTemplateIds
    }
  }
}

/**
 * Pure scoped builder. Reads no database, no file and no provider; throws a
 * typed `ScopedDirectorContextError` on cross-world/stale/budget violations.
 */
export function buildScopedDirectorTurnContext(
  input: ScopedDirectorContextInput
): ScopedDirectorTurnContext {
  assertScopedDirectorInput(input)

  const trimmed: ScopedContextTrimmed = {
    world: false,
    campaign: false,
    system: false,
    chat: false,
    recap: false,
    memory: false,
    heroCompany: false,
    userMessage: false
  }
  const events: ScopedContextBudgetEvent[] = []

  const worldPrompt = compileWorldPrompt(input.world.config, input.campaign)
  trimmed.world = worldPrompt.truncated.world
  trimmed.campaign = worldPrompt.truncated.campaign
  trimmed.system = worldPrompt.truncated.system

  const chat = buildScopedChatBlock(input, events, trimmed)
  const memory = buildScopedMemoryBlock(input, events, trimmed)
  const heroCompany = buildScopedHeroCompanyBlock(input, events, trimmed)
  const directorState = buildScopedDirectorState(input)

  const userContext: ScopedDirectorUserContext = {
    chat: chat.block,
    memory: memory.block,
    hero: heroCompany.block.hero,
    company: heroCompany.block.company,
    successor:
      directorState.successor ??
      {
        heroDead: input.hero.status === 'dead',
        worldEnding: input.world.status === 'ending',
        hardcore: input.world.config.hardcore,
        canCreate: false
      }
  }

  const userTokens = fitScopedUserBudget(userContext, events, trimmed)
  const userPrompt = JSON.stringify(userContext)
  const systemPrefix = worldPrompt.systemPrefix
  const totalTokens =
    estimateTokens(systemPrefix) + estimateTokens(userPrompt)

  if (totalTokens > SCOPED_TOTAL_MAX_TOKENS) {
    failScoped(
      'budget-exhausted',
      `Total-контекст ${totalTokens} > ${SCOPED_TOTAL_MAX_TOKENS} токенов.`
    )
  }

  return {
    worldId: input.world.id,
    heroId: input.hero.id,
    revision: input.expectedScope.revision ?? null,
    worldPrompt,
    systemPrefix,
    chat: userContext.chat,
    memory: userContext.memory,
    heroCompany: {
      hero: userContext.hero,
      company: userContext.company
    },
    userContext,
    directorState,
    userPrompt,
    budgets: {
      worldChars: worldPrompt.worldChars,
      campaignChars: worldPrompt.campaignChars,
      systemChars: worldPrompt.systemChars,
      chatTokens: scopedJsonTokens(userContext.chat),
      chatRecentTokens: scopedJsonTokens(userContext.chat.recent),
      memoryTokens: scopedJsonTokens(userContext.memory),
      recapTokens: scopedJsonTokens(userContext.memory.recap),
      heroCompanyTokens: scopedJsonTokens({
        hero: userContext.hero,
        company: userContext.company
      }),
      heroTokens: scopedJsonTokens(userContext.hero),
      companyTokens: scopedJsonTokens(userContext.company),
      userTokens,
      totalTokens,
      maxWorldChars: SCOPED_WORLD_MAX_CHARS,
      maxCampaignChars: SCOPED_CAMPAIGN_MAX_CHARS,
      maxChatTokens: SCOPED_CHAT_MAX_TOKENS,
      maxMemoryTokens: SCOPED_MEMORY_MAX_TOKENS,
      maxRecapTokens: SCOPED_RECAP_MAX_TOKENS,
      maxHeroCompanyTokens: SCOPED_HERO_COMPANY_MAX_TOKENS,
      maxUserTokens: SCOPED_USER_MAX_TOKENS,
      maxTotalTokens: SCOPED_TOTAL_MAX_TOKENS
    },
    budget: events,
    trimmed
  }
}

/** Non-throwing wrapper for service/IPC boundaries that need a result object. */
export function tryBuildScopedDirectorTurnContext(
  input: ScopedDirectorContextInput
): ScopedDirectorContextResult {
  try {
    return { ok: true, context: buildScopedDirectorTurnContext(input) }
  } catch (error: unknown) {
    if (error instanceof ScopedDirectorContextError) {
      return {
        ok: false,
        error: { code: error.code, message: error.message }
      }
    }
    throw error
  }
}

/**
 * Host loader adapter. W4.3 supplies a storage-backed port; this module stays
 * free of `@storage` imports and the provider is never called here.
 */
export async function buildScopedDirectorTurnContextFromPort(
  port: ScopedDirectorContextPort,
  expectedScope: ScopedDirectorScope
): Promise<ScopedDirectorTurnContext> {
  const data = await port.load(expectedScope)
  return buildScopedDirectorTurnContext({ ...data, expectedScope })
}

/** Alias matching the shorter W4.1 plan wording. */
export const buildScopedDirectorContext = buildScopedDirectorTurnContext
