import type Database from 'better-sqlite3'
import type { MapRepository } from './mapRepository'
import type {
  GameEvent,
  GameSnapshot,
  JournalEntry,
  JournalEntryInput,
  NpcCard,
  NpcCardInput
} from '../shared/contracts'
import type { Gender } from '../shared/identity'
import type {
  FactKind,
  Importance,
  MemoryRecord,
  MemoryRecordType,
  MemorySource,
  MemoryVisibility,
  QuestStatus,
  RecordStatus
} from '../shared/phase6'
import type { IsoUtc } from '../shared/primitives'
import type {
  CampaignEnding,
  CampaignState,
  ChatMessage,
  ChatRole,
  CompanionRecord,
  CompanionSource,
  CompanionStatus,
  CompanyStatus,
  Hero,
  HeroCompany,
  HeroCreateInput,
  HeroId,
  HeroStatus,
  PersonalScope,
  World,
  WorldConfig,
  WorldId,
  WorldRecap,
  WorldRegistry,
  WorldStatus
} from '../shared/world'

/**
 * NPC input for `NpcRepository.upsert`.
 *
 * The shared `NpcCardInput` contract deliberately omits `id`, `attitude` and
 * every main-only field, so a strict optional id is added here for explicit
 * updates. Without an id the repository matches an existing card by name
 * (case-insensitive) and otherwise inserts a new one. `attitude` is
 * engine-owned: new cards start at 0 and updates keep the stored value.
 */
export type NpcUpsertInput = NpcCardInput & { id?: string }

export interface EventRepository {
  /**
   * Appends an event. The database assigns `seq`; `event.seq` is ignored.
   * `sessionId` is stored separately because `GameEvent` has no session field.
   */
  append(event: GameEvent, sessionId?: string): void
  list(sessionId: string, afterSeq?: number): GameEvent[]
}

export interface SnapshotRepository {
  save(snapshot: GameSnapshot, seq: number): void
  latest(sessionId: string): { snapshot: GameSnapshot; seq: number } | null
  /**
   * Latest snapshot attributed to one hero in one world. Attribution lives in
   * `snapshots.campaign_id`/`hero_id`, so a hero sheet never crosses a world.
   */
  latestByHero(worldId: WorldId, heroId: HeroId): HeroSnapshotRecord | null
  /**
   * Saves a snapshot with explicit world/hero attribution. Used by the
   * successor flow so the copied sheet is bound to the new hero. The legacy
   * `save` path stays world-attributed to the legacy campaign.
   */
  saveForHero(worldId: WorldId, heroId: HeroId, snapshot: GameSnapshot, seq: number): void
}

export interface HeroSnapshotRecord {
  worldId: WorldId
  heroId: HeroId
  seq: number
  snapshot: GameSnapshot
}

export interface JournalRepository {
  list(sessionId?: string): JournalEntry[]
  add(entry: JournalEntryInput, sessionId?: string): JournalEntry
  /** Inserts or updates a full entry by id, preserving seeded ids. */
  upsert(entry: JournalEntry): JournalEntry
  toggleImportant(id: string): JournalEntry | null
  /**
   * Deletes one legacy/global journal row by id. Scoped deletions go through
   * `PersonalJournalRepository.delete`; this method never bypasses that scope
   * on its own and is used only for rows the caller already owns.
   */
  delete(id: string): boolean
}

export interface NpcRepository {
  list(): NpcCard[]
  upsert(input: NpcUpsertInput): NpcCard
}

export interface SettingsRepository {
  get(key: string): unknown
  set(key: string, value: unknown): void
}

// ---------------------------------------------------------------------------
// World registry
// ---------------------------------------------------------------------------

/**
 * Mandatory ownership scope for personal records and hero-owned aggregates.
 * `originHeroId` is optional on input and defaults to `null`.
 */
export type PersonalScopeInput = Pick<PersonalScope, 'worldId' | 'heroId'> & {
  originHeroId?: HeroId | null
}

