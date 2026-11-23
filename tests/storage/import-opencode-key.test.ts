import Database from 'better-sqlite3'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: (): string => {
      throw new Error('electron.app is not available in this test')
    }
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: () => {
      throw new Error('electron.safeStorage is not available in this test')
    },
    decryptString: () => {
      throw new Error('electron.safeStorage is not available in this test')
    }
  }
}))

import {
  SettingsService,
  SettingsServiceError,
  type SafeStorageAdapter
} from '../../src/main/services/settingsService'
const NOW = new Date('2026-11-20T12:00:00.000Z')
const FUTURE = NOW.getTime() + 60 * 60 * 1000
const TOKEN = 'test-opencode-access-token-not-real'

interface TestSafeStorage extends SafeStorageAdapter {
  readonly encryptedValues: string[]
}

/**
 * Reversible stand-in for Electron safeStorage. It base64-encodes the value so
 * the test can also prove that the token is not written to disk verbatim.
 */
function createSafeStorage(): TestSafeStorage {
  const encryptedValues: string[] = []
  return {
    encryptedValues,
    isEncryptionAvailable: () => true,
    encryptString: (plainText: string): Buffer => {
      encryptedValues.push(plainText)
      return Buffer.from(Buffer.from(plainText, 'utf8').toString('base64'), 'utf8')
    },
    decryptString: (encrypted: Buffer): string =>
      Buffer.from(encrypted.toString('utf8'), 'base64').toString('utf8')
  }
}

interface CredentialFixture {
  value: string
  integrationId?: string
  active?: number
  timeUpdated?: number
}

