import type { NpcCard } from '@shared/contracts'
import type {
  FactKind,
  MemorySource,
  MemoryVisibility,
  QuestStatus,
  RecordStatus
} from '@shared/phase6'
import {
  HeroIdSchema,
  WorldIdSchema,
  type Hero,
  type HeroId,
  type PersonalRecordType,
  type WorldId
} from '@shared/world'
import { StorageScopeError } from '@storage/repositories'
import type {
  CampaignFactRecord,
  HeroNpcKnowledgeRecord,
  HeroNpcRevelationRecord,
  PersonalScopeInput,
  QuestRecord,
  ScopedJournalEntry,
  ScopedMemoryRecord,
  Storage
} from '@storage/types'

/**
 * Scoped personal knowledge projection (Phase 7 W4.2).
 *
 * The module is a read-only projection over the W0.4 repositories. It never
 * writes, never talks to IPC/the renderer, and never invokes a provider. The
 * output is ready for the W4.1/W4.3 director memory block but the integration
 * itself is deliberately left to those tasks.
 *
 * Security rules:
 * - `worldId` and `heroId` are both mandatory; a hero from another world is a
 *   deny, not an empty result and not a fallback to an unscoped read.
 * - Only `visibility='player'` records with `status='active'` are emitted.
 *   `secret`, `gm`, archived, deleted and player-deleted rows never enter the
 *   projection. Public NPC card notes/goals/fears/attitude are never read
 *   because those legacy fields are not hero-scoped.
 * - `npc_secrets` text is read only through the hero's already-scoped
 *   `hero_npc_revelations` ids, only for the same world, and never for
 *   `visibility='gm'`. See the storage blocker in the task report: W0.4 has no
 *   repository method for this projection yet.
 * - Error messages contain no record bodies, journal text, secret text or ids
 *   of unrelated rows. The caller gets a typed code plus a generic message.
 *
 * Determinism:
 * - Candidates are deduplicated by entity id and by `kind + stableKey`.
 * - Output order is importance desc, kind order, quest status, updatedAt desc,
 *   then key/id. No clock, locale or insertion order is used as a tiebreaker.
 * - Budget uses the same `ceil(length / 3)` estimator as W4.1 over the exact
 *   `{ kind, text }` projection that W4.3 sends to the prompt. Default cap is
 *   800 tokens, the Phase 8 memory cap.
 */

/** Phase 8/W4.1 memory cap. W4.3 may still apply its own recap/hero budget. */
export const PERSONAL_KNOWLEDGE_MAX_TOKENS = 800

/** Minimum useful clipped tail; below this the item is dropped instead. */
const MIN_CLIPPED_CHARS = 12

/** `npc_secrets` chunk size for the read-only revelation adapter. */
const SECRET_QUERY_CHUNK = 300

const DUPLICATE_SOURCE_PRIORITY: Record<PersonalKnowledgeSource, number> = {
  npc_knowledge: 0,
  journal: 1,
  quest: 2,
  campaign_fact: 3,
  memory: 4,
  npc_revelation: 5
}

const OUTPUT_KIND_PRIORITY: Record<PersonalKnowledgeKind, number> = {
  npc_knowledge: 0,
  quest: 1,
  journal: 2,
  fact: 3,
  chronicle: 4
}

const QUEST_STATUS_PRIORITY: Record<QuestStatus, number> = {
  active: 0,
  paused: 1,
  completed: 2,
  failed: 3,
  abandoned: 4
}

const MEMORY_KIND: Record<ScopedMemoryRecord['type'], PersonalKnowledgeKind> = {
  journal: 'journal',
  quest: 'quest',
  npc: 'npc_knowledge',
  fact: 'fact',
  chronicle: 'chronicle'
}

/**
 * Prompt-facing record types. This is a strict subset of the shared
 * `PersonalRecordType`, so `toScopedMemoryItems` is structurally assignable to
 * W4.1 `ScopedMemoryItem[]` without importing the director module.
 */
export type PersonalKnowledgeKind =
  | 'journal'
  | 'quest'
  | 'fact'
  | 'npc_knowledge'
  | 'chronicle'

/** Which storage source produced an item. Kept for evidence and tests. */
export type PersonalKnowledgeSource =
  | 'journal'
  | 'quest'
  | 'campaign_fact'
  | 'memory'
  | 'npc_knowledge'
  | 'npc_revelation'