export interface WorldListOptions {
  /** Archived worlds are part of the switcher, so they are listed by default. */
  includeArchived?: boolean
  /** Soft-deleted worlds are hidden unless explicitly requested. */
  includeDeleted?: boolean
}

export interface WorldCreateInput {
  /** Immutable world configuration; `config.id` is the world id. */
  config: WorldConfig
  /** World shell; omitted means an empty `active` shell. */
  shell?: CampaignState
  /** Also select the new world as the single active world in the same tx. */
  activate?: boolean
}

/** Timestamps written by the explicit hardcore delete flow. */
export interface WorldDeleteTimestamps {
  deletedAt: IsoUtc
  purgeAfter: IsoUtc
}

/**
 * Row counts removed by one transactional world purge. `world` is the
 * `campaigns` row itself and is deleted last.
 */
export interface PurgeWorldCounts {
  messages: number
  recaps: number
  journal: number
  quests: number
  campaignFacts: number
  sessionChronicles: number
  memory: number
  memoryProposals: number
  memoryRevisions: number
  npcKnowledge: number
  npcRevelations: number
  npcSecrets: number
  npcs: number
  companies: number
  companions: number
  heroes: number
  events: number
  snapshots: number
  combatResults: number
  tradeMerchants: number
  tradeOffers: number
  tradeLedger: number
  inventoryLedger: number
  notifications: number
  campaignState: number
  world: number
}

export interface PurgeWorldResult {
  worldId: WorldId
  /** `false` means the world was already gone; the call is a safe repeat. */
  purged: boolean
  counts: PurgeWorldCounts
}

/** Result of an explicit hard delete without a soft-delete/backup step. */
export interface DeleteWorldResult {
  worldId: WorldId
  /** `false` means the world was already gone; the call is a safe repeat. */
  deleted: boolean
  counts: PurgeWorldCounts
}

export interface WorldRepository {
  list(options?: WorldListOptions): World[]
  get(worldId: WorldId): World | null
  /** Throws `StorageScopeError` for a missing or soft-deleted world. */
  require(worldId: WorldId): World
  /** Whole registry with hero rosters and the one active world id. */
  registry(): WorldRegistry
  getActive(): World | null
  /**
   * Persists exactly one `activeWorldId`. Archived, ended, deleted and
   * unknown worlds are rejected; the switch itself is one transaction.
   */
  switchActive(worldId: WorldId): World
  create(input: WorldCreateInput): World
  /** Rejects archiving the active world. Archived worlds are not selectable. */
  archive(worldId: WorldId): World
  unarchive(worldId: WorldId): World
  /**
   * `active|setup → ending`. Idempotent while the world is already `ending`
   * or `ended`; archived/deleted worlds are rejected. The shell row and the
   * ending payload are updated in one transaction.
   */
  beginEnding(worldId: WorldId, ending: CampaignEnding): World
  /**
   * `ending → ended`. Does not delete the world, heroes, chat or snapshots.
   * `options.archive` also sets `archived_at` in the same transaction, which
   * makes the ended world appear in the archive; a repeated archived call is
   * a no-op.
   */
  finishEnded(worldId: WorldId, options?: { archive?: boolean }): World
  /**
   * `ending → active` for the non-hardcore successor flow. Activates exactly
   * one draft hero and clears the ending payload in one transaction. Hardcore,
   * archived and ended worlds are rejected.
   */
  activateSuccessor(worldId: WorldId, heroId: HeroId): World
  /**
   * Explicit hardcore soft delete: `ended → deleted`. Only an ended hardcore
   * world can enter this state. If it was the active world, the single active
   * pointer moves to the next visible world (or `null` when none remain) in the
   * same transaction. Personal rows, chat and heroes are retained until purge.
   */
  softDelete(worldId: WorldId, timestamps: WorldDeleteTimestamps): World
  /** `deleted → ended`, clearing delete/purge timestamps in one transaction. */
  restore(worldId: WorldId, restoredAt: IsoUtc): World
  /**
   * Soft-deleted worlds whose `purge_after` has passed. A missing
   * `purge_after` falls back to `deleted_at + 24h`, so old rows cannot linger.
   */
  listExpired(now: Date): World[]
  /**
   * Hard-deletes one soft-deleted world and every world-scoped row in one
   * transaction. Repeating the call after the row is gone is a no-op. A world
   * that is not soft-deleted is rejected.
   */
  purgeWorld(worldId: WorldId): PurgeWorldResult
  /**
   * Hard-deletes one world in any state (active, setup, ending, ended,
   * archived or already soft-deleted) and every world-scoped row in one
   * transaction. No backup is written and no soft-delete step is required.
   * Repeating the call after the row is gone is a no-op. If the removed world
   * was active, the single active pointer moves to the next visible world or
   * `null` in the same transaction.
   */
  deleteWorld(worldId: WorldId): DeleteWorldResult
}

