import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'

import {
  HeroProfileSchema,
  LEGACY_CAMPAIGN_ID,
  LEGACY_COMPANY_ID,
  LEGACY_HERO_ID,
  LEGACY_WORLD_CONFIG,
  WorldConfigSchema,
  type HeroProfile,
  type WorldConfig
} from '../shared/world'

/**
 * The only Phase 6/7 migration plan.
 *
 * Freeze §9.1/§9.2: exactly one `version: 2` entry, forward-only, one ordered
 * plan. Phase 7 adds exactly one `version: 3` entry: worlds, heroes, personal
 * scopes, world chat recaps and the legacy `campaign-legacy`/`hero-legacy`
 * mapping. Secrets remain main-only; neither report contains row text.
 *
 * A migration step is applied inside one SQLite transaction. If any step,
 * integrity check, orphan check, or the final version write fails, SQLite
 * rolls the transaction back to the pre-migration schema and data. For file
 * databases a `VACUUM INTO` copy is created first, so a catastrophically
 * corrupted file can still be restored from `game.db.bak-v2-<timestamp>` or
 * `game.db.bak-v3-<timestamp>`.
 */

export {
  LEGACY_CAMPAIGN_ID,
  LEGACY_COMPANY_ID,
  LEGACY_HERO_ID
} from '../shared/world'
export const MIGRATION_REPORT_SETTING_KEY = 'migration.v2.report'
export const MIGRATION_V3_REPORT_SETTING_KEY = 'migration.v3.report'

/** There is exactly one v2 and one v3 migration. Do not add copies elsewhere. */
const V2_SCHEMA_VERSION = 2
const V3_SCHEMA_VERSION = 3

export const V2_STEP_IDS = [
  'campaigns',
  'campaign-columns',
  'campaign-state',
  'chat-messages',
  'npc-secrets',
  'migrate-npc-secrets',
  'memory-tables',
  'memory-fts',
  'extend-journal-npcs',
  'trade-tables',
  'inventory-ledger',
  'scheduled-notifications',
  'combat-results',
  'redact-secrets',
  'finalize'
] as const

export type V2StepId = (typeof V2_STEP_IDS)[number]

/** v3 steps are prefixed so a fault-injection id is unambiguous across plans. */
export const V3_STEP_IDS = [
  'v3:world-columns',
  'v3:heroes',
  'v3:world-registry',
  'v3:chat-world-scope',
  'v3:world-recaps',
  'v3:personal-hero-scope',
  'v3:npc-knowledge',
  'v3:npc-revelations',
  'v3:companies',
  'v3:combat-results-unique',
  'v3:activity-hero-scope',
  'v3:active-world-setting',
  'v3:finalize'
] as const

export type V3StepId = (typeof V3_STEP_IDS)[number]
export type MigrationStepId = V2StepId | V3StepId

export interface MigrateOptions {
  /**
   * Test-only fault injection: throw after the named step has run. The
   * surrounding transaction is rolled back, so this can be repeated safely.
   */
  readonly failAtStep?: MigrationStepId
  /**
   * Test-only stop point: apply migrations up to this schema version. Real
   * callers omit it and always reach `CURRENT_SCHEMA_VERSION`.
   */
  readonly targetVersion?: number
}

export interface MigrationErrorOptions {
  readonly cause?: unknown
  readonly stepId?: MigrationStepId | null
  readonly backupPath?: string | null
}

/** Typed, fail-closed migration failure. Never includes stored row text. */
export class MigrationError extends Error {
  readonly stepId: MigrationStepId | null
  readonly backupPath: string | null

  constructor(message: string, options: MigrationErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'MigrationError'
    this.stepId = options.stepId ?? null
    this.backupPath = options.backupPath ?? null
  }
}

/** The database was created by a newer app build; never mutate it. */
export class MigrationFutureVersionError extends MigrationError {
  readonly currentVersion: number
  readonly supportedVersion: number

  constructor(currentVersion: number, supportedVersion: number) {
    super(
      `migrate: database schema version ${currentVersion} is newer than supported version ${supportedVersion}`
    )
    this.name = 'MigrationFutureVersionError'
    this.currentVersion = currentVersion
    this.supportedVersion = supportedVersion
  }
}

export interface MigrationCounts {
  readonly campaigns: number
  readonly campaignStates: number
  readonly chatMessages: number
  readonly npcSecrets: number
  readonly memoryRecords: number
  readonly quests: number
  readonly campaignFacts: number
  readonly sessionChronicles: number
  readonly memoryProposals: number
  readonly memoryRevisions: number
  readonly tradeMerchants: number
  readonly tradeOffers: number
  readonly tradeLedger: number
  readonly inventoryLedger: number
  readonly scheduledNotifications: number
  readonly combatResults: number
  readonly events: number
  readonly snapshots: number
  readonly journal: number
  readonly npcs: number
}

export interface MigrationRedactions {
  readonly npcSecretsMigrated: number
  readonly invalidNpcSecretsSkipped: number
  readonly snapshotRowsScrubbed: number
  readonly eventRowsScrubbed: number
  readonly snapshotSecretKeysRemoved: number
  readonly eventSecretKeysRemoved: number
}

export interface MigrationReport {
  readonly version: number
  readonly appliedAt: string
  readonly durationMs: number
  readonly backupPath: string | null
  readonly integrityCheck: 'ok'
  readonly legacyCampaignId: string
  readonly counts: MigrationCounts
  readonly redactions: MigrationRedactions
}

export interface MigrationV3Counts {
  readonly worlds: number
  readonly heroes: number
  readonly companies: number
  readonly companions: number
  readonly worldRecaps: number
  readonly npcKnowledge: number
  readonly npcRevelations: number
  readonly journal: number
  readonly quests: number
  readonly campaignFacts: number
  readonly sessionChronicles: number
  readonly memoryRecords: number
  readonly memoryProposals: number
  readonly memoryRevisions: number
  readonly chatMessages: number
  readonly events: number
  readonly snapshots: number
}

/**
 * Durable v3 report. It contains counts and deterministic ids only; row text,
 * journal bodies, prompts and secrets never enter the report.
 */
export interface MigrationV3Report {
  readonly version: number
  readonly appliedAt: string
  readonly durationMs: number
  readonly backupPath: string | null
  readonly integrityCheck: 'ok'
  readonly legacyWorldId: string
  readonly legacyHeroId: string
  readonly activeWorldId: string
  readonly counts: MigrationV3Counts
}

interface Migration {
  readonly version: number
  readonly apply: (db: Database.Database, options: MigrateOptions) => void
}

const V1_SQL = `
  CREATE TABLE events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE NOT NULL,
    session_id TEXT,
    type TEXT NOT NULL,
    actor_id TEXT,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE snapshots (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    state_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE journal (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    important INTEGER NOT NULL DEFAULT 0,
    tags_json TEXT NOT NULL DEFAULT '[]',
    session_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE npcs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT '',
    faction TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    attitude INTEGER NOT NULL DEFAULT 0,
    goals_json TEXT NOT NULL DEFAULT '[]',
    fears_json TEXT NOT NULL DEFAULT '[]',
    secrets_json TEXT NOT NULL DEFAULT '[]',
    last_seen TEXT,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX idx_events_session_id ON events(session_id);
  CREATE INDEX idx_events_created_at ON events(created_at);
  CREATE INDEX idx_events_session_seq ON events(session_id, seq);
  CREATE INDEX idx_snapshots_session_seq ON snapshots(session_id, seq DESC);
  CREATE INDEX idx_journal_session_id ON journal(session_id);
  CREATE INDEX idx_journal_created_at ON journal(created_at);
  CREATE INDEX idx_journal_important ON journal(important);
  CREATE INDEX idx_npcs_name ON npcs(name);
`

const V4_SCHEMA_VERSION = 4

const V4_SQL = `
  CREATE TABLE IF NOT EXISTS map_templates (
    id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    level TEXT NOT NULL CHECK (level IN ('world', 'region', 'city')),
    width INTEGER NOT NULL CHECK (width > 0),
    height INTEGER NOT NULL CHECK (height > 0),
    svg_asset TEXT NOT NULL,
    biome TEXT NOT NULL DEFAULT '',
    data_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (id, version)
  );

  CREATE TABLE IF NOT EXISTS world_maps (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    parent_map_id TEXT REFERENCES world_maps(id) ON DELETE CASCADE,
    template_id TEXT NOT NULL,
    template_version INTEGER NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('world', 'region', 'city')),
    variant_seed TEXT NOT NULL,
    party_node_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (template_id, template_version)
      REFERENCES map_templates(id, version)
  );

  CREATE INDEX IF NOT EXISTS idx_world_maps_campaign
    ON world_maps(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_world_maps_parent
    ON world_maps(parent_map_id);

  CREATE TABLE IF NOT EXISTS map_nodes (
    id TEXT PRIMARY KEY,
    map_id TEXT NOT NULL REFERENCES world_maps(id) ON DELETE CASCADE,
    template_node_id TEXT,
    kind TEXT NOT NULL CHECK (
      kind IN ('settlement', 'poi', 'merchant', 'resource', 'encounter', 'entrance')
    ),
    x REAL NOT NULL CHECK (x >= 0),
    y REAL NOT NULL CHECK (y >= 0),
    name_ru TEXT NOT NULL,
    name_en TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'hidden'
      CHECK (visibility IN ('hidden', 'discovered')),
    discovered_at TEXT,
    source TEXT NOT NULL DEFAULT 'template'
      CHECK (source IN ('template', 'ai', 'player', 'engine')),
    rarity TEXT NOT NULL DEFAULT 'common' CHECK (
      rarity IN ('common', 'uncommon', 'rare', 'very-rare', 'legendary')
    ),
    slot_id TEXT,
    UNIQUE (map_id, template_node_id)
  );

  CREATE INDEX IF NOT EXISTS idx_map_nodes_map
    ON map_nodes(map_id);
  CREATE INDEX IF NOT EXISTS idx_map_nodes_visibility
    ON map_nodes(map_id, visibility);

  CREATE TABLE IF NOT EXISTS map_edges (
    id TEXT PRIMARY KEY,
    map_id TEXT NOT NULL REFERENCES world_maps(id) ON DELETE CASCADE,
    from_node_id TEXT NOT NULL REFERENCES map_nodes(id) ON DELETE CASCADE,
    to_node_id TEXT NOT NULL REFERENCES map_nodes(id) ON DELETE CASCADE,
    distance_km REAL NOT NULL CHECK (distance_km >= 0),
    travel_hours REAL NOT NULL CHECK (travel_hours >= 0),
    mode TEXT NOT NULL CHECK (mode IN ('road', 'trail', 'river', 'sea')),
    discovered INTEGER NOT NULL DEFAULT 0 CHECK (discovered IN (0, 1)),
    UNIQUE (map_id, from_node_id, to_node_id)
  );

  CREATE INDEX IF NOT EXISTS idx_map_edges_map
    ON map_edges(map_id);

  CREATE TABLE IF NOT EXISTS map_merchants (
    id TEXT PRIMARY KEY,
    map_id TEXT NOT NULL REFERENCES world_maps(id) ON DELETE CASCADE,
    node_id TEXT NOT NULL REFERENCES map_nodes(id) ON DELETE CASCADE,
    npc_id TEXT,
    template_slot_id TEXT NOT NULL,
    tier TEXT NOT NULL CHECK (
      tier IN ('common', 'uncommon', 'rare', 'very-rare', 'legendary')
    ),
    rarity TEXT NOT NULL CHECK (
      rarity IN ('common', 'uncommon', 'rare', 'very-rare', 'legendary')
    ),
    trade_merchant_id TEXT,
    last_visit_at TEXT,
    UNIQUE (map_id, template_slot_id)
  );

  CREATE INDEX IF NOT EXISTS idx_map_merchants_map
    ON map_merchants(map_id);
  CREATE INDEX IF NOT EXISTS idx_map_merchants_node
    ON map_merchants(node_id);
`

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    apply: (db) => {
      const apply = db.transaction(() => {
        db.exec(V1_SQL)
        setSchemaVersion(db, 1)
      })
      apply()
    }
  },
  {
    version: V2_SCHEMA_VERSION,
    apply: applyV2Migration
  },
  {
    version: V3_SCHEMA_VERSION,
    apply: applyV3Migration
  },
  {
    version: V4_SCHEMA_VERSION,
    apply: applyV4Migration
  }
]