export interface PersonalKnowledgeScope {
  worldId: WorldId
  heroId: HeroId
}

/** Runtime input may be partial: `heroId` is validated before any read. */
export interface PersonalKnowledgeScopeInput {
  worldId?: WorldId | null
  heroId?: HeroId | null
}

export interface PersonalKnowledgeItem {
  /** Stable dedupe identity. Never rendered by itself. */
  key: string
  /** Entity id from storage, or a deterministic synthetic id. */
  id: string
  kind: PersonalKnowledgeKind
  source: PersonalKnowledgeSource
  /** Normalized single-line prompt text. Already player-visible. */
  text: string
  /** 0..5. W4.3 may clamp to its own 0..3 ordering scale. */
  importance: number
  /**
   * Root predecessor when the row was copied by the successor flow and the
   * storage row carries `origin_hero_id`; `null` otherwise. This preserves the
   * "from the predecessor" attribution without re-reading another hero.
   */
  inheritedFromHeroId: HeroId | null
  stableKey: string | null
  createdAt: string
  updatedAt: string
  npcId?: string
  questStatus?: QuestStatus
  factKind?: FactKind
  recordSource?: MemorySource
  secretId?: string
}

export interface PersonalKnowledgeStats {
  /** Rows returned by repositories before any filter. */
  read: number
  /** Rows that passed visibility/status/non-empty checks, before dedupe. */
  visible: number
  duplicates: number
  included: number
  /** Visible items omitted by the token budget. */
  dropped: number
  excludedVisibility: number
  excludedStatus: number
  excludedEmpty: number
  /** Revealed ids without readable text, or a gm-only secret. */
  unresolvedRevelations: number
  /** Included item counts by source. */
  bySource: Record<PersonalKnowledgeSource, number>
}

export interface PersonalKnowledgeResult {
  worldId: WorldId
  heroId: HeroId
  /** Immediate predecessor of the current hero, if the hero row has one. */
  predecessorHeroId: HeroId | null
  items: PersonalKnowledgeItem[]
  /** Estimated tokens of the prompt projection; `0` for an empty result. */
  tokens: number
  maxTokens: number
  truncated: boolean
  /** Untrimmed token estimate; useful evidence for the budget event. */
  tokensBeforeBudget: number
  stats: PersonalKnowledgeStats
}

/** Entity-level alias for callers that name the projection after Phase 7. */
export type PersonalKnowledge = PersonalKnowledgeResult

/** Structurally compatible with W4.1 `ScopedMemoryItem`. */
export interface PersonalKnowledgeMemoryItem {
  kind: PersonalRecordType
  text: string
  importance: number
}

/**
 * A secret already revealed to the hero. `visibility` is required so the
 * collector can fail closed on `gm` even if the storage adapter is replaced.
 */
export interface PersonalKnowledgeRevealedSecret {
  secretId: string
  npcId: string
  text: string
  visibility: MemoryVisibility
}

/**
 * Narrow read port for revealed secret text. The collector always intersects
 * this output with `storage.npcRevelations.list(scope)`, so a compromised or
 * overly broad adapter still cannot introduce an unrevealed secret.
 */
export interface PersonalKnowledgeRevealedSecretReader {
  read(
    scope: PersonalKnowledgeScope,
    revelations: readonly HeroNpcRevelationRecord[]
  ): readonly PersonalKnowledgeRevealedSecret[]
}

export interface PersonalKnowledgeOptions {
  /** Defaults to 800. Must be a positive integer. */
  maxTokens?: number
  /**
   * Secret text resolver. Defaults to the read-only SQL adapter when the
   * storage object exposes `db`; pass `null` to disable secret text entirely.
   */
  revealedSecrets?: PersonalKnowledgeRevealedSecretReader | null
}

export interface PersonalKnowledgeReader {
  read(scope: PersonalKnowledgeScopeInput | null | undefined): PersonalKnowledgeResult
}

/** Read-only storage surface used by the collector. */
export type PersonalKnowledgeStorage = Pick<
  Storage,
  | 'worlds'
  | 'heroes'
  | 'personalJournal'
  | 'quests'
  | 'campaignFacts'
  | 'memory'
  | 'npcKnowledge'
  | 'npcRevelations'
  | 'npcs'
>

export type PersonalKnowledgeStorageWithDb = PersonalKnowledgeStorage &
  Pick<Storage, 'db'>