// ---------------------------------------------------------------------------
// Heroes
// ---------------------------------------------------------------------------

/** New heroes always need a concrete `male|female`; legacy rows may be NULL. */
export type HeroCreateRecordInput = HeroCreateInput & {
  predecessorHeroId?: HeroId | null
}

/** Rows removed by one transactional hero cascade. `hero` is the row itself. */
export interface HeroDeleteCounts {
  journal: number
  quests: number
  campaignFacts: number
  sessionChronicles: number
  memory: number
  memoryProposals: number
  memoryRevisions: number
  npcKnowledge: number
  npcRevelations: number
  companions: number
  companies: number
  snapshots: number
  events: number
  hero: number
}

export interface HeroDeleteResult {
  worldId: WorldId
  heroId: HeroId
  /** `false` means the hero was already gone; the call is a safe repeat. */
  deleted: boolean
  counts: HeroDeleteCounts
}

export interface HeroRepository {
  list(worldId: WorldId): Hero[]
  /** Returns `null` for a missing hero; a foreign-world hero is a scope error. */
  get(worldId: WorldId, heroId: HeroId): Hero | null
  getActive(worldId: WorldId): Hero | null
  /** Creates a `draft` hero plus its empty company in one transaction. */
  create(worldId: WorldId, input: HeroCreateRecordInput): Hero
  /**
   * Atomically switches the single active hero of a world. `null` clears the
   * selection. The previous active hero becomes `draft`.
   */
  switchActive(worldId: WorldId, heroId: HeroId | null): Hero | null
  /** Use `switchActive` to make a hero active; this handles other statuses. */
  updateStatus(worldId: WorldId, heroId: HeroId, status: HeroStatus): Hero
  markDead(worldId: WorldId, heroId: HeroId): Hero
  archive(worldId: WorldId, heroId: HeroId): Hero
  /**
   * Hard-deletes one hero and every hero-scoped row in one transaction:
   * snapshots, hero-attributed events, company/companions, journal, quests,
   * campaign facts, session chronicles, memory records/proposals/revisions,
   * NPC knowledge and revelations. World chat, NPC secrets and world recaps
   * are untouched. A missing hero is an idempotent no-op; a hero owned by
   * another world is a scope error. If the hero was active, the world pointer
   * is cleared in the same transaction.
   */
  delete(worldId: WorldId, heroId: HeroId): HeroDeleteResult
}

// ---------------------------------------------------------------------------
// Company / companions
// ---------------------------------------------------------------------------

export interface CompanyEnsureOptions {
  name?: string
  capacity?: number
}

export interface CompanyUpdatePatch {
  name?: string
  capacity?: number
  status?: CompanyStatus
}

export interface CompanyRepository {
  list(worldId: WorldId): HeroCompany[]
  get(scope: PersonalScopeInput): HeroCompany | null
  ensure(scope: PersonalScopeInput, options?: CompanyEnsureOptions): HeroCompany
  update(scope: PersonalScopeInput, patch: CompanyUpdatePatch): HeroCompany
}

export interface CompanionAddInput {
  id?: string
  templateId?: string | null
  source?: CompanionSource
  status?: CompanionStatus
  name: string
  profile?: Record<string, unknown>
}

