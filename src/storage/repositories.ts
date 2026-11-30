import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { z } from 'zod'
import {
  GameEventSchema,
  GameSnapshotSchema,
  JournalEntryInputSchema,
  JournalEntrySchema,
  NpcCardInputSchema,
  NpcCardSchema,
  type GameEvent,
  type GameSnapshot,
  type JournalEntry,
  type JournalEntryInput,
  type NpcCard,
  type NpcCardInput
} from '../shared/contracts'
import { GenderSchema } from '../shared/identity'
import {
  FactKindSchema,
  ImportanceSchema,
  MemoryRecordSchema,
  MemoryRecordTypeSchema,
  MemorySourceSchema,
  MemoryStableKeySchema,
  MemoryVisibilitySchema,
  QuestStatusSchema,
  RecordStatusSchema
} from '../shared/phase6'
import { IsoUtcSchema, type IsoUtc } from '../shared/primitives'
import {
  ACTIVE_WORLD_SETTING_KEY,
  CampaignEndingSchema,
  CampaignStateSchema,
  CampaignStatusSchema,
  ChatMessageSchema,
  ChatRoleSchema,
  CompanionRecordSchema,
  CompanionSourceSchema,
  CompanionStatusSchema,
  CompanyStatusSchema,
  DEFAULT_COMPANY_CAPACITY,
  HeroCompanySchema,
  HeroCreateInputSchema,
  HeroIdSchema,
  HeroProfileSchema,
  HeroSchema,
  HeroStatusSchema,
  LEGACY_CAMPAIGN_ID,
  LEGACY_HERO_ID,
  PersonalScopeSchema,
  WorldConfigSchema,
  WorldIdSchema,
  WorldRecapSchema,
  WorldRegistrySchema,
  WorldSchema,
  type CampaignEnding,
  type ChatMessage,
  type CompanionRecord,
  type Hero,
  type HeroCompany,
  type HeroCreateInput,
  type HeroId,
  type HeroStatus,
  type PersonalScope,
  type World,
  type WorldId,
  type WorldRecap,
  type WorldRegistry,
  type WorldStatus
} from '../shared/world'
import { openDatabase } from './db'
import { SqliteMapRepository } from './mapRepository'
import { migrate, rebuildMemoryFtsIndex } from './migrations'
import type {
  CampaignFactListOptions,
  CampaignFactRecord,
  CampaignFactRepository,
  CampaignFactWriteInput,
  ChatMessageAppendInput,
  ChatPageOptions,
  ChatPurgeResult,
  CompanionAddInput,
  CompanionListOptions,
  CompanionRepository,
  CompanionUpdatePatch,
  CompanyEnsureOptions,
  CompanyRepository,
  CompanyUpdatePatch,
  DeleteWorldResult,
  EventRepository,
  HeroCreateRecordInput,
  HeroDeleteCounts,
  HeroDeleteResult,
  HeroNpcKnowledgeRecord,
  HeroNpcRevelationRecord,
  HeroRepository,
  HeroSnapshotRecord,
  JournalRepository,
  MemoryRecordListOptions,
  MemoryRecordWriteInput,
  MemoryRepository,
  NpcKnowledgeRepository,
  NpcKnowledgeWriteInput,
  NpcRepository,
  NpcRevelationRepository,
  NpcUpsertInput,
  PersonalJournalInput,
  PersonalJournalListOptions,
  PersonalJournalRepository,
  PersonalRecordListOptions,
  PersonalScopeInput,
  PurgeWorldCounts,
  PurgeWorldResult,
  QuestListOptions,
  QuestRecord,
  QuestRepository,
  QuestWriteInput,
  ScopedJournalEntry,
  ScopedMemoryRecord,
  SettingsRepository,
  SnapshotRepository,
  Storage,
  SuccessorCopyCounts,
  SuccessorCreateRecordInput,
  SuccessorCreateResult,
  SuccessorRepository,
  WorldChatRepository,
  WorldCreateInput,
  WorldDeleteTimestamps,
  WorldListOptions,
  WorldRecapRepository,
  WorldRepository
} from './types'

type Statement<Bind extends unknown[], Row = unknown> = Database.Statement<Bind, Row>

const STRING_ARRAY_SCHEMA = z.array(z.string())
const PAYLOAD_SCHEMA = z.record(z.string(), z.unknown())

/** Base class for storage failures with a human-readable message. */
export class StorageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'StorageError'
  }
}

/** Invalid arguments passed to a repository method. */
export class StorageValidationError extends StorageError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'StorageValidationError'
  }
}

/**
 * A mandatory scope (world/hero) or an entity inside it is unknown, foreign or
 * soft-deleted. Scoped repositories never fall back to an unscoped read.
 */
export class StorageScopeError extends StorageError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'StorageScopeError'
  }
}

/** A state rule was violated: archive-active, capacity, duplicate key, etc. */
export class StorageConflictError extends StorageError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'StorageConflictError'
  }
}

/** Persisted data exists but cannot be decoded or violates its Zod schema. */
export class StorageCorruptionError extends StorageError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'StorageCorruptionError'
  }
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length > 0 ? issue.path.join('.') : '<root>'}: ${issue.message}`)
    .join('; ')
}

function parseInput<S extends z.ZodTypeAny>(schema: S, value: unknown, context: string): z.infer<S> {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new StorageValidationError(`${context}: invalid input (${formatIssues(result.error)})`, {
      cause: result.error
    })
  }
  return result.data
}

function parseStored<S extends z.ZodTypeAny>(schema: S, value: unknown, context: string): z.infer<S> {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new StorageCorruptionError(
      `${context}: stored value does not match its schema (${formatIssues(result.error)})`,
      { cause: result.error }
    )
  }
  return result.data
}

function parseStoredJson<S extends z.ZodTypeAny>(schema: S, json: string, context: string): z.infer<S> {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch (cause) {
    throw new StorageCorruptionError(`${context}: stored value is not valid JSON`, { cause })
  }
  return parseStored(schema, value, context)
}

function serializeJson(value: unknown, context: string): string {
  let json: string | undefined
  try {
    json = JSON.stringify(value)
  } catch (cause) {
    throw new StorageValidationError(`${context}: value cannot be serialized as JSON`, { cause })
  }
  if (typeof json !== 'string') {
    throw new StorageValidationError(
      `${context}: value cannot be serialized as JSON (got ${typeof value})`
    )
  }
  return json
}

function assertNonEmptyString(value: string, context: string): string {
  if (value.trim().length === 0) {
    throw new StorageValidationError(`${context}: expected a non-empty string`)
  }
  return value
}

function assertNonNegativeInteger(value: number, context: string): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new StorageValidationError(
      `${context}: expected a non-negative integer, got ${String(value)}`
    )
  }
  return value
}

function readNonNegativeIntegerColumn(value: number, context: string): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new StorageCorruptionError(
      `${context}: expected a non-negative integer, got ${String(value)}`
    )
  }
  return value
}

function readBooleanColumn(value: number, context: string): boolean {
  if (value !== 0 && value !== 1) {
    throw new StorageCorruptionError(`${context}: expected 0 or 1, got ${String(value)}`)
  }
  return value === 1
}

function assertPositiveInteger(value: number, context: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new StorageValidationError(
      `${context}: expected a positive integer, got ${String(value)}`
    )
  }
  return value
}

function readPositiveIntegerColumn(value: number, context: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new StorageCorruptionError(
      `${context}: expected a positive integer, got ${String(value)}`
    )
  }
  return value
}

function requireWorldId(value: unknown, context: string): WorldId {
  const parsed = WorldIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new StorageValidationError(`${context}: worldId is required`)
  }
  return parsed.data
}

function requireHeroId(value: unknown, context: string): HeroId {
  const parsed = HeroIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new StorageValidationError(`${context}: heroId is required`)
  }
  return parsed.data
}

/**
 * Enforces the mandatory personal scope. A call without `worldId`/`heroId` is
 * a validation error; a hero that belongs to another world is a scope error.
 */
function requirePersonalScope(
  scope: PersonalScopeInput | null | undefined,
  context: string
): PersonalScope {
  if (scope === null || scope === undefined) {
    throw new StorageValidationError(`${context}: scope with worldId and heroId is required`)
  }

  const parsed = PersonalScopeSchema.safeParse(scope)
  if (!parsed.success) {
    throw new StorageValidationError(
      `${context}: invalid scope (${formatIssues(parsed.error)})`,
      { cause: parsed.error }
    )
  }
  return parsed.data
}

function assertHeroInWorld(
  db: Database.Database,
  scope: PersonalScope,
  context: string
): void {
  const row = db
    .prepare<[string, string], { id: string }>(
      `SELECT id FROM heroes WHERE id = ? AND world_id = ?`
    )
    .get(scope.heroId, scope.worldId)
  if (row === undefined) {
    throw new StorageScopeError(
      `${context}: hero "${scope.heroId}" does not belong to world "${scope.worldId}"`
    )
  }
}

function preparePersonalScope(
  db: Database.Database,
  scope: PersonalScopeInput | null | undefined,
  context: string
): PersonalScope {
  const parsed = requirePersonalScope(scope, context)
  assertHeroInWorld(db, parsed, context)
  return parsed
}

interface WorldScopeRow {
  id: string
  status: string
  deleted_at: string | null
  archived_at: string | null
}

function readWorldScope(
  db: Database.Database,
  worldId: WorldId,
  context: string,
  options: { allowDeleted?: boolean } = {}
): WorldScopeRow {
  const row = db
    .prepare<[string], WorldScopeRow>(
      `SELECT id, status, deleted_at, archived_at FROM campaigns WHERE id = ?`
    )
    .get(worldId)
  if (row === undefined) {
    throw new StorageScopeError(`${context}: world "${worldId}" does not exist`)
  }
  if (options.allowDeleted !== true && (row.deleted_at !== null || row.status === 'deleted')) {
    throw new StorageScopeError(`${context}: world "${worldId}" is deleted`)
  }
  return row
}

function assertWorldSelectable(
  db: Database.Database,
  worldId: WorldId,
  context: string
): WorldScopeRow {
  const row = readWorldScope(db, worldId, context)
  if (row.archived_at !== null) {
    throw new StorageConflictError(`${context}: world "${worldId}" is archived`)
  }
  if (row.status === 'ended') {
    throw new StorageConflictError(`${context}: world "${worldId}" has ended`)
  }
  return row
}

function assertWorldWritable(
  db: Database.Database,
  worldId: WorldId,
  context: string
): WorldScopeRow {
  const row = assertWorldSelectable(db, worldId, context)
  if (row.status === 'ending') {
    throw new StorageConflictError(`${context}: world "${worldId}" is ending`)
  }
  return row
}

function deriveWorldStatus(row: {
  status: string
  archived_at: string | null
  deleted_at: string | null
}): WorldStatus {
  const status = parseStored(
    CampaignStatusSchema,
    row.status,
    `campaigns.status (${String(row.status)})`
  )
  if (status === 'deleted' || row.deleted_at !== null) {
    return 'deleted'
  }
  if (row.archived_at !== null) {
    return 'archived'
  }
  return status
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

interface EventRow {
  seq: number
  id: string
  type: string
  actor_id: string | null
  payload_json: string
  created_at: string
}

interface InsertEventParams {
  id: string
  sessionId: string | null
  type: string
  actorId: string | null
  payloadJson: string
  createdAt: string
}

function eventFromRow(row: EventRow): GameEvent {
  const event: GameEvent = {
    id: row.id,
    seq: readNonNegativeIntegerColumn(row.seq, `events(${row.id}).seq`),
    type: row.type,
    ...(row.actor_id === null ? {} : { actorId: row.actor_id }),
    payload: parseStoredJson(PAYLOAD_SCHEMA, row.payload_json, `events(${row.id}).payload_json`),
    timestamp: row.created_at
  }
  return parseStored(GameEventSchema, event, `events(${row.id})`)
}

export class SqliteEventRepository implements EventRepository {
  private readonly insert: Statement<[InsertEventParams]>
  private readonly listBySession: Statement<[string, number], EventRow>

  constructor(db: Database.Database) {
    this.insert = db.prepare<[InsertEventParams]>(`
      INSERT INTO events (id, session_id, type, actor_id, payload_json, created_at)
      VALUES (@id, @sessionId, @type, @actorId, @payloadJson, @createdAt)
    `)
    this.listBySession = db.prepare<[string, number], EventRow>(`
      SELECT seq, id, type, actor_id, payload_json, created_at
      FROM events
      WHERE session_id = ? AND seq > ?
      ORDER BY seq ASC
    `)
  }

  append(input: GameEvent, sessionId?: string): void {
    const event = parseInput(GameEventSchema, input, 'events.append')
    if (sessionId !== undefined) {
      assertNonEmptyString(sessionId, 'events.append sessionId')
    }

    this.insert.run({
      id: event.id,
      sessionId: sessionId ?? null,
      type: event.type,
      actorId: event.actorId ?? null,
      payloadJson: serializeJson(event.payload, `events.append(${event.id}).payload`),
      createdAt: event.timestamp
    })
  }

  list(sessionId: string, afterSeq?: number): GameEvent[] {
    assertNonEmptyString(sessionId, 'events.list sessionId')
    const after = afterSeq === undefined ? -1 : assertNonNegativeInteger(afterSeq, 'events.list afterSeq')
    return this.listBySession.all(sessionId, after).map(eventFromRow)
  }
}

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

interface SnapshotRow {
  id: string
  seq: number
  state_json: string
}

interface HeroSnapshotRow extends SnapshotRow {
  campaign_id: string
  hero_id: string | null
}

interface InsertSnapshotParams {
  id: string
  sessionId: string
  seq: number
  stateJson: string
  createdAt: string
}

interface InsertHeroSnapshotParams extends InsertSnapshotParams {
  campaignId: string
  heroId: string
}

export class SqliteSnapshotRepository implements SnapshotRepository {
  private readonly insert: Statement<[InsertSnapshotParams]>
  private readonly insertForHero: Statement<[InsertHeroSnapshotParams]>
  private readonly latestBySession: Statement<[string], SnapshotRow>
  private readonly latestHero: Statement<[string, string], HeroSnapshotRow>

  constructor(private readonly db: Database.Database) {
    this.insert = db.prepare<[InsertSnapshotParams]>(`
      INSERT INTO snapshots (id, session_id, seq, state_json, created_at)
      VALUES (@id, @sessionId, @seq, @stateJson, @createdAt)
    `)
    this.insertForHero = db.prepare<[InsertHeroSnapshotParams]>(`
      INSERT INTO snapshots (
        id, session_id, campaign_id, hero_id, seq, state_json, created_at
      ) VALUES (
        @id, @sessionId, @campaignId, @heroId, @seq, @stateJson, @createdAt
      )
    `)
    this.latestBySession = db.prepare<[string], SnapshotRow>(`
      SELECT id, seq, state_json
      FROM snapshots
      WHERE session_id = ?
      ORDER BY seq DESC, created_at DESC, rowid DESC
      LIMIT 1
    `)
    this.latestHero = db.prepare<[string, string], HeroSnapshotRow>(`
      SELECT id, seq, state_json, campaign_id, hero_id
      FROM snapshots
      WHERE campaign_id = ? AND hero_id = ?
      ORDER BY seq DESC, created_at DESC, rowid DESC
      LIMIT 1
    `)
  }

  save(snapshot: GameSnapshot, seq: number): void {
    const parsed = parseInput(GameSnapshotSchema, snapshot, 'snapshots.save')
    const validatedSeq = assertNonNegativeInteger(seq, 'snapshots.save seq')

    this.insert.run({
      id: randomUUID(),
      sessionId: parsed.sessionId,
      seq: validatedSeq,
      stateJson: serializeJson(parsed, 'snapshots.save state'),
      createdAt: new Date().toISOString()
    })
  }

  saveForHero(
    worldId: WorldId,
    heroId: HeroId,
    snapshot: GameSnapshot,
    seq: number
  ): void {
    const world = requireWorldId(worldId, 'snapshots.saveForHero')
    const hero = requireHeroId(heroId, 'snapshots.saveForHero')
    readWorldScope(this.db, world, 'snapshots.saveForHero')
    assertHeroInWorld(this.db, { worldId: world, heroId: hero, originHeroId: null }, 'snapshots.saveForHero')

    const parsed = parseInput(GameSnapshotSchema, snapshot, 'snapshots.saveForHero')
    if (parsed.worldId !== undefined && parsed.worldId !== world) {
      throw new StorageScopeError(
        `snapshots.saveForHero: snapshot world "${parsed.worldId}" does not match "${world}"`
      )
    }
    if (parsed.heroId !== undefined && parsed.heroId !== hero) {
      throw new StorageScopeError(
        `snapshots.saveForHero: snapshot hero "${parsed.heroId}" does not match "${hero}"`
      )
    }
    const validatedSeq = assertNonNegativeInteger(seq, 'snapshots.saveForHero seq')

    this.insertForHero.run({
      id: randomUUID(),
      sessionId: parsed.sessionId,
      campaignId: world,
      heroId: hero,
      seq: validatedSeq,
      stateJson: serializeJson(parsed, 'snapshots.saveForHero state'),
      createdAt: new Date().toISOString()
    })
  }

  latest(sessionId: string): { snapshot: GameSnapshot; seq: number } | null {
    assertNonEmptyString(sessionId, 'snapshots.latest sessionId')

    const row = this.latestBySession.get(sessionId)
    if (row === undefined) {
      return null
    }

    const seq = readNonNegativeIntegerColumn(row.seq, `snapshots(${row.id}).seq`)
    const snapshot = parseStoredJson(
      GameSnapshotSchema,
      row.state_json,
      `snapshots(${row.id}).state_json`
    )

    if (snapshot.sessionId !== sessionId) {
      throw new StorageCorruptionError(
        `snapshots(${row.id}): state sessionId "${snapshot.sessionId}" does not match column "${sessionId}"`
      )
    }

    return { snapshot, seq }
  }

  latestByHero(worldId: WorldId, heroId: HeroId): HeroSnapshotRecord | null {
    const world = requireWorldId(worldId, 'snapshots.latestByHero')
    const hero = requireHeroId(heroId, 'snapshots.latestByHero')
    readWorldScope(this.db, world, 'snapshots.latestByHero')
    assertHeroInWorld(this.db, { worldId: world, heroId: hero, originHeroId: null }, 'snapshots.latestByHero')

    const row = this.latestHero.get(world, hero)
    if (row === undefined) {
      return null
    }
    if (row.campaign_id !== world || row.hero_id !== hero) {
      throw new StorageCorruptionError(
        `snapshots(${row.id}): scoped attribution does not match world "${world}" and hero "${hero}"`
      )
    }

    const seq = readNonNegativeIntegerColumn(row.seq, `snapshots(${row.id}).seq`)
    const snapshot = parseStoredJson(
      GameSnapshotSchema,
      row.state_json,
      `snapshots(${row.id}).state_json`
    )
    if (snapshot.worldId !== undefined && snapshot.worldId !== world) {
      throw new StorageCorruptionError(
        `snapshots(${row.id}): state worldId "${snapshot.worldId}" does not match "${world}"`
      )
    }
    if (snapshot.heroId !== undefined && snapshot.heroId !== hero) {
      throw new StorageCorruptionError(
        `snapshots(${row.id}): state heroId "${snapshot.heroId}" does not match "${hero}"`
      )
    }

    return { worldId: world, heroId: hero, seq, snapshot }
  }
}

// ---------------------------------------------------------------------------
// Journal
// ---------------------------------------------------------------------------

interface JournalRow {
  id: string
  title: string
  body: string
  important: number
  tags_json: string
  session_id: string | null
  created_at: string
}

interface InsertJournalParams {
  id: string
  title: string
  body: string
  important: number
  tagsJson: string
  sessionId: string | null
  createdAt: string
}

interface UpdateImportantParams {
  id: string
  important: number
}

function journalFromRow(row: JournalRow): JournalEntry {
  const entry: JournalEntry = {
    id: row.id,
    title: row.title,
    body: row.body,
    important: readBooleanColumn(row.important, `journal(${row.id}).important`),
    tags: parseStoredJson(STRING_ARRAY_SCHEMA, row.tags_json, `journal(${row.id}).tags_json`),
    ...(row.session_id === null ? {} : { sessionId: row.session_id }),
    createdAt: row.created_at
  }
  return parseStored(JournalEntrySchema, entry, `journal(${row.id})`)
}

export class SqliteJournalRepository implements JournalRepository {
  private readonly insert: Statement<[InsertJournalParams]>
  private readonly upsertStatement: Statement<[InsertJournalParams]>
  private readonly selectAll: Statement<[], JournalRow>
  private readonly selectBySession: Statement<[string], JournalRow>
  private readonly selectById: Statement<[string], JournalRow>
  private readonly updateImportant: Statement<[UpdateImportantParams]>
  private readonly deleteById: Statement<[string]>

  constructor(private readonly db: Database.Database) {
    this.insert = db.prepare<[InsertJournalParams]>(`
      INSERT INTO journal (id, title, body, important, tags_json, session_id, created_at)
      VALUES (@id, @title, @body, @important, @tagsJson, @sessionId, @createdAt)
    `)
    this.upsertStatement = db.prepare<[InsertJournalParams]>(`
      INSERT INTO journal (id, title, body, important, tags_json, session_id, created_at)
      VALUES (@id, @title, @body, @important, @tagsJson, @sessionId, @createdAt)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        body = excluded.body,
        important = excluded.important,
        tags_json = excluded.tags_json,
        session_id = excluded.session_id
    `)
    this.selectAll = db.prepare<[], JournalRow>(`
      SELECT id, title, body, important, tags_json, session_id, created_at
      FROM journal
      ORDER BY created_at DESC, rowid DESC
    `)
    this.selectBySession = db.prepare<[string], JournalRow>(`
      SELECT id, title, body, important, tags_json, session_id, created_at
      FROM journal
      WHERE session_id = ?
      ORDER BY created_at DESC, rowid DESC
    `)
    this.selectById = db.prepare<[string], JournalRow>(`
      SELECT id, title, body, important, tags_json, session_id, created_at
      FROM journal
      WHERE id = ?
    `)
    this.updateImportant = db.prepare<[UpdateImportantParams]>(`
      UPDATE journal
      SET important = @important
      WHERE id = @id
    `)
    this.deleteById = db.prepare<[string]>('DELETE FROM journal WHERE id = ?')
  }

  list(sessionId?: string): JournalEntry[] {
    if (sessionId === undefined) {
      return this.selectAll.all().map(journalFromRow)
    }
    assertNonEmptyString(sessionId, 'journal.list sessionId')
    return this.selectBySession.all(sessionId).map(journalFromRow)
  }

  add(input: JournalEntryInput, sessionId?: string): JournalEntry {
    const entry = parseInput(JournalEntryInputSchema, input, 'journal.add')
    const effectiveSessionId = sessionId ?? entry.sessionId
    if (effectiveSessionId !== undefined) {
      assertNonEmptyString(effectiveSessionId, 'journal.add sessionId')
    }

    const id = randomUUID()
    this.insert.run({
      id,
      title: entry.title,
      body: entry.body,
      important: entry.important ? 1 : 0,
      tagsJson: serializeJson(entry.tags, `journal.add(${id}).tags`),
      sessionId: effectiveSessionId ?? null,
      createdAt: new Date().toISOString()
    })

    return this.requireById(id, 'journal.add')
  }

  upsert(entry: JournalEntry): JournalEntry {
    const parsed = JournalEntrySchema.parse(entry)
    this.upsertStatement.run({
      id: parsed.id,
      title: parsed.title,
      body: parsed.body,
      important: parsed.important ? 1 : 0,
      tagsJson: serializeJson(parsed.tags, `journal.upsert(${parsed.id}).tags`),
      sessionId: parsed.sessionId ?? null,
      createdAt: parsed.createdAt
    })
    return this.requireById(parsed.id, 'journal.upsert')
  }

  toggleImportant(id: string): JournalEntry | null {
    assertNonEmptyString(id, 'journal.toggleImportant id')

    const toggle = this.db.transaction((): JournalEntry | null => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        return null
      }

      const isImportant = readBooleanColumn(row.important, `journal(${id}).important`)
      this.updateImportant.run({ id, important: isImportant ? 0 : 1 })
      return this.requireById(id, 'journal.toggleImportant')
    })

    return toggle()
  }

  delete(id: string): boolean {
    assertNonEmptyString(id, 'journal.delete id')
    return this.db.transaction((): boolean => this.deleteById.run(id).changes > 0)()
  }

  private requireById(id: string, context: string): JournalEntry {
    const row = this.selectById.get(id)
    if (row === undefined) {
      throw new StorageError(`${context}: journal entry "${id}" is missing after write`)
    }
    return journalFromRow(row)
  }
}

// ---------------------------------------------------------------------------
// NPCs
// ---------------------------------------------------------------------------

interface NpcRow {
  id: string
  name: string
  role: string
  faction: string
  location: string
  attitude: number
  goals_json: string
  fears_json: string
  last_seen: string | null
  notes: string
}

interface WriteNpcParams {
  id: string
  name: string
  role: string
  faction: string
  location: string
  attitude: number
  goalsJson: string
  fearsJson: string
  lastSeen: string | null
  notes: string
  updatedAt: string
}

function npcFromRow(row: NpcRow): NpcCard {
  const card: NpcCard = {
    id: row.id,
    name: row.name,
    role: row.role,
    faction: row.faction,
    location: row.location,
    attitude: row.attitude,
    goals: parseStoredJson(STRING_ARRAY_SCHEMA, row.goals_json, `npcs(${row.id}).goals_json`),
    fears: parseStoredJson(STRING_ARRAY_SCHEMA, row.fears_json, `npcs(${row.id}).fears_json`),
    ...(row.last_seen === null ? {} : { lastSeen: row.last_seen }),
    notes: row.notes
  }
  return parseStored(NpcCardSchema, card, `npcs(${row.id})`)
}

export class SqliteNpcRepository implements NpcRepository {
  private readonly db: Database.Database
  private readonly insert: Statement<[WriteNpcParams]>
  private readonly update: Statement<[WriteNpcParams]>
  private readonly selectAll: Statement<[], NpcRow>
  private readonly selectById: Statement<[string], NpcRow>
  private readonly selectByName: Statement<[string], NpcRow>

  constructor(db: Database.Database) {
    this.db = db
    this.insert = db.prepare<[WriteNpcParams]>(`
      INSERT INTO npcs (
        id, name, role, faction, location, attitude,
        goals_json, fears_json, last_seen, notes, updated_at
      ) VALUES (
        @id, @name, @role, @faction, @location, @attitude,
        @goalsJson, @fearsJson, @lastSeen, @notes, @updatedAt
      )
    `)
    this.update = db.prepare<[WriteNpcParams]>(`
      UPDATE npcs SET
        name = @name,
        role = @role,
        faction = @faction,
        location = @location,
        attitude = @attitude,
        goals_json = @goalsJson,
        fears_json = @fearsJson,
        secrets_json = '[]',
        last_seen = @lastSeen,
        notes = @notes,
        updated_at = @updatedAt
      WHERE id = @id
    `)
    this.selectAll = db.prepare<[], NpcRow>(`
      SELECT id, name, role, faction, location, attitude,
             goals_json, fears_json, last_seen, notes
      FROM npcs
      ORDER BY name COLLATE NOCASE ASC, id ASC
    `)
    this.selectById = db.prepare<[string], NpcRow>(`
      SELECT id, name, role, faction, location, attitude,
             goals_json, fears_json, last_seen, notes
      FROM npcs
      WHERE id = ?
    `)
    this.selectByName = db.prepare<[string], NpcRow>(`
      SELECT id, name, role, faction, location, attitude,
             goals_json, fears_json, last_seen, notes
      FROM npcs
      WHERE name = ? COLLATE NOCASE
      ORDER BY updated_at DESC, rowid DESC
      LIMIT 1
    `)
  }

  list(): NpcCard[] {
    return this.selectAll.all().map(npcFromRow)
  }

  private findByName(name: string): NpcRow | undefined {
    const normalized = normalizeNpcName(name)
    return this.selectAll.all().find((row) => normalizeNpcName(row.name) === normalized)
  }

  upsert(input: NpcUpsertInput): NpcCard {
    const card = parseInput(NpcCardInputSchema, input, 'npcs.upsert')
    const requestedId = input.id
    if (requestedId !== undefined) {
      assertNonEmptyString(requestedId, 'npcs.upsert id')
    }

    const write = this.db.transaction((): NpcCard => {
      const existing =
        requestedId !== undefined
          ? this.selectById.get(requestedId)
          : this.findByName(card.name)

      const id = existing?.id ?? requestedId ?? randomUUID()
      const params: WriteNpcParams = {
        id,
        name: card.name,
        role: card.role,
        faction: card.faction,
        location: card.location,
        attitude: existing?.attitude ?? 0,
        goalsJson: serializeJson(card.goals, `npcs.upsert(${id}).goals`),
        fearsJson: serializeJson(card.fears, `npcs.upsert(${id}).fears`),
        lastSeen: card.lastSeen ?? null,
        notes: card.notes,
        updatedAt: new Date().toISOString()
      }

      if (existing === undefined) {
        this.insert.run(params)
      } else {
        this.update.run(params)
      }

      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageError(`npcs.upsert: NPC "${id}" is missing after write`)
      }
      return npcFromRow(row)
    })

    return write()
  }
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

interface SettingsRow {
  value_json: string
}

interface WriteSettingParams {
  key: string
  valueJson: string
  updatedAt: string
}

export class SqliteSettingsRepository implements SettingsRepository {
  private readonly select: Statement<[string], SettingsRow>
  private readonly upsert: Statement<[WriteSettingParams]>

  constructor(db: Database.Database) {
    this.select = db.prepare<[string], SettingsRow>(`
      SELECT value_json
      FROM settings
      WHERE key = ?
    `)
    this.upsert = db.prepare<[WriteSettingParams]>(`
      INSERT INTO settings (key, value_json, updated_at)
      VALUES (@key, @valueJson, @updatedAt)
      ON CONFLICT(key) DO UPDATE SET
        value_json = excluded.value_json,
        updated_at = excluded.updated_at
    `)
  }

  get(key: string): unknown {
    assertNonEmptyString(key, 'settings.get key')

    const row = this.select.get(key)
    if (row === undefined) {
      return undefined
    }
    return parseStoredJson(z.unknown(), row.value_json, `settings("${key}").value_json`)
  }

  set(key: string, value: unknown): void {
    assertNonEmptyString(key, 'settings.set key')

    this.upsert.run({
      key,
      valueJson: serializeJson(value, `settings.set("${key}")`),
      updatedAt: new Date().toISOString()
    })
  }
}

function normalizeNpcName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru')
}

// ---------------------------------------------------------------------------
// World registry
// ---------------------------------------------------------------------------

interface CampaignRow {
  id: string
  name: string
  status: string
  created_at: string
  updated_at: string
  ended_at: string | null
  deleted_at: string | null
  purge_after: string | null
  world_config_json: string | null
  hardcore: number
  active_hero_id: string | null
  archived_at: string | null
}

interface HeroRow {
  id: string
  world_id: string
  name: string
  gender: string | null
  status: string
  profile_json: string
  predecessor_hero_id: string | null
  created_at: string
  updated_at: string
  died_at: string | null
}

interface CompanyRow {
  id: string
  world_id: string
  hero_id: string
  name: string
  capacity: number
  status: string
  created_at: string
  updated_at: string
}

interface CompanionRow {
  id: string
  company_id: string
  hero_id: string
  world_id: string
  template_id: string | null
  source: string
  status: string
  display_json: string
  profile_json: string
  created_at: string
  updated_at: string
}

interface SettingRow {
  value_json: string
}

interface InsertCampaignParams {
  id: string
  name: string
  status: string
  createdAt: string
  updatedAt: string
  worldConfigJson: string
  hardcore: number
}

interface InsertCampaignStateParams {
  campaignId: string
  status: string
  stage: string
  arcNumber: number
  milestonesJson: string
  deadlineJson: string
  endingJson: string | null
  startedAt: string
  lastSessionId: string
  updatedAt: string
}

interface SetActiveWorldParams {
  key: string
  valueJson: string
  updatedAt: string
}

interface SetArchivedParams {
  id: string
  archivedAt: string | null
  updatedAt: string
}

interface SetFallbackActiveWorldParams {
  excludeId: string
  updatedAt: string
}

interface FallbackWorldRow {
  id: string
}

interface BeginEndingCampaignParams {
  id: string
  status: string
  updatedAt: string
}

interface BeginEndingShellParams {
  campaignId: string
  status: string
  endingJson: string
  updatedAt: string
}

interface FinishEndedCampaignParams {
  id: string
  status: string
  endedAt: string
  archivedAt: string | null
  updatedAt: string
}

interface FinishEndedShellParams {
  campaignId: string
  status: string
  updatedAt: string
}

interface ActivateSuccessorCampaignParams {
  id: string
  heroId: string
  status: string
  updatedAt: string
}

interface ActivateSuccessorShellParams {
  campaignId: string
  status: string
  updatedAt: string
}

interface SoftDeleteCampaignParams {
  id: string
  status: string
  deletedAt: string
  purgeAfter: string
  updatedAt: string
}

interface SoftDeleteShellParams {
  campaignId: string
  status: string
  updatedAt: string
}

interface RestoreCampaignParams {
  id: string
  status: string
  updatedAt: string
}

interface RestoreShellParams {
  campaignId: string
  status: string
  updatedAt: string
}

const WORLD_PURGE_GRACE_MS = 24 * 60 * 60 * 1000

function emptyPurgeCounts(): PurgeWorldCounts {
  return {
    messages: 0,
    recaps: 0,
    journal: 0,
    quests: 0,
    campaignFacts: 0,
    sessionChronicles: 0,
    memory: 0,
    memoryProposals: 0,
    memoryRevisions: 0,
    npcKnowledge: 0,
    npcRevelations: 0,
    npcSecrets: 0,
    npcs: 0,
    companies: 0,
    companions: 0,
    heroes: 0,
    events: 0,
    snapshots: 0,
    combatResults: 0,
    tradeMerchants: 0,
    tradeOffers: 0,
    tradeLedger: 0,
    inventoryLedger: 0,
    notifications: 0,
    campaignState: 0,
    world: 0
  }
}

function emptyHeroDeleteCounts(): HeroDeleteCounts {
  return {
    journal: 0,
    quests: 0,
    campaignFacts: 0,
    sessionChronicles: 0,
    memory: 0,
    memoryProposals: 0,
    memoryRevisions: 0,
    npcKnowledge: 0,
    npcRevelations: 0,
    companions: 0,
    companies: 0,
    snapshots: 0,
    events: 0,
    hero: 0
  }
}

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`
}