export type PersonalKnowledgeErrorCode =
  | 'missing-hero-id'
  | 'invalid-hero-id'
  | 'missing-world-id'
  | 'invalid-world-id'
  | 'world-not-found'
  | 'hero-not-found'
  | 'hero-cross-world'
  | 'invalid-max-tokens'
  | 'scope-violation'
  | 'storage-failed'

/** Typed failure. Messages never contain record bodies or secret text. */
export class PersonalKnowledgeError extends Error {
  readonly code: PersonalKnowledgeErrorCode

  constructor(code: PersonalKnowledgeErrorCode, message: string) {
    super(message)
    this.name = 'PersonalKnowledgeError'
    this.code = code
  }
}

interface Candidate {
  key: string
  id: string
  kind: PersonalKnowledgeKind
  source: PersonalKnowledgeSource
  text: string
  importance: number
  inheritedFromHeroId: HeroId | null
  stableKey: string | null
  createdAt: string
  updatedAt: string
  statusRank: number
  npcId?: string
  questStatus?: QuestStatus
  factKind?: FactKind
  recordSource?: MemorySource
  secretId?: string
}

interface SourceRows {
  journal: ScopedJournalEntry[]
  quests: QuestRecord[]
  facts: CampaignFactRecord[]
  memory: ScopedMemoryRecord[]
  npcKnowledge: HeroNpcKnowledgeRecord[]
  revelations: HeroNpcRevelationRecord[]
}

interface MutableStats {
  read: number
  visible: number
  duplicates: number
  included: number
  dropped: number
  excludedVisibility: number
  excludedStatus: number
  excludedEmpty: number
  unresolvedRevelations: number
  bySource: Record<PersonalKnowledgeSource, number>
}

/** Same estimator as W4.1: deliberately conservative for Cyrillic text. */
export function estimatePersonalKnowledgeTokens(text: string): number {
  return Math.ceil(text.length / 3)
}

export function createPersonalKnowledge(
  storage: PersonalKnowledgeStorage,
  options: PersonalKnowledgeOptions = {}
): PersonalKnowledgeReader {
  return new StoragePersonalKnowledgeReader(storage, options)
}

/**
 * Convenience one-shot form. W4.3 can keep a factory reader instead; both share
 * the same implementation and budget.
 */
export function collectPersonalKnowledge(
  storage: PersonalKnowledgeStorage,
  scope: PersonalKnowledgeScopeInput | null | undefined,
  options: PersonalKnowledgeOptions = {}
): PersonalKnowledgeResult {
  return createPersonalKnowledge(storage, options).read(scope)
}

/**
 * Map to the W4.1 memory item shape. `npc_secret` is not a separate kind, so
 * every item is a valid `PersonalRecordType`; revealed secret text is carried
 * as `npc_knowledge`.
 */
export function toScopedMemoryItems(
  result: PersonalKnowledgeResult
): PersonalKnowledgeMemoryItem[] {
  return result.items.map((item) => ({
    kind: item.kind,
    text: item.text,
    importance: item.importance
  }))
}

/**
 * Read-only `npc_secrets` projection for revealed secrets.
 *
 * W0.4 exposes only `npcRevelations.list(scope)` (secret ids + timestamps), so
 * this adapter is the single explicit storage stopgap in W4.2. It:
 * - uses only the ids already returned by the scoped revelation repository;
 * - filters by the same world;
 * - returns `secret` and `player` visibility, never `gm`;
 * - selects no unrelated columns and no rows outside the passed ids.
 *
 * A future `npcSecrets.listRevealed(scope)` repository method should replace
 * this function without changing the collector. Until then the adapter keeps
 * the feature functional without editing storage files.
 */
