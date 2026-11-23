import Database from 'better-sqlite3'
import { app, safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { z } from 'zod'

import { AiSettingsSchema, type AiSettings } from '@shared/contracts'

/**
 * The AI settings belong to the desktop application, not to a game session.
 *
 * They live in `<userData>/settings.json`. The API key never enters that file:
 * `safeStorage` encrypts a single JSON record `{ version, key, origin }` into
 * `<userData>/ai-key.bin`, so the key and its provider origin are always read
 * from the same ciphertext. Older installations that stored the raw key in
 * `ai-key.bin` plus the origin in `ai-key-host.txt` are still readable, but a
 * missing legacy host binding means the key must be re-entered.
 * No method of this service returns the key to the renderer; `getApiKey` is for
 * the main-process `AiService` only.
 */

export type SettingsServiceErrorCode =
  | 'invalid-settings'
  | 'settings-unreadable'
  | 'settings-write-failed'
  | 'invalid-api-key'
  | 'secure-storage-unavailable'
  | 'secure-storage-not-ready'
  | 'key-unreadable'
  | 'key-provider-mismatch'
  | 'key-write-failed'
  | 'opencode-not-found'
  | 'opencode-key-missing'
  | 'opencode-key-expired'
  | 'opencode-db-unreadable'
  | 'opencode-provider-mismatch'
  | 'opencode-origin-mismatch'

/** Human-readable settings failure. Messages never contain secret values. */
export class SettingsServiceError extends Error {
  readonly code: SettingsServiceErrorCode

  constructor(code: SettingsServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'SettingsServiceError'
    this.code = code
  }
}

/**
 * The subset of Electron `safeStorage` used here. Injection keeps the service
 * testable without weakening the production requirement to use Electron's
 * platform-backed encryption.
 */
export interface SafeStorageAdapter {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
  /** Linux only in Electron; optional here so tests need not implement it. */
  getSelectedStorageBackend?(): string
}

export interface SettingsServiceOptions {
  /** Overrides `app.getPath('userData')`, mainly for tests. */
  userDataDir?: string
  /** Overrides Electron `safeStorage`, mainly for tests. */
  safeStorage?: SafeStorageAdapter
  /** Overrides `process.platform`, mainly for tests. */
  platform?: NodeJS.Platform
  /** Overrides the OpenCode database candidate list, mainly for tests. */
  openCodeDbPaths?: readonly string[]
  /** Overrides the clock used for credential expiry checks, mainly for tests. */
  now?: () => Date
}

const SETTINGS_FILE = 'settings.json'
const API_KEY_FILE = 'ai-key.bin'
const API_KEY_HOST_FILE = 'ai-key-host.txt'
const API_KEY_RECORD_VERSION = 1
const API_KEY_RECORD_FORMAT = 'dnd-api-key'
const PRIVATE_FILE_MODE = 0o600
const OPENCODE_INTEGRATION_ID = 'opencode'
const OPENCODE_PROVIDER_ID = 'opencode-go'
const OPENCODE_ORIGIN = 'https://opencode.ai'
const OPENCODE_DB_DIR = 'opencode'
const OPENCODE_DB_FILE = 'opencode.db'
const OPENCODE_BUSY_TIMEOUT_MS = 2_000

const ApiKeyInputSchema = z
  .string()
  .min(1, 'API key must not be empty')
  .max(8192, 'API key is too long')
  .refine((value) => value.trim().length > 0, 'API key must not be blank')

/**
 * Atomic on-disk key record. Keeping the origin in the same encrypted payload
 * prevents a concurrent write from pairing one key with another origin.
 */
const ApiKeyRecordSchema = z
  .object({
    format: z.literal(API_KEY_RECORD_FORMAT),
    version: z.literal(API_KEY_RECORD_VERSION),
    key: ApiKeyInputSchema,
    origin: z
      .string()
      .url()
      .max(500)
      .refine((value) => {
        try {
          return new URL(value).origin === value
        } catch {
          return false
        }
      }, 'Provider origin must be a canonical URL origin')
  })
  .strict()

interface StoredApiKey {
  key: string
  /** Null means a legacy record without a host binding. */
  origin: string | null
}

type ParsedApiKeyRecord =
  | { status: 'record'; key: string; origin: string }
  | { status: 'legacy' }
  | { status: 'invalid' }

function parseApiKeyRecord(decrypted: string): ParsedApiKeyRecord {
  let parsed: unknown
  try {
    parsed = JSON.parse(decrypted)
  } catch {
    // Legacy ciphertext held the raw key, not JSON.
    return { status: 'legacy' }
  }

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed) ||
    (parsed as Record<string, unknown>).format !== API_KEY_RECORD_FORMAT
  ) {
    // A raw key that happens to be JSON is still treated as legacy.
    return { status: 'legacy' }
  }

  const result = ApiKeyRecordSchema.safeParse(parsed)
  return result.success
    ? { status: 'record', key: result.data.key, origin: result.data.origin }
    : { status: 'invalid' }
}