export const CURRENT_SCHEMA_VERSION: number = MIGRATIONS.reduce(
  (maxVersion, migration) => Math.max(maxVersion, migration.version),
  0
)

/** Version registry used by tests to prove there is exactly one v2 plan. */
export const MIGRATION_VERSIONS: readonly number[] = MIGRATIONS.map(
  (migration) => migration.version
)

/**
 * Applies all pending migrations and returns the resulting schema version.
 * Refuses to touch a database created by a newer app version.
 */
export function migrate(db: Database.Database, options: MigrateOptions = {}): number {
  const currentVersion = readSchemaVersion(db)

  if (currentVersion > CURRENT_SCHEMA_VERSION) {
    throw new MigrationFutureVersionError(currentVersion, CURRENT_SCHEMA_VERSION)
  }

  const allStepIds = new Set<string>([...V2_STEP_IDS, ...V3_STEP_IDS])
  if (options.failAtStep !== undefined && !allStepIds.has(options.failAtStep)) {
    throw new MigrationError(
      `migrate: unknown migration step "${String(options.failAtStep)}"`
    )
  }

  const targetVersion = options.targetVersion ?? CURRENT_SCHEMA_VERSION
  if (
    !Number.isInteger(targetVersion) ||
    targetVersion < 0 ||
    targetVersion > CURRENT_SCHEMA_VERSION
  ) {
    throw new MigrationError(
      `migrate: targetVersion ${String(targetVersion)} is outside 0..${CURRENT_SCHEMA_VERSION}`
    )
  }

  let appliedVersion = currentVersion
  for (const migration of MIGRATIONS) {
    if (migration.version <= appliedVersion) {
      continue
    }
    if (migration.version > targetVersion) {
      break
    }
    migration.apply(db, options)
    appliedVersion = migration.version
  }

  return appliedVersion
}

function readSchemaVersion(db: Database.Database): number {
  const value = db.pragma('user_version', { simple: true })
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new MigrationError(`migrate: unexpected PRAGMA user_version value: ${String(value)}`)
  }
  return value
}

function setSchemaVersion(db: Database.Database, version: number): void {
  // PRAGMA does not accept bound parameters; the version is a local integer.
  db.pragma(`user_version = ${version}`)
}

// ---------------------------------------------------------------------------
// v2 ordered plan
// ---------------------------------------------------------------------------

interface V2RedactionStats {
  npcSecretsMigrated: number
  invalidNpcSecretsSkipped: number
  snapshotRowsScrubbed: number
  eventRowsScrubbed: number
  snapshotSecretKeysRemoved: number
  eventSecretKeysRemoved: number
}

interface V2Context {
  readonly now: string
  readonly redactions: V2RedactionStats
}

interface V2Step {
  readonly id: V2StepId
  readonly run: (db: Database.Database, context: V2Context) => void
}

const V2_STEPS: readonly V2Step[] = [
  { id: 'campaigns', run: createCampaignTables },
  { id: 'campaign-columns', run: addCampaignColumns },
  { id: 'campaign-state', run: createCampaignState },
  { id: 'chat-messages', run: createChatMessages },
  { id: 'npc-secrets', run: createNpcSecrets },
  { id: 'migrate-npc-secrets', run: migrateNpcSecrets },
  { id: 'memory-tables', run: createMemoryTables },
  { id: 'memory-fts', run: createMemoryFts },
  { id: 'extend-journal-npcs', run: extendJournalAndNpcs },
  { id: 'trade-tables', run: createTradeTables },
  { id: 'inventory-ledger', run: createInventoryLedger },
  { id: 'scheduled-notifications', run: createScheduledNotifications },
  { id: 'combat-results', run: createCombatResults },
  { id: 'redact-secrets', run: redactLegacySecrets }
]

function applyV2Migration(db: Database.Database, options: MigrateOptions): void {
  const backupPath = createV2Backup(db)
  const now = new Date().toISOString()
  const startedAt = Date.now()
  const redactions: V2RedactionStats = {
    npcSecretsMigrated: 0,
    invalidNpcSecretsSkipped: 0,
    snapshotRowsScrubbed: 0,
    eventRowsScrubbed: 0,
    snapshotSecretKeysRemoved: 0,
    eventSecretKeysRemoved: 0
  }
  const context: V2Context = { now, redactions }

  let currentStep: V2StepId | null = null
  const apply = db.transaction(() => {
    for (const step of V2_STEPS) {
      currentStep = step.id
      step.run(db, context)
      if (options.failAtStep === step.id) {
        throw new MigrationError(`migrate: injected failure at v2 step "${step.id}"`, {
          stepId: step.id,
          backupPath
        })
      }
    }

    currentStep = 'finalize'
    finalizeV2(db, {
      backupPath,
      startedAt,
      redactions
    })
    if (options.failAtStep === 'finalize') {
      throw new MigrationError('migrate: injected failure at v2 step "finalize"', {
        stepId: 'finalize',
        backupPath
      })
    }

    setSchemaVersion(db, V2_SCHEMA_VERSION)
  })

  try {
    apply()
  } catch (error) {
    if (error instanceof MigrationError) {
      throw error
    }

    let integrity = 'unknown'
    try {
      integrity = readIntegrityCheck(db)
    } catch {
      // Keep the original failure; the backup path is still reported.
    }

    const rollbackNote =
      integrity === 'ok'
        ? 'transaction rolled back'
        : `integrity check: ${integrity}; restore from ${backupPath ?? 'no file backup (in-memory database)'}`

    throw new MigrationError(
      `migrate: v2 migration failed at step "${currentStep ?? 'backup'}" (${rollbackNote})`,
      {
        cause: error,
        stepId: currentStep,
        backupPath
      }
    )
  }
}

// ---------------------------------------------------------------------------
// 1. Backup / integrity
// ---------------------------------------------------------------------------

function createV2Backup(db: Database.Database): string | null {
  return createMigrationBackup(db, 2)
}

function createV3Backup(db: Database.Database): string | null {
  return createMigrationBackup(db, 3)
}

function createMigrationBackup(db: Database.Database, version: 2 | 3): string | null {
  const databasePath = readMainDatabasePath(db)
  if (databasePath === null) {
    // In-memory databases have no persistent bytes to copy. The migration
    // transaction is still the rollback boundary.
    return null
  }

  const before = readIntegrityCheck(db)
  if (before !== 'ok') {
    throw new MigrationError(
      `migrate: integrity_check failed before v${version} migration: ${before}`
    )
  }

  const backupPath = nextBackupPath(databasePath, version)
  mkdirSync(dirname(backupPath), { recursive: true })
  // `VACUUM INTO` is a consistent online copy; it must run outside a
  // transaction. The path is a local value and is quoted, not user input.
  db.exec(`VACUUM INTO ${quoteSqlString(backupPath)}`)
  verifyBackupFile(backupPath)

  return backupPath
}

function readMainDatabasePath(db: Database.Database): string | null {
  const rows = db.pragma('database_list') as Array<{ name: string; file: string }>
  const main = rows.find((row) => row.name === 'main')
  if (main === undefined) {
    return null
  }
  const file = main.file
  if (file.length === 0 || file === ':memory:') {
    return null
  }
  return file
}

function nextBackupPath(databasePath: string, version: 2 | 3): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const base = `${databasePath}.bak-v${version}-${stamp}`
  if (!existsSync(base)) {
    return base
  }
  for (let index = 1; index < 1_000; index += 1) {
    const candidate = `${base}-${index}`
    if (!existsSync(candidate)) {
      return candidate
    }
  }
  throw new MigrationError(
    `migrate: could not allocate a unique v${version} backup path`
  )
}

function verifyBackupFile(backupPath: string): void {
  const backup = new Database(backupPath, { readonly: true, fileMustExist: true })
  try {
    const integrity = backup.pragma('integrity_check', { simple: true })
    if (integrity !== 'ok') {
      throw new MigrationError(
        `migrate: backup integrity_check failed for ${backupPath}: ${String(integrity)}`
      )
    }
  } finally {
    backup.close()
  }
}

function readIntegrityCheck(db: Database.Database): string {
  const value = db.pragma('integrity_check', { simple: true })
  return typeof value === 'string' ? value : String(value)
}

function quoteSqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`
}

// ---------------------------------------------------------------------------
// 2. Campaigns
// ---------------------------------------------------------------------------

function createCampaignTables(db: Database.Database, context: V2Context): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('setup', 'active', 'ending', 'ended', 'deleted')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      ended_at TEXT,
      deleted_at TEXT,
      purge_after TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);
    CREATE INDEX IF NOT EXISTS idx_campaigns_purge_after
      ON campaigns(purge_after) WHERE purge_after IS NOT NULL;
  `)

  db.prepare(
    `INSERT OR IGNORE INTO campaigns
       (id, name, status, created_at, updated_at, ended_at, deleted_at, purge_after)
     VALUES
       (@id, @name, @status, @createdAt, @updatedAt, NULL, NULL, NULL)`
  ).run({
    id: LEGACY_CAMPAIGN_ID,
    name: 'Осколки короны',
    status: 'active',
    createdAt: context.now,
    updatedAt: context.now
  })
}

// ---------------------------------------------------------------------------
// 3. campaign_id on legacy tables
// ---------------------------------------------------------------------------