function worldFromRow(row: CampaignRow): World {
  if (row.world_config_json === null) {
    throw new StorageCorruptionError(
      `campaigns(${row.id}).world_config_json: world config is missing`
    )
  }
  const config = parseStoredJson(
    WorldConfigSchema,
    row.world_config_json,
    `campaigns(${row.id}).world_config_json`
  )
  const world = {
    id: row.id,
    name: row.name,
    config,
    status: deriveWorldStatus(row),
    hardcore: readBooleanColumn(row.hardcore, `campaigns(${row.id}).hardcore`),
    activeHeroId: row.active_hero_id === null || row.active_hero_id === '' ? null : row.active_hero_id,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    endedAt: row.ended_at,
    deletedAt: row.deleted_at,
    purgeAfter: row.purge_after
  }
  return parseStored(WorldSchema, world, `campaigns(${row.id})`)
}

function heroFromRow(row: HeroRow): Hero {
  const profile = parseStoredJson(
    HeroProfileSchema,
    row.profile_json,
    `heroes(${row.id}).profile_json`
  )
  const hero = {
    id: row.id,
    worldId: row.world_id,
    profile,
    gender: row.gender,
    status: row.status,
    predecessorHeroId: row.predecessor_hero_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    diedAt: row.died_at
  }
  return parseStored(HeroSchema, hero, `heroes(${row.id})`)
}