const INSECURE_STORAGE_MESSAGE =
  'Secure storage is unavailable, so the API key was not saved. ' +
  'On Linux, install a keyring (for example gnome-keyring or KWallet) and try again.'

export class SettingsService {
  private readonly injectedUserDataDir: string | undefined
  private readonly secureStorage: SafeStorageAdapter
  private readonly platform: NodeJS.Platform
  private readonly injectedOpenCodeDbPaths: readonly string[] | undefined
  private readonly now: () => Date

  constructor(options: SettingsServiceOptions = {}) {
    this.injectedUserDataDir = options.userDataDir
    this.secureStorage = options.safeStorage ?? safeStorage
    this.platform = options.platform ?? process.platform
    this.injectedOpenCodeDbPaths = options.openCodeDbPaths
    this.now = options.now ?? (() => new Date())
  }

  /** Returns the saved settings or the contract defaults when no file exists. */
  async getSettings(): Promise<AiSettings> {
    let text: string

    try {
      text = await readFile(this.settingsPath(), 'utf8')
    } catch (error: unknown) {
      if (hasErrorCode(error, 'ENOENT')) {
        return defaultSettings()
      }
      throw new SettingsServiceError(
        'settings-unreadable',
        'The AI settings file could not be read.',
        { cause: error }
      )
    }

    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch (error: unknown) {
      throw new SettingsServiceError(
        'invalid-settings',
        'The AI settings file is not valid JSON. Fix or remove settings.json and try again.',
        { cause: error }
      )
    }

    const parsed = AiSettingsSchema.safeParse(raw)
    if (!parsed.success) {
      throw new SettingsServiceError(
        'invalid-settings',
        'The AI settings file does not match the expected schema. ' +
          'Fix or remove settings.json and try again.',
        { cause: parsed.error }
      )
    }

    return parsed.data
  }

  /** Validates, persists, and returns the settings. The API key is not part of settings. */
  async saveSettings(settings: AiSettings): Promise<AiSettings> {
    const parsed = AiSettingsSchema.safeParse(settings)
    if (!parsed.success) {
      throw new SettingsServiceError(
        'invalid-settings',
        formatIssues('Invalid AI settings', parsed.error),
        { cause: parsed.error }
      )
    }

    try {
      await this.writePrivateFile(
        this.settingsPath(),
        `${JSON.stringify(parsed.data, null, 2)}\n`
      )
    } catch (error: unknown) {
      throw new SettingsServiceError(
        'settings-write-failed',
        'The AI settings could not be saved.',
        { cause: error }
      )
    }

    return parsed.data
  }

  /**
   * True only when an encrypted key exists, can be decrypted with the current
   * OS-backed storage, and is bound to the currently configured provider.
   * Never exposes the key itself.
   */
  async hasApiKey(): Promise<boolean> {
    const encrypted = await this.readApiKeyFile()
    if (encrypted === null || encrypted.length === 0) {
      return false
    }

    if (!this.isSecureStorageUsable()) {
      throw new SettingsServiceError('secure-storage-unavailable', INSECURE_STORAGE_MESSAGE)
    }

    const stored = await this.decodeStoredApiKey(encrypted, this.secureStorage)
    if (stored === null) {
      return false
    }

    return this.originMatchesSettings(stored.origin)
  }