export function createStorageRevealedSecretReader(
  storage: Pick<Storage, 'db'>
): PersonalKnowledgeRevealedSecretReader {
  return {
    read(scope, revelations) {
      const ids = [...new Set(revelations.map((revelation) => revelation.secretId))]
      if (ids.length === 0) {
        return []
      }

      const byId = new Map<string, PersonalKnowledgeRevealedSecret>()
      for (let offset = 0; offset < ids.length; offset += SECRET_QUERY_CHUNK) {
        const chunk = ids.slice(offset, offset + SECRET_QUERY_CHUNK)
        const placeholders = chunk.map(() => '?').join(', ')
        const rows = storage.db
          .prepare(
            `SELECT s.id, s.npc_id, s.text, s.visibility
             FROM npc_secrets s
             JOIN hero_npc_revelations r ON r.secret_id = s.id
             WHERE r.hero_id = ?
               AND s.campaign_id = ?
               AND s.visibility <> 'gm'
               AND s.id IN (${placeholders})`
          )
          .all(scope.heroId, scope.worldId, ...chunk) as unknown[]

        for (const row of rows) {
          const parsed = readSecretRow(row)
          if (parsed !== null) {
            byId.set(parsed.secretId, parsed)
          }
        }
      }

      const result: PersonalKnowledgeRevealedSecret[] = []
      for (const revelation of revelations) {
        const secret = byId.get(revelation.secretId)
        if (secret !== undefined) {
          result.push(secret)
        }
      }
      return result
    }
  }
}

class StoragePersonalKnowledgeReader implements PersonalKnowledgeReader {
  private readonly storage: PersonalKnowledgeStorage
  private readonly maxTokens: number
  private readonly revealedSecrets: PersonalKnowledgeRevealedSecretReader | null

  constructor(storage: PersonalKnowledgeStorage, options: PersonalKnowledgeOptions) {
    this.storage = storage
    this.maxTokens = validateMaxTokens(options.maxTokens)
    this.revealedSecrets =
      options.revealedSecrets === undefined
        ? hasSecretDb(storage)
          ? createStorageRevealedSecretReader(storage)
          : null
        : options.revealedSecrets
  }

  read(scopeInput: PersonalKnowledgeScopeInput | null | undefined): PersonalKnowledgeResult {
    const scope = resolveScope(scopeInput)
    const hero = readHero(this.storage, scope)
    const stats = createStats()

    const rows = this.readRows(scope)
    const npcById = this.readNpcCards(rows)
    const candidates = this.collectCandidates(scope, rows, npcById, stats)

    const ordered = [...candidates].sort(compareForDedupe)
    const selected: Candidate[] = []
    const seenIds = new Set<string>()
    const seenKeys = new Set<string>()

    for (const candidate of ordered) {
      if (seenIds.has(candidate.id) || seenKeys.has(candidate.key)) {
        stats.duplicates += 1
        continue
      }
      seenIds.add(candidate.id)
      seenKeys.add(candidate.key)
      selected.push(candidate)
    }

    selected.sort(compareForOutput)

    const tokensBeforeBudget = estimateItemsTokens(selected)
    const { items, truncated } = fitToBudget(selected, this.maxTokens)

    stats.included = items.length
    stats.dropped = selected.length - items.length
    for (const item of items) {
      stats.bySource[item.source] += 1
    }

    return {
      worldId: scope.worldId,
      heroId: scope.heroId,
      predecessorHeroId: hero.predecessorHeroId ?? null,
      items,
      tokens: estimateItemsTokens(items),
      maxTokens: this.maxTokens,
      truncated,
      tokensBeforeBudget,
      stats: finalizeStats(stats)
    }
  }

  private readRows(scope: PersonalKnowledgeScope): SourceRows {
    try {
      const scopeInput: PersonalScopeInput = {
        worldId: scope.worldId,
        heroId: scope.heroId
      }
      return {
        journal: this.storage.personalJournal.list(scopeInput, {
          includeArchived: false,
          includeDeleted: false
        }),
        quests: this.storage.quests.list(scopeInput, {
          includeArchived: false,
          includeDeleted: false
        }),
        facts: this.storage.campaignFacts.list(scopeInput, {
          includeArchived: false,
          includeDeleted: false
        }),
        memory: this.storage.memory.list(scopeInput, {
          includeArchived: false,
          includeDeleted: false
        }),
        npcKnowledge: this.storage.npcKnowledge.list(scopeInput),
        revelations: this.storage.npcRevelations.list(scopeInput)
      }
    } catch (error: unknown) {
      throw mapStorageFailure(error)
    }
  }

  private readNpcCards(rows: SourceRows): Map<string, NpcCard> {
    if (rows.npcKnowledge.length === 0 && rows.revelations.length === 0) {
      return new Map()
    }
    try {
      return new Map(this.storage.npcs.list().map((card) => [card.id, card]))
    } catch (error: unknown) {
      throw mapStorageFailure(error)
    }
  }