function addCampaignColumns(db: Database.Database): void {
  ensureColumn(db, 'events', 'campaign_id', "TEXT NOT NULL DEFAULT 'campaign-legacy'")
  ensureColumn(db, 'snapshots', 'campaign_id', "TEXT NOT NULL DEFAULT 'campaign-legacy'")
  ensureColumn(db, 'journal', 'campaign_id', "TEXT NOT NULL DEFAULT 'campaign-legacy'")
  ensureColumn(db, 'npcs', 'campaign_id', "TEXT NOT NULL DEFAULT 'campaign-legacy'")

  for (const table of ['events', 'snapshots', 'journal', 'npcs']) {
    db.prepare(
      `UPDATE ${quoteIdentifier(table)}
       SET campaign_id = ?
       WHERE campaign_id IS NULL OR campaign_id = ''`
    ).run(LEGACY_CAMPAIGN_ID)
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_events_campaign_created_at
      ON events(campaign_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_snapshots_campaign_created_at
      ON snapshots(campaign_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_journal_campaign_created_at
      ON journal(campaign_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_npcs_campaign_updated_at
      ON npcs(campaign_id, updated_at);
  `)
}

// ---------------------------------------------------------------------------
// 4. campaign_state
// ---------------------------------------------------------------------------

function createCampaignState(db: Database.Database, context: V2Context): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS campaign_state (
      campaign_id TEXT PRIMARY KEY
        REFERENCES campaigns(id) ON DELETE CASCADE,
      status TEXT NOT NULL
        CHECK (status IN ('setup', 'active', 'ending', 'ended', 'deleted')),
      stage TEXT NOT NULL
        CHECK (stage IN ('prologue', 'act-1', 'act-2', 'act-3', 'finale', 'ended')),
      arc_number INTEGER NOT NULL DEFAULT 1
        CHECK (arc_number BETWEEN 1 AND 999),
      milestones_json TEXT NOT NULL DEFAULT '[]',
      deadline_json TEXT NOT NULL DEFAULT '{"kind":"milestones","remaining":0}',
      ending_json TEXT,
      started_at TEXT NOT NULL,
      last_session_id TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_state_status
      ON campaign_state(status);
  `)

  db.prepare(
    `INSERT OR IGNORE INTO campaign_state
       (campaign_id, status, stage, arc_number, milestones_json, deadline_json,
        ending_json, started_at, last_session_id, updated_at)
     VALUES
       (@campaignId, 'active', 'act-1', 1, '[]',
        '{"kind":"milestones","remaining":0}', NULL, @startedAt, @lastSessionId, @updatedAt)`
  ).run({
    campaignId: LEGACY_CAMPAIGN_ID,
    startedAt: readLegacyStartedAt(db, context.now),
    lastSessionId: readLegacySessionId(db),
    updatedAt: context.now
  })
}

function readLegacySessionId(db: Database.Database): string {
  const snapshot = db
    .prepare<[], { session_id: string }>(
      `SELECT session_id
       FROM snapshots
       WHERE session_id IS NOT NULL AND session_id <> ''
       ORDER BY seq DESC, created_at DESC, rowid DESC
       LIMIT 1`
    )
    .get()
  if (snapshot !== undefined) {
    return snapshot.session_id
  }

  const event = db
    .prepare<[], { session_id: string }>(
      `SELECT session_id
       FROM events
       WHERE session_id IS NOT NULL AND session_id <> ''
       ORDER BY seq DESC
       LIMIT 1`
    )
    .get()
  return event?.session_id ?? 'session-phase-0'
}

function readLegacyStartedAt(db: Database.Database, fallback: string): string {
  const snapshot = db
    .prepare<[], { value: string | null }>('SELECT MIN(created_at) AS value FROM snapshots')
    .get()
  if (snapshot !== undefined && snapshot.value !== null) {
    return snapshot.value
  }

  const event = db
    .prepare<[], { value: string | null }>('SELECT MIN(created_at) AS value FROM events')
    .get()
  return event?.value ?? fallback
}

// ---------------------------------------------------------------------------
// 5. Chat
// ---------------------------------------------------------------------------

function createChatMessages(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
      addressed_json TEXT NOT NULL DEFAULT '[]',
      suggestions_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      seq INTEGER NOT NULL CHECK (seq >= 0)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_messages_campaign_seq
      ON chat_messages(campaign_id, seq);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created_at
      ON chat_messages(session_id, created_at);
  `)
}

// ---------------------------------------------------------------------------
// 6. NPC secrets, main-only
// ---------------------------------------------------------------------------

function createNpcSecrets(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS npc_secrets (
      id TEXT PRIMARY KEY,
      npc_id TEXT NOT NULL REFERENCES npcs(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      text TEXT NOT NULL CHECK (length(text) > 0),
      visibility TEXT NOT NULL DEFAULT 'secret'
        CHECK (visibility IN ('player', 'secret', 'gm')),
      source TEXT NOT NULL DEFAULT 'seed'
        CHECK (source IN ('player', 'ai', 'seed', 'engine')),
      revealed_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_npc_secrets_npc_id
      ON npc_secrets(npc_id);
    CREATE INDEX IF NOT EXISTS idx_npc_secrets_campaign_visibility
      ON npc_secrets(campaign_id, visibility);
    CREATE INDEX IF NOT EXISTS idx_npc_secrets_revealed_at
      ON npc_secrets(revealed_at);
  `)
}

interface LegacyNpcSecretsRow {
  id: string
  campaign_id: string
  secrets_json: string
}

function migrateNpcSecrets(db: Database.Database, context: V2Context): void {
  const rows = db
    .prepare<[], LegacyNpcSecretsRow>(
      'SELECT id, campaign_id, secrets_json FROM npcs ORDER BY id'
    )
    .all()

  const insert = db.prepare(
    `INSERT OR IGNORE INTO npc_secrets
       (id, npc_id, campaign_id, text, visibility, source, revealed_at, created_at)
     VALUES
       (@id, @npcId, @campaignId, @text, 'secret', 'seed', NULL, @createdAt)`
  )

  for (const row of rows) {
    let parsed: unknown
    try {
      parsed = JSON.parse(row.secrets_json)
    } catch (cause) {
      throw new MigrationError(
        `migrate: npcs(${row.id}).secrets_json is not valid JSON`,
        { cause, stepId: 'migrate-npc-secrets' }
      )
    }

    if (!Array.isArray(parsed)) {
      throw new MigrationError(
        `migrate: npcs(${row.id}).secrets_json is not a JSON array`,
        { stepId: 'migrate-npc-secrets' }
      )
    }

    for (let index = 0; index < parsed.length; index += 1) {
      const secret = parsed[index]
      if (typeof secret !== 'string' || secret.trim().length === 0) {
        context.redactions.invalidNpcSecretsSkipped += 1
        continue
      }
      insert.run({
        id: `${row.id}:secret:${index}`,
        npcId: row.id,
        campaignId: row.campaign_id || LEGACY_CAMPAIGN_ID,
        text: secret,
        createdAt: context.now
      })
      context.redactions.npcSecretsMigrated += 1
    }
  }

  // The column stays for repository compatibility, but no legacy bytes remain.
  db.prepare("UPDATE npcs SET secrets_json = '[]' WHERE secrets_json <> '[]'").run()
}

// ---------------------------------------------------------------------------
// 7. Memory
// ---------------------------------------------------------------------------

function createMemoryTables(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_records (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      type TEXT NOT NULL
        CHECK (type IN ('journal', 'quest', 'npc', 'fact', 'chronicle')),
      stable_key TEXT NOT NULL,
      source TEXT NOT NULL
        CHECK (source IN ('player', 'ai', 'seed', 'engine')),
      visibility TEXT NOT NULL
        CHECK (visibility IN ('player', 'secret', 'gm')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived', 'deleted')),
      importance INTEGER NOT NULL DEFAULT 0
        CHECK (importance BETWEEN 0 AND 5),
      revision INTEGER NOT NULL DEFAULT 1
        CHECK (revision >= 1),
      title TEXT,
      body TEXT,
      tags_json TEXT NOT NULL DEFAULT '[]',
      locked_fields_json TEXT NOT NULL DEFAULT '[]',
      deleted_by_player INTEGER NOT NULL DEFAULT 0
        CHECK (deleted_by_player IN (0, 1)),
      origin_directive_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (type, stable_key)
    );

    CREATE INDEX IF NOT EXISTS idx_memory_records_campaign_type_status
      ON memory_records(campaign_id, type, status);
    CREATE INDEX IF NOT EXISTS idx_memory_records_visibility_status
      ON memory_records(visibility, status);
    CREATE INDEX IF NOT EXISTS idx_memory_records_importance_updated_at
      ON memory_records(importance, updated_at);

    CREATE TABLE IF NOT EXISTS quests (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      stable_key TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      quest_status TEXT NOT NULL DEFAULT 'active'
        CHECK (quest_status IN ('active', 'completed', 'failed', 'paused', 'abandoned')),
      importance INTEGER NOT NULL DEFAULT 0
        CHECK (importance BETWEEN 0 AND 5),
      session_id TEXT,
      visibility TEXT NOT NULL DEFAULT 'player'
        CHECK (visibility IN ('player', 'secret', 'gm')),
      source TEXT NOT NULL DEFAULT 'seed'
        CHECK (source IN ('player', 'ai', 'seed', 'engine')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived', 'deleted')),
      revision INTEGER NOT NULL DEFAULT 1
        CHECK (revision >= 1),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_quests_campaign_status
      ON quests(campaign_id, quest_status);
    CREATE INDEX IF NOT EXISTS idx_quests_visibility_status
      ON quests(visibility, status);

    CREATE TABLE IF NOT EXISTS campaign_facts (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      stable_key TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL
        CHECK (kind IN ('location', 'faction', 'relationship', 'event', 'lore', 'thread')),
      subject_key TEXT NOT NULL,
      predicate TEXT NOT NULL,
      value TEXT NOT NULL,
      object_key TEXT,
      thread_status TEXT,
      visibility TEXT NOT NULL DEFAULT 'player'
        CHECK (visibility IN ('player', 'secret', 'gm')),
      source TEXT NOT NULL DEFAULT 'seed'
        CHECK (source IN ('player', 'ai', 'seed', 'engine')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived', 'deleted')),
      importance INTEGER NOT NULL DEFAULT 0
        CHECK (importance BETWEEN 0 AND 5),
      revision INTEGER NOT NULL DEFAULT 1
        CHECK (revision >= 1),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_facts_campaign_kind
      ON campaign_facts(campaign_id, kind);
    CREATE INDEX IF NOT EXISTS idx_campaign_facts_subject
      ON campaign_facts(subject_key, predicate);

    CREATE TABLE IF NOT EXISTS session_chronicles (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      stable_key TEXT NOT NULL UNIQUE,
      summary TEXT NOT NULL,
      highlights_json TEXT NOT NULL DEFAULT '[]',
      open_thread_keys_json TEXT NOT NULL DEFAULT '[]',
      ended_at TEXT NOT NULL,
      previous_chronicle_id TEXT,
      visibility TEXT NOT NULL DEFAULT 'player'
        CHECK (visibility IN ('player', 'secret', 'gm')),
      source TEXT NOT NULL DEFAULT 'engine'
        CHECK (source IN ('player', 'ai', 'seed', 'engine')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived', 'deleted')),
      importance INTEGER NOT NULL DEFAULT 0
        CHECK (importance BETWEEN 0 AND 5),
      revision INTEGER NOT NULL DEFAULT 1
        CHECK (revision >= 1),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (session_id, revision)
    );

    CREATE INDEX IF NOT EXISTS idx_session_chronicles_campaign_ended_at
      ON session_chronicles(campaign_id, ended_at);

    CREATE TABLE IF NOT EXISTS memory_proposals (
      proposal_id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      turn_id TEXT,
      directive_id TEXT,
      target_type TEXT NOT NULL,
      target_key TEXT,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'applied')),
      content_hash TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_memory_proposals_status_expires_at
      ON memory_proposals(status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_memory_proposals_target
      ON memory_proposals(target_type, target_key);

    CREATE TABLE IF NOT EXISTS memory_revisions (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      record_type TEXT NOT NULL,
      record_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      directive_id TEXT,
      actor TEXT NOT NULL
        CHECK (actor IN ('player', 'ai', 'seed', 'engine')),
      before_json TEXT,
      after_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_memory_revisions_record
      ON memory_revisions(record_type, record_id, revision);
  `)
}

const MEMORY_FTS_CREATE_SQL = `
  CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
    record_type UNINDEXED,
    record_id UNINDEXED,
    stable_key,
    title,
    body,
    tags,
    tokenize = 'unicode61 remove_diacritics 2'
  );
`

function createMemoryFts(db: Database.Database): void {
  // Standalone FTS5 index. Per freeze §9.2 and the memory backlog, the index
  // is rebuilt explicitly after writes rather than synchronized by triggers
  // on every table. A full rebuild drops the virtual table so no stale FTS5
  // tokens can survive rowid reuse.
  db.exec(MEMORY_FTS_CREATE_SQL)
}

/** Rebuilds the standalone FTS index from `memory_records`. */
export function rebuildMemoryFtsIndex(db: Database.Database): void {
  const fts = db
    .prepare<[], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'memory_fts'"
    )
    .get()
  const records = db
    .prepare<[], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'memory_records'"
    )
    .get()
  if (fts === undefined || records === undefined) {
    return
  }

  // DROP+CREATE is the only reliably clean rebuild for a standalone FTS5
  // table: `DELETE FROM memory_fts` can leave tokens searchable when rowids
  // are reused immediately.
  db.exec('DROP TABLE IF EXISTS memory_fts')
  db.exec(MEMORY_FTS_CREATE_SQL)
  db.prepare(
    `INSERT INTO memory_fts (rowid, record_type, record_id, stable_key, title, body, tags)
     SELECT row_number() OVER (ORDER BY rowid),
            type, id, stable_key, coalesce(title, ''), coalesce(body, ''), tags_json
     FROM memory_records`
  ).run()
}

// ---------------------------------------------------------------------------
// 8. Journal / NPC memory metadata
// ---------------------------------------------------------------------------

function extendJournalAndNpcs(db: Database.Database): void {
  for (const [table, columns] of [
    [
      'journal',
      [
        ['stable_key', 'TEXT'],
        ['source', "TEXT NOT NULL DEFAULT 'player'"],
        ['visibility', "TEXT NOT NULL DEFAULT 'player'"],
        ['importance', 'INTEGER NOT NULL DEFAULT 0'],
        ['status', "TEXT NOT NULL DEFAULT 'active'"],
        ['revision', 'INTEGER NOT NULL DEFAULT 1'],
        ['locked_fields_json', "TEXT NOT NULL DEFAULT '[]'"],
        ['deleted_by_player', 'INTEGER NOT NULL DEFAULT 0'],
        ['origin_directive_id', 'TEXT'],
        ['updated_at', 'TEXT']
      ]
    ],
    [
      'npcs',
      [
        ['stable_key', 'TEXT'],
        ['source', "TEXT NOT NULL DEFAULT 'seed'"],
        ['visibility', "TEXT NOT NULL DEFAULT 'player'"],
        ['importance', 'INTEGER NOT NULL DEFAULT 0'],
        ['status', "TEXT NOT NULL DEFAULT 'active'"],
        ['revision', 'INTEGER NOT NULL DEFAULT 1'],
        ['locked_fields_json', "TEXT NOT NULL DEFAULT '[]'"],
        ['deleted_by_player', 'INTEGER NOT NULL DEFAULT 0'],
        ['origin_directive_id', 'TEXT']
      ]
    ]
  ] as const) {
    for (const [column, definition] of columns) {
      ensureColumn(db, table, column, definition)
    }
  }

  db.exec(`
    UPDATE journal
    SET updated_at = created_at
    WHERE updated_at IS NULL;

    UPDATE journal
    SET importance = CASE WHEN important <> 0 THEN 4 ELSE 0 END
    WHERE importance = 0 AND important <> 0;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_journal_stable_key
      ON journal(stable_key) WHERE stable_key IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_npcs_stable_key
      ON npcs(stable_key) WHERE stable_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_journal_importance_updated_at
      ON journal(importance, updated_at);
    CREATE INDEX IF NOT EXISTS idx_npcs_visibility_status
      ON npcs(visibility, status);
  `)
}

// ---------------------------------------------------------------------------
// 9. Trade
// ---------------------------------------------------------------------------

function createTradeTables(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS trade_merchants (
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      merchant_id TEXT NOT NULL,
      authored_id TEXT,
      merchant_instance_id TEXT,
      template_id TEXT,
      quality_tier TEXT NOT NULL
        CHECK (quality_tier IN ('common', 'uncommon', 'rare', 'very-rare', 'legendary')),
      gold_cp INTEGER NOT NULL CHECK (gold_cp >= 0),
      attitude INTEGER NOT NULL DEFAULT 0 CHECK (attitude BETWEEN -5 AND 5),
      stock_json TEXT NOT NULL DEFAULT '[]',
      haggle_json TEXT,
      ai_price_multiplier REAL NOT NULL DEFAULT 1
        CHECK (ai_price_multiplier BETWEEN 0.8 AND 1.2),
      price_version INTEGER NOT NULL DEFAULT 0 CHECK (price_version >= 0),
      theft_attempts INTEGER NOT NULL DEFAULT 0 CHECK (theft_attempts >= 0),
      hostile INTEGER NOT NULL DEFAULT 0 CHECK (hostile IN (0, 1)),
      generated_seed TEXT,
      visit_id TEXT NOT NULL,
      price_adjustment_json TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, merchant_id)
    );

    CREATE INDEX IF NOT EXISTS idx_trade_merchants_campaign
      ON trade_merchants(campaign_id);

    -- Idempotency receipt only. TradeQuote remains ephemeral per freeze §6.3:
    -- prices/lines are not persisted here, and AcceptedOffer does not exist.
    CREATE TABLE IF NOT EXISTS trade_offers (
      offer_id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      merchant_id TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('buy', 'sell')),
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'committed', 'expired', 'cancelled')),
      transaction_id TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_trade_offers_campaign_status
      ON trade_offers(campaign_id, status);
    CREATE INDEX IF NOT EXISTS idx_trade_offers_expires_at
      ON trade_offers(expires_at);

    CREATE TABLE IF NOT EXISTS trade_ledger (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      offer_id TEXT NOT NULL UNIQUE,
      session_id TEXT,
      merchant_id TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('buy', 'sell')),
      status TEXT NOT NULL DEFAULT 'committed',
      total_cp INTEGER NOT NULL CHECK (total_cp >= 0),
      wallet_after_json TEXT NOT NULL,
      merchant_gold_after INTEGER NOT NULL CHECK (merchant_gold_after >= 0),
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_trade_ledger_campaign_created_at
      ON trade_ledger(campaign_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_trade_ledger_merchant_created_at
      ON trade_ledger(merchant_id, created_at);
  `)
}

// ---------------------------------------------------------------------------
// 10. Destructive inventory ledger
// ---------------------------------------------------------------------------

function createInventoryLedger(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS inventory_ledger (
      id TEXT PRIMARY KEY,
      command_id TEXT NOT NULL UNIQUE,
      directive_id TEXT,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      session_id TEXT,
      kind TEXT NOT NULL
        CHECK (kind IN ('inventory.break', 'inventory.confiscate', 'currency.take')),
      item_id TEXT,
      amount_cp INTEGER,
      before_json TEXT NOT NULL,
      after_json TEXT NOT NULL,
      reason TEXT NOT NULL,
      policy TEXT NOT NULL CHECK (policy IN ('auto', 'confirm', 'disabled')),
      created_at TEXT NOT NULL,
      CHECK ((item_id IS NULL) <> (amount_cp IS NULL))
    );

    CREATE INDEX IF NOT EXISTS idx_inventory_ledger_campaign_created_at
      ON inventory_ledger(campaign_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_inventory_ledger_kind_created_at
      ON inventory_ledger(kind, created_at);
  `)
}

// ---------------------------------------------------------------------------
// 11. Notifications
// ---------------------------------------------------------------------------

function createScheduledNotifications(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS scheduled_notifications (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      kind TEXT NOT NULL
        CHECK (kind IN ('ai.push', 'quest.timer', 'system', 'combat.digest', 'digest', 'meta.reminder')),
      title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
      body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
      clock TEXT NOT NULL CHECK (clock IN ('game', 'real')),
      due_game_minute INTEGER CHECK (due_game_minute IS NULL OR due_game_minute >= 0),
      due_at_utc TEXT,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'deferred', 'claimed', 'delivered', 'expired', 'cancelled', 'failed')),
      importance TEXT NOT NULL DEFAULT 'normal'
        CHECK (importance IN ('low', 'normal', 'high', 'critical')),
      dedupe_key TEXT NOT NULL,
      expires_at TEXT,
      related_entity_json TEXT,
      payload_json TEXT NOT NULL DEFAULT '{}'
        CHECK (length(CAST(payload_json AS BLOB)) <= 4096),
      source TEXT NOT NULL DEFAULT 'engine'
        CHECK (source IN ('ai', 'engine', 'quest', 'user')),
      directive_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      claim_expires_at TEXT,
      delivered_channel TEXT,
      delivered_at_utc TEXT,
      read_at_utc TEXT,
      acknowledged_at_utc TEXT,
      attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
      deferred_by_combat_id TEXT,
      digest_id TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_scheduled_notifications_status_due_game
      ON scheduled_notifications(status, due_game_minute);
    CREATE INDEX IF NOT EXISTS idx_scheduled_notifications_session_dedupe
      ON scheduled_notifications(session_id, dedupe_key);
    CREATE INDEX IF NOT EXISTS idx_scheduled_notifications_status_due_at
      ON scheduled_notifications(status, due_at_utc);
    CREATE INDEX IF NOT EXISTS idx_scheduled_notifications_campaign_status
      ON scheduled_notifications(campaign_id, status);
  `)
}

// ---------------------------------------------------------------------------
// 12. Combat history
// ---------------------------------------------------------------------------

function createCombatResults(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS combat_results (
      result_id TEXT PRIMARY KEY,
      combat_id TEXT NOT NULL UNIQUE,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      outcome TEXT NOT NULL
        CHECK (outcome IN ('victory', 'defeat', 'retreat', 'enemies-fled', 'character-death', 'tpk')),
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_combat_results_campaign_created_at
      ON combat_results(campaign_id, created_at);
  `)
}

// ---------------------------------------------------------------------------
// 13. Legacy secrets redaction
// ---------------------------------------------------------------------------

interface JsonAuditCounter {
  keysRemoved: number
}

function redactLegacySecrets(db: Database.Database, context: V2Context): void {
  const snapshots = db
    .prepare<[], { id: string; state_json: string }>('SELECT id, state_json FROM snapshots')
    .all()
  const updateSnapshot = db.prepare('UPDATE snapshots SET state_json = ? WHERE id = ?')

  for (const row of snapshots) {
    const counter: JsonAuditCounter = { keysRemoved: 0 }
    const cleaned = stripSecretKeys(parseStoredJsonForMigration(row.state_json, `snapshots(${row.id})`), counter)
    if (counter.keysRemoved === 0) {
      continue
    }
    updateSnapshot.run(JSON.stringify(cleaned), row.id)
    context.redactions.snapshotRowsScrubbed += 1
    context.redactions.snapshotSecretKeysRemoved += counter.keysRemoved
  }

  const events = db
    .prepare<[], { seq: number; payload_json: string }>('SELECT seq, payload_json FROM events')
    .all()
  const updateEvent = db.prepare('UPDATE events SET payload_json = ? WHERE seq = ?')

  for (const row of events) {
    const counter: JsonAuditCounter = { keysRemoved: 0 }
    const cleaned = stripSecretKeys(parseStoredJsonForMigration(row.payload_json, `events(${row.seq})`), counter)
    if (counter.keysRemoved === 0) {
      continue
    }
    updateEvent.run(JSON.stringify(cleaned), row.seq)
    context.redactions.eventRowsScrubbed += 1
    context.redactions.eventSecretKeysRemoved += counter.keysRemoved
  }
}

function parseStoredJsonForMigration(json: string, context: string): unknown {
  try {
    return JSON.parse(json)
  } catch (cause) {
    throw new MigrationError(`migrate: ${context} is not valid JSON`, {
      cause,
      stepId: 'redact-secrets'
    })
  }
}

/**
 * Recursively removes `secrets` keys from legacy JSON. Only the count is
 * recorded; never the removed text.
 */
function stripSecretKeys(value: unknown, counter: JsonAuditCounter): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripSecretKeys(item, counter))
  }
  if (value === null || typeof value !== 'object') {
    return value
  }

  const source = value as Record<string, unknown>
  const target: Record<string, unknown> = {}
  for (const key of Object.keys(source)) {
    if (key === 'secrets') {
      counter.keysRemoved += 1
      continue
    }
    target[key] = stripSecretKeys(source[key], counter)
  }
  return target
}

// ---------------------------------------------------------------------------
// 14. Final checks and report
// ---------------------------------------------------------------------------

function finalizeV2(
  db: Database.Database,
  input: {
    readonly backupPath: string | null
    readonly startedAt: number
    readonly redactions: V2RedactionStats
  }
): void {
  const orphanCount = countCampaignOrphans(db)
  if (orphanCount > 0) {
    throw new MigrationError(
      `migrate: orphan-check found ${orphanCount} row(s) with an unknown campaign_id`,
      { stepId: 'finalize', backupPath: input.backupPath }
    )
  }

  const foreignKeyViolations = db.pragma('foreign_key_check') as unknown[]
  if (foreignKeyViolations.length > 0) {
    throw new MigrationError(
      `migrate: foreign_key_check found ${foreignKeyViolations.length} violation(s) after v2 migration`,
      { stepId: 'finalize', backupPath: input.backupPath }
    )
  }

  const integrity = readIntegrityCheck(db)
  if (integrity !== 'ok') {
    throw new MigrationError(
      `migrate: integrity_check failed after v2 migration: ${integrity}`,
      { stepId: 'finalize', backupPath: input.backupPath }
    )
  }

  rebuildMemoryFtsIndex(db)

  const appliedAt = new Date().toISOString()
  const report: MigrationReport = {
    version: V2_SCHEMA_VERSION,
    appliedAt,
    durationMs: Date.now() - input.startedAt,
    backupPath: input.backupPath,
    integrityCheck: 'ok',
    legacyCampaignId: LEGACY_CAMPAIGN_ID,
    counts: readMigrationCounts(db),
    redactions: { ...input.redactions }
  }

  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at`
  ).run(MIGRATION_REPORT_SETTING_KEY, JSON.stringify(report), appliedAt)
}

function countCampaignOrphans(db: Database.Database): number {
  const tables = [
    'events',
    'snapshots',
    'journal',
    'npcs',
    'campaign_state',
    'chat_messages',
    'npc_secrets',
    'memory_records',
    'quests',
    'campaign_facts',
    'session_chronicles',
    'memory_proposals',
    'memory_revisions',
    'trade_merchants',
    'trade_offers',
    'trade_ledger',
    'inventory_ledger',
    'scheduled_notifications',
    'combat_results'
  ] as const

  let total = 0
  for (const table of tables) {
    const row = db
      .prepare<[], { count: number }>(
        `SELECT count(*) AS count
         FROM ${quoteIdentifier(table)}
         WHERE campaign_id IS NOT NULL
           AND campaign_id <> ''
           AND campaign_id NOT IN (SELECT id FROM campaigns)`
      )
      .get()
    total += row?.count ?? 0
  }
  return total
}

function readMigrationCounts(db: Database.Database): MigrationCounts {
  return {
    campaigns: tableCount(db, 'campaigns'),
    campaignStates: tableCount(db, 'campaign_state'),
    chatMessages: tableCount(db, 'chat_messages'),
    npcSecrets: tableCount(db, 'npc_secrets'),
    memoryRecords: tableCount(db, 'memory_records'),
    quests: tableCount(db, 'quests'),
    campaignFacts: tableCount(db, 'campaign_facts'),
    sessionChronicles: tableCount(db, 'session_chronicles'),
    memoryProposals: tableCount(db, 'memory_proposals'),
    memoryRevisions: tableCount(db, 'memory_revisions'),
    tradeMerchants: tableCount(db, 'trade_merchants'),
    tradeOffers: tableCount(db, 'trade_offers'),
    tradeLedger: tableCount(db, 'trade_ledger'),
    inventoryLedger: tableCount(db, 'inventory_ledger'),
    scheduledNotifications: tableCount(db, 'scheduled_notifications'),
    combatResults: tableCount(db, 'combat_results'),
    events: tableCount(db, 'events'),
    snapshots: tableCount(db, 'snapshots'),
    journal: tableCount(db, 'journal'),
    npcs: tableCount(db, 'npcs')
  }
}

function tableCount(db: Database.Database, table: string): number {
  const row = db
    .prepare<[], { count: number }>(
      `SELECT count(*) AS count FROM ${quoteIdentifier(table)}`
    )
    .get()
  return row?.count ?? 0
}

/** Reads the durable v2 migration report, if the database has one. */
export function getMigrationReport(db: Database.Database): MigrationReport | null {
  const settings = db
    .prepare<[], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'settings'"
    )
    .get()
  if (settings === undefined) {
    return null
  }

  const row = db
    .prepare<[string], { value_json: string }>(
      'SELECT value_json FROM settings WHERE key = ?'
    )
    .get(MIGRATION_REPORT_SETTING_KEY)
  if (row === undefined) {
    return null
  }

  try {
    const parsed: unknown = JSON.parse(row.value_json)
    if (!isMigrationReport(parsed)) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function isMigrationReport(value: unknown): value is MigrationReport {
  if (value === null || typeof value !== 'object') {
    return false
  }
  const report = value as Record<string, unknown>
  return (
    report.version === V2_SCHEMA_VERSION &&
    typeof report.appliedAt === 'string' &&
    typeof report.durationMs === 'number' &&
    (report.backupPath === null || typeof report.backupPath === 'string') &&
    report.integrityCheck === 'ok' &&
    typeof report.legacyCampaignId === 'string' &&
    report.counts !== null &&
    typeof report.counts === 'object' &&
    report.redactions !== null &&
    typeof report.redactions === 'object'
  )
}

// ---------------------------------------------------------------------------
// v3 ordered plan — worlds, heroes, personal scopes, world chat
// ---------------------------------------------------------------------------

interface V3Context {
  readonly now: string
}

interface V3Step {
  readonly id: V3StepId
  readonly run: (db: Database.Database, context: V3Context) => void
}

const V3_STEPS: readonly V3Step[] = [
  { id: 'v3:world-columns', run: extendCampaignsForWorlds },
  { id: 'v3:heroes', run: createHeroes },
  { id: 'v3:world-registry', run: seedWorldRegistry },
  { id: 'v3:chat-world-scope', run: enforceWorldChatScope },
  { id: 'v3:world-recaps', run: createWorldRecaps },
  { id: 'v3:personal-hero-scope', run: scopePersonalTables },
  { id: 'v3:npc-knowledge', run: createNpcKnowledge },
  { id: 'v3:npc-revelations', run: createNpcRevelations },
  { id: 'v3:companies', run: createCompanyTables },
  { id: 'v3:combat-results-unique', run: rebuildCombatResults },
  { id: 'v3:activity-hero-scope', run: scopeActivityTables },
  { id: 'v3:active-world-setting', run: backfillActiveWorldSetting }
]

function applyV3Migration(db: Database.Database, options: MigrateOptions): void {
  const backupPath = createV3Backup(db)
  const now = new Date().toISOString()
  const startedAt = Date.now()
  const context: V3Context = { now }

  let currentStep: V3StepId | null = null
  const apply = db.transaction(() => {
    for (const step of V3_STEPS) {
      currentStep = step.id
      step.run(db, context)
      if (options.failAtStep === step.id) {
        throw new MigrationError(`migrate: injected failure at v3 step "${step.id}"`, {
          stepId: step.id,
          backupPath
        })
      }
    }

    currentStep = 'v3:finalize'
    finalizeV3(db, {
      backupPath,
      startedAt,
      now
    })
    if (options.failAtStep === 'v3:finalize') {
      throw new MigrationError('migrate: injected failure at v3 step "v3:finalize"', {
        stepId: 'v3:finalize',
        backupPath
      })
    }

    setSchemaVersion(db, V3_SCHEMA_VERSION)
  })

  try {
    apply()
  } catch (error) {
    if (error instanceof MigrationError) {
      throw error
    }

    let integrity = 'unknown'
    try {
      integrity = readIntegrityCheck(db)
    } catch {
      // Keep the original failure; the backup path is still reported.
    }

    const rollbackNote =
      integrity === 'ok'
        ? 'transaction rolled back'
        : `integrity check: ${integrity}; restore from ${backupPath ?? 'no file backup (in-memory database)'}`

    throw new MigrationError(
      `migrate: v3 migration failed at step "${currentStep ?? 'backup'}" (${rollbackNote})`,
      {
        cause: error,
        stepId: currentStep,
        backupPath
      }
    )
  }
}

function applyV4Migration(db: Database.Database): void {
  const apply = db.transaction(() => {
    db.exec(V4_SQL)
    setSchemaVersion(db, V4_SCHEMA_VERSION)
  })
  apply()
}

// ---------------------------------------------------------------------------
// v3.1 Campaign/world columns
// ---------------------------------------------------------------------------

function extendCampaignsForWorlds(db: Database.Database): void {
  ensureColumn(db, 'campaigns', 'world_config_json', 'TEXT')
  ensureColumn(
    db,
    'campaigns',
    'hardcore',
    'INTEGER NOT NULL DEFAULT 0 CHECK (hardcore IN (0, 1))'
  )
  ensureColumn(db, 'campaigns', 'active_hero_id', 'TEXT')
  ensureColumn(db, 'campaigns', 'archived_at', 'TEXT')
  ensureColumn(
    db,
    'campaign_state',
    'world_events_json',
    "TEXT NOT NULL DEFAULT '[]'"
  )

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_campaigns_active_hero
      ON campaigns(active_hero_id) WHERE active_hero_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_campaigns_archived_at
      ON campaigns(archived_at) WHERE archived_at IS NOT NULL;
  `)
}

// ---------------------------------------------------------------------------
// v3.2 Heroes
// ---------------------------------------------------------------------------

function createHeroes(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS heroes (
      id TEXT PRIMARY KEY,
      world_id TEXT NOT NULL
        REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      gender TEXT CHECK (gender IS NULL OR gender IN ('male', 'female')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('draft', 'active', 'dead', 'archived')),
      profile_json TEXT NOT NULL DEFAULT '{}',
      predecessor_hero_id TEXT
        REFERENCES heroes(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      died_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_heroes_world_status
      ON heroes(world_id, status);
    CREATE INDEX IF NOT EXISTS idx_heroes_predecessor
      ON heroes(predecessor_hero_id) WHERE predecessor_hero_id IS NOT NULL;

    -- Exactly one active hero per world. Draft/dead/archived rows do not
    -- consume the slot, so a successor can become active in one transaction.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_heroes_one_active_per_world
      ON heroes(world_id) WHERE status = 'active';
  `)
}

// ---------------------------------------------------------------------------
// v3.3 Legacy world/hero mapping and active ids
// ---------------------------------------------------------------------------

interface CampaignV3Row {
  id: string
  name: string
  status: string
  active_hero_id: string | null
  world_config_json: string | null
}

interface SnapshotJsonRow {
  state_json: string
}

function readLatestSnapshotJson(
  db: Database.Database,
  worldId: string
): Record<string, unknown> | null {
  const row = db
    .prepare<[string], SnapshotJsonRow>(
      `SELECT state_json
       FROM snapshots
       WHERE campaign_id = ?
       ORDER BY seq DESC, created_at DESC, rowid DESC
       LIMIT 1`
    )
    .get(worldId)
  if (row === undefined) {
    return null
  }

  try {
    const parsed: unknown = JSON.parse(row.state_json)
    return isJsonObject(parsed) ? parsed : null
  } catch {
    // A corrupt legacy snapshot must not block the structural migration. The
    // source row is preserved byte-for-byte; only world/hero defaults derive.
    return null
  }
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isCleanString(value: unknown, maxLength: number): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maxLength
  )
}

function buildWorldConfig(
  campaign: CampaignV3Row,
  snapshot: Record<string, unknown> | null,
  now: string
): WorldConfig | null {
  const snapshotWorld = snapshot?.world
  const parsedWorld = WorldConfigSchema.safeParse(snapshotWorld)
  const usedFallback = !parsedWorld.success
  const base: WorldConfig = parsedWorld.success
    ? structuredClone(parsedWorld.data)
    : structuredClone(LEGACY_WORLD_CONFIG)

  const legacy = campaign.id === LEGACY_CAMPAIGN_ID
  const fallbackName = isCleanString(campaign.name, 80) ? campaign.name : base.name
  const candidate = {
    ...base,
    id: campaign.id,
    name: usedFallback && !legacy ? fallbackName : base.name,
    // Phase 7 §2: legacy world is non-hardcore. New worlds keep their config.
    hardcore: legacy ? false : base.hardcore,
    createdAt: usedFallback ? now : base.createdAt
  }

  const parsedCandidate = WorldConfigSchema.safeParse(candidate)
  return parsedCandidate.success ? parsedCandidate.data : null
}

interface LegacyCharacterFields {
  readonly name: string
  readonly gender: 'male' | 'female' | null
  readonly species: string
  readonly background: string
  readonly level: number
  readonly classes: Array<{ classId: string; subclassId?: string; level: number }>
}

function readLegacyCharacter(
  campaignName: string,
  snapshot: Record<string, unknown> | null
): LegacyCharacterFields {
  const raw = isJsonObject(snapshot?.character) ? snapshot.character : {}

  const name = isCleanString(raw.name, 200)
    ? raw.name.trim()
    : isCleanString(campaignName, 200)
      ? campaignName.trim()
      : 'Legacy Hero'

  const gender =
    raw.gender === 'male' || raw.gender === 'female' ? raw.gender : null
  const species = isCleanString(raw.species, 100) ? raw.species : 'Human'
  const background =
    typeof raw.background === 'string' && raw.background.length <= 100
      ? raw.background
      : ''

  const classes: Array<{ classId: string; subclassId?: string; level: number }> = []
  if (Array.isArray(raw.classes)) {
    for (const entry of raw.classes.slice(0, 4)) {
      if (!isJsonObject(entry)) {
        continue
      }
      const classId = entry.classId
      const level = entry.level
      if (
        typeof classId !== 'string' ||
        classId.length === 0 ||
        classId.length > 100 ||
        typeof level !== 'number' ||
        !Number.isInteger(level) ||
        level < 1 ||
        level > 20
      ) {
        continue
      }
      const subclassId =
        typeof entry.subclassId === 'string' &&
        entry.subclassId.length > 0 &&
        entry.subclassId.length <= 100
          ? entry.subclassId
          : undefined
      classes.push(
        subclassId === undefined
          ? { classId, level }
          : { classId, subclassId, level }
      )
    }
  }

  const levelFromClasses = classes.reduce((total, entry) => total + entry.level, 0)
  const level = Math.min(20, Math.max(1, levelFromClasses))

  return { name, gender, species, background, level, classes }
}

function buildHeroProfile(
  campaign: CampaignV3Row,
  snapshot: Record<string, unknown> | null
): { profile: HeroProfile; gender: 'male' | 'female' | null } {
  const character = readLegacyCharacter(campaign.name, snapshot)
  const candidate = {
    name: character.name,
    species: character.species,
    background: character.background,
    level: character.level,
    classes: character.classes,
    bio: ''
  }

  const parsed = HeroProfileSchema.safeParse(candidate)
  if (parsed.success) {
    return { profile: parsed.data, gender: character.gender }
  }

  const fallback = HeroProfileSchema.parse({
    name: 'Legacy Hero',
    species: 'Human',
    background: '',
    level: 1,
    classes: [],
    bio: ''
  })
  return { profile: fallback, gender: character.gender }
}

function seedWorldRegistry(db: Database.Database, context: V3Context): void {
  const campaigns = db
    .prepare<[], CampaignV3Row>(
      `SELECT id, name, status, active_hero_id, world_config_json
       FROM campaigns
       ORDER BY created_at ASC, id ASC`
    )
    .all()

  const selectHero = db.prepare<[string], { id: string }>(
    `SELECT id FROM heroes
     WHERE world_id = ?
     ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END,
              created_at ASC, id ASC
     LIMIT 1`
  )
  const selectHeroById = db.prepare<[string], { id: string }>(
    'SELECT id FROM heroes WHERE id = ?'
  )
  const insertHero = db.prepare(
    `INSERT OR IGNORE INTO heroes
       (id, world_id, name, gender, status, profile_json,
        predecessor_hero_id, created_at, updated_at, died_at)
     VALUES
       (@id, @worldId, @name, @gender, @status, @profileJson,
        NULL, @createdAt, @updatedAt, NULL)`
  )
  const updateWorld = db.prepare(
    `UPDATE campaigns
     SET name = @name,
         world_config_json = @worldConfigJson,
         hardcore = @hardcore,
         updated_at = @updatedAt
     WHERE id = @id`
  )
  const activateHero = db.prepare(
    `UPDATE campaigns
     SET active_hero_id = @heroId
     WHERE id = @worldId
       AND (active_hero_id IS NULL OR active_hero_id = ''
            OR active_hero_id NOT IN (SELECT id FROM heroes))`
  )

  for (const campaign of campaigns) {
    const snapshot = readLatestSnapshotJson(db, campaign.id)
    const config = buildWorldConfig(campaign, snapshot, context.now)
    const hardcore = config?.hardcore === true

    if (config !== null) {
      updateWorld.run({
        id: campaign.id,
        name: config.name,
        worldConfigJson: JSON.stringify(config),
        hardcore: hardcore ? 1 : 0,
        updatedAt: context.now
      })
    }

    const existingActive =
      campaign.active_hero_id !== null &&
      campaign.active_hero_id.length > 0 &&
      selectHeroById.get(campaign.active_hero_id) !== undefined
        ? campaign.active_hero_id
        : null
    const existing = existingActive !== null ? null : selectHero.get(campaign.id)
    const legacy = campaign.id === LEGACY_CAMPAIGN_ID
    const heroId: string =
      existingActive ?? existing?.id ?? (legacy ? LEGACY_HERO_ID : randomUUID())

    if (existingActive === null && existing === undefined) {
      const { profile, gender } = buildHeroProfile(campaign, snapshot)
      const status =
        campaign.status === 'deleted' && !legacy ? 'archived' : 'active'

      insertHero.run({
        id: heroId,
        worldId: campaign.id,
        name: profile.name,
        gender,
        status,
        profileJson: JSON.stringify(profile),
        createdAt: config?.createdAt ?? context.now,
        updatedAt: context.now
      })
    }

    activateHero.run({ heroId, worldId: campaign.id })
  }
}

// ---------------------------------------------------------------------------
// v3.4 Chat remains world-scoped
// ---------------------------------------------------------------------------

function enforceWorldChatScope(db: Database.Database): void {
  if (!tableExists(db, 'chat_messages')) {
    return
  }

  // Phase 8 amendment §1: chat has no hero attribution column at all. A
  // divergent local schema carries no extra information, so dropping the
  // column is lossless for messages and closes a cross-hero attribution path.
  if (tableHasColumn(db, 'chat_messages', 'hero_id')) {
    db.exec('ALTER TABLE chat_messages DROP COLUMN hero_id')
  }

  db.prepare(
    `UPDATE chat_messages
     SET campaign_id = ?
     WHERE campaign_id IS NULL OR campaign_id = ''`
  ).run(LEGACY_CAMPAIGN_ID)

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_messages_campaign_seq
      ON chat_messages(campaign_id, seq);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_campaign_created_at
      ON chat_messages(campaign_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created_at
      ON chat_messages(session_id, created_at);
  `)
}

function createWorldRecaps(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS world_recaps (
      world_id TEXT NOT NULL
        REFERENCES campaigns(id) ON DELETE CASCADE,
      through_seq INTEGER NOT NULL CHECK (through_seq >= 0),
      text TEXT NOT NULL CHECK (length(text) <= 8000),
      created_at TEXT NOT NULL,
      PRIMARY KEY (world_id, through_seq)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_world_recaps_world_through
      ON world_recaps(world_id, through_seq);
    CREATE INDEX IF NOT EXISTS idx_world_recaps_world_created_at
      ON world_recaps(world_id, created_at DESC);
  `)
}

// ---------------------------------------------------------------------------
// v3.5 Personal tables gain mandatory hero ownership
// ---------------------------------------------------------------------------

function scopePersonalTables(db: Database.Database): void {
  rebuildJournal(db)
  rebuildMemoryRecords(db)
  rebuildQuests(db)
  rebuildCampaignFacts(db)
  rebuildSessionChronicles(db)

  for (const table of ['memory_proposals', 'memory_revisions']) {
    ensureColumn(db, table, 'hero_id', "TEXT NOT NULL DEFAULT 'hero-legacy'")
    ensureColumn(db, table, 'origin_hero_id', 'TEXT')
    db.exec(`
      UPDATE ${quoteIdentifier(table)}
      SET hero_id = COALESCE(
        (SELECT c.active_hero_id FROM campaigns c
         WHERE c.id = ${quoteIdentifier(table)}.campaign_id),
        hero_id
      );
      CREATE INDEX IF NOT EXISTS ${quoteIdentifier(`idx_${table}_hero`)}
        ON ${quoteIdentifier(table)}(hero_id);
      CREATE INDEX IF NOT EXISTS ${quoteIdentifier(`idx_${table}_origin_hero`)}
        ON ${quoteIdentifier(table)}(origin_hero_id)
        WHERE origin_hero_id IS NOT NULL;
    `)
  }

  rebuildMemoryFtsIndex(db)
}

function rebuildJournal(db: Database.Database): void {
  db.exec(`
    DROP TABLE IF EXISTS journal_v3;

    CREATE TABLE journal_v3 (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      -- Default keeps the existing v2 journal repository writable until
      -- W0.4 threads an explicit hero scope through every call.
      hero_id TEXT NOT NULL DEFAULT 'hero-legacy'
        REFERENCES heroes(id) ON DELETE CASCADE,
      origin_hero_id TEXT
        REFERENCES heroes(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      important INTEGER NOT NULL DEFAULT 0,
      tags_json TEXT NOT NULL DEFAULT '[]',
      session_id TEXT,
      created_at TEXT NOT NULL,
      stable_key TEXT,
      source TEXT NOT NULL DEFAULT 'player',
      visibility TEXT NOT NULL DEFAULT 'player',
      importance INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      revision INTEGER NOT NULL DEFAULT 1,
      locked_fields_json TEXT NOT NULL DEFAULT '[]',
      deleted_by_player INTEGER NOT NULL DEFAULT 0,
      origin_directive_id TEXT,
      updated_at TEXT
    );

    INSERT INTO journal_v3 (
      id, campaign_id, hero_id, origin_hero_id, title, body, important,
      tags_json, session_id, created_at, stable_key, source, visibility,
      importance, status, revision, locked_fields_json, deleted_by_player,
      origin_directive_id, updated_at
    )
    SELECT
      id, campaign_id,
      COALESCE(
        (SELECT c.active_hero_id FROM campaigns c
         WHERE c.id = journal.campaign_id),
        'hero-legacy'
      ),
      NULL, title, body, important, tags_json, session_id, created_at,
      stable_key, source, visibility, importance, status, revision,
      locked_fields_json, deleted_by_player, origin_directive_id,
      COALESCE(updated_at, created_at)
    FROM journal;

    DROP TABLE journal;
    ALTER TABLE journal_v3 RENAME TO journal;

    CREATE UNIQUE INDEX uq_journal_hero_stable_key
      ON journal(hero_id, stable_key) WHERE stable_key IS NOT NULL;
    CREATE INDEX idx_journal_campaign_created_at
      ON journal(campaign_id, created_at);
    CREATE INDEX idx_journal_hero_created_at
      ON journal(hero_id, created_at DESC);
    CREATE INDEX idx_journal_created_at
      ON journal(created_at);
    CREATE INDEX idx_journal_session_id
      ON journal(session_id);
    CREATE INDEX idx_journal_important
      ON journal(important);
    CREATE INDEX idx_journal_origin_hero
      ON journal(origin_hero_id) WHERE origin_hero_id IS NOT NULL;
  `)
}

function rebuildMemoryRecords(db: Database.Database): void {
  db.exec(`
    DROP TABLE IF EXISTS memory_records_v3;

    CREATE TABLE memory_records_v3 (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      hero_id TEXT NOT NULL
        REFERENCES heroes(id) ON DELETE CASCADE,
      origin_hero_id TEXT
        REFERENCES heroes(id) ON DELETE SET NULL,
      type TEXT NOT NULL
        CHECK (type IN ('journal', 'quest', 'npc', 'fact', 'chronicle')),
      stable_key TEXT NOT NULL,
      source TEXT NOT NULL
        CHECK (source IN ('player', 'ai', 'seed', 'engine')),
      visibility TEXT NOT NULL
        CHECK (visibility IN ('player', 'secret', 'gm')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived', 'deleted')),
      importance INTEGER NOT NULL DEFAULT 0
        CHECK (importance BETWEEN 0 AND 5),
      revision INTEGER NOT NULL DEFAULT 1
        CHECK (revision >= 1),
      title TEXT,
      body TEXT,
      tags_json TEXT NOT NULL DEFAULT '[]',
      locked_fields_json TEXT NOT NULL DEFAULT '[]',
      deleted_by_player INTEGER NOT NULL DEFAULT 0
        CHECK (deleted_by_player IN (0, 1)),
      origin_directive_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (hero_id, type, stable_key)
    );

    INSERT INTO memory_records_v3 (
      id, campaign_id, hero_id, origin_hero_id, type, stable_key, source,
      visibility, status, importance, revision, title, body, tags_json,
      locked_fields_json, deleted_by_player, origin_directive_id,
      created_at, updated_at
    )
    SELECT
      id, campaign_id,
      COALESCE(
        (SELECT c.active_hero_id FROM campaigns c
         WHERE c.id = memory_records.campaign_id),
        'hero-legacy'
      ),
      NULL, type, stable_key, source, visibility, status, importance,
      revision, title, body, tags_json, locked_fields_json,
      deleted_by_player, origin_directive_id, created_at, updated_at
    FROM memory_records;

    DROP TABLE memory_records;
    ALTER TABLE memory_records_v3 RENAME TO memory_records;

    CREATE INDEX idx_memory_records_campaign_type_status
      ON memory_records(campaign_id, type, status);
    CREATE INDEX idx_memory_records_hero_type_status
      ON memory_records(hero_id, type, status);
    CREATE INDEX idx_memory_records_visibility_status
      ON memory_records(visibility, status);
    CREATE INDEX idx_memory_records_importance_updated_at
      ON memory_records(importance, updated_at);
    CREATE INDEX idx_memory_records_origin_hero
      ON memory_records(origin_hero_id) WHERE origin_hero_id IS NOT NULL;
  `)
}

function rebuildQuests(db: Database.Database): void {
  db.exec(`
    DROP TABLE IF EXISTS quests_v3;

    CREATE TABLE quests_v3 (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      hero_id TEXT NOT NULL
        REFERENCES heroes(id) ON DELETE CASCADE,
      origin_hero_id TEXT
        REFERENCES heroes(id) ON DELETE SET NULL,
      stable_key TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      quest_status TEXT NOT NULL DEFAULT 'active'
        CHECK (quest_status IN ('active', 'completed', 'failed', 'paused', 'abandoned')),
      importance INTEGER NOT NULL DEFAULT 0
        CHECK (importance BETWEEN 0 AND 5),
      session_id TEXT,
      visibility TEXT NOT NULL DEFAULT 'player'
        CHECK (visibility IN ('player', 'secret', 'gm')),
      source TEXT NOT NULL DEFAULT 'seed'
        CHECK (source IN ('player', 'ai', 'seed', 'engine')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived', 'deleted')),
      revision INTEGER NOT NULL DEFAULT 1
        CHECK (revision >= 1),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (hero_id, stable_key)
    );

    INSERT INTO quests_v3 (
      id, campaign_id, hero_id, origin_hero_id, stable_key, title, body,
      quest_status, importance, session_id, visibility, source, status,
      revision, created_at, updated_at
    )
    SELECT
      id, campaign_id,
      COALESCE(
        (SELECT c.active_hero_id FROM campaigns c
         WHERE c.id = quests.campaign_id),
        'hero-legacy'
      ),
      NULL, stable_key, title, body, quest_status, importance, session_id,
      visibility, source, status, revision, created_at, updated_at
    FROM quests;

    DROP TABLE quests;
    ALTER TABLE quests_v3 RENAME TO quests;

    CREATE INDEX idx_quests_campaign_status
      ON quests(campaign_id, quest_status);
    CREATE INDEX idx_quests_hero_status
      ON quests(hero_id, quest_status);
    CREATE INDEX idx_quests_visibility_status
      ON quests(visibility, status);
    CREATE INDEX idx_quests_origin_hero
      ON quests(origin_hero_id) WHERE origin_hero_id IS NOT NULL;
  `)
}

function rebuildCampaignFacts(db: Database.Database): void {
  db.exec(`
    DROP TABLE IF EXISTS campaign_facts_v3;

    CREATE TABLE campaign_facts_v3 (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      hero_id TEXT NOT NULL
        REFERENCES heroes(id) ON DELETE CASCADE,
      origin_hero_id TEXT
        REFERENCES heroes(id) ON DELETE SET NULL,
      stable_key TEXT NOT NULL,
      kind TEXT NOT NULL
        CHECK (kind IN ('location', 'faction', 'relationship', 'event', 'lore', 'thread')),
      subject_key TEXT NOT NULL,
      predicate TEXT NOT NULL,
      value TEXT NOT NULL,
      object_key TEXT,
      thread_status TEXT,
      visibility TEXT NOT NULL DEFAULT 'player'
        CHECK (visibility IN ('player', 'secret', 'gm')),
      source TEXT NOT NULL DEFAULT 'seed'
        CHECK (source IN ('player', 'ai', 'seed', 'engine')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived', 'deleted')),
      importance INTEGER NOT NULL DEFAULT 0
        CHECK (importance BETWEEN 0 AND 5),
      revision INTEGER NOT NULL DEFAULT 1
        CHECK (revision >= 1),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (hero_id, stable_key)
    );

    INSERT INTO campaign_facts_v3 (
      id, campaign_id, hero_id, origin_hero_id, stable_key, kind,
      subject_key, predicate, value, object_key, thread_status, visibility,
      source, status, importance, revision, created_at, updated_at
    )
    SELECT
      id, campaign_id,
      COALESCE(
        (SELECT c.active_hero_id FROM campaigns c
         WHERE c.id = campaign_facts.campaign_id),
        'hero-legacy'
      ),
      NULL, stable_key, kind, subject_key, predicate, value, object_key,
      thread_status, visibility, source, status, importance, revision,
      created_at, updated_at
    FROM campaign_facts;

    DROP TABLE campaign_facts;
    ALTER TABLE campaign_facts_v3 RENAME TO campaign_facts;

    CREATE INDEX idx_campaign_facts_campaign_kind
      ON campaign_facts(campaign_id, kind);
    CREATE INDEX idx_campaign_facts_hero_kind
      ON campaign_facts(hero_id, kind);
    CREATE INDEX idx_campaign_facts_subject
      ON campaign_facts(subject_key, predicate);
    CREATE INDEX idx_campaign_facts_origin_hero
      ON campaign_facts(origin_hero_id) WHERE origin_hero_id IS NOT NULL;
  `)
}

function rebuildSessionChronicles(db: Database.Database): void {
  db.exec(`
    DROP TABLE IF EXISTS session_chronicles_v3;

    CREATE TABLE session_chronicles_v3 (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      hero_id TEXT NOT NULL
        REFERENCES heroes(id) ON DELETE CASCADE,
      origin_hero_id TEXT
        REFERENCES heroes(id) ON DELETE SET NULL,
      session_id TEXT NOT NULL,
      stable_key TEXT NOT NULL,
      summary TEXT NOT NULL,
      highlights_json TEXT NOT NULL DEFAULT '[]',
      open_thread_keys_json TEXT NOT NULL DEFAULT '[]',
      ended_at TEXT NOT NULL,
      previous_chronicle_id TEXT,
      visibility TEXT NOT NULL DEFAULT 'player'
        CHECK (visibility IN ('player', 'secret', 'gm')),
      source TEXT NOT NULL DEFAULT 'engine'
        CHECK (source IN ('player', 'ai', 'seed', 'engine')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived', 'deleted')),
      importance INTEGER NOT NULL DEFAULT 0
        CHECK (importance BETWEEN 0 AND 5),
      revision INTEGER NOT NULL DEFAULT 1
        CHECK (revision >= 1),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (hero_id, stable_key),
      UNIQUE (session_id, revision)
    );

    INSERT INTO session_chronicles_v3 (
      id, campaign_id, hero_id, origin_hero_id, session_id, stable_key,
      summary, highlights_json, open_thread_keys_json, ended_at,
      previous_chronicle_id, visibility, source, status, importance,
      revision, created_at, updated_at
    )
    SELECT
      id, campaign_id,
      COALESCE(
        (SELECT c.active_hero_id FROM campaigns c
         WHERE c.id = session_chronicles.campaign_id),
        'hero-legacy'
      ),
      NULL, session_id, stable_key, summary, highlights_json,
      open_thread_keys_json, ended_at, previous_chronicle_id, visibility,
      source, status, importance, revision, created_at, updated_at
    FROM session_chronicles;

    DROP TABLE session_chronicles;
    ALTER TABLE session_chronicles_v3 RENAME TO session_chronicles;

    CREATE INDEX idx_session_chronicles_campaign_ended_at
      ON session_chronicles(campaign_id, ended_at);
    CREATE INDEX idx_session_chronicles_hero_ended_at
      ON session_chronicles(hero_id, ended_at DESC);
    CREATE INDEX idx_session_chronicles_origin_hero
      ON session_chronicles(origin_hero_id) WHERE origin_hero_id IS NOT NULL;
  `)
}

// ---------------------------------------------------------------------------
// v3.6 NPC knowledge and revelations
// ---------------------------------------------------------------------------

function createNpcKnowledge(db: Database.Database, context: V3Context): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hero_npc_knowledge (
      hero_id TEXT NOT NULL
        REFERENCES heroes(id) ON DELETE CASCADE,
      npc_id TEXT NOT NULL
        REFERENCES npcs(id) ON DELETE CASCADE,
      world_id TEXT NOT NULL
        REFERENCES campaigns(id) ON DELETE CASCADE,
      origin_hero_id TEXT
        REFERENCES heroes(id) ON DELETE SET NULL,
      attitude INTEGER NOT NULL DEFAULT 0
        CHECK (attitude BETWEEN -5 AND 5),
      notes TEXT NOT NULL DEFAULT '',
      goals_json TEXT NOT NULL DEFAULT '[]',
      fears_json TEXT NOT NULL DEFAULT '[]',
      last_seen TEXT,
      source TEXT NOT NULL DEFAULT 'seed'
        CHECK (source IN ('player', 'ai', 'seed', 'engine')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (hero_id, npc_id)
    );

    CREATE INDEX IF NOT EXISTS idx_hero_npc_knowledge_world
      ON hero_npc_knowledge(world_id);
    CREATE INDEX IF NOT EXISTS idx_hero_npc_knowledge_npc
      ON hero_npc_knowledge(npc_id);
    CREATE INDEX IF NOT EXISTS idx_hero_npc_knowledge_origin
      ON hero_npc_knowledge(origin_hero_id)
      WHERE origin_hero_id IS NOT NULL;
  `)

  db.prepare(
    `INSERT OR IGNORE INTO hero_npc_knowledge (
       hero_id, npc_id, world_id, origin_hero_id, attitude, notes,
       goals_json, fears_json, last_seen, source, created_at, updated_at
     )
     SELECT
       c.active_hero_id, n.id, n.campaign_id, NULL, n.attitude, n.notes,
       n.goals_json, n.fears_json, n.last_seen, 'seed',
       COALESCE(n.updated_at, @now), COALESCE(n.updated_at, @now)
     FROM npcs n
     JOIN campaigns c ON c.id = n.campaign_id
     WHERE c.active_hero_id IS NOT NULL
       AND c.active_hero_id <> ''`
  ).run({ now: context.now })
}

function createNpcRevelations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hero_npc_revelations (
      hero_id TEXT NOT NULL
        REFERENCES heroes(id) ON DELETE CASCADE,
      secret_id TEXT NOT NULL
        REFERENCES npc_secrets(id) ON DELETE CASCADE,
      revealed_at TEXT NOT NULL,
      PRIMARY KEY (hero_id, secret_id)
    );

    CREATE INDEX IF NOT EXISTS idx_hero_npc_revelations_secret
      ON hero_npc_revelations(secret_id);

    INSERT OR IGNORE INTO hero_npc_revelations (hero_id, secret_id, revealed_at)
    SELECT c.active_hero_id, s.id, s.revealed_at
    FROM npc_secrets s
    JOIN campaigns c ON c.id = s.campaign_id
    WHERE s.revealed_at IS NOT NULL
      AND c.active_hero_id IS NOT NULL
      AND c.active_hero_id <> '';
  `)
}

// ---------------------------------------------------------------------------
// v3.7 Per-hero companies and companions
// ---------------------------------------------------------------------------

function createCompanyTables(db: Database.Database, context: V3Context): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      world_id TEXT NOT NULL
        REFERENCES campaigns(id) ON DELETE CASCADE,
      hero_id TEXT NOT NULL
        REFERENCES heroes(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT '',
      capacity INTEGER NOT NULL DEFAULT 4
        CHECK (capacity BETWEEN 0 AND 20),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'archived', 'deleted')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (hero_id)
    );

    CREATE INDEX IF NOT EXISTS idx_companies_world
      ON companies(world_id);
    CREATE INDEX IF NOT EXISTS idx_companies_hero
      ON companies(hero_id);

    CREATE TABLE IF NOT EXISTS companions (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL
        REFERENCES companies(id) ON DELETE CASCADE,
      hero_id TEXT NOT NULL
        REFERENCES heroes(id) ON DELETE CASCADE,
      world_id TEXT NOT NULL
        REFERENCES campaigns(id) ON DELETE CASCADE,
      template_id TEXT,
      source TEXT NOT NULL DEFAULT 'legacy'
        CHECK (source IN ('legacy', 'player', 'ai', 'seed')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'inactive', 'dead', 'archived')),
      display_json TEXT NOT NULL DEFAULT '{}',
      profile_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_companions_company
      ON companions(company_id);
    CREATE INDEX IF NOT EXISTS idx_companions_hero
      ON companions(hero_id);
    CREATE INDEX IF NOT EXISTS idx_companions_world
      ON companions(world_id);

    INSERT OR IGNORE INTO companies
      (id, world_id, hero_id, name, capacity, status, created_at, updated_at)
    SELECT
      CASE WHEN h.id = '${LEGACY_HERO_ID}' THEN '${LEGACY_COMPANY_ID}'
           ELSE 'company-' || h.id END,
      h.world_id, h.id, '', 4, 'active', h.created_at, h.updated_at
    FROM heroes h;
  `)

  const campaigns = db
    .prepare<[], { id: string; active_hero_id: string | null }>(
      `SELECT id, active_hero_id FROM campaigns
       WHERE active_hero_id IS NOT NULL AND active_hero_id <> ''`
    )
    .all()
  const selectCompany = db.prepare<[string], { id: string }>(
    'SELECT id FROM companies WHERE hero_id = ?'
  )
  const insertCompanion = db.prepare(
    `INSERT OR IGNORE INTO companions
       (id, company_id, hero_id, world_id, template_id, source, status,
        display_json, profile_json, created_at, updated_at)
     VALUES
       (@id, @companyId, @heroId, @worldId, NULL, 'legacy', 'active',
        @displayJson, @profileJson, @createdAt, @updatedAt)`
  )

  for (const campaign of campaigns) {
    const heroId = campaign.active_hero_id
    if (heroId === null) {
      continue
    }
    const company = selectCompany.get(heroId)
    if (company === undefined) {
      continue
    }

    const snapshot = readLatestSnapshotJson(db, campaign.id)
    const rawCompanions = snapshot?.companions
    if (!Array.isArray(rawCompanions)) {
      continue
    }

    const seen = new Set<string>()
    for (let index = 0; index < rawCompanions.length; index += 1) {
      const entry = rawCompanions[index]
      if (!isJsonObject(entry)) {
        continue
      }
      const sheet = isJsonObject(entry.sheet) ? entry.sheet : {}
      const profile = isJsonObject(entry.profile) ? entry.profile : {}

      const sheetId =
        isCleanString(sheet.id, 100)
          ? sheet.id
          : `companion-${campaign.id}-${index + 1}`
      if (seen.has(sheetId)) {
        continue
      }
      seen.add(sheetId)

      const name = isCleanString(sheet.name, 200) ? sheet.name : 'Companion'
      insertCompanion.run({
        id: sheetId,
        companyId: company.id,
        heroId,
        worldId: campaign.id,
        displayJson: JSON.stringify({ name }),
        profileJson: JSON.stringify(profile),
        createdAt: context.now,
        updatedAt: context.now
      })
    }
  }
}

// ---------------------------------------------------------------------------
// v3.8 Combat history is unique per world, not globally
// ---------------------------------------------------------------------------

function rebuildCombatResults(db: Database.Database): void {
  if (!tableExists(db, 'combat_results')) {
    return
  }

  db.exec(`
    DROP TABLE IF EXISTS combat_results_v3;

    CREATE TABLE combat_results_v3 (
      result_id TEXT PRIMARY KEY,
      combat_id TEXT NOT NULL,
      campaign_id TEXT NOT NULL DEFAULT 'campaign-legacy'
        REFERENCES campaigns(id) ON DELETE CASCADE,
      outcome TEXT NOT NULL
        CHECK (outcome IN ('victory', 'defeat', 'retreat', 'enemies-fled', 'character-death', 'tpk')),
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (campaign_id, combat_id)
    );

    INSERT INTO combat_results_v3
      (result_id, combat_id, campaign_id, outcome, payload_json, created_at)
    SELECT result_id, combat_id, campaign_id, outcome, payload_json, created_at
    FROM combat_results;

    DROP TABLE combat_results;
    ALTER TABLE combat_results_v3 RENAME TO combat_results;

    CREATE INDEX idx_combat_results_campaign_created_at
      ON combat_results(campaign_id, created_at);
    CREATE INDEX idx_combat_results_campaign_outcome
      ON combat_results(campaign_id, outcome);
    CREATE INDEX idx_combat_results_combat
      ON combat_results(combat_id);
  `)
}

// ---------------------------------------------------------------------------
// v3.9 Events/snapshots gain hero attribution
// ---------------------------------------------------------------------------

function scopeActivityTables(db: Database.Database): void {
  ensureColumn(db, 'events', 'hero_id', 'TEXT')
  ensureColumn(db, 'snapshots', 'hero_id', 'TEXT')

  db.exec(`
    UPDATE events
    SET hero_id = COALESCE(
      (SELECT c.active_hero_id FROM campaigns c WHERE c.id = events.campaign_id),
      hero_id
    );

    UPDATE snapshots
    SET hero_id = COALESCE(
      (SELECT c.active_hero_id FROM campaigns c WHERE c.id = snapshots.campaign_id),
      hero_id
    );

    CREATE INDEX IF NOT EXISTS idx_events_campaign_hero_seq
      ON events(campaign_id, hero_id, seq);
    CREATE INDEX IF NOT EXISTS idx_snapshots_campaign_seq
      ON snapshots(campaign_id, seq DESC);
    CREATE INDEX IF NOT EXISTS idx_snapshots_campaign_hero_seq
      ON snapshots(campaign_id, hero_id, seq DESC);
  `)
}

// ---------------------------------------------------------------------------
// v3.9 One active world setting
// ---------------------------------------------------------------------------

function backfillActiveWorldSetting(db: Database.Database): void {
  const existing = db
    .prepare<[string], { value_json: string }>(
      'SELECT value_json FROM settings WHERE key = ?'
    )
    .get('activeWorldId')

  if (existing !== undefined) {
    try {
      const value: unknown = JSON.parse(existing.value_json)
      if (typeof value === 'string' && campaignExists(db, value)) {
        return
      }
    } catch {
      // Replace an unreadable setting with the deterministic legacy world.
    }
  }

  const legacy = db
    .prepare<[string], { id: string }>('SELECT id FROM campaigns WHERE id = ?')
    .get(LEGACY_CAMPAIGN_ID)
  const first =
    legacy ??
    db
      .prepare<[], { id: string }>(
        'SELECT id FROM campaigns ORDER BY created_at ASC, id ASC LIMIT 1'
      )
      .get()
  if (first === undefined) {
    return
  }

  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES ('activeWorldId', ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at`
  ).run(JSON.stringify(first.id), new Date().toISOString())
}

function campaignExists(db: Database.Database, id: string): boolean {
  const row = db
    .prepare<[string], { id: string }>('SELECT id FROM campaigns WHERE id = ?')
    .get(id)
  return row !== undefined
}

function readActiveWorldSetting(db: Database.Database): string | null {
  const row = db
    .prepare<[string], { value_json: string }>(
      'SELECT value_json FROM settings WHERE key = ?'
    )
    .get('activeWorldId')
  if (row === undefined) {
    return null
  }
  try {
    const value: unknown = JSON.parse(row.value_json)
    return typeof value === 'string' ? value : null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// v3.10 Final checks and report
// ---------------------------------------------------------------------------

function finalizeV3(
  db: Database.Database,
  input: {
    readonly backupPath: string | null
    readonly startedAt: number
    readonly now: string
  }
): void {
  const heroScopeViolations = countHeroScopeOrphans(db)
  if (heroScopeViolations > 0) {
    throw new MigrationError(
      `migrate: v3 hero-scope orphan-check found ${heroScopeViolations} row(s)`,
      { stepId: 'v3:finalize', backupPath: input.backupPath }
    )
  }

  const activeHeroViolations = db
    .prepare<[], { count: number }>(
      `SELECT count(*) AS count
       FROM campaigns c
       WHERE c.active_hero_id IS NOT NULL
         AND c.active_hero_id <> ''
         AND c.active_hero_id NOT IN (SELECT id FROM heroes)`
    )
    .get()
  if ((activeHeroViolations?.count ?? 0) > 0) {
    throw new MigrationError(
      `migrate: v3 active-hero check found ${activeHeroViolations?.count ?? 0} unknown id(s)`,
      { stepId: 'v3:finalize', backupPath: input.backupPath }
    )
  }

  const chatScopeViolations = countChatScopeOrphans(db)
  if (chatScopeViolations > 0) {
    throw new MigrationError(
      `migrate: v3 chat world-scope check found ${chatScopeViolations} orphan row(s)`,
      { stepId: 'v3:finalize', backupPath: input.backupPath }
    )
  }

  const foreignKeyViolations = db.pragma('foreign_key_check') as unknown[]
  if (foreignKeyViolations.length > 0) {
    throw new MigrationError(
      `migrate: foreign_key_check found ${foreignKeyViolations.length} violation(s) after v3 migration`,
      { stepId: 'v3:finalize', backupPath: input.backupPath }
    )
  }

  const integrity = readIntegrityCheck(db)
  if (integrity !== 'ok') {
    throw new MigrationError(
      `migrate: integrity_check failed after v3 migration: ${integrity}`,
      { stepId: 'v3:finalize', backupPath: input.backupPath }
    )
  }

  rebuildMemoryFtsIndex(db)

  const activeWorldId = readActiveWorldSetting(db) ?? LEGACY_CAMPAIGN_ID
  const report: MigrationV3Report = {
    version: V3_SCHEMA_VERSION,
    appliedAt: new Date().toISOString(),
    durationMs: Date.now() - input.startedAt,
    backupPath: input.backupPath,
    integrityCheck: 'ok',
    legacyWorldId: LEGACY_CAMPAIGN_ID,
    legacyHeroId: LEGACY_HERO_ID,
    activeWorldId,
    counts: readMigrationV3Counts(db)
  }

  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at`
  ).run(MIGRATION_V3_REPORT_SETTING_KEY, JSON.stringify(report), report.appliedAt)
}

function countHeroScopeOrphans(db: Database.Database): number {
  const tables = [
    'journal',
    'quests',
    'campaign_facts',
    'session_chronicles',
    'memory_records',
    'memory_proposals',
    'memory_revisions'
  ] as const

  let total = 0
  for (const table of tables) {
    if (!tableExists(db, table) || !tableHasColumn(db, table, 'hero_id')) {
      continue
    }
    const row = db
      .prepare<[], { count: number }>(
        `SELECT count(*) AS count
         FROM ${quoteIdentifier(table)}
         WHERE hero_id IS NULL
            OR hero_id = ''
            OR hero_id NOT IN (SELECT id FROM heroes)`
      )
      .get()
    total += row?.count ?? 0
  }
  return total
}

function countChatScopeOrphans(db: Database.Database): number {
  if (!tableExists(db, 'chat_messages')) {
    return 0
  }
  const row = db
    .prepare<[], { count: number }>(
      `SELECT count(*) AS count
       FROM chat_messages
       WHERE campaign_id IS NULL
          OR campaign_id = ''
          OR campaign_id NOT IN (SELECT id FROM campaigns)`
    )
    .get()
  return row?.count ?? 0
}

function readMigrationV3Counts(db: Database.Database): MigrationV3Counts {
  return {
    worlds: tableCount(db, 'campaigns'),
    heroes: tableCount(db, 'heroes'),
    companies: tableCount(db, 'companies'),
    companions: tableCount(db, 'companions'),
    worldRecaps: tableCount(db, 'world_recaps'),
    npcKnowledge: tableCount(db, 'hero_npc_knowledge'),
    npcRevelations: tableCount(db, 'hero_npc_revelations'),
    journal: tableCount(db, 'journal'),
    quests: tableCount(db, 'quests'),
    campaignFacts: tableCount(db, 'campaign_facts'),
    sessionChronicles: tableCount(db, 'session_chronicles'),
    memoryRecords: tableCount(db, 'memory_records'),
    memoryProposals: tableCount(db, 'memory_proposals'),
    memoryRevisions: tableCount(db, 'memory_revisions'),
    chatMessages: tableCount(db, 'chat_messages'),
    events: tableCount(db, 'events'),
    snapshots: tableCount(db, 'snapshots')
  }
}

/** Reads the durable v3 migration report, if the database has one. */
export function getMigrationV3Report(db: Database.Database): MigrationV3Report | null {
  const settings = db
    .prepare<[], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'settings'"
    )
    .get()
  if (settings === undefined) {
    return null
  }

  const row = db
    .prepare<[string], { value_json: string }>(
      'SELECT value_json FROM settings WHERE key = ?'
    )
    .get(MIGRATION_V3_REPORT_SETTING_KEY)
  if (row === undefined) {
    return null
  }

  try {
    const parsed: unknown = JSON.parse(row.value_json)
    if (!isMigrationV3Report(parsed)) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function isMigrationV3Report(value: unknown): value is MigrationV3Report {
  if (value === null || typeof value !== 'object') {
    return false
  }
  const report = value as Record<string, unknown>
  return (
    report.version === V3_SCHEMA_VERSION &&
    typeof report.appliedAt === 'string' &&
    typeof report.durationMs === 'number' &&
    (report.backupPath === null || typeof report.backupPath === 'string') &&
    report.integrityCheck === 'ok' &&
    typeof report.legacyWorldId === 'string' &&
    typeof report.legacyHeroId === 'string' &&
    typeof report.activeWorldId === 'string' &&
    report.counts !== null &&
    typeof report.counts === 'object'
  )
}

// ---------------------------------------------------------------------------
// Small schema helpers
// ---------------------------------------------------------------------------

function ensureColumn(
  db: Database.Database,
  table: string,
  column: string,
  definition: string
): void {
  const columns = db
    .prepare<[], { name: string }>(`PRAGMA table_info(${quoteIdentifier(table)})`)
    .all()
  if (columns.some((entry) => entry.name === column)) {
    return
  }
  db.exec(
    `ALTER TABLE ${quoteIdentifier(table)} ADD COLUMN ${quoteIdentifier(column)} ${definition}`
  )
}

function tableExists(db: Database.Database, table: string): boolean {
  const row = db
    .prepare<[string], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    )
    .get(table)
  return row !== undefined
}

function tableHasColumn(
  db: Database.Database,
  table: string,
  column: string
): boolean {
  const columns = db
    .prepare<[], { name: string }>(`PRAGMA table_info(${quoteIdentifier(table)})`)
    .all()
  return columns.some((entry) => entry.name === column)
}