  /**
   * Encrypts the key with `safeStorage` and writes only ciphertext.
   * If secure storage is unavailable the key is not written anywhere.
   */
  async setApiKey(key: string): Promise<void> {
    // Resolve the provider binding before touching the key file. If settings
    // cannot be read, no orphaned ciphertext is created.
    let origin: string
    try {
      const settings = await this.getSettings()
      origin = new URL(settings.baseUrl).origin
    } catch (error: unknown) {
      if (error instanceof SettingsServiceError) {
        throw error
      }
      throw new SettingsServiceError(
        'key-write-failed',
        'The API key was not saved because its provider binding could not be resolved.',
        { cause: error }
      )
    }

    await this.storeApiKey(key, origin)
  }

  /**
   * Encrypts the key and its origin as one record and writes only ciphertext.
   * A single atomic rename means concurrent writers cannot combine a key from
   * one operation with an origin from another.
   */
  private async storeApiKey(key: string, origin: string): Promise<void> {
    const parsed = ApiKeyInputSchema.safeParse(key)
    if (!parsed.success) {
      throw new SettingsServiceError(
        'invalid-api-key',
        formatIssues('Invalid API key', parsed.error),
        { cause: parsed.error }
      )
    }

    const normalizedKey = parsed.data.trim()
    const storage = this.requireSecureStorage()

    let encrypted: Buffer
    try {
      encrypted = storage.encryptString(
        JSON.stringify({
          format: API_KEY_RECORD_FORMAT,
          version: API_KEY_RECORD_VERSION,
          key: normalizedKey,
          origin
        })
      )
    } catch {
      throw new SettingsServiceError(
        'key-write-failed',
        'The API key could not be encrypted. It was not saved.'
      )
    }

    try {
      await this.writePrivateFile(this.apiKeyPath(), encrypted)
    } catch (error: unknown) {
      throw new SettingsServiceError(
        'key-write-failed',
        'The encrypted API key could not be saved.',
        { cause: error }
      )
    }

    // The new record carries its binding. Remove a stale legacy file so an
    // older build cannot fall back to a different origin.
    await rm(this.apiKeyHostPath(), { force: true }).catch(() => undefined)
  }

  /**
   * Reads the active OpenCode OAuth credential from the local OpenCode SQLite
   * database and stores its access token bound to the official OpenCode origin.
   *
   * The token is only ever a local variable: it is not returned, logged, or
   * attached to an error. Readers must be able to recover by opening OpenCode
   * when the database is missing or the token has expired.
   */
  async importOpenCodeKey(): Promise<void> {
    // Refuse before reading the credential database: a token imported from
    // OpenCode must only ever be bound to the OpenCode provider origin.
    await this.assertOpenCodeSettings()

    const databasePath = await this.findOpenCodeDatabase()
    if (databasePath === null) {
      throw new SettingsServiceError(
        'opencode-not-found',
        'OpenCode не найден: база OpenCode не найдена на этом компьютере. ' +
          'Установите и запустите OpenCode или введите API-ключ вручную.'
      )
    }

    const token = this.readOpenCodeAccessToken(databasePath)
    // Bind to the origin validated above, not to a settings value that could
    // have changed while the credential database was being read.
    await this.storeApiKey(token, OPENCODE_ORIGIN)
  }

  /**
   * Import is only meaningful for the built-in OpenCode provider pointed at
   * the official origin. A different provider or host could receive an
   * OpenCode token by accident, so both are rejected before any disk write.
   */
  private async assertOpenCodeSettings(): Promise<void> {
    const settings = await this.getSettings()

    if (settings.providerId !== OPENCODE_PROVIDER_ID) {
      throw new SettingsServiceError(
        'opencode-provider-mismatch',
        'Импорт ключа доступен только для провайдера OpenCode. ' +
          'Выберите OpenCode в настройках AI и повторите импорт.'
      )
    }

    let origin: string
    try {
      origin = new URL(settings.baseUrl).origin
    } catch {
      throw new SettingsServiceError(
        'opencode-origin-mismatch',
        'Базовый URL AI должен указывать на https://opencode.ai. ' +
          'Ключ OpenCode не сохранён.'
      )
    }

    if (origin !== OPENCODE_ORIGIN) {
      throw new SettingsServiceError(
        'opencode-origin-mismatch',
        'Базовый URL AI должен указывать на https://opencode.ai. ' +
          'Ключ OpenCode не сохранён.'
      )
    }
  }