function companyFromRow(row: CompanyRow): HeroCompany {
  const company = {
    id: row.id,
    worldId: row.world_id,
    heroId: row.hero_id,
    name: row.name,
    capacity: row.capacity,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
  return parseStored(HeroCompanySchema, company, `companies(${row.id})`)
}

function companionFromRow(row: CompanionRow): CompanionRecord {
  const display = parseStoredJson(
    PAYLOAD_SCHEMA,
    row.display_json,
    `companions(${row.id}).display_json`
  )
  const name = display.name
  const profile = parseStoredJson(
    PAYLOAD_SCHEMA,
    row.profile_json,
    `companions(${row.id}).profile_json`
  )
  const companion = {
    id: row.id,
    worldId: row.world_id,
    heroId: row.hero_id,
    companyId: row.company_id,
    templateId: row.template_id,
    source: row.source,
    status: row.status,
    name,
    profile,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
  return parseStored(CompanionRecordSchema, companion, `companions(${row.id})`)
}

export class SqliteWorldRepository implements WorldRepository {
  private readonly selectAll: Statement<[], CampaignRow>
  private readonly selectById: Statement<[string], CampaignRow>
  private readonly selectHeroesByWorld: Statement<[string], HeroRow>
  private readonly selectHeroRow: Statement<[string], HeroRow>
  private readonly selectSetting: Statement<[string], SettingRow>
  private readonly upsertSetting: Statement<[SetActiveWorldParams]>
  private readonly selectFallbackActive: Statement<[string], FallbackWorldRow>
  private readonly insertCampaign: Statement<[InsertCampaignParams]>
  private readonly insertCampaignState: Statement<[InsertCampaignStateParams]>
  private readonly setArchived: Statement<[SetArchivedParams]>
  private readonly beginEndingCampaign: Statement<[BeginEndingCampaignParams]>
  private readonly beginEndingShell: Statement<[BeginEndingShellParams]>
  private readonly finishEndedCampaign: Statement<[FinishEndedCampaignParams]>
  private readonly finishEndedShell: Statement<[FinishEndedShellParams]>
  private readonly activateSuccessorCampaign: Statement<[ActivateSuccessorCampaignParams]>
  private readonly activateSuccessorShell: Statement<[ActivateSuccessorShellParams]>
  private readonly softDeleteCampaign: Statement<[SoftDeleteCampaignParams]>
  private readonly softDeleteShell: Statement<[SoftDeleteShellParams]>
  private readonly restoreCampaign: Statement<[RestoreCampaignParams]>
  private readonly restoreShell: Statement<[RestoreShellParams]>
  private readonly selectExpired: Statement<[string, string], CampaignRow>
  private readonly demoteActiveHeroes: Statement<[string, string, string]>
  private readonly activateHero: Statement<[UpdateHeroStatusParams]>

  constructor(private readonly db: Database.Database) {
    this.selectAll = db.prepare<[], CampaignRow>(`
      SELECT id, name, status, created_at, updated_at, ended_at, deleted_at,
             purge_after, world_config_json, hardcore, active_hero_id, archived_at
      FROM campaigns
      ORDER BY created_at ASC, rowid ASC
    `)
    this.selectById = db.prepare<[string], CampaignRow>(`
      SELECT id, name, status, created_at, updated_at, ended_at, deleted_at,
             purge_after, world_config_json, hardcore, active_hero_id, archived_at
      FROM campaigns
      WHERE id = ?
    `)
    this.selectHeroesByWorld = db.prepare<[string], HeroRow>(`
      SELECT id, world_id, name, gender, status, profile_json,
             predecessor_hero_id, created_at, updated_at, died_at
      FROM heroes
      WHERE world_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.selectHeroRow = db.prepare<[string], HeroRow>(`
      SELECT id, world_id, name, gender, status, profile_json,
             predecessor_hero_id, created_at, updated_at, died_at
      FROM heroes
      WHERE id = ?
    `)
    this.selectSetting = db.prepare<[string], SettingRow>(`
      SELECT value_json FROM settings WHERE key = ?
    `)
    this.selectFallbackActive = db.prepare<[string], FallbackWorldRow>(`
      SELECT id
      FROM campaigns
      WHERE id <> ?
        AND deleted_at IS NULL
        AND status <> 'deleted'
        AND archived_at IS NULL
      ORDER BY
        CASE status
          WHEN 'active' THEN 0
          WHEN 'setup' THEN 0
          WHEN 'ending' THEN 1
          WHEN 'ended' THEN 2
          ELSE 3
        END,
        updated_at DESC,
        rowid ASC
      LIMIT 1
    `)
    this.upsertSetting = db.prepare<[SetActiveWorldParams]>(`
      INSERT INTO settings (key, value_json, updated_at)
      VALUES (@key, @valueJson, @updatedAt)
      ON CONFLICT(key) DO UPDATE SET
        value_json = excluded.value_json,
        updated_at = excluded.updated_at
    `)
    this.insertCampaign = db.prepare<[InsertCampaignParams]>(`
      INSERT INTO campaigns (
        id, name, status, created_at, updated_at, ended_at, deleted_at,
        purge_after, world_config_json, hardcore, active_hero_id, archived_at
      ) VALUES (
        @id, @name, @status, @createdAt, @updatedAt, NULL, NULL, NULL,
        @worldConfigJson, @hardcore, NULL, NULL
      )
    `)
    this.insertCampaignState = db.prepare<[InsertCampaignStateParams]>(`
      INSERT INTO campaign_state (
        campaign_id, status, stage, arc_number, milestones_json, deadline_json,
        ending_json, started_at, last_session_id, updated_at
      ) VALUES (
        @campaignId, @status, @stage, @arcNumber, @milestonesJson, @deadlineJson,
        @endingJson, @startedAt, @lastSessionId, @updatedAt
      )
    `)
    this.setArchived = db.prepare<[SetArchivedParams]>(`
      UPDATE campaigns
      SET archived_at = @archivedAt, updated_at = @updatedAt
      WHERE id = @id
    `)
    this.beginEndingCampaign = db.prepare<[BeginEndingCampaignParams]>(`
      UPDATE campaigns
      SET status = @status, updated_at = @updatedAt
      WHERE id = @id
    `)
    this.beginEndingShell = db.prepare<[BeginEndingShellParams]>(`
      UPDATE campaign_state
      SET status = @status, ending_json = @endingJson, updated_at = @updatedAt
      WHERE campaign_id = @campaignId
    `)
    this.finishEndedCampaign = db.prepare<[FinishEndedCampaignParams]>(`
      UPDATE campaigns
      SET status = @status, ended_at = @endedAt,
          archived_at = @archivedAt, updated_at = @updatedAt
      WHERE id = @id
    `)
    this.finishEndedShell = db.prepare<[FinishEndedShellParams]>(`
      UPDATE campaign_state
      SET status = @status, updated_at = @updatedAt
      WHERE campaign_id = @campaignId
    `)
    this.activateSuccessorCampaign = db.prepare<[ActivateSuccessorCampaignParams]>(`
      UPDATE campaigns
      SET status = @status, active_hero_id = @heroId, updated_at = @updatedAt
      WHERE id = @id
    `)
    this.activateSuccessorShell = db.prepare<[ActivateSuccessorShellParams]>(`
      UPDATE campaign_state
      SET status = @status, ending_json = NULL, updated_at = @updatedAt
      WHERE campaign_id = @campaignId
    `)
    this.softDeleteCampaign = db.prepare<[SoftDeleteCampaignParams]>(`
      UPDATE campaigns
      SET status = @status, deleted_at = @deletedAt,
          purge_after = @purgeAfter, updated_at = @updatedAt
      WHERE id = @id
    `)
    this.softDeleteShell = db.prepare<[SoftDeleteShellParams]>(`
      UPDATE campaign_state
      SET status = @status, updated_at = @updatedAt
      WHERE campaign_id = @campaignId
    `)
    this.restoreCampaign = db.prepare<[RestoreCampaignParams]>(`
      UPDATE campaigns
      SET status = @status, deleted_at = NULL,
          purge_after = NULL, updated_at = @updatedAt
      WHERE id = @id
    `)
    this.restoreShell = db.prepare<[RestoreShellParams]>(`
      UPDATE campaign_state
      SET status = @status, updated_at = @updatedAt
      WHERE campaign_id = @campaignId
    `)
    this.selectExpired = db.prepare<[string, string], CampaignRow>(`
      SELECT id, name, status, created_at, updated_at, ended_at, deleted_at,
             purge_after, world_config_json, hardcore, active_hero_id, archived_at
      FROM campaigns
      WHERE deleted_at IS NOT NULL
        AND (
          (purge_after IS NOT NULL AND julianday(purge_after) <= julianday(?))
          OR (purge_after IS NULL AND julianday(deleted_at) <= julianday(?))
        )
      ORDER BY deleted_at ASC, id ASC
    `)
    this.demoteActiveHeroes = db.prepare<[string, string, string]>(`
      UPDATE heroes
      SET status = 'draft', updated_at = ?
      WHERE world_id = ? AND status = 'active' AND id <> ?
    `)
    this.activateHero = db.prepare<[UpdateHeroStatusParams]>(`
      UPDATE heroes
      SET status = @status, died_at = @diedAt, updated_at = @updatedAt
      WHERE id = @id
    `)
  }

  list(options: WorldListOptions = {}): World[] {
    const includeArchived = options.includeArchived ?? true
    const includeDeleted = options.includeDeleted ?? false
    return this.selectAll
      .all()
      .map(worldFromRow)
      .filter(
        (world) =>
          (includeDeleted || world.status !== 'deleted') &&
          (includeArchived || world.status !== 'archived')
      )
  }

  get(worldId: WorldId): World | null {
    const id = requireWorldId(worldId, 'worlds.get')
    const row = this.selectById.get(id)
    return row === undefined ? null : worldFromRow(row)
  }

  require(worldId: WorldId): World {
    const world = this.get(worldId)
    if (world === null || world.status === 'deleted') {
      throw new StorageScopeError(`worlds.require: world "${String(worldId)}" does not exist`)
    }
    return world
  }

  registry(): WorldRegistry {
    const activeWorldId = this.readActiveWorldId()
    const worlds = this.list().map((world) => ({
      ...world,
      heroes: this.selectHeroesByWorld.all(world.id).map(heroFromRow)
    }))
    return parseStored(
      WorldRegistrySchema,
      { activeWorldId, worlds },
      'worlds.registry'
    )
  }

  getActive(): World | null {
    const activeWorldId = this.readActiveWorldId()
    if (activeWorldId === null) {
      return null
    }
    const world = this.get(activeWorldId)
    if (world === null) {
      throw new StorageCorruptionError(
        `worlds.getActive: activeWorldId "${activeWorldId}" is missing`
      )
    }
    if (world.status === 'archived' || world.status === 'deleted') {
      throw new StorageCorruptionError(
        `worlds.getActive: activeWorldId "${activeWorldId}" points at a ${world.status} world`
      )
    }
    return world
  }

  switchActive(worldId: WorldId): World {
    const id = requireWorldId(worldId, 'worlds.switchActive')
    const switchWorld = this.db.transaction((): World => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageScopeError(`worlds.switchActive: world "${id}" does not exist`)
      }
      const world = worldFromRow(row)
      if (world.status === 'deleted') {
        throw new StorageScopeError(`worlds.switchActive: world "${id}" is deleted`)
      }
      if (world.status === 'archived') {
        throw new StorageConflictError(`worlds.switchActive: world "${id}" is archived`)
      }
      if (world.status === 'ended') {
        throw new StorageConflictError(`worlds.switchActive: world "${id}" has ended`)
      }

      this.upsertSetting.run({
        key: ACTIVE_WORLD_SETTING_KEY,
        valueJson: serializeJson(id, 'worlds.switchActive activeWorldId'),
        updatedAt: new Date().toISOString()
      })
      return world
    })

    return switchWorld()
  }

  create(input: WorldCreateInput): World {
    const config = parseInput(WorldConfigSchema, input.config, 'worlds.create config')
    const now = new Date().toISOString()
    const shell =
      input.shell === undefined
        ? CampaignStateSchema.parse({
            status: 'active',
            stage: 'prologue',
            arcNumber: 1,
            milestones: [],
            deadline: { kind: 'milestones', remaining: 0 },
            ending: null,
            startedAt: now,
            lastSessionId: `session-${config.id}`.slice(0, 100)
          })
        : parseInput(CampaignStateSchema, input.shell, 'worlds.create shell')
    if (shell.status !== 'setup' && shell.status !== 'active') {
      throw new StorageValidationError(
        `worlds.create: new world shell must be setup or active, got "${shell.status}"`
      )
    }
    const activate = input.activate ?? false
    if (activate && shell.status !== 'active') {
      throw new StorageValidationError(
        'worlds.create: only an active world shell can be selected as active'
      )
    }

    const createWorld = this.db.transaction((): World => {
      if (this.selectById.get(config.id) !== undefined) {
        throw new StorageConflictError(`worlds.create: world "${config.id}" already exists`)
      }

      this.insertCampaign.run({
        id: config.id,
        name: config.name,
        status: shell.status,
        createdAt: now,
        updatedAt: now,
        worldConfigJson: serializeJson(config, 'worlds.create config'),
        hardcore: config.hardcore ? 1 : 0
      })
      this.insertCampaignState.run({
        campaignId: config.id,
        status: shell.status,
        stage: shell.stage,
        arcNumber: shell.arcNumber,
        milestonesJson: serializeJson(shell.milestones, 'worlds.create milestones'),
        deadlineJson: serializeJson(shell.deadline, 'worlds.create deadline'),
        endingJson:
          shell.ending === null ? null : serializeJson(shell.ending, 'worlds.create ending'),
        startedAt: shell.startedAt,
        lastSessionId: shell.lastSessionId,
        updatedAt: now
      })

      if (activate) {
        this.upsertSetting.run({
          key: ACTIVE_WORLD_SETTING_KEY,
          valueJson: serializeJson(config.id, 'worlds.create activeWorldId'),
          updatedAt: now
        })
      }

      const row = this.selectById.get(config.id)
      if (row === undefined) {
        throw new StorageError(`worlds.create: world "${config.id}" is missing after write`)
      }
      return worldFromRow(row)
    })

    return createWorld()
  }

  archive(worldId: WorldId): World {
    const id = requireWorldId(worldId, 'worlds.archive')
    const archiveWorld = this.db.transaction((): World => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageScopeError(`worlds.archive: world "${id}" does not exist`)
      }
      const world = worldFromRow(row)
      if (world.status === 'deleted') {
        throw new StorageScopeError(`worlds.archive: world "${id}" is deleted`)
      }
      if (world.status === 'ended') {
        throw new StorageConflictError(`worlds.archive: world "${id}" has ended`)
      }
      if (world.status === 'ending') {
        throw new StorageConflictError(`worlds.archive: world "${id}" is ending`)
      }
      if (world.status === 'archived') {
        return world
      }
      if (this.readActiveWorldId() === id) {
        throw new StorageConflictError(
          `worlds.archive: the active world "${id}" cannot be archived`
        )
      }

      const now = new Date().toISOString()
      this.setArchived.run({ id, archivedAt: now, updatedAt: now })
      const archived = this.selectById.get(id)
      if (archived === undefined) {
        throw new StorageError(`worlds.archive: world "${id}" is missing after write`)
      }
      return worldFromRow(archived)
    })

    return archiveWorld()
  }

  unarchive(worldId: WorldId): World {
    const id = requireWorldId(worldId, 'worlds.unarchive')
    const unarchiveWorld = this.db.transaction((): World => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageScopeError(`worlds.unarchive: world "${id}" does not exist`)
      }
      const world = worldFromRow(row)
      if (world.status === 'deleted') {
        throw new StorageScopeError(`worlds.unarchive: world "${id}" is deleted`)
      }
      if (world.archivedAt === null) {
        return world
      }

      const now = new Date().toISOString()
      this.setArchived.run({ id, archivedAt: null, updatedAt: now })
      const restored = this.selectById.get(id)
      if (restored === undefined) {
        throw new StorageError(`worlds.unarchive: world "${id}" is missing after write`)
      }
      return worldFromRow(restored)
    })

    return unarchiveWorld()
  }

  beginEnding(worldId: WorldId, ending: CampaignEnding): World {
    const id = requireWorldId(worldId, 'worlds.beginEnding')
    const parsedEnding = parseInput(
      CampaignEndingSchema,
      ending,
      'worlds.beginEnding ending'
    )

    const beginEnding = this.db.transaction((): World => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageScopeError(`worlds.beginEnding: world "${id}" does not exist`)
      }
      const world = worldFromRow(row)
      if (world.status === 'deleted') {
        throw new StorageScopeError(`worlds.beginEnding: world "${id}" is deleted`)
      }
      if (world.status === 'archived') {
        throw new StorageConflictError(`worlds.beginEnding: world "${id}" is archived`)
      }
      if (world.status === 'ending' || world.status === 'ended') {
        return world
      }
      if (parsedEnding.hardcore !== world.hardcore) {
        throw new StorageValidationError(
          `worlds.beginEnding: ending.hardcore does not match world "${id}"`
        )
      }

      const now = new Date().toISOString()
      this.beginEndingCampaign.run({ id, status: 'ending', updatedAt: now })
      const shell = this.beginEndingShell.run({
        campaignId: id,
        status: 'ending',
        endingJson: serializeJson(parsedEnding, 'worlds.beginEnding ending'),
        updatedAt: now
      })
      if (shell.changes === 0) {
        throw new StorageCorruptionError(
          `worlds.beginEnding: campaign_state for world "${id}" is missing`
        )
      }

      const updated = this.selectById.get(id)
      if (updated === undefined) {
        throw new StorageError(`worlds.beginEnding: world "${id}" is missing after write`)
      }
      return worldFromRow(updated)
    })

    return beginEnding()
  }

  finishEnded(
    worldId: WorldId,
    options: { archive?: boolean } = {}
  ): World {
    const id = requireWorldId(worldId, 'worlds.finishEnded')

    const finishEndedWorld = this.db.transaction((): World => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageScopeError(`worlds.finishEnded: world "${id}" does not exist`)
      }
      const world = worldFromRow(row)
      if (world.status === 'deleted') {
        throw new StorageScopeError(`worlds.finishEnded: world "${id}" is deleted`)
      }
      if (world.status === 'archived') {
        throw new StorageConflictError(`worlds.finishEnded: world "${id}" is archived`)
      }
      const now = new Date().toISOString()
      if (world.status === 'ended') {
        if (options.archive === true && world.archivedAt === null) {
          this.setArchived.run({ id, archivedAt: now, updatedAt: now })
          const archived = this.selectById.get(id)
          if (archived === undefined) {
            throw new StorageError(
              `worlds.finishEnded: world "${id}" is missing after write`
            )
          }
          return worldFromRow(archived)
        }
        return world
      }
      if (world.status !== 'ending') {
        throw new StorageConflictError(
          `worlds.finishEnded: world "${id}" is not ending`
        )
      }

      this.finishEndedCampaign.run({
        id,
        status: 'ended',
        endedAt: now,
        archivedAt: options.archive === true ? now : null,
        updatedAt: now
      })
      const shell = this.finishEndedShell.run({
        campaignId: id,
        status: 'ended',
        updatedAt: now
      })
      if (shell.changes === 0) {
        throw new StorageCorruptionError(
          `worlds.finishEnded: campaign_state for world "${id}" is missing`
        )
      }

      const updated = this.selectById.get(id)
      if (updated === undefined) {
        throw new StorageError(`worlds.finishEnded: world "${id}" is missing after write`)
      }
      return worldFromRow(updated)
    })

    return finishEndedWorld()
  }

  activateSuccessor(worldId: WorldId, heroId: HeroId): World {
    const id = requireWorldId(worldId, 'worlds.activateSuccessor')
    const heroIdValue = requireHeroId(heroId, 'worlds.activateSuccessor heroId')

    const activate = this.db.transaction((): World => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageScopeError(
          `worlds.activateSuccessor: world "${id}" does not exist`
        )
      }
      const world = worldFromRow(row)
      if (world.status === 'deleted') {
        throw new StorageScopeError(`worlds.activateSuccessor: world "${id}" is deleted`)
      }
      if (world.status === 'archived') {
        throw new StorageConflictError(
          `worlds.activateSuccessor: world "${id}" is archived`
        )
      }
      if (world.status === 'ended') {
        throw new StorageConflictError(
          `worlds.activateSuccessor: world "${id}" has ended`
        )
      }
      if (world.hardcore) {
        throw new StorageConflictError(
          `worlds.activateSuccessor: world "${id}" is hardcore`
        )
      }
      if (world.status !== 'ending' && world.status !== 'active') {
        throw new StorageConflictError(
          `worlds.activateSuccessor: world "${id}" is not ending or active`
        )
      }

      const heroRow = this.selectHeroRow.get(heroIdValue)
      if (heroRow === undefined || heroRow.world_id !== id) {
        throw new StorageScopeError(
          `worlds.activateSuccessor: hero "${heroIdValue}" does not belong to world "${id}"`
        )
      }
      const hero = heroFromRow(heroRow)
      if (hero.status === 'dead' || hero.status === 'archived') {
        throw new StorageConflictError(
          `worlds.activateSuccessor: hero "${heroIdValue}" cannot become active from status "${hero.status}"`
        )
      }
      if (
        world.status === 'active' &&
        hero.status === 'active' &&
        world.activeHeroId === heroIdValue
      ) {
        return world
      }

      const now = new Date().toISOString()
      this.demoteActiveHeroes.run(now, id, heroIdValue)
      this.activateHero.run({
        id: heroIdValue,
        status: 'active',
        diedAt: hero.diedAt ?? null,
        updatedAt: now
      })
      this.activateSuccessorCampaign.run({
        id,
        heroId: heroIdValue,
        status: 'active',
        updatedAt: now
      })
      const shell = this.activateSuccessorShell.run({
        campaignId: id,
        status: 'active',
        updatedAt: now
      })
      if (shell.changes === 0) {
        throw new StorageCorruptionError(
          `worlds.activateSuccessor: campaign_state for world "${id}" is missing`
        )
      }

      const updated = this.selectById.get(id)
      if (updated === undefined) {
        throw new StorageError(
          `worlds.activateSuccessor: world "${id}" is missing after write`
        )
      }
      return worldFromRow(updated)
    })

    return activate()
  }

  softDelete(worldId: WorldId, timestamps: WorldDeleteTimestamps): World {
    const id = requireWorldId(worldId, 'worlds.softDelete')
    const deletedAt = parseInput(
      IsoUtcSchema,
      timestamps.deletedAt,
      'worlds.softDelete deletedAt'
    )
    const purgeAfter = parseInput(
      IsoUtcSchema,
      timestamps.purgeAfter,
      'worlds.softDelete purgeAfter'
    )

    const softDeleteWorld = this.db.transaction((): World => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageScopeError(`worlds.softDelete: world "${id}" does not exist`)
      }
      const world = worldFromRow(row)
      if (world.status === 'deleted') {
        throw new StorageConflictError(`worlds.softDelete: world "${id}" is already deleted`)
      }
      if (!world.hardcore) {
        throw new StorageConflictError(
          `worlds.softDelete: world "${id}" is not hardcore`
        )
      }
      if (world.status !== 'ended') {
        throw new StorageConflictError(
          `worlds.softDelete: world "${id}" is not ended (status "${world.status}")`
        )
      }

      this.softDeleteCampaign.run({
        id,
        status: 'deleted',
        deletedAt,
        purgeAfter,
        updatedAt: deletedAt
      })
      const shell = this.softDeleteShell.run({
        campaignId: id,
        status: 'deleted',
        updatedAt: deletedAt
      })
      if (shell.changes === 0) {
        throw new StorageCorruptionError(
          `worlds.softDelete: campaign_state for world "${id}" is missing`
        )
      }
      this.replaceActiveWorld(id, deletedAt)

      const updated = this.selectById.get(id)
      if (updated === undefined) {
        throw new StorageError(
          `worlds.softDelete: world "${id}" is missing after write`
        )
      }
      return worldFromRow(updated)
    })

    return softDeleteWorld()
  }

  restore(worldId: WorldId, restoredAt: IsoUtc): World {
    const id = requireWorldId(worldId, 'worlds.restore')
    const at = parseInput(IsoUtcSchema, restoredAt, 'worlds.restore restoredAt')

    const restoreWorld = this.db.transaction((): World => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageScopeError(`worlds.restore: world "${id}" does not exist`)
      }
      const world = worldFromRow(row)
      if (world.status !== 'deleted') {
        throw new StorageConflictError(
          `worlds.restore: world "${id}" is not deleted (status "${world.status}")`
        )
      }

      this.restoreCampaign.run({ id, status: 'ended', updatedAt: at })
      const shell = this.restoreShell.run({
        campaignId: id,
        status: 'ended',
        updatedAt: at
      })
      if (shell.changes === 0) {
        throw new StorageCorruptionError(
          `worlds.restore: campaign_state for world "${id}" is missing`
        )
      }

      const updated = this.selectById.get(id)
      if (updated === undefined) {
        throw new StorageError(`worlds.restore: world "${id}" is missing after write`)
      }
      return worldFromRow(updated)
    })

    return restoreWorld()
  }

  listExpired(now: Date): World[] {
    if (Number.isNaN(now.getTime())) {
      throw new StorageValidationError('worlds.listExpired: invalid date')
    }
    const nowIso = now.toISOString()
    const fallbackCutoff = new Date(
      now.getTime() - WORLD_PURGE_GRACE_MS
    ).toISOString()
    return this.selectExpired
      .all(nowIso, fallbackCutoff)
      .map(worldFromRow)
      .filter((world) => world.status === 'deleted')
  }

  purgeWorld(worldId: WorldId): PurgeWorldResult {
    const id = requireWorldId(worldId, 'worlds.purgeWorld')

    const purge = this.db.transaction((): PurgeWorldResult => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        return { worldId: id, purged: false, counts: emptyPurgeCounts() }
      }
      const world = worldFromRow(row)
      if (world.status !== 'deleted') {
        throw new StorageConflictError(
          `worlds.purgeWorld: world "${id}" is not deleted (status "${world.status}")`
        )
      }

      const counts = this.deleteWorldRows(id)
      return { worldId: id, purged: counts.world > 0, counts }
    })

    return purge()
  }

  deleteWorld(worldId: WorldId): DeleteWorldResult {
    const id = requireWorldId(worldId, 'worlds.deleteWorld')

    const remove = this.db.transaction((): DeleteWorldResult => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        return { worldId: id, deleted: false, counts: emptyPurgeCounts() }
      }

      // Any state is deletable: active/setup/ending/ended/archived/deleted.
      // No soft-delete precondition and no backup, unlike the hardcore purge.
      const counts = this.deleteWorldRows(id)
      return { worldId: id, deleted: counts.world > 0, counts }
    })

    return remove()
  }

  /**
   * Shared transactional body for both hard deletes. The caller owns the
   * transaction and the state preconditions; this method only removes rows.
   */
  private deleteWorldRows(id: WorldId): PurgeWorldCounts {
    const counts = emptyPurgeCounts()
    const deleteBy = (table: string, column: string): number =>
      this.db
        .prepare(`DELETE FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(column)} = ?`)
        .run(id).changes

    // Order: revelation/knowledge rows, then companion/company/hero rows,
    // then world-only NPC rows. Secrets reference npcs, so they go first.
    counts.npcRevelations = this.db
      .prepare(
        `DELETE FROM hero_npc_revelations
         WHERE secret_id IN (SELECT id FROM npc_secrets WHERE campaign_id = ?)`
      )
      .run(id).changes
    counts.npcKnowledge = deleteBy('hero_npc_knowledge', 'world_id')
    counts.companions = deleteBy('companions', 'world_id')
    counts.companies = deleteBy('companies', 'world_id')

    counts.journal = deleteBy('journal', 'campaign_id')
    counts.quests = deleteBy('quests', 'campaign_id')
    counts.campaignFacts = deleteBy('campaign_facts', 'campaign_id')
    counts.sessionChronicles = deleteBy('session_chronicles', 'campaign_id')
    counts.memory = deleteBy('memory_records', 'campaign_id')
    counts.memoryProposals = deleteBy('memory_proposals', 'campaign_id')
    counts.memoryRevisions = deleteBy('memory_revisions', 'campaign_id')
    counts.heroes = deleteBy('heroes', 'world_id')

    counts.npcSecrets = deleteBy('npc_secrets', 'campaign_id')
    counts.npcs = deleteBy('npcs', 'campaign_id')

    counts.messages = deleteBy('chat_messages', 'campaign_id')
    counts.recaps = deleteBy('world_recaps', 'world_id')
    counts.events = deleteBy('events', 'campaign_id')
    counts.snapshots = deleteBy('snapshots', 'campaign_id')
    counts.combatResults = deleteBy('combat_results', 'campaign_id')
    counts.tradeMerchants = deleteBy('trade_merchants', 'campaign_id')
    counts.tradeOffers = deleteBy('trade_offers', 'campaign_id')
    counts.tradeLedger = deleteBy('trade_ledger', 'campaign_id')
    counts.inventoryLedger = deleteBy('inventory_ledger', 'campaign_id')
    counts.notifications = deleteBy('scheduled_notifications', 'campaign_id')
    counts.campaignState = deleteBy('campaign_state', 'campaign_id')

    this.replaceActiveWorld(id, new Date().toISOString())
    counts.world = deleteBy('campaigns', 'id')

    // The standalone FTS index must not retain purged memory tokens.
    rebuildMemoryFtsIndex(this.db)

    return counts
  }

  private replaceActiveWorld(deletedWorldId: WorldId, updatedAt: string): void {
    if (this.readActiveWorldId() !== deletedWorldId) {
      return
    }
    const fallback = this.selectFallbackActive.get(deletedWorldId)
    this.upsertSetting.run({
      key: ACTIVE_WORLD_SETTING_KEY,
      valueJson: serializeJson(fallback?.id ?? null, 'worlds.replaceActiveWorld'),
      updatedAt
    })
  }

  private readActiveWorldId(): WorldId | null {
    const row = this.selectSetting.get(ACTIVE_WORLD_SETTING_KEY)
    if (row === undefined) {
      return null
    }

    let value: unknown
    try {
      value = JSON.parse(row.value_json)
    } catch (cause) {
      throw new StorageCorruptionError(
        'settings("activeWorldId"): stored value is not valid JSON',
        { cause }
      )
    }
    if (value === null) {
      return null
    }

    const parsed = WorldIdSchema.safeParse(value)
    if (!parsed.success) {
      throw new StorageCorruptionError('settings("activeWorldId"): invalid world id')
    }
    return parsed.data
  }
}

// ---------------------------------------------------------------------------
// Heroes
// ---------------------------------------------------------------------------

interface InsertHeroParams {
  id: string
  worldId: string
  name: string
  gender: string
  status: string
  profileJson: string
  predecessorHeroId: string | null
  createdAt: string
  updatedAt: string
}

interface InsertCompanyParams {
  id: string
  worldId: string
  heroId: string
  name: string
  capacity: number
  status: string
  createdAt: string
  updatedAt: string
}

interface UpdateHeroStatusParams {
  id: string
  status: string
  diedAt: string | null
  updatedAt: string
}

interface UpdateWorldActiveHeroParams {
  worldId: string
  heroId: string | null
  updatedAt: string
}

interface WorldActiveHeroRow {
  active_hero_id: string | null
  status: string
  deleted_at: string | null
  archived_at: string | null
}

function heroProfileFromCreate(input: HeroCreateInput): ReturnType<typeof HeroProfileSchema.parse> {
  const levelFromClasses = input.classes.reduce((total, entry) => total + entry.level, 0)
  return HeroProfileSchema.parse({
    name: input.name,
    ...(input.portrait === undefined ? {} : { portrait: input.portrait }),
    species: input.species,
    background: input.background,
    level: Math.min(20, Math.max(1, levelFromClasses)),
    classes: input.classes,
    bio: input.bio
  })
}

export class SqliteHeroRepository implements HeroRepository {
  private readonly selectByWorld: Statement<[string], HeroRow>
  private readonly selectById: Statement<[string], HeroRow>
  private readonly selectWorldActive: Statement<[string], WorldActiveHeroRow>
  private readonly insertHero: Statement<[InsertHeroParams]>
  private readonly insertCompany: Statement<[InsertCompanyParams]>
  private readonly updateHeroStatusStatement: Statement<[UpdateHeroStatusParams]>
  private readonly demoteActive: Statement<[string, string, string]>
  private readonly setActiveHero: Statement<[UpdateWorldActiveHeroParams]>

  constructor(private readonly db: Database.Database) {
    this.selectByWorld = db.prepare<[string], HeroRow>(`
      SELECT id, world_id, name, gender, status, profile_json,
             predecessor_hero_id, created_at, updated_at, died_at
      FROM heroes
      WHERE world_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.selectById = db.prepare<[string], HeroRow>(`
      SELECT id, world_id, name, gender, status, profile_json,
             predecessor_hero_id, created_at, updated_at, died_at
      FROM heroes
      WHERE id = ?
    `)
    this.selectWorldActive = db.prepare<[string], WorldActiveHeroRow>(`
      SELECT active_hero_id, status, deleted_at, archived_at
      FROM campaigns
      WHERE id = ?
    `)
    this.insertHero = db.prepare<[InsertHeroParams]>(`
      INSERT INTO heroes (
        id, world_id, name, gender, status, profile_json,
        predecessor_hero_id, created_at, updated_at, died_at
      ) VALUES (
        @id, @worldId, @name, @gender, @status, @profileJson,
        @predecessorHeroId, @createdAt, @updatedAt, NULL
      )
    `)
    this.insertCompany = db.prepare<[InsertCompanyParams]>(`
      INSERT INTO companies (
        id, world_id, hero_id, name, capacity, status, created_at, updated_at
      ) VALUES (
        @id, @worldId, @heroId, @name, @capacity, @status, @createdAt, @updatedAt
      )
    `)
    this.updateHeroStatusStatement = db.prepare<[UpdateHeroStatusParams]>(`
      UPDATE heroes
      SET status = @status, died_at = @diedAt, updated_at = @updatedAt
      WHERE id = @id
    `)
    this.demoteActive = db.prepare<[string, string, string]>(`
      UPDATE heroes
      SET status = 'draft', updated_at = ?
      WHERE world_id = ? AND status = 'active' AND id <> ?
    `)
    this.setActiveHero = db.prepare<[UpdateWorldActiveHeroParams]>(`
      UPDATE campaigns
      SET active_hero_id = @heroId, updated_at = @updatedAt
      WHERE id = @worldId
    `)
  }

  list(worldId: WorldId): Hero[] {
    const id = requireWorldId(worldId, 'heroes.list')
    readWorldScope(this.db, id, 'heroes.list')
    return this.selectByWorld.all(id).map(heroFromRow)
  }

  get(worldId: WorldId, heroId: HeroId): Hero | null {
    const world = requireWorldId(worldId, 'heroes.get')
    const hero = requireHeroId(heroId, 'heroes.get')
    const row = this.selectById.get(hero)
    if (row === undefined) {
      return null
    }
    if (row.world_id !== world) {
      throw new StorageScopeError(
        `heroes.get: hero "${hero}" belongs to world "${row.world_id}", not "${world}"`
      )
    }
    return heroFromRow(row)
  }

  getActive(worldId: WorldId): Hero | null {
    const id = requireWorldId(worldId, 'heroes.getActive')
    const world = this.selectWorldActive.get(id)
    if (world === undefined) {
      throw new StorageScopeError(`heroes.getActive: world "${id}" does not exist`)
    }
    if (world.deleted_at !== null || world.status === 'deleted') {
      throw new StorageScopeError(`heroes.getActive: world "${id}" is deleted`)
    }
    if (world.active_hero_id === null || world.active_hero_id === '') {
      return null
    }

    const row = this.selectById.get(world.active_hero_id)
    if (row === undefined || row.world_id !== id) {
      throw new StorageCorruptionError(
        `heroes.getActive: active hero "${world.active_hero_id}" in world "${id}" is missing`
      )
    }
    if (row.status !== 'active') {
      throw new StorageCorruptionError(
        `heroes.getActive: active hero "${row.id}" has status "${row.status}"`
      )
    }
    return heroFromRow(row)
  }

  create(worldId: WorldId, input: HeroCreateRecordInput): Hero {
    const id = requireWorldId(worldId, 'heroes.create')
    const parsed = parseInput(
      HeroCreateInputSchema,
      {
        name: input.name,
        gender: input.gender,
        species: input.species,
        background: input.background,
        classes: input.classes,
        ...(input.portrait === undefined ? {} : { portrait: input.portrait }),
        bio: input.bio
      },
      'heroes.create'
    )
    const profile = heroProfileFromCreate(parsed)
    const predecessorHeroId =
      input.predecessorHeroId === undefined || input.predecessorHeroId === null
        ? null
        : requireHeroId(input.predecessorHeroId, 'heroes.create predecessorHeroId')
    const now = new Date().toISOString()
    const heroId = randomUUID()

    const createHero = this.db.transaction((): Hero => {
      assertWorldWritable(this.db, id, 'heroes.create')

      if (predecessorHeroId !== null) {
        const predecessor = this.selectById.get(predecessorHeroId)
        if (predecessor === undefined || predecessor.world_id !== id) {
          throw new StorageScopeError(
            `heroes.create: predecessor "${predecessorHeroId}" does not belong to world "${id}"`
          )
        }
      }

      this.insertHero.run({
        id: heroId,
        worldId: id,
        name: parsed.name,
        gender: parsed.gender,
        status: 'draft',
        profileJson: serializeJson(profile, 'heroes.create profile'),
        predecessorHeroId,
        createdAt: now,
        updatedAt: now
      })
      this.insertCompany.run({
        id: `company-${heroId}`,
        worldId: id,
        heroId,
        name: '',
        capacity: DEFAULT_COMPANY_CAPACITY,
        status: 'active',
        createdAt: now,
        updatedAt: now
      })

      const row = this.selectById.get(heroId)
      if (row === undefined) {
        throw new StorageError(`heroes.create: hero "${heroId}" is missing after write`)
      }
      return heroFromRow(row)
    })

    return createHero()
  }

  switchActive(worldId: WorldId, heroId: HeroId | null): Hero | null {
    const id = requireWorldId(worldId, 'heroes.switchActive')
    const targetId =
      heroId === null ? null : requireHeroId(heroId, 'heroes.switchActive heroId')
    const now = new Date().toISOString()

    const switchHero = this.db.transaction((): Hero | null => {
      const world = this.selectWorldActive.get(id)
      if (world === undefined) {
        throw new StorageScopeError(`heroes.switchActive: world "${id}" does not exist`)
      }
      if (world.deleted_at !== null || world.status === 'deleted') {
        throw new StorageScopeError(`heroes.switchActive: world "${id}" is deleted`)
      }
      if (world.archived_at !== null) {
        throw new StorageConflictError(`heroes.switchActive: world "${id}" is archived`)
      }
      if (world.status === 'ended') {
        throw new StorageConflictError(`heroes.switchActive: world "${id}" has ended`)
      }

      if (targetId === null) {
        this.demoteActive.run(now, id, '')
        this.setActiveHero.run({ worldId: id, heroId: null, updatedAt: now })
        return null
      }

      const target = this.selectById.get(targetId)
      if (target === undefined || target.world_id !== id) {
        throw new StorageScopeError(
          `heroes.switchActive: hero "${targetId}" does not belong to world "${id}"`
        )
      }
      if (target.status === 'dead' || target.status === 'archived') {
        throw new StorageConflictError(
          `heroes.switchActive: hero "${targetId}" cannot become active from status "${target.status}"`
        )
      }

      this.demoteActive.run(now, id, targetId)
      if (target.status !== 'active') {
        this.updateHeroStatusStatement.run({
          id: targetId,
          status: 'active',
          diedAt: target.died_at,
          updatedAt: now
        })
      }
      this.setActiveHero.run({ worldId: id, heroId: targetId, updatedAt: now })

      const row = this.selectById.get(targetId)
      if (row === undefined) {
        throw new StorageError(
          `heroes.switchActive: hero "${targetId}" is missing after write`
        )
      }
      return heroFromRow(row)
    })

    return switchHero()
  }

  updateStatus(worldId: WorldId, heroId: HeroId, status: HeroStatus): Hero {
    const id = requireWorldId(worldId, 'heroes.updateStatus')
    const heroIdValue = requireHeroId(heroId, 'heroes.updateStatus')
    const parsedStatus = parseInput(HeroStatusSchema, status, 'heroes.updateStatus status')
    if (parsedStatus === 'active') {
      throw new StorageValidationError(
        'heroes.updateStatus: use heroes.switchActive to make a hero active'
      )
    }

    const updateHero = this.db.transaction((): Hero => {
      const row = this.selectById.get(heroIdValue)
      if (row === undefined || row.world_id !== id) {
        throw new StorageScopeError(
          `heroes.updateStatus: hero "${heroIdValue}" does not belong to world "${id}"`
        )
      }

      const now = new Date().toISOString()
      const diedAt =
        parsedStatus === 'dead' ? (row.died_at ?? now) : row.died_at
      this.updateHeroStatusStatement.run({
        id: heroIdValue,
        status: parsedStatus,
        diedAt,
        updatedAt: now
      })

      const active = this.selectWorldActive.get(id)
      if (active?.active_hero_id === heroIdValue) {
        this.setActiveHero.run({ worldId: id, heroId: null, updatedAt: now })
      }

      const updated = this.selectById.get(heroIdValue)
      if (updated === undefined) {
        throw new StorageError(
          `heroes.updateStatus: hero "${heroIdValue}" is missing after write`
        )
      }
      return heroFromRow(updated)
    })

    return updateHero()
  }

  markDead(worldId: WorldId, heroId: HeroId): Hero {
    return this.updateStatus(worldId, heroId, 'dead')
  }

  archive(worldId: WorldId, heroId: HeroId): Hero {
    return this.updateStatus(worldId, heroId, 'archived')
  }

  delete(worldId: WorldId, heroId: HeroId): HeroDeleteResult {
    const id = requireWorldId(worldId, 'heroes.delete')
    const targetId = requireHeroId(heroId, 'heroes.delete')
    const now = new Date().toISOString()

    const remove = this.db.transaction((): HeroDeleteResult => {
      const world = this.selectWorldActive.get(id)
      if (world === undefined) {
        throw new StorageScopeError(`heroes.delete: world "${id}" does not exist`)
      }

      const row = this.selectById.get(targetId)
      if (row === undefined) {
        // Idempotent repeat. A stale pointer must still not survive a delete.
        if (world.active_hero_id === targetId) {
          this.setActiveHero.run({ worldId: id, heroId: null, updatedAt: now })
        }
        return {
          worldId: id,
          heroId: targetId,
          deleted: false,
          counts: emptyHeroDeleteCounts()
        }
      }
      if (row.world_id !== id) {
        throw new StorageScopeError(
          `heroes.delete: hero "${targetId}" belongs to world "${row.world_id}", not "${id}"`
        )
      }

      const counts = emptyHeroDeleteCounts()
      const deleteByHero = (table: string, extraColumn?: string): number =>
        this.db
          .prepare(
            `DELETE FROM ${quoteIdentifier(table)}
             WHERE hero_id = ?${extraColumn === undefined ? '' : ` AND ${quoteIdentifier(extraColumn)} = ?`}`
          )
          .run(...(extraColumn === undefined ? [targetId] : [targetId, id])).changes

      // Companion rows reference companies, and revelations reference secrets;
      // personal rows reference the hero. Delete children before the hero row.
      counts.npcRevelations = deleteByHero('hero_npc_revelations')
      counts.npcKnowledge = deleteByHero('hero_npc_knowledge', 'world_id')
      counts.companions = deleteByHero('companions', 'world_id')
      counts.companies = deleteByHero('companies', 'world_id')
      counts.journal = deleteByHero('journal', 'campaign_id')
      counts.quests = deleteByHero('quests', 'campaign_id')
      counts.campaignFacts = deleteByHero('campaign_facts', 'campaign_id')
      counts.sessionChronicles = deleteByHero('session_chronicles', 'campaign_id')
      counts.memory = deleteByHero('memory_records', 'campaign_id')
      counts.memoryProposals = deleteByHero('memory_proposals', 'campaign_id')
      counts.memoryRevisions = deleteByHero('memory_revisions', 'campaign_id')

      // Activity rows are attributed by a plain column, not a foreign key, so
      // a hero sheet or event log cannot survive the hero. World chat is not
      // hero-attributed and is deliberately untouched.
      counts.snapshots = this.db
        .prepare('DELETE FROM snapshots WHERE hero_id = ? AND campaign_id = ?')
        .run(targetId, id).changes
      counts.events = this.db
        .prepare('DELETE FROM events WHERE hero_id = ? AND campaign_id = ?')
        .run(targetId, id).changes

      if (world.active_hero_id === targetId) {
        this.setActiveHero.run({ worldId: id, heroId: null, updatedAt: now })
      }
      counts.hero = this.db
        .prepare('DELETE FROM heroes WHERE id = ? AND world_id = ?')
        .run(targetId, id).changes

      // The standalone FTS index must not retain deleted hero memory tokens.
      rebuildMemoryFtsIndex(this.db)

      return { worldId: id, heroId: targetId, deleted: counts.hero > 0, counts }
    })

    return remove()
  }
}

// ---------------------------------------------------------------------------
// Companies
// ---------------------------------------------------------------------------

interface WriteCompanyParams {
  id: string
  worldId: string
  heroId: string
  name: string
  capacity: number
  status: string
  updatedAt: string
}

interface UpdateCompanyParams {
  id: string
  name: string
  capacity: number
  status: string
  updatedAt: string
}

interface CountRow {
  count: number
}

export class SqliteCompanyRepository implements CompanyRepository {
  private readonly selectByWorld: Statement<[string], CompanyRow>
  private readonly selectByHero: Statement<[string], CompanyRow>
  private readonly insertCompany: Statement<[WriteCompanyParams]>
  private readonly updateCompany: Statement<[UpdateCompanyParams]>
  private readonly countActiveCompanions: Statement<[string], CountRow>

  constructor(private readonly db: Database.Database) {
    this.selectByWorld = db.prepare<[string], CompanyRow>(`
      SELECT id, world_id, hero_id, name, capacity, status, created_at, updated_at
      FROM companies
      WHERE world_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.selectByHero = db.prepare<[string], CompanyRow>(`
      SELECT id, world_id, hero_id, name, capacity, status, created_at, updated_at
      FROM companies
      WHERE hero_id = ?
    `)
    this.insertCompany = db.prepare<[WriteCompanyParams]>(`
      INSERT INTO companies (
        id, world_id, hero_id, name, capacity, status, created_at, updated_at
      ) VALUES (
        @id, @worldId, @heroId, @name, @capacity, @status, @updatedAt, @updatedAt
      )
    `)
    this.updateCompany = db.prepare<[UpdateCompanyParams]>(`
      UPDATE companies
      SET name = @name, capacity = @capacity, status = @status, updated_at = @updatedAt
      WHERE id = @id
    `)
    this.countActiveCompanions = db.prepare<[string], CountRow>(`
      SELECT count(*) AS count
      FROM companions
      WHERE company_id = ? AND status = 'active'
    `)
  }

  list(worldId: WorldId): HeroCompany[] {
    const id = requireWorldId(worldId, 'companies.list')
    readWorldScope(this.db, id, 'companies.list')
    return this.selectByWorld.all(id).map(companyFromRow)
  }

  get(scope: PersonalScopeInput): HeroCompany | null {
    const parsed = preparePersonalScope(this.db, scope, 'companies.get')
    const row = this.selectByHero.get(parsed.heroId)
    if (row === undefined) {
      return null
    }
    if (row.world_id !== parsed.worldId) {
      throw new StorageScopeError(
        `companies.get: company "${row.id}" belongs to world "${row.world_id}", not "${parsed.worldId}"`
      )
    }
    return companyFromRow(row)
  }

  ensure(scope: PersonalScopeInput, options: CompanyEnsureOptions = {}): HeroCompany {
    const parsed = preparePersonalScope(this.db, scope, 'companies.ensure')
    const name = options.name ?? ''
    const capacity = options.capacity ?? DEFAULT_COMPANY_CAPACITY
    validateCompanyName(name, 'companies.ensure')
    validateCapacity(capacity, 'companies.ensure')

    const ensureCompany = this.db.transaction((): HeroCompany => {
      const existing = this.selectByHero.get(parsed.heroId)
      if (existing !== undefined) {
        return companyFromRow(existing)
      }

      const now = new Date().toISOString()
      this.insertCompany.run({
        id: `company-${parsed.heroId}`,
        worldId: parsed.worldId,
        heroId: parsed.heroId,
        name,
        capacity,
        status: 'active',
        updatedAt: now
      })
      const row = this.selectByHero.get(parsed.heroId)
      if (row === undefined) {
        throw new StorageError(
          `companies.ensure: company for hero "${parsed.heroId}" is missing after write`
        )
      }
      return companyFromRow(row)
    })

    return ensureCompany()
  }

  update(scope: PersonalScopeInput, patch: CompanyUpdatePatch): HeroCompany {
    const parsed = preparePersonalScope(this.db, scope, 'companies.update')

    const updateCompany = this.db.transaction((): HeroCompany => {
      const row = this.selectByHero.get(parsed.heroId)
      if (row === undefined || row.world_id !== parsed.worldId) {
        throw new StorageScopeError(
          `companies.update: company for hero "${parsed.heroId}" does not exist in world "${parsed.worldId}"`
        )
      }

      const name = patch.name ?? row.name
      const capacity = patch.capacity ?? row.capacity
      const status =
        patch.status === undefined
          ? row.status
          : parseInput(CompanyStatusSchema, patch.status, 'companies.update status')
      validateCompanyName(name, 'companies.update')
      validateCapacity(capacity, 'companies.update')

      if (capacity < (this.countActiveCompanions.get(row.id)?.count ?? 0)) {
        throw new StorageConflictError(
          `companies.update: capacity ${capacity} is below the active companion count`
        )
      }

      this.updateCompany.run({
        id: row.id,
        name,
        capacity,
        status,
        updatedAt: new Date().toISOString()
      })
      const updated = this.selectByHero.get(parsed.heroId)
      if (updated === undefined) {
        throw new StorageError(
          `companies.update: company "${row.id}" is missing after write`
        )
      }
      return companyFromRow(updated)
    })

    return updateCompany()
  }
}

function validateCompanyName(name: string, context: string): void {
  if (name.length > 200) {
    throw new StorageValidationError(`${context}: name exceeds 200 characters`)
  }
}

function validateCapacity(capacity: number, context: string): void {
  if (!Number.isInteger(capacity) || capacity < 0 || capacity > 20) {
    throw new StorageValidationError(
      `${context}: capacity must be an integer between 0 and 20`
    )
  }
}

// ---------------------------------------------------------------------------
// Companions
// ---------------------------------------------------------------------------

interface InsertCompanionParams {
  id: string
  companyId: string
  heroId: string
  worldId: string
  templateId: string | null
  source: string
  status: string
  displayJson: string
  profileJson: string
  createdAt: string
  updatedAt: string
}

interface UpdateCompanionParams {
  id: string
  status: string
  displayJson: string
  profileJson: string
  updatedAt: string
}

export class SqliteCompanionRepository implements CompanionRepository {
  private readonly selectByHero: Statement<[string, string], CompanionRow>
  private readonly selectById: Statement<[string], CompanionRow>
  private readonly selectActiveByTemplate: Statement<[string, string], CompanionRow>
  private readonly countActiveByCompany: Statement<[string], CountRow>
  private readonly insertCompanion: Statement<[InsertCompanionParams]>
  private readonly updateCompanion: Statement<[UpdateCompanionParams]>
  private readonly selectCompanyByHero: Statement<[string], CompanyRow>
  private readonly insertCompany: Statement<[WriteCompanyParams]>

  constructor(private readonly db: Database.Database) {
    this.selectByHero = db.prepare<[string, string], CompanionRow>(`
      SELECT id, company_id, hero_id, world_id, template_id, source, status,
             display_json, profile_json, created_at, updated_at
      FROM companions
      WHERE hero_id = ? AND world_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.selectById = db.prepare<[string], CompanionRow>(`
      SELECT id, company_id, hero_id, world_id, template_id, source, status,
             display_json, profile_json, created_at, updated_at
      FROM companions
      WHERE id = ?
    `)
    this.selectActiveByTemplate = db.prepare<[string, string], CompanionRow>(`
      SELECT id, company_id, hero_id, world_id, template_id, source, status,
             display_json, profile_json, created_at, updated_at
      FROM companions
      WHERE hero_id = ? AND template_id = ? AND status = 'active'
      LIMIT 1
    `)
    this.countActiveByCompany = db.prepare<[string], CountRow>(`
      SELECT count(*) AS count
      FROM companions
      WHERE company_id = ? AND status = 'active'
    `)
    this.insertCompanion = db.prepare<[InsertCompanionParams]>(`
      INSERT INTO companions (
        id, company_id, hero_id, world_id, template_id, source, status,
        display_json, profile_json, created_at, updated_at
      ) VALUES (
        @id, @companyId, @heroId, @worldId, @templateId, @source, @status,
        @displayJson, @profileJson, @createdAt, @updatedAt
      )
    `)
    this.updateCompanion = db.prepare<[UpdateCompanionParams]>(`
      UPDATE companions
      SET status = @status, display_json = @displayJson,
          profile_json = @profileJson, updated_at = @updatedAt
      WHERE id = @id
    `)
    this.selectCompanyByHero = db.prepare<[string], CompanyRow>(`
      SELECT id, world_id, hero_id, name, capacity, status, created_at, updated_at
      FROM companies
      WHERE hero_id = ?
    `)
    this.insertCompany = db.prepare<[WriteCompanyParams]>(`
      INSERT INTO companies (
        id, world_id, hero_id, name, capacity, status, created_at, updated_at
      ) VALUES (
        @id, @worldId, @heroId, @name, @capacity, @status, @updatedAt, @updatedAt
      )
    `)
  }

  list(scope: PersonalScopeInput, options: CompanionListOptions = {}): CompanionRecord[] {
    const parsed = preparePersonalScope(this.db, scope, 'companions.list')
    const status =
      options.status === undefined
        ? undefined
        : parseInput(CompanionStatusSchema, options.status, 'companions.list status')
    return this.selectByHero
      .all(parsed.heroId, parsed.worldId)
      .map(companionFromRow)
      .filter((companion) => status === undefined || companion.status === status)
  }

  get(scope: PersonalScopeInput, companionId: string): CompanionRecord | null {
    const parsed = preparePersonalScope(this.db, scope, 'companions.get')
    const id = assertNonEmptyString(companionId, 'companions.get companionId')
    const row = this.selectById.get(id)
    if (row === undefined) {
      return null
    }
    if (row.hero_id !== parsed.heroId || row.world_id !== parsed.worldId) {
      throw new StorageScopeError(
        `companions.get: companion "${id}" belongs to hero "${row.hero_id}" in world "${row.world_id}"`
      )
    }
    return companionFromRow(row)
  }

  add(scope: PersonalScopeInput, input: CompanionAddInput): CompanionRecord {
    const parsed = preparePersonalScope(this.db, scope, 'companions.add')
    const name = assertNonEmptyString(input.name, 'companions.add name')
    if (name.length > 200) {
      throw new StorageValidationError('companions.add: name exceeds 200 characters')
    }
    const id = assertNonEmptyString(input.id ?? randomUUID(), 'companions.add id')
    if (id.length > 100) {
      throw new StorageValidationError('companions.add: id exceeds 100 characters')
    }
    const templateId = input.templateId ?? null
    if (templateId !== null) {
      assertNonEmptyString(templateId, 'companions.add templateId')
      if (templateId.length > 100) {
        throw new StorageValidationError(
          'companions.add: templateId exceeds 100 characters'
        )
      }
    }
    const source =
      input.source === undefined
        ? 'player'
        : parseInput(CompanionSourceSchema, input.source, 'companions.add source')
    const status =
      input.status === undefined
        ? 'active'
        : parseInput(CompanionStatusSchema, input.status, 'companions.add status')
    const profile = parseInput(
      PAYLOAD_SCHEMA,
      input.profile ?? {},
      'companions.add profile'
    )

    const addCompanion = this.db.transaction((): CompanionRecord => {
      const existing = this.selectById.get(id)
      if (existing !== undefined) {
        if (existing.hero_id !== parsed.heroId || existing.world_id !== parsed.worldId) {
          throw new StorageScopeError(
            `companions.add: companion id "${id}" is already owned by another hero`
          )
        }
        return companionFromRow(existing)
      }

      let company = this.selectCompanyByHero.get(parsed.heroId)
      if (company === undefined) {
        const now = new Date().toISOString()
        this.insertCompany.run({
          id: `company-${parsed.heroId}`,
          worldId: parsed.worldId,
          heroId: parsed.heroId,
          name: '',
          capacity: DEFAULT_COMPANY_CAPACITY,
          status: 'active',
          updatedAt: now
        })
        company = this.selectCompanyByHero.get(parsed.heroId)
        if (company === undefined) {
          throw new StorageError(
            `companions.add: company for hero "${parsed.heroId}" is missing after write`
          )
        }
      }
      if (company.world_id !== parsed.worldId) {
        throw new StorageScopeError(
          `companions.add: company "${company.id}" belongs to another world`
        )
      }

      if (status === 'active' && templateId !== null) {
        const duplicate = this.selectActiveByTemplate.get(parsed.heroId, templateId)
        if (duplicate !== undefined) {
          throw new StorageConflictError(
            `companions.add: active companion with template "${templateId}" already exists`
          )
        }
      }
      if (status === 'active') {
        const activeCount = this.countActiveByCompany.get(company.id)?.count ?? 0
        if (activeCount >= company.capacity) {
          throw new StorageConflictError(
            `companions.add: company "${company.id}" is full (${activeCount}/${company.capacity})`
          )
        }
      }

      const now = new Date().toISOString()
      this.insertCompanion.run({
        id,
        companyId: company.id,
        heroId: parsed.heroId,
        worldId: parsed.worldId,
        templateId,
        source,
        status,
        displayJson: serializeJson({ name }, 'companions.add display'),
        profileJson: serializeJson(profile, 'companions.add profile'),
        createdAt: now,
        updatedAt: now
      })

      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageError(`companions.add: companion "${id}" is missing after write`)
      }
      return companionFromRow(row)
    })

    return addCompanion()
  }

  update(
    scope: PersonalScopeInput,
    companionId: string,
    patch: CompanionUpdatePatch
  ): CompanionRecord {
    const parsed = preparePersonalScope(this.db, scope, 'companions.update')
    const id = assertNonEmptyString(companionId, 'companions.update companionId')

    const updateCompanion = this.db.transaction((): CompanionRecord => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        throw new StorageScopeError(`companions.update: companion "${id}" does not exist`)
      }
      if (row.hero_id !== parsed.heroId || row.world_id !== parsed.worldId) {
        throw new StorageScopeError(
          `companions.update: companion "${id}" belongs to another hero or world`
        )
      }

      const existing = companionFromRow(row)
      const status =
        patch.status === undefined
          ? existing.status
          : parseInput(CompanionStatusSchema, patch.status, 'companions.update status')
      const name =
        patch.name === undefined
          ? existing.name
          : assertNonEmptyString(patch.name, 'companions.update name')
      if (name.length > 200) {
        throw new StorageValidationError(
          'companions.update: name exceeds 200 characters'
        )
      }
      const profile =
        patch.profile === undefined
          ? existing.profile
          : parseInput(PAYLOAD_SCHEMA, patch.profile, 'companions.update profile')

      if (existing.status !== 'active' && status === 'active') {
        const company = this.selectCompanyByHero.get(parsed.heroId)
        if (company === undefined) {
          throw new StorageScopeError(
            `companions.update: company for hero "${parsed.heroId}" does not exist`
          )
        }
        const activeCount = this.countActiveByCompany.get(company.id)?.count ?? 0
        if (activeCount >= company.capacity) {
          throw new StorageConflictError(
            `companions.update: company "${company.id}" is full (${activeCount}/${company.capacity})`
          )
        }
      }

      this.updateCompanion.run({
        id,
        status,
        displayJson: serializeJson({ name }, 'companions.update display'),
        profileJson: serializeJson(profile, 'companions.update profile'),
        updatedAt: new Date().toISOString()
      })
      const updated = this.selectById.get(id)
      if (updated === undefined) {
        throw new StorageError(
          `companions.update: companion "${id}" is missing after write`
        )
      }
      return companionFromRow(updated)
    })

    return updateCompanion()
  }
}