export interface CompanionUpdatePatch {
  name?: string
  status?: CompanionStatus
  profile?: Record<string, unknown>
}

export interface CompanionListOptions {
  status?: CompanionStatus
}

export interface CompanionRepository {
  list(scope: PersonalScopeInput, options?: CompanionListOptions): CompanionRecord[]
  /** A companion owned by another hero is a scope error, not `null`. */
  get(scope: PersonalScopeInput, companionId: string): CompanionRecord | null
  /** Enforces company capacity and duplicate active templates. */
  add(scope: PersonalScopeInput, input: CompanionAddInput): CompanionRecord
  update(
    scope: PersonalScopeInput,
    companionId: string,
    patch: CompanionUpdatePatch
  ): CompanionRecord
}

// ---------------------------------------------------------------------------
// Personal knowledge (mandatory hero scope)
// ---------------------------------------------------------------------------

export interface PersonalRecordListOptions {
  /** Archived rows are hidden by default. */
  includeArchived?: boolean
  /** Soft-deleted rows are hidden by default. */
  includeDeleted?: boolean
}

export interface ScopedJournalEntry extends JournalEntry {
  worldId: WorldId
  heroId: HeroId
  originHeroId: HeroId | null
  stableKey: string | null
  source: MemorySource
  visibility: MemoryVisibility
  status: RecordStatus
  importance: Importance
  revision: number
  updatedAt: IsoUtc
}

export type PersonalJournalInput = JournalEntryInput & {
  stableKey?: string | null
  source?: MemorySource
  visibility?: MemoryVisibility
  status?: RecordStatus
  importance?: Importance
}

export interface PersonalJournalListOptions extends PersonalRecordListOptions {
  sessionId?: string
}

export interface PersonalJournalRepository {
  list(scope: PersonalScopeInput, options?: PersonalJournalListOptions): ScopedJournalEntry[]
  get(scope: PersonalScopeInput, entryId: string): ScopedJournalEntry | null
  add(scope: PersonalScopeInput, input: PersonalJournalInput): ScopedJournalEntry
  /** Updates only the pin flag of a scoped entry; never crosses hero/world. */
  setImportant(
    scope: PersonalScopeInput,
    entryId: string,
    important: boolean
  ): ScopedJournalEntry
  /**
   * Deletes one entry owned by the scope. A missing row and a row owned by
   * another hero/world both throw `StorageScopeError`; the repository never
   * falls back to an unscoped delete. One transaction per call.
   *
   * `allowLegacy` is for the game journal mirror: it tolerates a missing row
   * (`false`) and removes a legacy-attributed row (`campaign-legacy` /
   * `hero-legacy`), but a live foreign scope is still a `StorageScopeError`.
   * Returns `true` when a row was removed.
   */
  delete(
    scope: PersonalScopeInput,
    entryId: string,
    options?: { allowLegacy?: boolean }
  ): boolean
}

export interface QuestRecord {
  id: string
  worldId: WorldId
  heroId: HeroId
  originHeroId: HeroId | null
  stableKey: string
  title: string
  body: string
  questStatus: QuestStatus
  importance: Importance
  sessionId?: string
  visibility: MemoryVisibility
  source: MemorySource
  status: RecordStatus
  revision: number
  createdAt: IsoUtc
  updatedAt: IsoUtc
}

export interface QuestWriteInput {
  id?: string
  stableKey: string
  title: string
  body?: string
  questStatus?: QuestStatus
  importance?: Importance
  sessionId?: string
  visibility?: MemoryVisibility
  source?: MemorySource
  status?: RecordStatus
  revision?: number
}

export interface QuestListOptions extends PersonalRecordListOptions {
  questStatus?: QuestStatus
}

export interface QuestRepository {
  list(scope: PersonalScopeInput, options?: QuestListOptions): QuestRecord[]
  get(scope: PersonalScopeInput, questId: string): QuestRecord | null
  upsert(scope: PersonalScopeInput, input: QuestWriteInput): QuestRecord
}