  /**
   * Main process only. `AiService` uses this to build a provider; it must never
   * be exposed through IPC, logs, or the renderer.
   */
  async getApiKey(): Promise<string | null> {
    const encrypted = await this.readApiKeyFile()
    if (encrypted === null || encrypted.length === 0) {
      return null
    }

    const storage = this.requireSecureStorage()
    const stored = await this.decodeStoredApiKey(encrypted, storage)
    if (stored === null) {
      return null
    }

    if (!(await this.originMatchesSettings(stored.origin))) {
      throw new SettingsServiceError(
        'key-provider-mismatch',
        'The API key belongs to a different provider. Re-enter it in the AI settings.'
      )
    }

    return stored.key
  }

  private async findOpenCodeDatabase(): Promise<string | null> {
    const candidates = this.injectedOpenCodeDbPaths ?? openCodeDatabaseCandidates()
    for (const candidate of candidates) {
      const resolved = await resolveOpenCodeDatabase(candidate)
      if (resolved !== null) {
        return resolved
      }
    }
    return null
  }

  private readOpenCodeAccessToken(databasePath: string): string {
    let credentialValues: unknown[] = []
    let database: Database.Database | null = null

    try {
      database = new Database(databasePath, { readonly: true, fileMustExist: true })
      database.pragma(`busy_timeout = ${OPENCODE_BUSY_TIMEOUT_MS}`)
      const rows = database
        .prepare<[string], { value: unknown }>(
          'SELECT value FROM credential ' +
            'WHERE integration_id = ? AND active = 1 ' +
            'ORDER BY time_updated DESC'
        )
        .all(OPENCODE_INTEGRATION_ID)
      credentialValues = rows.map((row) => row.value)
    } catch (error: unknown) {
      throw new SettingsServiceError(
        'opencode-db-unreadable',
        'Не удалось прочитать базу OpenCode. Убедитесь, что база не повреждена, ' +
          'и попробуйте снова или введите API-ключ вручную.',
        { cause: error }
      )
    } finally {
      try {
        database?.close()
      } catch {
        // A close failure must not hide the real read result or error.
      }
    }

    const nowMs = this.now().getTime()
    let foundToken = false
    let foundExpiredToken = false
    let foundForeignOrigin = false

    for (const value of credentialValues) {
      const credential = parseOpenCodeCredential(value)
      if (credential === null) continue

      foundToken = true
      if (isExpired(credential.expires, nowMs)) {
        foundExpiredToken = true
        continue
      }

      if (!isAllowedOpenCodeServer(credential.server)) {
        // A foreign credential must not hide another valid OpenCode one.
        foundForeignOrigin = true
        continue
      }

      return credential.access
    }

    if (foundForeignOrigin) {
      throw new SettingsServiceError(
        'opencode-origin-mismatch',
        'Ключ OpenCode выпущен для другого сервера. ' +
          'Откройте OpenCode, войдите снова и повторите импорт.'
      )
    }

    if (foundToken && foundExpiredToken) {
      throw new SettingsServiceError(
        'opencode-key-expired',
        'Ключ OpenCode истёк. Откройте OpenCode, чтобы он обновил ключ, и повторите импорт.'
      )
    }

    throw new SettingsServiceError(
      'opencode-key-missing',
      'В OpenCode нет активного ключа. Откройте OpenCode, войдите в аккаунт и повторите импорт.'
    )
  }

  private settingsPath(): string {
    return join(this.userDataDir(), SETTINGS_FILE)
  }

  private apiKeyPath(): string {
    return join(this.userDataDir(), API_KEY_FILE)
  }

  private apiKeyHostPath(): string {
    return join(this.userDataDir(), API_KEY_HOST_FILE)
  }

  private async readApiKeyFile(): Promise<Buffer | null> {
    try {
      return await readFile(this.apiKeyPath())
    } catch (error: unknown) {
      if (hasErrorCode(error, 'ENOENT')) {
        return null
      }
      throw new SettingsServiceError(
        'key-unreadable',
        'The stored API key could not be read.',
        { cause: error }
      )
    }
  }