  private collectCandidates(
    scope: PersonalKnowledgeScope,
    rows: SourceRows,
    npcById: Map<string, NpcCard>,
    stats: MutableStats
  ): Candidate[] {
    const candidates: Candidate[] = []

    for (const entry of rows.journal) {
      stats.read += 1
      if (!acceptVisible(entry, stats)) {
        continue
      }
      const text = normalizeText(joinParts([entry.title, entry.body]))
      if (text.length === 0) {
        stats.excludedEmpty += 1
        continue
      }
      stats.visible += 1
      candidates.push({
        key: entry.stableKey === null
          ? `journal:id:${entry.id}`
          : `journal:${entry.stableKey}`,
        id: entry.id,
        kind: 'journal',
        source: 'journal',
        text,
        importance: clampImportance(
          entry.important ? Math.max(entry.importance, 4) : entry.importance
        ),
        inheritedFromHeroId: inheritedOrigin(entry.originHeroId, scope.heroId),
        stableKey: entry.stableKey,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        statusRank: 0,
        recordSource: entry.source
      })
    }

    for (const entry of rows.quests) {
      stats.read += 1
      if (!acceptVisible(entry, stats)) {
        continue
      }
      const text = normalizeText(joinParts([entry.title, entry.body]))
      if (text.length === 0) {
        stats.excludedEmpty += 1
        continue
      }
      stats.visible += 1
      candidates.push({
        key: `quest:${entry.stableKey}`,
        id: entry.id,
        kind: 'quest',
        source: 'quest',
        text,
        importance: clampImportance(entry.importance),
        inheritedFromHeroId: inheritedOrigin(entry.originHeroId, scope.heroId),
        stableKey: entry.stableKey,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        statusRank: QUEST_STATUS_PRIORITY[entry.questStatus],
        questStatus: entry.questStatus,
        recordSource: entry.source
      })
    }

    for (const entry of rows.facts) {
      stats.read += 1
      if (!acceptVisible(entry, stats)) {
        continue
      }
      const value = normalizeText(entry.value)
      if (value.length === 0) {
        stats.excludedEmpty += 1
        continue
      }
      const objectSuffix = entry.objectKey === null ? '' : ` -> ${entry.objectKey}`
      const threadSuffix =
        entry.threadStatus === null ? '' : ` [${entry.threadStatus}]`
      const text = normalizeText(
        `${entry.kind}: ${entry.subjectKey} — ${entry.predicate}: ${value}${objectSuffix}${threadSuffix}`
      )
      stats.visible += 1
      candidates.push({
        key: `fact:${entry.stableKey}`,
        id: entry.id,
        kind: 'fact',
        source: 'campaign_fact',
        text,
        importance: clampImportance(entry.importance),
        inheritedFromHeroId: inheritedOrigin(entry.originHeroId, scope.heroId),
        stableKey: entry.stableKey,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        statusRank: 0,
        factKind: entry.kind,
        recordSource: entry.source
      })
    }

    for (const entry of rows.memory) {
      stats.read += 1
      if (!acceptVisible(entry, stats)) {
        continue
      }
      if (entry.deletedByPlayer) {
        stats.excludedStatus += 1
        continue
      }
      const kind = MEMORY_KIND[entry.type]
      const text = normalizeText(joinParts([entry.title ?? '', entry.body ?? '']))
      if (text.length === 0) {
        stats.excludedEmpty += 1
        continue
      }
      stats.visible += 1
      candidates.push({
        key: `${kind}:${entry.stableKey}`,
        id: entry.id,
        kind,
        source: 'memory',
        text,
        importance: clampImportance(entry.importance),
        inheritedFromHeroId: inheritedOrigin(entry.originHeroId, scope.heroId),
        stableKey: entry.stableKey,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        statusRank: 0,
        recordSource: entry.source
      })
    }

    for (const entry of rows.npcKnowledge) {
      stats.read += 1
      const text = buildNpcKnowledgeText(entry, npcById.get(entry.npcId))
      if (text.length === 0) {
        stats.excludedEmpty += 1
        continue
      }
      stats.visible += 1
      candidates.push({
        key: `npc_knowledge:${entry.npcId}`,
        id: `npc-knowledge:${entry.npcId}`,
        kind: 'npc_knowledge',
        source: 'npc_knowledge',
        text,
        importance: 3,
        inheritedFromHeroId: inheritedOrigin(entry.originHeroId, scope.heroId),
        stableKey: null,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        statusRank: 0,
        npcId: entry.npcId,
        recordSource: entry.source
      })
    }

    if (rows.revelations.length > 0) {
      const revealed = this.readRevealedSecrets(scope, rows.revelations)
      const bySecretId = new Map(revealed.map((secret) => [secret.secretId, secret]))

      for (const revelation of rows.revelations) {
        stats.read += 1
        const secret = bySecretId.get(revelation.secretId)
        if (
          secret === undefined ||
          secret.visibility === 'gm' ||
          normalizeText(secret.text).length === 0
        ) {
          stats.unresolvedRevelations += 1
          continue
        }
        const npc = npcById.get(secret.npcId)
        const npcName = npc === undefined ? 'NPC' : npc.name
        const text = normalizeText(`Раскрытая тайна NPC ${npcName}: ${secret.text}`)
        stats.visible += 1
        candidates.push({
          key: `npc_secret:${revelation.secretId}`,
          id: `npc-secret:${revelation.secretId}`,
          kind: 'npc_knowledge',
          source: 'npc_revelation',
          text,
          importance: 4,
          inheritedFromHeroId: null,
          stableKey: `npc_secret:${revelation.secretId}`,
          createdAt: revelation.revealedAt,
          updatedAt: revelation.revealedAt,
          statusRank: 0,
          npcId: secret.npcId,
          secretId: revelation.secretId
        })
      }
    }

    return candidates
  }