export interface CampaignFactRecord {
  id: string
  worldId: WorldId
  heroId: HeroId
  originHeroId: HeroId | null
  stableKey: string
  kind: FactKind
  subjectKey: string
  predicate: string
  value: string
  objectKey: string | null
  threadStatus: string | null
  visibility: MemoryVisibility
  source: MemorySource
  status: RecordStatus
  importance: Importance
  revision: number
  createdAt: IsoUtc
  updatedAt: IsoUtc
}

export interface CampaignFactWriteInput {
  id?: string
  stableKey: string
  kind: FactKind
  subjectKey: string
  predicate: string
  value: string
  objectKey?: string | null
  threadStatus?: string | null
  visibility?: MemoryVisibility
  source?: MemorySource
  status?: RecordStatus
  importance?: Importance
  revision?: number
}

export interface CampaignFactListOptions extends PersonalRecordListOptions {
  kind?: FactKind
}

export interface CampaignFactRepository {
  list(scope: PersonalScopeInput, options?: CampaignFactListOptions): CampaignFactRecord[]
  get(scope: PersonalScopeInput, factId: string): CampaignFactRecord | null
  upsert(scope: PersonalScopeInput, input: CampaignFactWriteInput): CampaignFactRecord
}

export interface ScopedMemoryRecord extends MemoryRecord {
  worldId: WorldId
  heroId: HeroId
  originHeroId: HeroId | null
}

export interface MemoryRecordWriteInput {
  id?: string
  type: MemoryRecordType
  stableKey: string
  source?: MemorySource
  visibility?: MemoryVisibility
  status?: RecordStatus
  importance?: Importance
  revision?: number
  title?: string
  body?: string
  tags?: string[]
  lockedFields?: string[]
  deletedByPlayer?: boolean
  originDirectiveId?: string
}

export interface MemoryRecordListOptions extends PersonalRecordListOptions {
  type?: MemoryRecordType
}

export interface MemoryRepository {
  list(scope: PersonalScopeInput, options?: MemoryRecordListOptions): ScopedMemoryRecord[]
  get(scope: PersonalScopeInput, recordId: string): ScopedMemoryRecord | null
  upsert(scope: PersonalScopeInput, input: MemoryRecordWriteInput): ScopedMemoryRecord
}

export interface HeroNpcKnowledgeRecord {
  heroId: HeroId
  npcId: string
  worldId: WorldId
  originHeroId: HeroId | null
  attitude: number
  notes: string
  goals: string[]
  fears: string[]
  lastSeen?: string
  source: MemorySource
  createdAt: IsoUtc
  updatedAt: IsoUtc
}

export interface NpcKnowledgeWriteInput {
  npcId: string
  attitude?: number
  notes?: string
  goals?: string[]
  fears?: string[]
  lastSeen?: string | null
  source?: MemorySource
}

export interface NpcKnowledgeRepository {
  list(scope: PersonalScopeInput): HeroNpcKnowledgeRecord[]
  get(scope: PersonalScopeInput, npcId: string): HeroNpcKnowledgeRecord | null
  upsert(scope: PersonalScopeInput, input: NpcKnowledgeWriteInput): HeroNpcKnowledgeRecord
}

// ---------------------------------------------------------------------------
// Hero NPC revelations (scoped reference to world-only npc_secrets)
// ---------------------------------------------------------------------------

/**
 * One revealed secret reference owned by a hero. The secret text itself stays
 * in the main-only `npc_secrets` table; this row only says that the hero knows
 * it. The world id is derived from the referenced secret.
 */
export interface HeroNpcRevelationRecord {
  heroId: HeroId
  worldId: WorldId
  secretId: string
  revealedAt: IsoUtc
}

export interface NpcRevelationRepository {
  /** Revealed secrets of one hero; foreign-world secrets are not returned. */
  list(scope: PersonalScopeInput): HeroNpcRevelationRecord[]
}