  /**
   * Decrypts one file and derives both key and origin from that same read.
   * New records carry the origin inside; legacy records fall back to the old
   * `ai-key-host.txt`, where a missing binding is explicitly unbound.
   */
  private async decodeStoredApiKey(
    encrypted: Buffer,
    storage: SafeStorageAdapter
  ): Promise<StoredApiKey | null> {
    let decrypted: string
    try {
      decrypted = storage.decryptString(encrypted)
    } catch {
      throw new SettingsServiceError(
        'key-unreadable',
        'The stored API key could not be decrypted. Set it again in the AI settings.'
      )
    }

    const parsedRecord = parseApiKeyRecord(decrypted)
    if (parsedRecord.status === 'invalid') {
      return null
    }
    if (parsedRecord.status === 'record') {
      const key = parsedRecord.key.trim()
      return key.length > 0 ? { key, origin: parsedRecord.origin } : null
    }

    // Legacy format: ciphertext contained only the key. Its origin lived in a
    // separate file, so read that file once and treat missing/empty as unbound.
    const legacyKey = decrypted.trim()
    if (legacyKey.length === 0) {
      return null
    }
    return { key: legacyKey, origin: await this.readLegacyApiKeyOrigin() }
  }

  private async readLegacyApiKeyOrigin(): Promise<string | null> {
    try {
      const value = (await readFile(this.apiKeyHostPath(), 'utf8')).trim()
      return value.length > 0 ? value : null
    } catch {
      return null
    }
  }

  private async originMatchesSettings(storedOrigin: string | null): Promise<boolean> {
    if (storedOrigin === null || storedOrigin.length === 0) {
      return false
    }

    try {
      const settings = await this.getSettings()
      return new URL(settings.baseUrl).origin === storedOrigin
    } catch {
      return false
    }
  }

  private userDataDir(): string {
    if (this.injectedUserDataDir !== undefined && this.injectedUserDataDir.trim() !== '') {
      return this.injectedUserDataDir
    }

    try {
      return app.getPath('userData')
    } catch (error: unknown) {
      throw new SettingsServiceError(
        'settings-unreadable',
        'The application data directory is not available yet.',
        { cause: error }
      )
    }
  }

  private isSecureStorageUsable(): boolean {
    if (!this.safeEncryptionAvailable()) {
      return false
    }

    // Electron may report encryption as available while using the `basic_text`
    // backend on Linux. That backend stores data effectively in plain text, so
    // it is treated as unavailable for secrets.
    if (this.platform === 'linux') {
      const backend = this.secureStorage.getSelectedStorageBackend?.()
      return backend !== 'basic_text' && backend !== 'unknown'
    }

    return true
  }

  private requireSecureStorage(): SafeStorageAdapter {
    if (!this.safeEncryptionAvailable()) {
      throw new SettingsServiceError('secure-storage-unavailable', INSECURE_STORAGE_MESSAGE)
    }

    if (this.platform === 'linux') {
      const backend = this.secureStorage.getSelectedStorageBackend?.()
      if (backend === 'basic_text') {
        throw new SettingsServiceError('secure-storage-unavailable', INSECURE_STORAGE_MESSAGE)
      }
      if (backend === 'unknown') {
        throw new SettingsServiceError(
          'secure-storage-not-ready',
          'Secure storage is not ready yet. Wait for the application to finish starting ' +
            'and try again.'
        )
      }
    }

    return this.secureStorage
  }

  private safeEncryptionAvailable(): boolean {
    try {
      return this.secureStorage.isEncryptionAvailable()
    } catch {
      return false
    }
  }

  private async writePrivateFile(filePath: string, contents: string | Uint8Array): Promise<void> {
    await mkdir(dirname(filePath), { recursive: true })

    const temporaryPath = `${filePath}.${randomUUID()}.tmp`
    try {
      await writeFile(temporaryPath, contents, { mode: PRIVATE_FILE_MODE })
      await rename(temporaryPath, filePath)
    } catch (error: unknown) {
      await rm(temporaryPath, { force: true }).catch(() => undefined)
      throw error
    }
  }
}