// ---------------------------------------------------------------------------
// Personal knowledge: journal, quests, facts, memory, NPC knowledge
// ---------------------------------------------------------------------------

interface ScopedJournalRow {
  id: string
  campaign_id: string
  hero_id: string
  origin_hero_id: string | null
  title: string
  body: string
  important: number
  tags_json: string
  session_id: string | null
  created_at: string
  stable_key: string | null
  source: string
  visibility: string
  importance: number
  status: string
  revision: number
  updated_at: string | null
}

interface InsertScopedJournalParams {
  id: string
  campaignId: string
  heroId: string
  originHeroId: string | null
  title: string
  body: string
  important: number
  tagsJson: string
  sessionId: string | null
  createdAt: string
  stableKey: string | null
  source: string
  visibility: string
  importance: number
  status: string
  updatedAt: string
}

function scopedJournalFromRow(row: ScopedJournalRow): ScopedJournalEntry {
  const base = parseStored(
    JournalEntrySchema,
    {
      id: row.id,
      title: row.title,
      body: row.body,
      important: readBooleanColumn(row.important, `journal(${row.id}).important`),
      tags: parseStoredJson(STRING_ARRAY_SCHEMA, row.tags_json, `journal(${row.id}).tags_json`),
      ...(row.session_id === null ? {} : { sessionId: row.session_id }),
      createdAt: row.created_at
    },
    `journal(${row.id})`
  )
  const entry = {
    ...base,
    worldId: row.campaign_id,
    heroId: row.hero_id,
    originHeroId: row.origin_hero_id,
    stableKey: row.stable_key,
    source: parseStored(MemorySourceSchema, row.source, `journal(${row.id}).source`),
    visibility: parseStored(
      MemoryVisibilitySchema,
      row.visibility,
      `journal(${row.id}).visibility`
    ),
    status: parseStored(RecordStatusSchema, row.status, `journal(${row.id}).status`),
    importance: parseStored(
      ImportanceSchema,
      row.importance,
      `journal(${row.id}).importance`
    ),
    revision: readPositiveIntegerColumn(row.revision, `journal(${row.id}).revision`),
    updatedAt: row.updated_at ?? row.created_at
  }
  return entry
}