// ---------------------------------------------------------------------------
// Successor full transfer (one transaction)
// ---------------------------------------------------------------------------

/** Per-table counts of rows copied from the predecessor to the successor. */
export interface SuccessorCopyCounts {
  journal: number
  quests: number
  campaignFacts: number
  memory: number
  npcKnowledge: number
  npcRevelations: number
  companions: number
}

export interface SuccessorCreateRecordInput {
  /** Main-generated hero id; the service also uses it as the new sheet id. */
  heroId: HeroId
  name: string
  gender: Gender
  /**
   * Copied predecessor sheet. The repository writes it as a new scoped
   * snapshot in the same transaction as the hero and personal rows.
   */
  sheet?: GameSnapshot
}

export interface SuccessorCreateResult {
  hero: Hero
  company: HeroCompany
  companions: CompanionRecord[]
  /** `false` means an existing successor was returned without any write. */
  created: boolean
  counts: SuccessorCopyCounts
  sheetSaved: boolean
}

export interface SuccessorRepository {
  /** The single successor already created for a predecessor, if any. */
  findByPredecessor(worldId: WorldId, predecessorHeroId: HeroId): Hero | null
  /**
   * Atomically creates a draft successor, its company, companions, personal
   * rows, revelations and optional sheet. Repeating the call for the same
   * predecessor returns the existing hero and performs no writes.
   */
  createFromPredecessor(
    worldId: WorldId,
    predecessorHeroId: HeroId,
    input: SuccessorCreateRecordInput
  ): SuccessorCreateResult
}

// ---------------------------------------------------------------------------
// World chat / recap (world scoped, never hero scoped)
// ---------------------------------------------------------------------------

export interface ChatMessageAppendInput {
  /** Re-using an existing id in the same world is an idempotent no-op. */
  id?: string
  sessionId: string
  role: ChatRole
  text: string
  addressed?: string[]
  suggestions?: string[]
  createdAt?: IsoUtc
}

export interface ChatPageOptions {
  /** Only messages with `seq < beforeSeq` are returned. */
  beforeSeq?: number
  limit?: number
}

export interface ChatPurgeResult {
  messages: number
  recaps: number
}

export interface WorldChatRepository {
  append(worldId: WorldId, input: ChatMessageAppendInput): ChatMessage
  list(worldId: WorldId): ChatMessage[]
  /** Latest `limit` messages in ascending seq order. */
  latest(worldId: WorldId, limit?: number): ChatMessage[]
  /** One page ending before `beforeSeq`, ascending seq order. */
  page(worldId: WorldId, options?: ChatPageOptions): ChatMessage[]
  latestSeq(worldId: WorldId): number
  getBySeq(worldId: WorldId, seq: number): ChatMessage | null
  /** Deletes the world's messages and recaps in one transaction. */
  purge(worldId: WorldId): ChatPurgeResult
}

export interface WorldRecapRepository {
  latest(worldId: WorldId): WorldRecap | null
  list(worldId: WorldId): WorldRecap[]
  /** Unique per `(worldId, throughSeq)`; identical repeats are idempotent. */
  insert(worldId: WorldId, throughSeq: number, text: string): WorldRecap
}

export interface Storage {
  readonly db: Database.Database
  readonly events: EventRepository
  readonly snapshots: SnapshotRepository
  readonly journal: JournalRepository
  readonly npcs: NpcRepository
  readonly settings: SettingsRepository
  readonly worlds: WorldRepository
  readonly heroes: HeroRepository
  readonly companies: CompanyRepository
  readonly companions: CompanionRepository
  readonly personalJournal: PersonalJournalRepository
  readonly quests: QuestRepository
  readonly campaignFacts: CampaignFactRepository
  readonly memory: MemoryRepository
  readonly npcKnowledge: NpcKnowledgeRepository
  readonly npcRevelations: NpcRevelationRepository
  readonly successors: SuccessorRepository
  readonly chat: WorldChatRepository
  readonly worldRecaps: WorldRecapRepository
  readonly maps: MapRepository
  close(): void
}