  private readRevealedSecrets(
    scope: PersonalKnowledgeScope,
    revelations: readonly HeroNpcRevelationRecord[]
  ): readonly PersonalKnowledgeRevealedSecret[] {
    if (this.revealedSecrets === null) {
      return []
    }
    try {
      return this.revealedSecrets.read(scope, revelations)
    } catch {
      // Fail closed: a secret reader failure never leaks text and never breaks
      // the rest of the player-visible memory. The caller sees the unresolved
      // count instead.
      return []
    }
  }
}

function resolveScope(
  input: PersonalKnowledgeScopeInput | null | undefined
): PersonalKnowledgeScope {
  const heroRaw = input?.heroId
  if (heroRaw === undefined || heroRaw === null || heroRaw === '') {
    throw new PersonalKnowledgeError(
      'missing-hero-id',
      'Личные знания требуют обязательный heroId.'
    )
  }
  const heroId = HeroIdSchema.safeParse(heroRaw)
  if (!heroId.success) {
    throw new PersonalKnowledgeError('invalid-hero-id', 'Некорректный heroId.')
  }

  const worldRaw = input?.worldId
  if (worldRaw === undefined || worldRaw === null || worldRaw === '') {
    throw new PersonalKnowledgeError(
      'missing-world-id',
      'Личные знания требуют обязательный worldId.'
    )
  }
  const worldId = WorldIdSchema.safeParse(worldRaw)
  if (!worldId.success) {
    throw new PersonalKnowledgeError('invalid-world-id', 'Некорректный worldId.')
  }

  return { worldId: worldId.data, heroId: heroId.data }
}

function readHero(
  storage: PersonalKnowledgeStorage,
  scope: PersonalKnowledgeScope
): Hero {
  try {
    storage.worlds.require(scope.worldId)
  } catch (error: unknown) {
    if (error instanceof StorageScopeError) {
      throw new PersonalKnowledgeError('world-not-found', 'Мир не найден или недоступен.')
    }
    throw mapStorageFailure(error)
  }

  let hero: Hero | null
  try {
    hero = storage.heroes.get(scope.worldId, scope.heroId)
  } catch (error: unknown) {
    if (error instanceof StorageScopeError) {
      throw new PersonalKnowledgeError(
        'hero-cross-world',
        'Герой не принадлежит указанному миру.'
      )
    }
    throw mapStorageFailure(error)
  }

  if (hero === null) {
    throw new PersonalKnowledgeError(
      'hero-not-found',
      'Герой не найден в указанном мире.'
    )
  }
  if (hero.worldId !== scope.worldId) {
    throw new PersonalKnowledgeError(
      'hero-cross-world',
      'Герой не принадлежит указанному миру.'
    )
  }
  return hero
}