export class SqlitePersonalJournalRepository implements PersonalJournalRepository {
  private readonly selectByHero: Statement<[string], ScopedJournalRow>
  private readonly selectById: Statement<[string], ScopedJournalRow>
  private readonly selectByStableKey: Statement<[string, string], ScopedJournalRow>
  private readonly insertEntry: Statement<[InsertScopedJournalParams]>
  private readonly deleteById: Statement<[string]>
  private readonly updateImportant: Statement<
    [{ id: string; important: number; importance: number; updatedAt: string }]
  >

  constructor(private readonly db: Database.Database) {
    this.selectByHero = db.prepare<[string], ScopedJournalRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, title, body, important,
             tags_json, session_id, created_at, stable_key, source, visibility,
             importance, status, revision, updated_at
      FROM journal
      WHERE hero_id = ?
      ORDER BY created_at DESC, rowid DESC
    `)
    this.selectById = db.prepare<[string], ScopedJournalRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, title, body, important,
             tags_json, session_id, created_at, stable_key, source, visibility,
             importance, status, revision, updated_at
      FROM journal
      WHERE id = ?
    `)
    this.selectByStableKey = db.prepare<[string, string], ScopedJournalRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, title, body, important,
             tags_json, session_id, created_at, stable_key, source, visibility,
             importance, status, revision, updated_at
      FROM journal
      WHERE hero_id = ? AND stable_key = ?
    `)
    this.insertEntry = db.prepare<[InsertScopedJournalParams]>(`
      INSERT INTO journal (
        id, campaign_id, hero_id, origin_hero_id, title, body, important,
        tags_json, session_id, created_at, stable_key, source, visibility,
        importance, status, revision, locked_fields_json, deleted_by_player,
        origin_directive_id, updated_at
      ) VALUES (
        @id, @campaignId, @heroId, @originHeroId, @title, @body, @important,
        @tagsJson, @sessionId, @createdAt, @stableKey, @source, @visibility,
        @importance, @status, 1, '[]', 0, NULL, @updatedAt
      )
    `)
    this.deleteById = db.prepare<[string]>('DELETE FROM journal WHERE id = ?')
    this.updateImportant = db.prepare(`
      UPDATE journal
      SET important = @important, importance = @importance,
          revision = revision + 1, updated_at = @updatedAt
      WHERE id = @id
    `)
  }

  list(
    scope: PersonalScopeInput,
    options: PersonalJournalListOptions = {}
  ): ScopedJournalEntry[] {
    const parsed = preparePersonalScope(this.db, scope, 'personalJournal.list')
    const includeArchived = options.includeArchived ?? false
    const includeDeleted = options.includeDeleted ?? false
    if (options.sessionId !== undefined) {
      assertNonEmptyString(options.sessionId, 'personalJournal.list sessionId')
    }

    return this.selectByHero
      .all(parsed.heroId)
      .map(scopedJournalFromRow)
      .filter((entry) => {
        if (entry.worldId !== parsed.worldId) {
          return false
        }
        if (!includeDeleted && entry.status === 'deleted') {
          return false
        }
        if (!includeArchived && entry.status === 'archived') {
          return false
        }
        return options.sessionId === undefined || entry.sessionId === options.sessionId
      })
  }

  get(scope: PersonalScopeInput, entryId: string): ScopedJournalEntry | null {
    const parsed = preparePersonalScope(this.db, scope, 'personalJournal.get')
    const id = assertNonEmptyString(entryId, 'personalJournal.get entryId')
    const row = this.selectById.get(id)
    if (row === undefined) {
      return null
    }
    if (row.hero_id !== parsed.heroId || row.campaign_id !== parsed.worldId) {
      throw new StorageScopeError(
        `personalJournal.get: entry "${id}" belongs to hero "${row.hero_id}" in world "${row.campaign_id}"`
      )
    }
    return scopedJournalFromRow(row)
  }

  add(scope: PersonalScopeInput, input: PersonalJournalInput): ScopedJournalEntry {
    const parsedScope = preparePersonalScope(this.db, scope, 'personalJournal.add')
    const base = parseInput(
      JournalEntryInputSchema,
      {
        title: input.title,
        body: input.body,
        important: input.important,
        tags: input.tags,
        ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId })
      },
      'personalJournal.add'
    )
    const stableKey =
      input.stableKey === undefined || input.stableKey === null
        ? null
        : parseInput(MemoryStableKeySchema, input.stableKey, 'personalJournal.add stableKey')
    const source = parseInput(
      MemorySourceSchema,
      input.source ?? 'player',
      'personalJournal.add source'
    )
    const visibility = parseInput(
      MemoryVisibilitySchema,
      input.visibility ?? 'player',
      'personalJournal.add visibility'
    )
    const status = parseInput(
      RecordStatusSchema,
      input.status ?? 'active',
      'personalJournal.add status'
    )
    const importance = parseInput(
      ImportanceSchema,
      input.importance ?? (base.important ? 4 : 0),
      'personalJournal.add importance'
    )
    if (stableKey !== null && this.selectByStableKey.get(parsedScope.heroId, stableKey) !== undefined) {
      throw new StorageConflictError(
        `personalJournal.add: stableKey "${stableKey}" already exists for hero "${parsedScope.heroId}"`
      )
    }

    const id = randomUUID()
    const now = new Date().toISOString()
    this.insertEntry.run({
      id,
      campaignId: parsedScope.worldId,
      heroId: parsedScope.heroId,
      originHeroId: parsedScope.originHeroId,
      title: base.title,
      body: base.body,
      important: base.important ? 1 : 0,
      tagsJson: serializeJson(base.tags, `personalJournal.add(${id}).tags`),
      sessionId: base.sessionId ?? null,
      createdAt: now,
      stableKey,
      source,
      visibility,
      importance,
      status,
      updatedAt: now
    })

    const row = this.selectById.get(id)
    if (row === undefined) {
      throw new StorageError(`personalJournal.add: entry "${id}" is missing after write`)
    }
    return scopedJournalFromRow(row)
  }

  setImportant(
    scope: PersonalScopeInput,
    entryId: string,
    important: boolean
  ): ScopedJournalEntry {
    const parsedScope = preparePersonalScope(
      this.db,
      scope,
      'personalJournal.setImportant'
    )
    const id = assertNonEmptyString(entryId, 'personalJournal.setImportant entryId')
    const row = this.selectById.get(id)
    if (
      row === undefined ||
      row.hero_id !== parsedScope.heroId ||
      row.campaign_id !== parsedScope.worldId
    ) {
      throw new StorageScopeError(
        `personalJournal.setImportant: entry "${id}" does not belong to hero "${parsedScope.heroId}"`
      )
    }

    this.updateImportant.run({
      id,
      important: important ? 1 : 0,
      importance: important ? 4 : 0,
      updatedAt: new Date().toISOString()
    })

    const updated = this.selectById.get(id)
    if (updated === undefined) {
      throw new StorageError(
        `personalJournal.setImportant: entry "${id}" is missing after write`
      )
    }
    return scopedJournalFromRow(updated)
  }

  delete(
    scope: PersonalScopeInput,
    entryId: string,
    options: { allowLegacy?: boolean } = {}
  ): boolean {
    const parsedScope = preparePersonalScope(this.db, scope, 'personalJournal.delete')
    const id = assertNonEmptyString(entryId, 'personalJournal.delete entryId')
    const allowLegacy = options.allowLegacy === true

    const remove = this.db.transaction((): boolean => {
      const row = this.selectById.get(id)
      if (row === undefined) {
        if (allowLegacy) {
          return false
        }
        throw new StorageScopeError(
          `personalJournal.delete: entry "${id}" does not exist in hero "${parsedScope.heroId}"`
        )
      }

      const owned =
        row.hero_id === parsedScope.heroId && row.campaign_id === parsedScope.worldId
      const legacyRow =
        row.hero_id === LEGACY_HERO_ID && row.campaign_id === LEGACY_CAMPAIGN_ID
      if (!owned && !(allowLegacy && legacyRow)) {
        throw new StorageScopeError(
          `personalJournal.delete: entry "${id}" belongs to hero "${row.hero_id}" in world "${row.campaign_id}"`
        )
      }

      const changes = this.deleteById.run(id).changes
      if (changes !== 1) {
        throw new StorageError(
          `personalJournal.delete: entry "${id}" was not removed`
        )
      }
      return true
    })

    return remove()
  }
}

// ---------------------------------------------------------------------------
// Quests
// ---------------------------------------------------------------------------

interface QuestRow {
  id: string
  campaign_id: string
  hero_id: string
  origin_hero_id: string | null
  stable_key: string
  title: string
  body: string
  quest_status: string
  importance: number
  session_id: string | null
  visibility: string
  source: string
  status: string
  revision: number
  created_at: string
  updated_at: string
}

interface WriteQuestParams {
  id: string
  campaignId: string
  heroId: string
  originHeroId: string | null
  stableKey: string
  title: string
  body: string
  questStatus: string
  importance: number
  sessionId: string | null
  visibility: string
  source: string
  status: string
  revision: number
  createdAt: string
  updatedAt: string
}

function questFromRow(row: QuestRow): QuestRecord {
  const quest: QuestRecord = {
    id: row.id,
    worldId: row.campaign_id,
    heroId: row.hero_id,
    originHeroId: row.origin_hero_id,
    stableKey: parseStored(MemoryStableKeySchema, row.stable_key, `quests(${row.id}).stable_key`),
    title: row.title,
    body: row.body,
    questStatus: parseStored(
      QuestStatusSchema,
      row.quest_status,
      `quests(${row.id}).quest_status`
    ),
    importance: parseStored(ImportanceSchema, row.importance, `quests(${row.id}).importance`),
    ...(row.session_id === null ? {} : { sessionId: row.session_id }),
    visibility: parseStored(
      MemoryVisibilitySchema,
      row.visibility,
      `quests(${row.id}).visibility`
    ),
    source: parseStored(MemorySourceSchema, row.source, `quests(${row.id}).source`),
    status: parseStored(RecordStatusSchema, row.status, `quests(${row.id}).status`),
    revision: readPositiveIntegerColumn(row.revision, `quests(${row.id}).revision`),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
  return quest
}

export class SqliteQuestRepository implements QuestRepository {
  private readonly selectByHero: Statement<[string], QuestRow>
  private readonly selectById: Statement<[string], QuestRow>
  private readonly selectByStableKey: Statement<[string, string], QuestRow>
  private readonly insertQuest: Statement<[WriteQuestParams]>
  private readonly updateQuest: Statement<[WriteQuestParams]>

  constructor(private readonly db: Database.Database) {
    this.selectByHero = db.prepare<[string], QuestRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, stable_key, title, body,
             quest_status, importance, session_id, visibility, source, status,
             revision, created_at, updated_at
      FROM quests
      WHERE hero_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.selectById = db.prepare<[string], QuestRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, stable_key, title, body,
             quest_status, importance, session_id, visibility, source, status,
             revision, created_at, updated_at
      FROM quests
      WHERE id = ?
    `)
    this.selectByStableKey = db.prepare<[string, string], QuestRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, stable_key, title, body,
             quest_status, importance, session_id, visibility, source, status,
             revision, created_at, updated_at
      FROM quests
      WHERE hero_id = ? AND stable_key = ?
    `)
    this.insertQuest = db.prepare<[WriteQuestParams]>(`
      INSERT INTO quests (
        id, campaign_id, hero_id, origin_hero_id, stable_key, title, body,
        quest_status, importance, session_id, visibility, source, status,
        revision, created_at, updated_at
      ) VALUES (
        @id, @campaignId, @heroId, @originHeroId, @stableKey, @title, @body,
        @questStatus, @importance, @sessionId, @visibility, @source, @status,
        @revision, @createdAt, @updatedAt
      )
    `)
    this.updateQuest = db.prepare<[WriteQuestParams]>(`
      UPDATE quests SET
        stable_key = @stableKey,
        title = @title,
        body = @body,
        quest_status = @questStatus,
        importance = @importance,
        session_id = @sessionId,
        visibility = @visibility,
        source = @source,
        status = @status,
        revision = @revision,
        updated_at = @updatedAt
      WHERE id = @id
    `)
  }

  list(scope: PersonalScopeInput, options: QuestListOptions = {}): QuestRecord[] {
    const parsed = preparePersonalScope(this.db, scope, 'quests.list')
    const includeArchived = options.includeArchived ?? false
    const includeDeleted = options.includeDeleted ?? false
    const questStatus =
      options.questStatus === undefined
        ? undefined
        : parseInput(QuestStatusSchema, options.questStatus, 'quests.list questStatus')

    return this.selectByHero
      .all(parsed.heroId)
      .map(questFromRow)
      .filter((quest) => {
        if (quest.worldId !== parsed.worldId) {
          return false
        }
        if (!includeDeleted && quest.status === 'deleted') {
          return false
        }
        if (!includeArchived && quest.status === 'archived') {
          return false
        }
        return questStatus === undefined || quest.questStatus === questStatus
      })
  }

  get(scope: PersonalScopeInput, questId: string): QuestRecord | null {
    const parsed = preparePersonalScope(this.db, scope, 'quests.get')
    const id = assertNonEmptyString(questId, 'quests.get questId')
    const row = this.selectById.get(id)
    if (row === undefined) {
      return null
    }
    if (row.hero_id !== parsed.heroId || row.campaign_id !== parsed.worldId) {
      throw new StorageScopeError(
        `quests.get: quest "${id}" belongs to hero "${row.hero_id}" in world "${row.campaign_id}"`
      )
    }
    return questFromRow(row)
  }

  upsert(scope: PersonalScopeInput, input: QuestWriteInput): QuestRecord {
    const parsedScope = preparePersonalScope(this.db, scope, 'quests.upsert')
    const stableKey = parseInput(
      MemoryStableKeySchema,
      input.stableKey,
      'quests.upsert stableKey'
    )
    const title = assertNonEmptyString(input.title, 'quests.upsert title')
    if (title.length > 200) {
      throw new StorageValidationError('quests.upsert: title exceeds 200 characters')
    }
    const body = input.body ?? ''
    if (body.length > 20_000) {
      throw new StorageValidationError('quests.upsert: body exceeds 20000 characters')
    }
    const questStatus = parseInput(
      QuestStatusSchema,
      input.questStatus ?? 'active',
      'quests.upsert questStatus'
    )
    const importance = parseInput(
      ImportanceSchema,
      input.importance ?? 0,
      'quests.upsert importance'
    )
    const sessionId =
      input.sessionId === undefined
        ? null
        : assertNonEmptyString(input.sessionId, 'quests.upsert sessionId')
    if (sessionId !== null && sessionId.length > 100) {
      throw new StorageValidationError('quests.upsert: sessionId exceeds 100 characters')
    }
    const visibility = parseInput(
      MemoryVisibilitySchema,
      input.visibility ?? 'player',
      'quests.upsert visibility'
    )
    const source = parseInput(
      MemorySourceSchema,
      input.source ?? 'player',
      'quests.upsert source'
    )
    const status = parseInput(
      RecordStatusSchema,
      input.status ?? 'active',
      'quests.upsert status'
    )

    const existing =
      input.id === undefined ? undefined : this.selectById.get(input.id)
    if (
      existing !== undefined &&
      (existing.hero_id !== parsedScope.heroId || existing.campaign_id !== parsedScope.worldId)
    ) {
      throw new StorageScopeError(
        `quests.upsert: quest "${existing.id}" belongs to another hero or world`
      )
    }
    const conflicting = this.selectByStableKey.get(parsedScope.heroId, stableKey)
    if (conflicting !== undefined && conflicting.id !== existing?.id) {
      throw new StorageConflictError(
        `quests.upsert: stableKey "${stableKey}" already exists for hero "${parsedScope.heroId}"`
      )
    }

    const id = existing?.id ?? input.id ?? randomUUID()
    const now = new Date().toISOString()
    const revision = input.revision ?? (existing === undefined ? 1 : existing.revision + 1)
    if (!Number.isInteger(revision) || revision < 1) {
      throw new StorageValidationError('quests.upsert: revision must be a positive integer')
    }

    const params: WriteQuestParams = {
      id,
      campaignId: parsedScope.worldId,
      heroId: parsedScope.heroId,
      originHeroId: existing?.origin_hero_id ?? parsedScope.originHeroId,
      stableKey,
      title,
      body,
      questStatus,
      importance,
      sessionId,
      visibility,
      source,
      status,
      revision,
      createdAt: existing?.created_at ?? now,
      updatedAt: now
    }
    if (existing === undefined) {
      this.insertQuest.run(params)
    } else {
      this.updateQuest.run(params)
    }

    const row = this.selectById.get(id)
    if (row === undefined) {
      throw new StorageError(`quests.upsert: quest "${id}" is missing after write`)
    }
    return questFromRow(row)
  }
}

// ---------------------------------------------------------------------------
// Campaign facts
// ---------------------------------------------------------------------------

interface CampaignFactRow {
  id: string
  campaign_id: string
  hero_id: string
  origin_hero_id: string | null
  stable_key: string
  kind: string
  subject_key: string
  predicate: string
  value: string
  object_key: string | null
  thread_status: string | null
  visibility: string
  source: string
  status: string
  importance: number
  revision: number
  created_at: string
  updated_at: string
}

interface WriteCampaignFactParams {
  id: string
  campaignId: string
  heroId: string
  originHeroId: string | null
  stableKey: string
  kind: string
  subjectKey: string
  predicate: string
  value: string
  objectKey: string | null
  threadStatus: string | null
  visibility: string
  source: string
  status: string
  importance: number
  revision: number
  createdAt: string
  updatedAt: string
}

function campaignFactFromRow(row: CampaignFactRow): CampaignFactRecord {
  const fact: CampaignFactRecord = {
    id: row.id,
    worldId: row.campaign_id,
    heroId: row.hero_id,
    originHeroId: row.origin_hero_id,
    stableKey: parseStored(
      MemoryStableKeySchema,
      row.stable_key,
      `campaign_facts(${row.id}).stable_key`
    ),
    kind: parseStored(FactKindSchema, row.kind, `campaign_facts(${row.id}).kind`),
    subjectKey: row.subject_key,
    predicate: row.predicate,
    value: row.value,
    objectKey: row.object_key,
    threadStatus: row.thread_status,
    visibility: parseStored(
      MemoryVisibilitySchema,
      row.visibility,
      `campaign_facts(${row.id}).visibility`
    ),
    source: parseStored(
      MemorySourceSchema,
      row.source,
      `campaign_facts(${row.id}).source`
    ),
    status: parseStored(RecordStatusSchema, row.status, `campaign_facts(${row.id}).status`),
    importance: parseStored(
      ImportanceSchema,
      row.importance,
      `campaign_facts(${row.id}).importance`
    ),
    revision: readPositiveIntegerColumn(
      row.revision,
      `campaign_facts(${row.id}).revision`
    ),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
  return fact
}

export class SqliteCampaignFactRepository implements CampaignFactRepository {
  private readonly selectByHero: Statement<[string], CampaignFactRow>
  private readonly selectById: Statement<[string], CampaignFactRow>
  private readonly selectByStableKey: Statement<[string, string], CampaignFactRow>
  private readonly insertFact: Statement<[WriteCampaignFactParams]>
  private readonly updateFact: Statement<[WriteCampaignFactParams]>

  constructor(private readonly db: Database.Database) {
    this.selectByHero = db.prepare<[string], CampaignFactRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, stable_key, kind,
             subject_key, predicate, value, object_key, thread_status,
             visibility, source, status, importance, revision, created_at,
             updated_at
      FROM campaign_facts
      WHERE hero_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.selectById = db.prepare<[string], CampaignFactRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, stable_key, kind,
             subject_key, predicate, value, object_key, thread_status,
             visibility, source, status, importance, revision, created_at,
             updated_at
      FROM campaign_facts
      WHERE id = ?
    `)
    this.selectByStableKey = db.prepare<[string, string], CampaignFactRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, stable_key, kind,
             subject_key, predicate, value, object_key, thread_status,
             visibility, source, status, importance, revision, created_at,
             updated_at
      FROM campaign_facts
      WHERE hero_id = ? AND stable_key = ?
    `)
    this.insertFact = db.prepare<[WriteCampaignFactParams]>(`
      INSERT INTO campaign_facts (
        id, campaign_id, hero_id, origin_hero_id, stable_key, kind, subject_key,
        predicate, value, object_key, thread_status, visibility, source, status,
        importance, revision, created_at, updated_at
      ) VALUES (
        @id, @campaignId, @heroId, @originHeroId, @stableKey, @kind, @subjectKey,
        @predicate, @value, @objectKey, @threadStatus, @visibility, @source,
        @status, @importance, @revision, @createdAt, @updatedAt
      )
    `)
    this.updateFact = db.prepare<[WriteCampaignFactParams]>(`
      UPDATE campaign_facts SET
        stable_key = @stableKey,
        kind = @kind,
        subject_key = @subjectKey,
        predicate = @predicate,
        value = @value,
        object_key = @objectKey,
        thread_status = @threadStatus,
        visibility = @visibility,
        source = @source,
        status = @status,
        importance = @importance,
        revision = @revision,
        updated_at = @updatedAt
      WHERE id = @id
    `)
  }

  list(
    scope: PersonalScopeInput,
    options: CampaignFactListOptions = {}
  ): CampaignFactRecord[] {
    const parsed = preparePersonalScope(this.db, scope, 'campaignFacts.list')
    const includeArchived = options.includeArchived ?? false
    const includeDeleted = options.includeDeleted ?? false
    const kind =
      options.kind === undefined
        ? undefined
        : parseInput(FactKindSchema, options.kind, 'campaignFacts.list kind')

    return this.selectByHero
      .all(parsed.heroId)
      .map(campaignFactFromRow)
      .filter((fact) => {
        if (fact.worldId !== parsed.worldId) {
          return false
        }
        if (!includeDeleted && fact.status === 'deleted') {
          return false
        }
        if (!includeArchived && fact.status === 'archived') {
          return false
        }
        return kind === undefined || fact.kind === kind
      })
  }

  get(scope: PersonalScopeInput, factId: string): CampaignFactRecord | null {
    const parsed = preparePersonalScope(this.db, scope, 'campaignFacts.get')
    const id = assertNonEmptyString(factId, 'campaignFacts.get factId')
    const row = this.selectById.get(id)
    if (row === undefined) {
      return null
    }
    if (row.hero_id !== parsed.heroId || row.campaign_id !== parsed.worldId) {
      throw new StorageScopeError(
        `campaignFacts.get: fact "${id}" belongs to hero "${row.hero_id}" in world "${row.campaign_id}"`
      )
    }
    return campaignFactFromRow(row)
  }

  upsert(scope: PersonalScopeInput, input: CampaignFactWriteInput): CampaignFactRecord {
    const parsedScope = preparePersonalScope(this.db, scope, 'campaignFacts.upsert')
    const stableKey = parseInput(
      MemoryStableKeySchema,
      input.stableKey,
      'campaignFacts.upsert stableKey'
    )
    const kind = parseInput(FactKindSchema, input.kind, 'campaignFacts.upsert kind')
    const subjectKey = assertNonEmptyString(
      input.subjectKey,
      'campaignFacts.upsert subjectKey'
    )
    const predicate = assertNonEmptyString(
      input.predicate,
      'campaignFacts.upsert predicate'
    )
    if (input.value.length > 4000) {
      throw new StorageValidationError(
        'campaignFacts.upsert: value exceeds 4000 characters'
      )
    }
    const objectKey =
      input.objectKey === undefined || input.objectKey === null
        ? null
        : assertNonEmptyString(input.objectKey, 'campaignFacts.upsert objectKey')
    const threadStatus =
      input.threadStatus === undefined || input.threadStatus === null
        ? null
        : assertNonEmptyString(input.threadStatus, 'campaignFacts.upsert threadStatus')
    const visibility = parseInput(
      MemoryVisibilitySchema,
      input.visibility ?? 'player',
      'campaignFacts.upsert visibility'
    )
    const source = parseInput(
      MemorySourceSchema,
      input.source ?? 'player',
      'campaignFacts.upsert source'
    )
    const status = parseInput(
      RecordStatusSchema,
      input.status ?? 'active',
      'campaignFacts.upsert status'
    )
    const importance = parseInput(
      ImportanceSchema,
      input.importance ?? 0,
      'campaignFacts.upsert importance'
    )

    const existing =
      input.id === undefined ? undefined : this.selectById.get(input.id)
    if (
      existing !== undefined &&
      (existing.hero_id !== parsedScope.heroId || existing.campaign_id !== parsedScope.worldId)
    ) {
      throw new StorageScopeError(
        `campaignFacts.upsert: fact "${existing.id}" belongs to another hero or world`
      )
    }
    const conflicting = this.selectByStableKey.get(parsedScope.heroId, stableKey)
    if (conflicting !== undefined && conflicting.id !== existing?.id) {
      throw new StorageConflictError(
        `campaignFacts.upsert: stableKey "${stableKey}" already exists for hero "${parsedScope.heroId}"`
      )
    }

    const id = existing?.id ?? input.id ?? randomUUID()
    const now = new Date().toISOString()
    const revision = input.revision ?? (existing === undefined ? 1 : existing.revision + 1)
    if (!Number.isInteger(revision) || revision < 1) {
      throw new StorageValidationError(
        'campaignFacts.upsert: revision must be a positive integer'
      )
    }

    const params: WriteCampaignFactParams = {
      id,
      campaignId: parsedScope.worldId,
      heroId: parsedScope.heroId,
      originHeroId: existing?.origin_hero_id ?? parsedScope.originHeroId,
      stableKey,
      kind,
      subjectKey,
      predicate,
      value: input.value,
      objectKey,
      threadStatus,
      visibility,
      source,
      status,
      importance,
      revision,
      createdAt: existing?.created_at ?? now,
      updatedAt: now
    }
    if (existing === undefined) {
      this.insertFact.run(params)
    } else {
      this.updateFact.run(params)
    }

    const row = this.selectById.get(id)
    if (row === undefined) {
      throw new StorageError(`campaignFacts.upsert: fact "${id}" is missing after write`)
    }
    return campaignFactFromRow(row)
  }
}

// ---------------------------------------------------------------------------
// Structured memory records
// ---------------------------------------------------------------------------

interface MemoryRow {
  id: string
  campaign_id: string
  hero_id: string
  origin_hero_id: string | null
  type: string
  stable_key: string
  source: string
  visibility: string
  status: string
  importance: number
  revision: number
  title: string | null
  body: string | null
  tags_json: string
  locked_fields_json: string
  deleted_by_player: number
  origin_directive_id: string | null
  created_at: string
  updated_at: string
}

interface WriteMemoryParams {
  id: string
  campaignId: string
  heroId: string
  originHeroId: string | null
  type: string
  stableKey: string
  source: string
  visibility: string
  status: string
  importance: number
  revision: number
  title: string | null
  body: string | null
  tagsJson: string
  lockedFieldsJson: string
  deletedByPlayer: number
  originDirectiveId: string | null
  createdAt: string
  updatedAt: string
}

function memoryFromRow(row: MemoryRow): ScopedMemoryRecord {
  const base = parseStored(
    MemoryRecordSchema,
    {
      schemaVersion: 1,
      id: row.id,
      type: row.type,
      stableKey: row.stable_key,
      source: row.source,
      visibility: row.visibility,
      status: row.status,
      importance: row.importance,
      revision: row.revision,
      ...(row.title === null ? {} : { title: row.title }),
      ...(row.body === null ? {} : { body: row.body }),
      tags: parseStoredJson(
        STRING_ARRAY_SCHEMA,
        row.tags_json,
        `memory_records(${row.id}).tags_json`
      ),
      lockedFields: parseStoredJson(
        STRING_ARRAY_SCHEMA,
        row.locked_fields_json,
        `memory_records(${row.id}).locked_fields_json`
      ),
      deletedByPlayer: readBooleanColumn(
        row.deleted_by_player,
        `memory_records(${row.id}).deleted_by_player`
      ),
      ...(row.origin_directive_id === null
        ? {}
        : { originDirectiveId: row.origin_directive_id }),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    },
    `memory_records(${row.id})`
  )
  return {
    ...base,
    worldId: row.campaign_id,
    heroId: row.hero_id,
    originHeroId: row.origin_hero_id
  }
}

export class SqliteMemoryRepository implements MemoryRepository {
  private readonly selectByHero: Statement<[string], MemoryRow>
  private readonly selectById: Statement<[string], MemoryRow>
  private readonly selectByStableKey: Statement<[string, string, string], MemoryRow>
  private readonly insertRecord: Statement<[WriteMemoryParams]>
  private readonly updateRecord: Statement<[WriteMemoryParams]>

  constructor(private readonly db: Database.Database) {
    this.selectByHero = db.prepare<[string], MemoryRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, type, stable_key, source,
             visibility, status, importance, revision, title, body, tags_json,
             locked_fields_json, deleted_by_player, origin_directive_id,
             created_at, updated_at
      FROM memory_records
      WHERE hero_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.selectById = db.prepare<[string], MemoryRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, type, stable_key, source,
             visibility, status, importance, revision, title, body, tags_json,
             locked_fields_json, deleted_by_player, origin_directive_id,
             created_at, updated_at
      FROM memory_records
      WHERE id = ?
    `)
    this.selectByStableKey = db.prepare<[string, string, string], MemoryRow>(`
      SELECT id, campaign_id, hero_id, origin_hero_id, type, stable_key, source,
             visibility, status, importance, revision, title, body, tags_json,
             locked_fields_json, deleted_by_player, origin_directive_id,
             created_at, updated_at
      FROM memory_records
      WHERE hero_id = ? AND type = ? AND stable_key = ?
    `)
    this.insertRecord = db.prepare<[WriteMemoryParams]>(`
      INSERT INTO memory_records (
        id, campaign_id, hero_id, origin_hero_id, type, stable_key, source,
        visibility, status, importance, revision, title, body, tags_json,
        locked_fields_json, deleted_by_player, origin_directive_id,
        created_at, updated_at
      ) VALUES (
        @id, @campaignId, @heroId, @originHeroId, @type, @stableKey, @source,
        @visibility, @status, @importance, @revision, @title, @body, @tagsJson,
        @lockedFieldsJson, @deletedByPlayer, @originDirectiveId, @createdAt,
        @updatedAt
      )
    `)
    this.updateRecord = db.prepare<[WriteMemoryParams]>(`
      UPDATE memory_records SET
        type = @type,
        stable_key = @stableKey,
        source = @source,
        visibility = @visibility,
        status = @status,
        importance = @importance,
        revision = @revision,
        title = @title,
        body = @body,
        tags_json = @tagsJson,
        locked_fields_json = @lockedFieldsJson,
        deleted_by_player = @deletedByPlayer,
        origin_directive_id = @originDirectiveId,
        updated_at = @updatedAt
      WHERE id = @id
    `)
  }

  list(
    scope: PersonalScopeInput,
    options: MemoryRecordListOptions = {}
  ): ScopedMemoryRecord[] {
    const parsed = preparePersonalScope(this.db, scope, 'memory.list')
    const includeArchived = options.includeArchived ?? false
    const includeDeleted = options.includeDeleted ?? false
    const type =
      options.type === undefined
        ? undefined
        : parseInput(MemoryRecordTypeSchema, options.type, 'memory.list type')

    return this.selectByHero
      .all(parsed.heroId)
      .map(memoryFromRow)
      .filter((record) => {
        if (record.worldId !== parsed.worldId) {
          return false
        }
        if (!includeDeleted && record.status === 'deleted') {
          return false
        }
        if (!includeArchived && record.status === 'archived') {
          return false
        }
        return type === undefined || record.type === type
      })
  }

  get(scope: PersonalScopeInput, recordId: string): ScopedMemoryRecord | null {
    const parsed = preparePersonalScope(this.db, scope, 'memory.get')
    const id = assertNonEmptyString(recordId, 'memory.get recordId')
    const row = this.selectById.get(id)
    if (row === undefined) {
      return null
    }
    if (row.hero_id !== parsed.heroId || row.campaign_id !== parsed.worldId) {
      throw new StorageScopeError(
        `memory.get: record "${id}" belongs to hero "${row.hero_id}" in world "${row.campaign_id}"`
      )
    }
    return memoryFromRow(row)
  }

  upsert(scope: PersonalScopeInput, input: MemoryRecordWriteInput): ScopedMemoryRecord {
    const parsedScope = preparePersonalScope(this.db, scope, 'memory.upsert')
    const type = parseInput(MemoryRecordTypeSchema, input.type, 'memory.upsert type')
    const stableKey = parseInput(
      MemoryStableKeySchema,
      input.stableKey,
      'memory.upsert stableKey'
    )
    const existing =
      input.id === undefined ? undefined : this.selectById.get(input.id)
    if (
      existing !== undefined &&
      (existing.hero_id !== parsedScope.heroId || existing.campaign_id !== parsedScope.worldId)
    ) {
      throw new StorageScopeError(
        `memory.upsert: record "${existing.id}" belongs to another hero or world`
      )
    }
    const conflicting = this.selectByStableKey.get(parsedScope.heroId, type, stableKey)
    if (conflicting !== undefined && conflicting.id !== existing?.id) {
      throw new StorageConflictError(
        `memory.upsert: stableKey "${stableKey}" already exists for hero "${parsedScope.heroId}" and type "${type}"`
      )
    }

    const id = existing?.id ?? input.id ?? randomUUID()
    const now = new Date().toISOString()
    const candidate = {
      schemaVersion: 1 as const,
      id,
      type,
      stableKey,
      source: parseInput(
        MemorySourceSchema,
        input.source ?? existing?.source ?? 'player',
        'memory.upsert source'
      ),
      visibility: parseInput(
        MemoryVisibilitySchema,
        input.visibility ?? existing?.visibility ?? 'player',
        'memory.upsert visibility'
      ),
      status: parseInput(
        RecordStatusSchema,
        input.status ?? existing?.status ?? 'active',
        'memory.upsert status'
      ),
      importance: parseInput(
        ImportanceSchema,
        input.importance ?? existing?.importance ?? 0,
        'memory.upsert importance'
      ),
      revision:
        input.revision ??
        (existing === undefined
          ? 1
          : readPositiveIntegerColumn(
              existing.revision,
              `memory_records(${existing.id}).revision`
            ) + 1),
      title: input.title ?? existing?.title ?? undefined,
      body: input.body ?? existing?.body ?? undefined,
      tags:
        input.tags ??
        (existing === undefined
          ? []
          : parseStoredJson(
              STRING_ARRAY_SCHEMA,
              existing.tags_json,
              `memory_records(${existing.id}).tags_json`
            )),
      lockedFields:
        input.lockedFields ??
        (existing === undefined
          ? []
          : parseStoredJson(
              STRING_ARRAY_SCHEMA,
              existing.locked_fields_json,
              `memory_records(${existing.id}).locked_fields_json`
            )),
      deletedByPlayer:
        input.deletedByPlayer ??
        (existing === undefined
          ? false
          : readBooleanColumn(
              existing.deleted_by_player,
              `memory_records(${existing.id}).deleted_by_player`
            )),
      originDirectiveId: input.originDirectiveId ?? existing?.origin_directive_id ?? undefined,
      createdAt: existing?.created_at ?? now,
      updatedAt: now
    }
    const record = parseInput(MemoryRecordSchema, candidate, 'memory.upsert')

    const params: WriteMemoryParams = {
      id: record.id,
      campaignId: parsedScope.worldId,
      heroId: parsedScope.heroId,
      originHeroId: existing?.origin_hero_id ?? parsedScope.originHeroId,
      type: record.type,
      stableKey: record.stableKey,
      source: record.source,
      visibility: record.visibility,
      status: record.status,
      importance: record.importance,
      revision: record.revision,
      title: record.title ?? null,
      body: record.body ?? null,
      tagsJson: serializeJson(record.tags, `memory.upsert(${record.id}).tags`),
      lockedFieldsJson: serializeJson(
        record.lockedFields,
        `memory.upsert(${record.id}).lockedFields`
      ),
      deletedByPlayer: record.deletedByPlayer ? 1 : 0,
      originDirectiveId: record.originDirectiveId ?? null,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt
    }
    if (existing === undefined) {
      this.insertRecord.run(params)
    } else {
      this.updateRecord.run(params)
    }

    const row = this.selectById.get(record.id)
    if (row === undefined) {
      throw new StorageError(`memory.upsert: record "${record.id}" is missing after write`)
    }
    return memoryFromRow(row)
  }
}