function createOpenCodeDatabase(
  databasePath: string,
  rows: readonly CredentialFixture[]
): void {
  const database = new Database(databasePath)
  try {
    database.exec(`
      CREATE TABLE credential (
        id TEXT PRIMARY KEY,
        integration_id TEXT NOT NULL,
        label TEXT,
        value TEXT NOT NULL,
        connector_id TEXT,
        method_id TEXT,
        active INTEGER,
        time_created INTEGER NOT NULL,
        time_updated INTEGER NOT NULL
      )
    `)

    const insert = database.prepare(
      `INSERT INTO credential
        (id, integration_id, label, value, connector_id, method_id, active, time_created, time_updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    rows.forEach((row, index) => {
      insert.run(
        `credential-${index}`,
        row.integrationId ?? 'opencode',
        'test',
        row.value,
        null,
        null,
        row.active ?? 1,
        0,
        row.timeUpdated ?? 0
      )
    })
  } finally {
    database.close()
  }
}

function credentialValue(
  options: {
    expires?: number | string
    server?: string | null
    access?: string
  } = {}
): string {
  return JSON.stringify({
    type: 'oauth',
    access: options.access ?? TOKEN,
    refresh: 'test-refresh-token',
    expires: options.expires ?? FUTURE,
    ...(options.server === null
      ? {}
      : { metadata: { server: options.server ?? 'https://opencode.ai/console' } })
  })
}

/** Checks file presence without ever reading secret contents. */
async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
    return null
  } catch (error: unknown) {
    return error
  }
}

async function captureValue<T>(
  promise: Promise<T>
): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  try {
    return { ok: true, value: await promise }
  } catch (error: unknown) {
    return { ok: false, error }
  }
}

describe('SettingsService.importOpenCodeKey', () => {
  let rootDir: string
  let userDataDir: string
  let openCodeDir: string
  let databasePath: string
  let safeStorage: TestSafeStorage

  beforeEach(async () => {
    rootDir = await mkdtemp(join(tmpdir(), 'dnd-opencode-import-'))
    userDataDir = join(rootDir, 'user-data')
    openCodeDir = join(rootDir, 'opencode')
    databasePath = join(openCodeDir, 'opencode.db')
    safeStorage = createSafeStorage()
  })

  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true })
  })

  function createService(): SettingsService {
    return new SettingsService({
      userDataDir,
      safeStorage,
      platform: 'win32',
      openCodeDbPaths: [databasePath],
      now: () => NOW
    })
  }

  it('imports the active access token and encrypts it', async () => {
    await mkdir(openCodeDir, { recursive: true })
    createOpenCodeDatabase(databasePath, [{ value: credentialValue() }])
    const service = createService()

    await service.importOpenCodeKey()

    expect(safeStorage.encryptedValues.length).toBe(1)
    expect(await service.hasApiKey()).toBe(true)
    expect((await service.getApiKey()) === TOKEN).toBe(true)

    const storedCiphertext = await readFile(join(userDataDir, 'ai-key.bin'), 'utf8')
    expect(storedCiphertext.includes(TOKEN)).toBe(false)

    const ciphertext = await readFile(join(userDataDir, 'ai-key.bin'))
    const record = JSON.parse(safeStorage.decryptString(ciphertext)) as Record<string, unknown>
    expect(record).toEqual({
      format: 'dnd-api-key',
      version: 1,
      key: TOKEN,
      origin: 'https://opencode.ai'
    })
    expect(await fileExists(join(userDataDir, 'ai-key-host.txt'))).toBe(false)
  })

  it('rejects an expired token without saving it', async () => {
    await mkdir(openCodeDir, { recursive: true })
    createOpenCodeDatabase(databasePath, [
      { value: credentialValue({ expires: NOW.getTime() - 1_000 }) }
    ])
    const service = createService()

    const error = await captureError(service.importOpenCodeKey())

    expect(error).toBeInstanceOf(SettingsServiceError)
    expect((error as SettingsServiceError).code).toBe('opencode-key-expired')
    expect((error as Error).message).toMatch(/OpenCode/)
    expect(safeStorage.encryptedValues).toHaveLength(0)
    expect(await service.hasApiKey()).toBe(false)
  })

  it('reports a missing active credential when every row is inactive or foreign', async () => {
    await mkdir(openCodeDir, { recursive: true })
    createOpenCodeDatabase(databasePath, [
      { value: credentialValue(), active: 0 },
      { value: credentialValue(), integrationId: 'another-provider' }
    ])
    const service = createService()

    const error = await captureError(service.importOpenCodeKey())

    expect(error).toBeInstanceOf(SettingsServiceError)
    expect((error as SettingsServiceError).code).toBe('opencode-key-missing')
    expect(safeStorage.encryptedValues).toHaveLength(0)
    expect(await service.hasApiKey()).toBe(false)
  })

  it('reports a missing OpenCode installation', async () => {
    const service = createService()

    const error = await captureError(service.importOpenCodeKey())

    expect(error).toBeInstanceOf(SettingsServiceError)
    expect((error as SettingsServiceError).code).toBe('opencode-not-found')
    expect((error as Error).message).toMatch(/OpenCode/)
  })

  it('reports an unreadable database', async () => {
    await mkdir(openCodeDir, { recursive: true })
    await writeFile(databasePath, 'this is not a sqlite database', 'utf8')
    const service = createService()

    const error = await captureError(service.importOpenCodeKey())

    expect(error).toBeInstanceOf(SettingsServiceError)
    expect((error as SettingsServiceError).code).toBe('opencode-db-unreadable')
    expect((error as Error).message).toMatch(/OpenCode/)
  })

  it('treats malformed credential JSON as a missing key', async () => {
    await mkdir(openCodeDir, { recursive: true })
    createOpenCodeDatabase(databasePath, [{ value: '{broken' }])
    const service = createService()

    const error = await captureError(service.importOpenCodeKey())

    expect(error).toBeInstanceOf(SettingsServiceError)
    expect((error as SettingsServiceError).code).toBe('opencode-key-missing')
    expect(safeStorage.encryptedValues).toHaveLength(0)
  })

  it('refuses to import when the configured provider is not OpenCode', async () => {
    await mkdir(openCodeDir, { recursive: true })
    createOpenCodeDatabase(databasePath, [{ value: credentialValue() }])
    const service = createService()
    const defaults = await service.getSettings()
    await service.saveSettings({ ...defaults, providerId: 'custom-provider' })

    const error = await captureError(service.importOpenCodeKey())

    expect(error).toBeInstanceOf(SettingsServiceError)
    expect((error as SettingsServiceError).code).toBe('opencode-provider-mismatch')
    expect(safeStorage.encryptedValues).toHaveLength(0)
    expect(await fileExists(join(userDataDir, 'ai-key.bin'))).toBe(false)
  })

  it('refuses to import when the base URL origin is not OpenCode', async () => {
    await mkdir(openCodeDir, { recursive: true })
    createOpenCodeDatabase(databasePath, [{ value: credentialValue() }])
    const service = createService()
    const defaults = await service.getSettings()
    await service.saveSettings({ ...defaults, baseUrl: 'https://api.example.com/v1' })

    const error = await captureError(service.importOpenCodeKey())

    expect(error).toBeInstanceOf(SettingsServiceError)
    expect((error as SettingsServiceError).code).toBe('opencode-origin-mismatch')
    expect(safeStorage.encryptedValues).toHaveLength(0)
    expect(await fileExists(join(userDataDir, 'ai-key.bin'))).toBe(false)
  })

  it('refuses a credential issued for a different server origin', async () => {
    await mkdir(openCodeDir, { recursive: true })
    createOpenCodeDatabase(databasePath, [
      { value: credentialValue({ server: 'https://api.example.com/console' }) }
    ])
    const service = createService()

    const error = await captureError(service.importOpenCodeKey())

    expect(error).toBeInstanceOf(SettingsServiceError)
    expect((error as SettingsServiceError).code).toBe('opencode-origin-mismatch')
    expect(safeStorage.encryptedValues).toHaveLength(0)
    expect(await fileExists(join(userDataDir, 'ai-key.bin'))).toBe(false)
  })

  it('accepts a credential without metadata.server', async () => {
    await mkdir(openCodeDir, { recursive: true })
    createOpenCodeDatabase(databasePath, [{ value: credentialValue({ server: null }) }])
    const service = createService()

    await service.importOpenCodeKey()

    expect(safeStorage.encryptedValues).toHaveLength(1)
    expect(await service.hasApiKey()).toBe(true)
  })

  it('uses the most recently updated active credential', async () => {
    await mkdir(openCodeDir, { recursive: true })
    const olderToken = 'test-opencode-older-token'
    const newerToken = 'test-opencode-newer-token'
    createOpenCodeDatabase(databasePath, [
      {
        value: credentialValue({ access: olderToken }),
        timeUpdated: 100
      },
      {
        value: credentialValue({ access: newerToken }),
        timeUpdated: 200
      }
    ])
    const service = createService()

    await service.importOpenCodeKey()

    expect(await service.getApiKey()).toBe(newerToken)
  })

  it('skips a foreign active credential and uses another valid one', async () => {
    await mkdir(openCodeDir, { recursive: true })
    const validToken = 'test-opencode-valid-token'
    createOpenCodeDatabase(databasePath, [
      {
        value: credentialValue({
          access: 'test-opencode-foreign-token',
          server: 'https://api.example.com/console'
        }),
        timeUpdated: 200
      },
      {
        value: credentialValue({ access: validToken }),
        timeUpdated: 100
      }
    ])
    const service = createService()

    await service.importOpenCodeKey()

    expect(await service.getApiKey()).toBe(validToken)
  })

  it('ignores a candidate that is not a regular file', async () => {
    await mkdir(databasePath, { recursive: true })
    const service = createService()

    const error = await captureError(service.importOpenCodeKey())

    expect(error).toBeInstanceOf(SettingsServiceError)
    expect((error as SettingsServiceError).code).toBe('opencode-not-found')
    expect(safeStorage.encryptedValues).toHaveLength(0)
  })

  it('reads the legacy key+host format for backward compatibility', async () => {
    const service = createService()
    await mkdir(userDataDir, { recursive: true })
    await writeFile(
      join(userDataDir, 'ai-key.bin'),
      safeStorage.encryptString('legacy-manual-key')
    )
    await writeFile(join(userDataDir, 'ai-key-host.txt'), 'https://opencode.ai\n')

    expect(await service.hasApiKey()).toBe(true)
    expect(await service.getApiKey()).toBe('legacy-manual-key')
  })

  it('requires re-entry when a legacy key has no origin binding', async () => {
    const service = createService()
    await mkdir(userDataDir, { recursive: true })
    await writeFile(
      join(userDataDir, 'ai-key.bin'),
      safeStorage.encryptString('legacy-manual-key')
    )

    expect(await service.hasApiKey()).toBe(false)
    const error = await captureError(service.getApiKey())
    expect(error).toBeInstanceOf(SettingsServiceError)
    expect((error as SettingsServiceError).code).toBe('key-provider-mismatch')
  })

  it('prefers the origin embedded in the single record over a stale host file', async () => {
    const service = createService()
    await service.setApiKey('manual-test-key')
    await writeFile(join(userDataDir, 'ai-key-host.txt'), 'https://api.example.com\n')

    expect(await service.hasApiKey()).toBe(true)
    expect(await service.getApiKey()).toBe('manual-test-key')
  })

  it('never pairs a key with another operation origin under concurrency', async () => {
    const service = createService()
    const defaults = await service.getSettings()
    await service.saveSettings({ ...defaults, baseUrl: 'https://a.example/v1' })

    const keyA = 'concurrent-key-a'
    const keyB = 'concurrent-key-b'
    const originA = 'https://a.example'
    const originB = 'https://b.example'
    const store = (
      service as unknown as {
        storeApiKey(key: string, origin: string): Promise<void>
      }
    ).storeApiKey.bind(service)

    const writes: Array<Promise<void>> = []
    const reads: Array<Promise<{ ok: true; value: string | null } | { ok: false; error: unknown }>> =
      []

    for (let index = 0; index < 20; index += 1) {
      const useA = index % 2 === 0
      writes.push(store(useA ? keyA : keyB, useA ? originA : originB))
      reads.push(captureValue(service.getApiKey()))
    }

    await Promise.allSettled(writes)
    const results = await Promise.all(reads)

    for (const result of results) {
      if (result.ok) {
        // Settings point at A, so a B record must be rejected instead of
        // returning its key against A's host.
        expect([keyA, null]).toContain(result.value)
      } else {
        expect(result.error).toBeInstanceOf(SettingsServiceError)
        expect((result.error as SettingsServiceError).code).toBe('key-provider-mismatch')
      }
    }

    const ciphertext = await readFile(join(userDataDir, 'ai-key.bin'))
    const record = JSON.parse(safeStorage.decryptString(ciphertext)) as Record<string, unknown>
    expect([
      JSON.stringify({
        format: 'dnd-api-key',
        version: 1,
        key: keyA,
        origin: originA
      }),
      JSON.stringify({
        format: 'dnd-api-key',
        version: 1,
        key: keyB,
        origin: originB
      })
    ]).toContain(JSON.stringify(record))
  })
})