function mapStorageFailure(error: unknown): PersonalKnowledgeError {
  if (error instanceof PersonalKnowledgeError) {
    return error
  }
  if (error instanceof StorageScopeError) {
    return new PersonalKnowledgeError(
      'scope-violation',
      'Данные личных знаний не соответствуют запрошенному герою.'
    )
  }
  return new PersonalKnowledgeError(
    'storage-failed',
    'Не удалось прочитать личные знания.'
  )
}

function validateMaxTokens(value: number | undefined): number {
  if (value === undefined) {
    return PERSONAL_KNOWLEDGE_MAX_TOKENS
  }
  if (!Number.isInteger(value) || value < 1) {
    throw new PersonalKnowledgeError(
      'invalid-max-tokens',
      'Лимит личных знаний должен быть положительным целым числом.'
    )
  }
  return value
}

function hasSecretDb(
  storage: PersonalKnowledgeStorage
): storage is PersonalKnowledgeStorageWithDb {
  const candidate = storage as Partial<PersonalKnowledgeStorageWithDb>
  return candidate.db !== undefined && candidate.db !== null
}

function createStats(): MutableStats {
  return {
    read: 0,
    visible: 0,
    duplicates: 0,
    included: 0,
    dropped: 0,
    excludedVisibility: 0,
    excludedStatus: 0,
    excludedEmpty: 0,
    unresolvedRevelations: 0,
    bySource: {
      journal: 0,
      quest: 0,
      campaign_fact: 0,
      memory: 0,
      npc_knowledge: 0,
      npc_revelation: 0
    }
  }
}

function finalizeStats(stats: MutableStats): PersonalKnowledgeStats {
  return {
    read: stats.read,
    visible: stats.visible,
    duplicates: stats.duplicates,
    included: stats.included,
    dropped: stats.dropped,
    excludedVisibility: stats.excludedVisibility,
    excludedStatus: stats.excludedStatus,
    excludedEmpty: stats.excludedEmpty,
    unresolvedRevelations: stats.unresolvedRevelations,
    bySource: { ...stats.bySource }
  }
}

function acceptVisible(
  record: { visibility: MemoryVisibility; status: RecordStatus },
  stats: MutableStats
): boolean {
  if (record.visibility !== 'player') {
    stats.excludedVisibility += 1
    return false
  }
  if (record.status !== 'active') {
    stats.excludedStatus += 1
    return false
  }
  return true
}

function inheritedOrigin(
  originHeroId: HeroId | null,
  currentHeroId: HeroId
): HeroId | null {
  if (originHeroId === null || originHeroId === currentHeroId) {
    return null
  }
  return originHeroId
}

function clampImportance(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(0, Math.min(5, Math.trunc(value)))
}

function normalizeText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim()
}

function joinParts(parts: readonly string[]): string {
  return parts
    .map((part) => normalizeText(part))
    .filter((part) => part.length > 0)
    .join(': ')
}

function buildNpcKnowledgeText(
  knowledge: HeroNpcKnowledgeRecord,
  card: NpcCard | undefined
): string {
  const identityParts =
    card === undefined
      ? ['NPC']
      : [card.name, card.role, card.faction, card.location]
  const parts: string[] = []
  const identity = normalizeText(identityParts.filter((part) => part.length > 0).join(', '))
  if (identity.length > 0) {
    parts.push(identity)
  }
  const notes = normalizeText(knowledge.notes)
  if (notes.length > 0) {
    parts.push(notes)
  }
  if (knowledge.goals.length > 0) {
    parts.push(`Цели: ${knowledge.goals.map(normalizeText).filter(Boolean).join('; ')}`)
  }
  if (knowledge.fears.length > 0) {
    parts.push(`Страхи: ${knowledge.fears.map(normalizeText).filter(Boolean).join('; ')}`)
  }
  if (knowledge.attitude !== 0) {
    const sign = knowledge.attitude > 0 ? '+' : ''
    parts.push(`Отношение: ${sign}${knowledge.attitude}`)
  }
  if (knowledge.lastSeen !== undefined && normalizeText(knowledge.lastSeen).length > 0) {
    parts.push(`Последняя встреча: ${normalizeText(knowledge.lastSeen)}`)
  }
  return normalizeText(parts.join('. '))
}

function compareStrings(left: string, right: string): number {
  if (left === right) {
    return 0
  }
  return left < right ? -1 : 1
}