// ---------------------------------------------------------------------------
// Hero NPC knowledge
// ---------------------------------------------------------------------------

interface HeroNpcKnowledgeRow {
  hero_id: string
  npc_id: string
  world_id: string
  origin_hero_id: string | null
  attitude: number
  notes: string
  goals_json: string
  fears_json: string
  last_seen: string | null
  source: string
  created_at: string
  updated_at: string
}

interface WriteNpcKnowledgeParams {
  heroId: string
  npcId: string
  worldId: string
  originHeroId: string | null
  attitude: number
  notes: string
  goalsJson: string
  fearsJson: string
  lastSeen: string | null
  source: string
  createdAt: string
  updatedAt: string
}

function npcKnowledgeFromRow(row: HeroNpcKnowledgeRow): HeroNpcKnowledgeRecord {
  const record: HeroNpcKnowledgeRecord = {
    heroId: row.hero_id,
    npcId: row.npc_id,
    worldId: row.world_id,
    originHeroId: row.origin_hero_id,
    attitude: row.attitude,
    notes: row.notes,
    goals: parseStoredJson(
      STRING_ARRAY_SCHEMA,
      row.goals_json,
      `hero_npc_knowledge(${row.hero_id},${row.npc_id}).goals_json`
    ),
    fears: parseStoredJson(
      STRING_ARRAY_SCHEMA,
      row.fears_json,
      `hero_npc_knowledge(${row.hero_id},${row.npc_id}).fears_json`
    ),
    ...(row.last_seen === null ? {} : { lastSeen: row.last_seen }),
    source: parseStored(
      MemorySourceSchema,
      row.source,
      `hero_npc_knowledge(${row.hero_id},${row.npc_id}).source`
    ),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
  if (!Number.isInteger(record.attitude) || record.attitude < -5 || record.attitude > 5) {
    throw new StorageCorruptionError(
      `hero_npc_knowledge(${row.hero_id},${row.npc_id}).attitude: expected -5..5`
    )
  }
  return record
}

export class SqliteNpcKnowledgeRepository implements NpcKnowledgeRepository {
  private readonly selectByHero: Statement<[string], HeroNpcKnowledgeRow>
  private readonly selectByKey: Statement<[string, string], HeroNpcKnowledgeRow>
  private readonly selectNpcWorld: Statement<[string], { campaign_id: string }>
  private readonly insertKnowledge: Statement<[WriteNpcKnowledgeParams]>
  private readonly updateKnowledge: Statement<[WriteNpcKnowledgeParams]>

  constructor(private readonly db: Database.Database) {
    this.selectByHero = db.prepare<[string], HeroNpcKnowledgeRow>(`
      SELECT hero_id, npc_id, world_id, origin_hero_id, attitude, notes,
             goals_json, fears_json, last_seen, source, created_at, updated_at
      FROM hero_npc_knowledge
      WHERE hero_id = ?
      ORDER BY updated_at DESC, npc_id ASC
    `)
    this.selectByKey = db.prepare<[string, string], HeroNpcKnowledgeRow>(`
      SELECT hero_id, npc_id, world_id, origin_hero_id, attitude, notes,
             goals_json, fears_json, last_seen, source, created_at, updated_at
      FROM hero_npc_knowledge
      WHERE hero_id = ? AND npc_id = ?
    `)
    this.selectNpcWorld = db.prepare<[string], { campaign_id: string }>(`
      SELECT campaign_id FROM npcs WHERE id = ?
    `)
    this.insertKnowledge = db.prepare<[WriteNpcKnowledgeParams]>(`
      INSERT INTO hero_npc_knowledge (
        hero_id, npc_id, world_id, origin_hero_id, attitude, notes,
        goals_json, fears_json, last_seen, source, created_at, updated_at
      ) VALUES (
        @heroId, @npcId, @worldId, @originHeroId, @attitude, @notes,
        @goalsJson, @fearsJson, @lastSeen, @source, @createdAt, @updatedAt
      )
    `)
    this.updateKnowledge = db.prepare<[WriteNpcKnowledgeParams]>(`
      UPDATE hero_npc_knowledge SET
        world_id = @worldId,
        origin_hero_id = @originHeroId,
        attitude = @attitude,
        notes = @notes,
        goals_json = @goalsJson,
        fears_json = @fearsJson,
        last_seen = @lastSeen,
        source = @source,
        updated_at = @updatedAt
      WHERE hero_id = @heroId AND npc_id = @npcId
    `)
  }

  list(scope: PersonalScopeInput): HeroNpcKnowledgeRecord[] {
    const parsed = preparePersonalScope(this.db, scope, 'npcKnowledge.list')
    return this.selectByHero
      .all(parsed.heroId)
      .map(npcKnowledgeFromRow)
      .filter((record) => record.worldId === parsed.worldId)
  }

  get(scope: PersonalScopeInput, npcId: string): HeroNpcKnowledgeRecord | null {
    const parsed = preparePersonalScope(this.db, scope, 'npcKnowledge.get')
    const id = assertNonEmptyString(npcId, 'npcKnowledge.get npcId')
    const row = this.selectByKey.get(parsed.heroId, id)
    if (row === undefined) {
      return null
    }
    if (row.world_id !== parsed.worldId) {
      throw new StorageScopeError(
        `npcKnowledge.get: knowledge for npc "${id}" belongs to world "${row.world_id}"`
      )
    }
    return npcKnowledgeFromRow(row)
  }

  upsert(
    scope: PersonalScopeInput,
    input: NpcKnowledgeWriteInput
  ): HeroNpcKnowledgeRecord {
    const parsedScope = preparePersonalScope(this.db, scope, 'npcKnowledge.upsert')
    const npcId = assertNonEmptyString(input.npcId, 'npcKnowledge.upsert npcId')
    const npc = this.selectNpcWorld.get(npcId)
    if (npc === undefined) {
      throw new StorageScopeError(
        `npcKnowledge.upsert: npc "${npcId}" does not exist`
      )
    }
    if (npc.campaign_id !== parsedScope.worldId) {
      throw new StorageScopeError(
        `npcKnowledge.upsert: npc "${npcId}" belongs to world "${npc.campaign_id}"`
      )
    }

    const attitude = input.attitude ?? 0
    if (!Number.isInteger(attitude) || attitude < -5 || attitude > 5) {
      throw new StorageValidationError(
        'npcKnowledge.upsert: attitude must be an integer between -5 and 5'
      )
    }
    const notes = input.notes ?? ''
    if (notes.length > 10_000) {
      throw new StorageValidationError(
        'npcKnowledge.upsert: notes exceed 10000 characters'
      )
    }
    const goals = validateStringList(input.goals ?? [], 'npcKnowledge.upsert goals')
    const fears = validateStringList(input.fears ?? [], 'npcKnowledge.upsert fears')
    const lastSeen =
      input.lastSeen === undefined || input.lastSeen === null
        ? null
        : assertNonEmptyString(input.lastSeen, 'npcKnowledge.upsert lastSeen')
    if (lastSeen !== null && lastSeen.length > 100) {
      throw new StorageValidationError(
        'npcKnowledge.upsert: lastSeen exceeds 100 characters'
      )
    }
    const source = parseInput(
      MemorySourceSchema,
      input.source ?? 'player',
      'npcKnowledge.upsert source'
    )

    const existing = this.selectByKey.get(parsedScope.heroId, npcId)
    const now = new Date().toISOString()
    const params: WriteNpcKnowledgeParams = {
      heroId: parsedScope.heroId,
      npcId,
      worldId: parsedScope.worldId,
      originHeroId: existing?.origin_hero_id ?? parsedScope.originHeroId,
      attitude,
      notes,
      goalsJson: serializeJson(goals, 'npcKnowledge.upsert goals'),
      fearsJson: serializeJson(fears, 'npcKnowledge.upsert fears'),
      lastSeen,
      source,
      createdAt: existing?.created_at ?? now,
      updatedAt: now
    }
    if (existing === undefined) {
      this.insertKnowledge.run(params)
    } else {
      this.updateKnowledge.run(params)
    }

    const row = this.selectByKey.get(parsedScope.heroId, npcId)
    if (row === undefined) {
      throw new StorageError(
        `npcKnowledge.upsert: knowledge for npc "${npcId}" is missing after write`
      )
    }
    return npcKnowledgeFromRow(row)
  }
}

function validateStringList(values: string[], context: string): string[] {
  if (values.length > 20) {
    throw new StorageValidationError(`${context}: at most 20 entries are allowed`)
  }
  for (const value of values) {
    if (value.length === 0 || value.length > 500) {
      throw new StorageValidationError(
        `${context}: every entry must be 1-500 characters`
      )
    }
  }
  return values
}

// ---------------------------------------------------------------------------
// Hero NPC revelations
// ---------------------------------------------------------------------------

interface RevelationRow {
  hero_id: string
  secret_id: string
  revealed_at: string
  world_id: string
}

export class SqliteNpcRevelationRepository implements NpcRevelationRepository {
  private readonly selectByHero: Statement<[string, string], RevelationRow>

  constructor(private readonly db: Database.Database) {
    this.selectByHero = db.prepare<[string, string], RevelationRow>(`
      SELECT r.hero_id, r.secret_id, r.revealed_at, s.campaign_id AS world_id
      FROM hero_npc_revelations r
      JOIN npc_secrets s ON s.id = r.secret_id
      WHERE r.hero_id = ? AND s.campaign_id = ?
      ORDER BY r.revealed_at ASC, r.secret_id ASC
    `)
  }

  list(scope: PersonalScopeInput): HeroNpcRevelationRecord[] {
    const parsed = preparePersonalScope(this.db, scope, 'npcRevelations.list')
    return this.selectByHero
      .all(parsed.heroId, parsed.worldId)
      .map((row) => ({
        heroId: row.hero_id,
        worldId: row.world_id,
        secretId: row.secret_id,
        revealedAt: row.revealed_at
      }))
  }
}

// ---------------------------------------------------------------------------
// World chat
// ---------------------------------------------------------------------------

interface ChatRow {
  id: string
  campaign_id: string
  session_id: string
  role: string
  text: string
  addressed_json: string
  suggestions_json: string
  created_at: string
  seq: number
}

interface InsertChatParams {
  id: string
  campaignId: string
  sessionId: string
  role: string
  text: string
  addressedJson: string
  suggestionsJson: string
  createdAt: string
  seq: number
}

interface SeqRow {
  seq: number
}

const CHAT_APPEND_INPUT_SCHEMA = z
  .object({
    id: z.string().min(1).max(100).optional(),
    sessionId: z.string().min(1).max(100),
    role: ChatRoleSchema,
    text: z.string().min(1).max(4000),
    addressed: z.array(z.string().min(1).max(100)).max(8).default([]),
    suggestions: z.array(z.string().min(1).max(200)).max(3).default([]),
    createdAt: IsoUtcSchema.optional()
  })
  .strict()

function chatMessageFromRow(row: ChatRow): ChatMessage {
  const message = {
    id: row.id,
    worldId: row.campaign_id,
    sessionId: row.session_id,
    role: row.role,
    text: row.text,
    addressed: parseStoredJson(
      STRING_ARRAY_SCHEMA,
      row.addressed_json,
      `chat_messages(${row.id}).addressed_json`
    ),
    suggestions: parseStoredJson(
      STRING_ARRAY_SCHEMA,
      row.suggestions_json,
      `chat_messages(${row.id}).suggestions_json`
    ),
    seq: readNonNegativeIntegerColumn(row.seq, `chat_messages(${row.id}).seq`),
    createdAt: row.created_at
  }
  return parseStored(ChatMessageSchema, message, `chat_messages(${row.id})`)
}

export class SqliteWorldChatRepository implements WorldChatRepository {
  private readonly selectAll: Statement<[string], ChatRow>
  private readonly selectById: Statement<[string], ChatRow>
  private readonly selectBySeq: Statement<[string, number], ChatRow>
  private readonly selectLatest: Statement<[string, number], ChatRow>
  private readonly selectPage: Statement<[string, number, number], ChatRow>
  private readonly selectLatestSeq: Statement<[string], SeqRow>
  private readonly insertMessage: Statement<[InsertChatParams]>
  private readonly deleteMessages: Statement<[string]>
  private readonly deleteRecaps: Statement<[string]>

  constructor(private readonly db: Database.Database) {
    this.selectAll = db.prepare<[string], ChatRow>(`
      SELECT id, campaign_id, session_id, role, text, addressed_json,
             suggestions_json, created_at, seq
      FROM chat_messages
      WHERE campaign_id = ?
      ORDER BY seq ASC
    `)
    this.selectById = db.prepare<[string], ChatRow>(`
      SELECT id, campaign_id, session_id, role, text, addressed_json,
             suggestions_json, created_at, seq
      FROM chat_messages
      WHERE id = ?
    `)
    this.selectBySeq = db.prepare<[string, number], ChatRow>(`
      SELECT id, campaign_id, session_id, role, text, addressed_json,
             suggestions_json, created_at, seq
      FROM chat_messages
      WHERE campaign_id = ? AND seq = ?
    `)
    this.selectLatest = db.prepare<[string, number], ChatRow>(`
      SELECT id, campaign_id, session_id, role, text, addressed_json,
             suggestions_json, created_at, seq
      FROM chat_messages
      WHERE campaign_id = ?
      ORDER BY seq DESC
      LIMIT ?
    `)
    this.selectPage = db.prepare<[string, number, number], ChatRow>(`
      SELECT id, campaign_id, session_id, role, text, addressed_json,
             suggestions_json, created_at, seq
      FROM chat_messages
      WHERE campaign_id = ? AND seq < ?
      ORDER BY seq DESC
      LIMIT ?
    `)
    this.selectLatestSeq = db.prepare<[string], SeqRow>(`
      SELECT COALESCE(MAX(seq), 0) AS seq
      FROM chat_messages
      WHERE campaign_id = ?
    `)
    this.insertMessage = db.prepare<[InsertChatParams]>(`
      INSERT INTO chat_messages (
        id, campaign_id, session_id, role, text, addressed_json,
        suggestions_json, created_at, seq
      ) VALUES (
        @id, @campaignId, @sessionId, @role, @text, @addressedJson,
        @suggestionsJson, @createdAt, @seq
      )
    `)
    this.deleteMessages = db.prepare<[string]>(`
      DELETE FROM chat_messages WHERE campaign_id = ?
    `)
    this.deleteRecaps = db.prepare<[string]>(`
      DELETE FROM world_recaps WHERE world_id = ?
    `)
  }

  append(worldId: WorldId, input: ChatMessageAppendInput): ChatMessage {
    const id = requireWorldId(worldId, 'chat.append')
    readWorldScope(this.db, id, 'chat.append')
    const parsed = parseInput(CHAT_APPEND_INPUT_SCHEMA, input, 'chat.append')

    const appendMessage = this.db.transaction((): ChatMessage => {
      if (parsed.id !== undefined) {
        const existing = this.selectById.get(parsed.id)
        if (existing !== undefined) {
          if (existing.campaign_id !== id) {
            throw new StorageScopeError(
              `chat.append: message id "${parsed.id}" belongs to world "${existing.campaign_id}"`
            )
          }
          return chatMessageFromRow(existing)
        }
      }

      const seq = (this.selectLatestSeq.get(id)?.seq ?? 0) + 1
      const message = parseInput(
        ChatMessageSchema,
        {
          id: parsed.id ?? randomUUID(),
          worldId: id,
          sessionId: parsed.sessionId,
          role: parsed.role,
          text: parsed.text,
          addressed: parsed.addressed,
          suggestions: parsed.suggestions,
          seq,
          createdAt: parsed.createdAt ?? new Date().toISOString()
        },
        'chat.append message'
      )

      this.insertMessage.run({
        id: message.id,
        campaignId: id,
        sessionId: message.sessionId,
        role: message.role,
        text: message.text,
        addressedJson: serializeJson(message.addressed, 'chat.append addressed'),
        suggestionsJson: serializeJson(message.suggestions, 'chat.append suggestions'),
        createdAt: message.createdAt,
        seq: message.seq
      })
      return message
    })

    return appendMessage()
  }

  list(worldId: WorldId): ChatMessage[] {
    const id = requireWorldId(worldId, 'chat.list')
    readWorldScope(this.db, id, 'chat.list')
    return this.selectAll.all(id).map(chatMessageFromRow)
  }

  latest(worldId: WorldId, limit = 200): ChatMessage[] {
    const id = requireWorldId(worldId, 'chat.latest')
    readWorldScope(this.db, id, 'chat.latest')
    assertPositiveInteger(limit, 'chat.latest limit')
    return this.selectLatest
      .all(id, limit)
      .reverse()
      .map(chatMessageFromRow)
  }

  page(worldId: WorldId, options: ChatPageOptions = {}): ChatMessage[] {
    const id = requireWorldId(worldId, 'chat.page')
    readWorldScope(this.db, id, 'chat.page')
    const limit = options.limit ?? 50
    assertPositiveInteger(limit, 'chat.page limit')
    const beforeSeq =
      options.beforeSeq === undefined
        ? this.latestSeq(id) + 1
        : assertNonNegativeInteger(options.beforeSeq, 'chat.page beforeSeq')
    return this.selectPage
      .all(id, beforeSeq, limit)
      .reverse()
      .map(chatMessageFromRow)
  }

  latestSeq(worldId: WorldId): number {
    const id = requireWorldId(worldId, 'chat.latestSeq')
    readWorldScope(this.db, id, 'chat.latestSeq')
    return readNonNegativeIntegerColumn(
      this.selectLatestSeq.get(id)?.seq ?? 0,
      'chat.latestSeq'
    )
  }

  getBySeq(worldId: WorldId, seq: number): ChatMessage | null {
    const id = requireWorldId(worldId, 'chat.getBySeq')
    readWorldScope(this.db, id, 'chat.getBySeq')
    const parsedSeq = assertNonNegativeInteger(seq, 'chat.getBySeq seq')
    const row = this.selectBySeq.get(id, parsedSeq)
    return row === undefined ? null : chatMessageFromRow(row)
  }

  purge(worldId: WorldId): ChatPurgeResult {
    const id = requireWorldId(worldId, 'chat.purge')
    readWorldScope(this.db, id, 'chat.purge', { allowDeleted: true })

    const purgeWorld = this.db.transaction((): ChatPurgeResult => {
      const recaps = this.deleteRecaps.run(id).changes
      const messages = this.deleteMessages.run(id).changes
      return { messages, recaps }
    })
    return purgeWorld()
  }
}

// ---------------------------------------------------------------------------
// World recaps
// ---------------------------------------------------------------------------

interface WorldRecapRow {
  world_id: string
  through_seq: number
  text: string
  created_at: string
}

interface InsertWorldRecapParams {
  worldId: string
  throughSeq: number
  text: string
  createdAt: string
}

function worldRecapFromRow(row: WorldRecapRow): WorldRecap {
  const recap = {
    worldId: row.world_id,
    throughSeq: readNonNegativeIntegerColumn(
      row.through_seq,
      `world_recaps(${row.world_id},${row.through_seq}).through_seq`
    ),
    text: row.text,
    createdAt: row.created_at
  }
  return parseStored(WorldRecapSchema, recap, `world_recaps(${row.world_id},${row.through_seq})`)
}

export class SqliteWorldRecapRepository implements WorldRecapRepository {
  private readonly selectLatest: Statement<[string], WorldRecapRow>
  private readonly selectAll: Statement<[string], WorldRecapRow>
  private readonly selectByTuple: Statement<[string, number], WorldRecapRow>
  private readonly insertRecap: Statement<[InsertWorldRecapParams]>
  private readonly selectLatestChatSeq: Statement<[string], SeqRow>

  constructor(private readonly db: Database.Database) {
    this.selectLatest = db.prepare<[string], WorldRecapRow>(`
      SELECT world_id, through_seq, text, created_at
      FROM world_recaps
      WHERE world_id = ?
      ORDER BY through_seq DESC, created_at DESC, rowid DESC
      LIMIT 1
    `)
    this.selectAll = db.prepare<[string], WorldRecapRow>(`
      SELECT world_id, through_seq, text, created_at
      FROM world_recaps
      WHERE world_id = ?
      ORDER BY through_seq ASC, created_at ASC
    `)
    this.selectByTuple = db.prepare<[string, number], WorldRecapRow>(`
      SELECT world_id, through_seq, text, created_at
      FROM world_recaps
      WHERE world_id = ? AND through_seq = ?
    `)
    this.insertRecap = db.prepare<[InsertWorldRecapParams]>(`
      INSERT INTO world_recaps (world_id, through_seq, text, created_at)
      VALUES (@worldId, @throughSeq, @text, @createdAt)
    `)
    this.selectLatestChatSeq = db.prepare<[string], SeqRow>(`
      SELECT COALESCE(MAX(seq), 0) AS seq
      FROM chat_messages
      WHERE campaign_id = ?
    `)
  }

  latest(worldId: WorldId): WorldRecap | null {
    const id = requireWorldId(worldId, 'worldRecaps.latest')
    readWorldScope(this.db, id, 'worldRecaps.latest')
    const row = this.selectLatest.get(id)
    return row === undefined ? null : worldRecapFromRow(row)
  }

  list(worldId: WorldId): WorldRecap[] {
    const id = requireWorldId(worldId, 'worldRecaps.list')
    readWorldScope(this.db, id, 'worldRecaps.list')
    return this.selectAll.all(id).map(worldRecapFromRow)
  }

  insert(worldId: WorldId, throughSeq: number, text: string): WorldRecap {
    const id = requireWorldId(worldId, 'worldRecaps.insert')
    readWorldScope(this.db, id, 'worldRecaps.insert')
    const seq = assertNonNegativeInteger(throughSeq, 'worldRecaps.insert throughSeq')
    if (text.length > 8000) {
      throw new StorageValidationError(
        'worldRecaps.insert: text exceeds 8000 characters'
      )
    }
    const latestChatSeq = this.selectLatestChatSeq.get(id)?.seq ?? 0
    if (seq > latestChatSeq) {
      throw new StorageValidationError(
        `worldRecaps.insert: throughSeq ${seq} exceeds the latest chat seq ${latestChatSeq}`
      )
    }

    const insertRecap = this.db.transaction((): WorldRecap => {
      const existing = this.selectByTuple.get(id, seq)
      if (existing !== undefined) {
        const recap = worldRecapFromRow(existing)
        if (recap.text === text) {
          return recap
        }
        throw new StorageConflictError(
          `worldRecaps.insert: recap for world "${id}" through seq ${seq} already exists`
        )
      }

      const createdAt = new Date().toISOString()
      this.insertRecap.run({ worldId: id, throughSeq: seq, text, createdAt })
      const row = this.selectByTuple.get(id, seq)
      if (row === undefined) {
        throw new StorageError(
          `worldRecaps.insert: recap for world "${id}" through seq ${seq} is missing after write`
        )
      }
      return worldRecapFromRow(row)
    })

    return insertRecap()
  }
}

// ---------------------------------------------------------------------------
// Successor full transfer
// ---------------------------------------------------------------------------

interface IdRow {
  id: string
}

interface InsertCopiedSnapshotParams {
  id: string
  sessionId: string
  campaignId: string
  heroId: string
  seq: number
  stateJson: string
  createdAt: string
}

interface CopyJournalParams {
  newId: string
  heroId: string
  originHeroId: string
  fromId: string
}

interface CopyQuestParams {
  newId: string
  heroId: string
  originHeroId: string
  fromId: string
}

interface CopyFactParams {
  newId: string
  heroId: string
  originHeroId: string
  fromId: string
}

interface CopyMemoryParams {
  newId: string
  heroId: string
  originHeroId: string
  fromId: string
}

interface CopyKnowledgeParams {
  heroId: string
  originHeroId: string
  fromHeroId: string
  worldId: string
}

interface CopyRevelationsParams {
  heroId: string
  fromHeroId: string
  worldId: string
}

interface HeroPredecessorChainRow {
  id: string
  world_id: string
  predecessor_hero_id: string | null
}

function emptySuccessorCounts(): SuccessorCopyCounts {
  return {
    journal: 0,
    quests: 0,
    campaignFacts: 0,
    memory: 0,
    npcKnowledge: 0,
    npcRevelations: 0,
    companions: 0
  }
}

export class SqliteSuccessorRepository implements SuccessorRepository {
  private readonly selectHeroById: Statement<[string], HeroRow>
  private readonly selectSuccessors: Statement<[string, string], HeroRow>
  private readonly selectPredecessorChain: Statement<[string], HeroPredecessorChainRow>
  private readonly selectCompanyByHero: Statement<[string], CompanyRow>
  private readonly selectCompanionsByHero: Statement<[string, string], CompanionRow>
  private readonly insertHero: Statement<[InsertHeroParams]>
  private readonly insertCompany: Statement<[InsertCompanyParams]>
  private readonly insertCompanion: Statement<[InsertCompanionParams]>
  private readonly insertSnapshot: Statement<[InsertCopiedSnapshotParams]>
  private readonly selectJournalIds: Statement<[string, string], IdRow>
  private readonly copyJournal: Statement<[CopyJournalParams]>
  private readonly selectQuestIds: Statement<[string, string], IdRow>
  private readonly copyQuest: Statement<[CopyQuestParams]>
  private readonly selectFactIds: Statement<[string, string], IdRow>
  private readonly copyFact: Statement<[CopyFactParams]>
  private readonly selectMemoryIds: Statement<[string, string], IdRow>
  private readonly copyMemory: Statement<[CopyMemoryParams]>
  private readonly copyKnowledge: Statement<[CopyKnowledgeParams]>
  private readonly copyRevelations: Statement<[CopyRevelationsParams]>

  constructor(private readonly db: Database.Database) {
    this.selectHeroById = db.prepare<[string], HeroRow>(`
      SELECT id, world_id, name, gender, status, profile_json,
             predecessor_hero_id, created_at, updated_at, died_at
      FROM heroes
      WHERE id = ?
    `)
    this.selectSuccessors = db.prepare<[string, string], HeroRow>(`
      SELECT id, world_id, name, gender, status, profile_json,
             predecessor_hero_id, created_at, updated_at, died_at
      FROM heroes
      WHERE world_id = ? AND predecessor_hero_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.selectPredecessorChain = db.prepare<[string], HeroPredecessorChainRow>(`
      SELECT id, world_id, predecessor_hero_id
      FROM heroes
      WHERE id = ?
    `)
    this.selectCompanyByHero = db.prepare<[string], CompanyRow>(`
      SELECT id, world_id, hero_id, name, capacity, status, created_at, updated_at
      FROM companies
      WHERE hero_id = ?
    `)
    this.selectCompanionsByHero = db.prepare<[string, string], CompanionRow>(`
      SELECT id, company_id, hero_id, world_id, template_id, source, status,
             display_json, profile_json, created_at, updated_at
      FROM companions
      WHERE world_id = ? AND hero_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.insertHero = db.prepare<[InsertHeroParams]>(`
      INSERT INTO heroes (
        id, world_id, name, gender, status, profile_json,
        predecessor_hero_id, created_at, updated_at, died_at
      ) VALUES (
        @id, @worldId, @name, @gender, @status, @profileJson,
        @predecessorHeroId, @createdAt, @updatedAt, NULL
      )
    `)
    this.insertCompany = db.prepare<[InsertCompanyParams]>(`
      INSERT INTO companies (
        id, world_id, hero_id, name, capacity, status, created_at, updated_at
      ) VALUES (
        @id, @worldId, @heroId, @name, @capacity, @status, @createdAt, @updatedAt
      )
    `)
    this.insertCompanion = db.prepare<[InsertCompanionParams]>(`
      INSERT INTO companions (
        id, company_id, hero_id, world_id, template_id, source, status,
        display_json, profile_json, created_at, updated_at
      ) VALUES (
        @id, @companyId, @heroId, @worldId, @templateId, @source, @status,
        @displayJson, @profileJson, @createdAt, @updatedAt
      )
    `)
    this.insertSnapshot = db.prepare<[InsertCopiedSnapshotParams]>(`
      INSERT INTO snapshots (
        id, session_id, campaign_id, hero_id, seq, state_json, created_at
      ) VALUES (
        @id, @sessionId, @campaignId, @heroId, @seq, @stateJson, @createdAt
      )
    `)
    this.selectJournalIds = db.prepare<[string, string], IdRow>(`
      SELECT id FROM journal
      WHERE hero_id = ? AND campaign_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.copyJournal = db.prepare<[CopyJournalParams]>(`
      INSERT INTO journal (
        id, campaign_id, hero_id, origin_hero_id, title, body, important,
        tags_json, session_id, created_at, stable_key, source, visibility,
        importance, status, revision, locked_fields_json, deleted_by_player,
        origin_directive_id, updated_at
      )
      SELECT
        @newId, campaign_id, @heroId, @originHeroId, title, body, important,
        tags_json, session_id, created_at, stable_key, source, visibility,
        importance, status, revision, locked_fields_json, deleted_by_player,
        origin_directive_id, updated_at
      FROM journal
      WHERE id = @fromId
    `)
    this.selectQuestIds = db.prepare<[string, string], IdRow>(`
      SELECT id FROM quests
      WHERE hero_id = ? AND campaign_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.copyQuest = db.prepare<[CopyQuestParams]>(`
      INSERT INTO quests (
        id, campaign_id, hero_id, origin_hero_id, stable_key, title, body,
        quest_status, importance, session_id, visibility, source, status,
        revision, created_at, updated_at
      )
      SELECT
        @newId, campaign_id, @heroId, @originHeroId, stable_key, title, body,
        quest_status, importance, session_id, visibility, source, status,
        revision, created_at, updated_at
      FROM quests
      WHERE id = @fromId
    `)
    this.selectFactIds = db.prepare<[string, string], IdRow>(`
      SELECT id FROM campaign_facts
      WHERE hero_id = ? AND campaign_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.copyFact = db.prepare<[CopyFactParams]>(`
      INSERT INTO campaign_facts (
        id, campaign_id, hero_id, origin_hero_id, stable_key, kind, subject_key,
        predicate, value, object_key, thread_status, visibility, source, status,
        importance, revision, created_at, updated_at
      )
      SELECT
        @newId, campaign_id, @heroId, @originHeroId, stable_key, kind,
        subject_key, predicate, value, object_key, thread_status, visibility,
        source, status, importance, revision, created_at, updated_at
      FROM campaign_facts
      WHERE id = @fromId
    `)
    this.selectMemoryIds = db.prepare<[string, string], IdRow>(`
      SELECT id FROM memory_records
      WHERE hero_id = ? AND campaign_id = ?
      ORDER BY created_at ASC, rowid ASC
    `)
    this.copyMemory = db.prepare<[CopyMemoryParams]>(`
      INSERT INTO memory_records (
        id, campaign_id, hero_id, origin_hero_id, type, stable_key, source,
        visibility, status, importance, revision, title, body, tags_json,
        locked_fields_json, deleted_by_player, origin_directive_id,
        created_at, updated_at
      )
      SELECT
        @newId, campaign_id, @heroId, @originHeroId, type, stable_key, source,
        visibility, status, importance, revision, title, body, tags_json,
        locked_fields_json, deleted_by_player, origin_directive_id,
        created_at, updated_at
      FROM memory_records
      WHERE id = @fromId
    `)
    this.copyKnowledge = db.prepare<[CopyKnowledgeParams]>(`
      INSERT INTO hero_npc_knowledge (
        hero_id, npc_id, world_id, origin_hero_id, attitude, notes,
        goals_json, fears_json, last_seen, source, created_at, updated_at
      )
      SELECT
        @heroId, npc_id, world_id, @originHeroId, attitude, notes,
        goals_json, fears_json, last_seen, source, created_at, updated_at
      FROM hero_npc_knowledge
      WHERE hero_id = @fromHeroId AND world_id = @worldId
    `)
    this.copyRevelations = db.prepare<[CopyRevelationsParams]>(`
      INSERT OR IGNORE INTO hero_npc_revelations (hero_id, secret_id, revealed_at)
      SELECT @heroId, r.secret_id, r.revealed_at
      FROM hero_npc_revelations r
      JOIN npc_secrets s ON s.id = r.secret_id
      WHERE r.hero_id = @fromHeroId AND s.campaign_id = @worldId
    `)
  }

  findByPredecessor(worldId: WorldId, predecessorHeroId: HeroId): Hero | null {
    const world = requireWorldId(worldId, 'successors.findByPredecessor')
    const predecessor = requireHeroId(predecessorHeroId, 'successors.findByPredecessor')
    readWorldScope(this.db, world, 'successors.findByPredecessor')
    assertHeroInWorld(
      this.db,
      { worldId: world, heroId: predecessor, originHeroId: null },
      'successors.findByPredecessor'
    )

    const rows = this.selectSuccessors.all(world, predecessor)
    if (rows.length > 1) {
      throw new StorageCorruptionError(
        `successors.findByPredecessor: predecessor "${predecessor}" has ${rows.length} successors`
      )
    }
    const row = rows[0]
    return row === undefined ? null : heroFromRow(row)
  }

  createFromPredecessor(
    worldId: WorldId,
    predecessorHeroId: HeroId,
    input: SuccessorCreateRecordInput
  ): SuccessorCreateResult {
    const world = requireWorldId(worldId, 'successors.createFromPredecessor')
    const predecessorId = requireHeroId(
      predecessorHeroId,
      'successors.createFromPredecessor'
    )
    const heroId = requireHeroId(input.heroId, 'successors.createFromPredecessor heroId')
    const gender = parseInput(
      GenderSchema,
      input.gender,
      'successors.createFromPredecessor gender'
    )
    const name = assertNonEmptyString(
      input.name,
      'successors.createFromPredecessor name'
    )
    if (name.length > 200) {
      throw new StorageValidationError(
        'successors.createFromPredecessor: name exceeds 200 characters'
      )
    }

    const createSuccessor = this.db.transaction((): SuccessorCreateResult => {
      readWorldScope(this.db, world, 'successors.createFromPredecessor')

      const existing = this.selectSuccessors.all(world, predecessorId)
      if (existing.length > 1) {
        throw new StorageCorruptionError(
          `successors.createFromPredecessor: predecessor "${predecessorId}" has ${existing.length} successors`
        )
      }
      const existingRow = existing[0]
      if (existingRow !== undefined) {
        return this.resultFor(
          heroFromRow(existingRow),
          false,
          emptySuccessorCounts(),
          false
        )
      }

      assertWorldSelectable(this.db, world, 'successors.createFromPredecessor')

      const predecessorRow = this.selectHeroById.get(predecessorId)
      if (predecessorRow === undefined || predecessorRow.world_id !== world) {
        throw new StorageScopeError(
          `successors.createFromPredecessor: predecessor "${predecessorId}" does not belong to world "${world}"`
        )
      }
      const predecessor = heroFromRow(predecessorRow)
      if (predecessor.status !== 'dead') {
        throw new StorageConflictError(
          `successors.createFromPredecessor: predecessor "${predecessorId}" is not dead`
        )
      }
      if (this.selectHeroById.get(heroId) !== undefined) {
        throw new StorageConflictError(
          `successors.createFromPredecessor: hero "${heroId}" already exists`
        )
      }

      const originHeroId = this.resolveOriginHeroId(world, predecessorId)
      const profile = parseInput(
        HeroProfileSchema,
        { ...structuredClone(predecessor.profile), name },
        'successors.createFromPredecessor profile'
      )
      const now = new Date().toISOString()
      const companyId = `company-${heroId}`
      const predecessorCompany = this.selectCompanyByHero.get(predecessorId)

      this.insertHero.run({
        id: heroId,
        worldId: world,
        name: profile.name,
        gender,
        status: 'draft',
        profileJson: serializeJson(profile, 'successors.createFromPredecessor profile'),
        predecessorHeroId: predecessorId,
        createdAt: now,
        updatedAt: now
      })
      this.insertCompany.run({
        id: companyId,
        worldId: world,
        heroId,
        name: predecessorCompany?.name ?? '',
        capacity: predecessorCompany?.capacity ?? DEFAULT_COMPANY_CAPACITY,
        status: predecessorCompany?.status ?? 'active',
        createdAt: now,
        updatedAt: now
      })

      const counts = emptySuccessorCounts()

      const predecessorCompanions = this.selectCompanionsByHero.all(world, predecessorId)
      for (const companion of predecessorCompanions) {
        this.insertCompanion.run({
          id: randomUUID(),
          companyId,
          heroId,
          worldId: world,
          templateId: companion.template_id,
          source: companion.source,
          status: companion.status,
          displayJson: companion.display_json,
          profileJson: companion.profile_json,
          createdAt: companion.created_at,
          updatedAt: companion.updated_at
        })
        counts.companions += 1
      }

      for (const row of this.selectJournalIds.all(predecessorId, world)) {
        this.copyJournal.run({
          newId: randomUUID(),
          heroId,
          originHeroId,
          fromId: row.id
        })
        counts.journal += 1
      }
      for (const row of this.selectQuestIds.all(predecessorId, world)) {
        this.copyQuest.run({
          newId: randomUUID(),
          heroId,
          originHeroId,
          fromId: row.id
        })
        counts.quests += 1
      }
      for (const row of this.selectFactIds.all(predecessorId, world)) {
        this.copyFact.run({
          newId: randomUUID(),
          heroId,
          originHeroId,
          fromId: row.id
        })
        counts.campaignFacts += 1
      }
      for (const row of this.selectMemoryIds.all(predecessorId, world)) {
        this.copyMemory.run({
          newId: randomUUID(),
          heroId,
          originHeroId,
          fromId: row.id
        })
        counts.memory += 1
      }

      counts.npcKnowledge = this.copyKnowledge.run({
        heroId,
        originHeroId,
        fromHeroId: predecessorId,
        worldId: world
      }).changes
      counts.npcRevelations = this.copyRevelations.run({
        heroId,
        fromHeroId: predecessorId,
        worldId: world
      }).changes

      let sheetSaved = false
      if (input.sheet !== undefined) {
        const sheet = parseInput(
          GameSnapshotSchema,
          input.sheet,
          'successors.createFromPredecessor sheet'
        )
        if (sheet.worldId !== undefined && sheet.worldId !== world) {
          throw new StorageScopeError(
            `successors.createFromPredecessor: sheet world "${sheet.worldId}" does not match "${world}"`
          )
        }
        if (sheet.heroId !== undefined && sheet.heroId !== heroId) {
          throw new StorageScopeError(
            `successors.createFromPredecessor: sheet hero "${sheet.heroId}" does not match "${heroId}"`
          )
        }
        this.insertSnapshot.run({
          id: randomUUID(),
          sessionId: sheet.sessionId,
          campaignId: world,
          heroId,
          seq: 0,
          stateJson: serializeJson(sheet, 'successors.createFromPredecessor sheet'),
          createdAt: now
        })
        sheetSaved = true
      }

      const heroRow = this.selectHeroById.get(heroId)
      if (heroRow === undefined) {
        throw new StorageError(
          `successors.createFromPredecessor: hero "${heroId}" is missing after write`
        )
      }
      return this.resultFor(heroFromRow(heroRow), true, counts, sheetSaved)
    })

    return createSuccessor()
  }

  private resultFor(
    hero: Hero,
    created: boolean,
    counts: SuccessorCopyCounts,
    sheetSaved: boolean
  ): SuccessorCreateResult {
    const companyRow = this.selectCompanyByHero.get(hero.id)
    if (companyRow === undefined) {
      throw new StorageCorruptionError(
        `successors: company for hero "${hero.id}" is missing`
      )
    }
    const companions = this.selectCompanionsByHero
      .all(hero.worldId, hero.id)
      .map(companionFromRow)
    return {
      hero,
      company: companyFromRow(companyRow),
      companions,
      created,
      counts,
      sheetSaved
    }
  }

  /**
   * The root of a predecessor chain: the first hero a line of successors
   * continues. Walking `predecessor_hero_id` keeps `origin_hero_id` stable
   * across any number of generations and rejects a corrupt cycle.
   */
  private resolveOriginHeroId(worldId: WorldId, heroId: HeroId): string {
    const seen = new Set<string>()
    let current: string = heroId
    while (true) {
      if (seen.has(current)) {
        throw new StorageCorruptionError(
          `successors: predecessor chain for hero "${heroId}" contains a cycle`
        )
      }
      seen.add(current)
      const row = this.selectPredecessorChain.get(current)
      if (row === undefined || row.world_id !== worldId) {
        throw new StorageScopeError(
          `successors: hero "${current}" does not belong to world "${worldId}"`
        )
      }
      if (row.predecessor_hero_id === null || row.predecessor_hero_id === '') {
        return row.id
      }
      current = row.predecessor_hero_id
    }
  }
}

/**
 * Opens a database, applies pending migrations, and returns all repositories.
 * Use `:memory:` for tests. `close` is safe to call more than once.
 */
export function createStorage(path: string): Storage {
  const db = openDatabase(path)
  try {
    migrate(db)
  } catch (error) {
    db.close()
    throw error
  }

  const close = (): void => {
    if (db.open) {
      db.close()
    }
  }

  return {
    db,
    events: new SqliteEventRepository(db),
    snapshots: new SqliteSnapshotRepository(db),
    journal: new SqliteJournalRepository(db),
    npcs: new SqliteNpcRepository(db),
    settings: new SqliteSettingsRepository(db),
    worlds: new SqliteWorldRepository(db),
    heroes: new SqliteHeroRepository(db),
    companies: new SqliteCompanyRepository(db),
    companions: new SqliteCompanionRepository(db),
    personalJournal: new SqlitePersonalJournalRepository(db),
    quests: new SqliteQuestRepository(db),
    campaignFacts: new SqliteCampaignFactRepository(db),
    memory: new SqliteMemoryRepository(db),
    npcKnowledge: new SqliteNpcKnowledgeRepository(db),
    npcRevelations: new SqliteNpcRevelationRepository(db),
    successors: new SqliteSuccessorRepository(db),
    chat: new SqliteWorldChatRepository(db),
    worldRecaps: new SqliteWorldRecapRepository(db),
    maps: new SqliteMapRepository(db),
    close
  }
}