async function resolveOpenCodeDatabase(candidate: string): Promise<string | null> {
  const trimmed = candidate.trim()
  if (trimmed.length === 0) {
    return null
  }

  try {
    // lstat rejects symlinks, directories, devices, and missing paths.
    const entry = await lstat(trimmed)
    if (!entry.isFile()) {
      return null
    }

    // Resolve the file and its directory, then require the real file to stay
    // directly inside an `opencode` data directory with the canonical name.
    const allowedDirectory = await realpath(dirname(trimmed))
    const resolvedFile = await realpath(trimmed)
    if (
      basename(allowedDirectory) !== OPENCODE_DB_DIR ||
      basename(resolvedFile) !== OPENCODE_DB_FILE ||
      dirname(resolvedFile) !== allowedDirectory
    ) {
      return null
    }

    return resolvedFile
  } catch {
    return null
  }
}

function openCodeDatabaseCandidates(): string[] {
  const candidates: string[] = []

  const xdgDataHome = readEnvironmentPath('XDG_DATA_HOME')
  if (xdgDataHome !== null) {
    candidates.push(join(xdgDataHome, OPENCODE_DB_DIR, OPENCODE_DB_FILE))
  }

  candidates.push(join(homedir(), '.local', 'share', OPENCODE_DB_DIR, OPENCODE_DB_FILE))

  const appData = readEnvironmentPath('APPDATA')
  if (appData !== null) {
    candidates.push(join(appData, OPENCODE_DB_DIR, OPENCODE_DB_FILE))
  }

  const localAppData = readEnvironmentPath('LOCALAPPDATA')
  if (localAppData !== null) {
    candidates.push(join(localAppData, OPENCODE_DB_DIR, OPENCODE_DB_FILE))
  }

  return [...new Set(candidates)]
}

function readEnvironmentPath(name: string): string | null {
  const value = process.env[name]
  if (value === undefined) return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

interface OpenCodeCredential {
  access: string
  expires: unknown
  server?: string
}

function parseOpenCodeCredential(raw: unknown): OpenCodeCredential | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null
  }

  const record = parsed as Record<string, unknown>
  const access = record.access
  if (typeof access !== 'string' || access.trim().length === 0) {
    return null
  }

  const metadata = record.metadata
  const server =
    typeof metadata === 'object' && metadata !== null && !Array.isArray(metadata)
      ? (metadata as Record<string, unknown>).server
      : undefined

  return {
    access: access.trim(),
    expires: record.expires,
    ...(typeof server === 'string' ? { server } : {})
  }
}

/** An absent metadata.server is accepted; a present one must be OpenCode. */
function isAllowedOpenCodeServer(server: string | undefined): boolean {
  if (server === undefined) {
    return true
  }

  try {
    return new URL(server).origin === OPENCODE_ORIGIN
  } catch {
    return false
  }
}

function isExpired(expires: unknown, nowMs: number): boolean {
  const expiresAt = parseExpiryTimestamp(expires)
  return expiresAt !== null && expiresAt <= nowMs
}

function parseExpiryTimestamp(expires: unknown): number | null {
  let numeric: number

  if (typeof expires === 'number') {
    numeric = expires
  } else if (typeof expires === 'string' && expires.trim().length > 0) {
    numeric = Number(expires)
    if (!Number.isFinite(numeric)) {
      const parsed = Date.parse(expires)
      return Number.isNaN(parsed) ? null : parsed
    }
  } else {
    return null
  }

  if (!Number.isFinite(numeric)) return null
  // OpenCode writes epoch milliseconds. Accept seconds as well so tokens from
  // older builds are not treated as expired by a factor of 1000.
  return numeric < 1_000_000_000_000 ? numeric * 1000 : numeric
}

function defaultSettings(): AiSettings {
  return AiSettingsSchema.parse({})
}

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  )
}

function formatIssues(context: string, error: z.ZodError): string {
  const issue = error.issues[0]
  if (issue === undefined) {
    return `${context}.`
  }

  const path = issue.path.length > 0 ? issue.path.join('.') : '<root>'
  return `${context}: ${path}: ${issue.message}.`
}