function compareForDedupe(left: Candidate, right: Candidate): number {
  return (
    DUPLICATE_SOURCE_PRIORITY[left.source] - DUPLICATE_SOURCE_PRIORITY[right.source] ||
    right.importance - left.importance ||
    compareStrings(right.updatedAt, left.updatedAt) ||
    compareStrings(left.key, right.key) ||
    compareStrings(left.id, right.id)
  )
}

function compareForOutput(left: Candidate, right: Candidate): number {
  return (
    right.importance - left.importance ||
    OUTPUT_KIND_PRIORITY[left.kind] - OUTPUT_KIND_PRIORITY[right.kind] ||
    left.statusRank - right.statusRank ||
    compareStrings(right.updatedAt, left.updatedAt) ||
    compareStrings(left.key, right.key) ||
    compareStrings(left.id, right.id)
  )
}

function toItem(candidate: Candidate): PersonalKnowledgeItem {
  const item: PersonalKnowledgeItem = {
    key: candidate.key,
    id: candidate.id,
    kind: candidate.kind,
    source: candidate.source,
    text: candidate.text,
    importance: candidate.importance,
    inheritedFromHeroId: candidate.inheritedFromHeroId,
    stableKey: candidate.stableKey,
    createdAt: candidate.createdAt,
    updatedAt: candidate.updatedAt
  }
  if (candidate.npcId !== undefined) {
    item.npcId = candidate.npcId
  }
  if (candidate.questStatus !== undefined) {
    item.questStatus = candidate.questStatus
  }
  if (candidate.factKind !== undefined) {
    item.factKind = candidate.factKind
  }
  if (candidate.recordSource !== undefined) {
    item.recordSource = candidate.recordSource
  }
  if (candidate.secretId !== undefined) {
    item.secretId = candidate.secretId
  }
  return item
}

/**
 * Exact prompt projection used by W4.3. Metadata (ids, stable keys, dates) is
 * never billed because it never enters the prompt.
 */
function promptProjection(
  items: readonly PersonalKnowledgeItem[]
): Array<{ kind: PersonalKnowledgeKind; text: string }> {
  return items.map((item) => ({ kind: item.kind, text: item.text }))
}

function estimateItemsTokens(items: readonly PersonalKnowledgeItem[]): number {
  if (items.length === 0) {
    return 0
  }
  return estimatePersonalKnowledgeTokens(JSON.stringify(promptProjection(items)))
}

function fitToBudget(
  candidates: readonly Candidate[],
  maxTokens: number
): { items: PersonalKnowledgeItem[]; truncated: boolean } {
  const items: PersonalKnowledgeItem[] = []
  let truncated = false

  for (const candidate of candidates) {
    const item = toItem(candidate)
    if (estimateItemsTokens([...items, item]) <= maxTokens) {
      items.push(item)
      continue
    }

    const clipped = clipItemToBudget(item, [...items], maxTokens)
    if (clipped !== null) {
      items.push({ ...item, text: clipped })
    }
    truncated = true
    break
  }

  return {
    items,
    truncated: truncated || items.length < candidates.length
  }
}

function clipItemToBudget(
  item: PersonalKnowledgeItem,
  existing: readonly PersonalKnowledgeItem[],
  maxTokens: number
): string | null {
  if (item.text.length === 0) {
    return null
  }

  let low = 0
  let high = item.text.length
  let best = ''

  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const candidate =
      middle >= item.text.length
        ? item.text
        : `${item.text.slice(0, Math.max(0, middle - 1))}…`
    const probe: PersonalKnowledgeItem = { ...item, text: candidate }
    if (estimateItemsTokens([...existing, probe]) <= maxTokens) {
      best = candidate
      low = middle + 1
    } else {
      high = middle - 1
    }
  }

  return best.length >= MIN_CLIPPED_CHARS ? best : null
}

function readSecretRow(value: unknown): PersonalKnowledgeRevealedSecret | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const row = value as Record<string, unknown>
  if (
    typeof row.id !== 'string' ||
    row.id.length === 0 ||
    typeof row.npc_id !== 'string' ||
    row.npc_id.length === 0 ||
    typeof row.text !== 'string' ||
    normalizeText(row.text).length === 0
  ) {
    return null
  }
  const visibility =
    row.visibility === 'player' || row.visibility === 'secret'
      ? row.visibility
      : null
  if (visibility === null) {
    return null
  }
  return {
    secretId: row.id,
    npcId: row.npc_id,
    text: normalizeText(row.text),
    visibility
  }
}
