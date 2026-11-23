import { describe, expect, it, vi } from 'vitest'

import {
  WorldConfigDraftSchema,
  type WorldConfigDraft
} from '@shared/world'
import {
  WorldCreateResultSchema,
  WorldPreviewRequestSchema,
  WorldPreviewSchema,
  type WorldCreateRequest,
  type WorldCreateResult,
  type WorldPreview,
  type WorldPreviewRequest
} from '@shared/worldIpc'

import {
  buildWorldCreateRequest,
  buildWorldPreviewRequest,
  createWorldFromDraft,
  loadWorldPreview,
  stripDraftSeed
} from '../../src/renderer/components/worldPreview'
import {
  WORLD_DRAFT_STORAGE_KEY,
  type WorldDraftStorage
} from '../../src/renderer/components/worldWizardModel'

const RENDERER_SEED = 'renderer-seed-1234'
const STORED_DRAFT = 'stored draft sentinel'

function makeDraft(overrides: Partial<WorldConfigDraft> = {}): WorldConfigDraft {
  return WorldConfigDraftSchema.parse({
    name: 'Ashen Crown',
    genreId: 'dark-fantasy',
    toneId: 'grim',
    setting: {
      region: 'Hollow Ford',
      description: 'A village on the river road.'
    },
    sessionLength: 'campaign',
    goal: { kind: 'preset', presetId: 'uncover-truth' },
    difficulty: 'balanced',
    hardcore: false,
    contentBoundaries: {
      lines: ['graphic torture'],
      veils: ['romance']
    },
    ...overrides
  })
}

function makePreview(draft: WorldConfigDraft): WorldPreview {
  return WorldPreviewSchema.parse({
    name: draft.name,
    genreId: draft.genreId,
    toneId: draft.toneId,
    setting: draft.setting,
    sessionLength: draft.sessionLength,
    goal: draft.goal,
    difficulty: draft.difficulty,
    hardcore: draft.hardcore,
    contentBoundaries: draft.contentBoundaries,
    prompt: {
      worldBlock: 'compiled world',
      campaignBlock: 'compiled campaign',
      systemPrefix: 'compiled system',
      worldChars: 14,
      campaignChars: 17,
      systemChars: 15,
      truncated: { world: false, campaign: false, system: false }
    }
  })
}

function makeResult(draft: WorldConfigDraft): WorldCreateResult {
  const now = '2026-11-23T10:00:00.000Z'
  return WorldCreateResultSchema.parse({
    world: {
      id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
      name: draft.name,
      genreId: draft.genreId,
      toneId: draft.toneId,
      sessionLength: draft.sessionLength,
      difficulty: draft.difficulty,
      hardcore: draft.hardcore,
      status: 'active',
      isActive: true,
      activeHeroId: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
      lastPlayedAt: now,
      heroCount: 0
    }
  })
}

interface MemoryStorage extends WorldDraftStorage {
  readonly values: Map<string, string>
}

function memoryStorage(): MemoryStorage {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value)
    },
    removeItem: (key) => {
      values.delete(key)
    }
  }
}

describe('world preview requests', () => {
  it('strips a renderer seed without mutating the draft', () => {
    const draft = makeDraft({ seed: RENDERER_SEED })
    const safe = stripDraftSeed(draft)

    expect('seed' in safe).toBe(false)
    expect(draft.seed).toBe(RENDERER_SEED)
    expect(safe.name).toBe(draft.name)
  })

  it('builds a strict preview request with the step hardcore flag', () => {
    const draft = makeDraft({ seed: RENDERER_SEED })
    const request = buildWorldPreviewRequest(draft, true)

    expect(request.draft.hardcore).toBe(true)
    expect('seed' in request.draft).toBe(false)
    expect(JSON.stringify(request)).not.toContain(RENDERER_SEED)
  })

  it('refuses a world id on a preview request', () => {
    const request = buildWorldPreviewRequest(makeDraft(), false)
    expect(() =>
      WorldPreviewRequestSchema.parse({ ...request, worldId: 'forged' })
    ).toThrow()
  })

  it('loads the main-compiled preview through the API', async () => {
    const draft = makeDraft({ seed: RENDERER_SEED })
    const preview = makePreview(draft)
    const previewApi = vi.fn(async (_request: WorldPreviewRequest) => preview)
    const outcome = await loadWorldPreview(
      { preview: previewApi },
      draft,
      false
    )

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) throw new Error('expected a preview')
    expect(outcome.preview).toEqual(preview)
    expect(previewApi).toHaveBeenCalledTimes(1)

    const request = previewApi.mock.calls[0]?.[0]
    expect(request).toBeDefined()
    expect('seed' in (request?.draft ?? {})).toBe(false)
  })

  it('keeps the failure local when preview compilation rejects', async () => {
    const outcome = await loadWorldPreview(
      {
        preview: async () => {
          throw new Error('preview failed')
        }
      },
      makeDraft(),
      false
    )

    expect(outcome).toEqual({ ok: false, message: 'preview failed' })
  })
})

describe('world creation submission', () => {
  it('sends a sanitized request and clears the draft after success', async () => {
    const draft = makeDraft({ seed: RENDERER_SEED })
    const result = makeResult({ ...draft, hardcore: true })
    const createApi = vi.fn(async (_request: WorldCreateRequest) => result)
    const storage = memoryStorage()
    storage.setItem(WORLD_DRAFT_STORAGE_KEY, STORED_DRAFT)

    const outcome = await createWorldFromDraft(
      { draft, hardcore: true, acknowledged: true },
      { api: { create: createApi }, storage }
    )

    expect(outcome).toEqual({ ok: true, result })
    expect(createApi).toHaveBeenCalledTimes(1)

    const request = createApi.mock.calls[0]?.[0]
    expect(request?.hardcore).toBe(true)
    expect(request?.hardcoreAcknowledged).toBe(true)
    expect(request?.draft.hardcore).toBe(true)
    expect('seed' in (request?.draft ?? {})).toBe(false)
    expect(storage.values.has(WORLD_DRAFT_STORAGE_KEY)).toBe(false)
  })

  it('keeps the draft and reports a create failure', async () => {
    const storage = memoryStorage()
    storage.setItem(WORLD_DRAFT_STORAGE_KEY, STORED_DRAFT)

    const outcome = await createWorldFromDraft(
      { draft: makeDraft(), hardcore: false, acknowledged: false },
      {
        api: {
          create: async () => {
            throw new Error('create failed')
          }
        },
        storage
      }
    )

    expect(outcome).toEqual({
      ok: false,
      code: 'create-failed',
      message: 'create failed'
    })
    expect(storage.values.get(WORLD_DRAFT_STORAGE_KEY)).toBe(STORED_DRAFT)
  })

  it('requires the hardcore acknowledgement before calling main', async () => {
    const storage = memoryStorage()
    storage.setItem(WORLD_DRAFT_STORAGE_KEY, STORED_DRAFT)
    const createApi = vi.fn(async () => makeResult(makeDraft()))

    const outcome = await createWorldFromDraft(
      { draft: makeDraft(), hardcore: true, acknowledged: false },
      { api: { create: createApi }, storage }
    )

    expect(outcome).toMatchObject({
      ok: false,
      code: 'hardcore-ack-required'
    })
    expect(createApi).not.toHaveBeenCalled()
    expect(storage.values.get(WORLD_DRAFT_STORAGE_KEY)).toBe(STORED_DRAFT)
  })

  it('does not clear the draft for an invalid success response', async () => {
    const storage = memoryStorage()
    storage.setItem(WORLD_DRAFT_STORAGE_KEY, STORED_DRAFT)

    const outcome = await createWorldFromDraft(
      { draft: makeDraft(), hardcore: false, acknowledged: false },
      {
        api: {
          create: async () =>
            ({ world: { id: 'not-a-world' } }) as unknown as WorldCreateResult
        },
        storage
      }
    )

    expect(outcome).toMatchObject({ ok: false, code: 'create-failed' })
    expect(storage.values.get(WORLD_DRAFT_STORAGE_KEY)).toBe(STORED_DRAFT)
  })

  it('does not clear the draft when the returned world is not active', async () => {
    const storage = memoryStorage()
    storage.setItem(WORLD_DRAFT_STORAGE_KEY, STORED_DRAFT)
    const result = makeResult(makeDraft())
    const inactive: WorldCreateResult = {
      world: { ...result.world, isActive: false }
    }

    const outcome = await createWorldFromDraft(
      { draft: makeDraft(), hardcore: false, acknowledged: false },
      { api: { create: async () => inactive }, storage }
    )

    expect(outcome).toMatchObject({ ok: false, code: 'create-failed' })
    expect(storage.values.get(WORLD_DRAFT_STORAGE_KEY)).toBe(STORED_DRAFT)
  })

  it('builds a strict create request without id or worldId', () => {
    const request = buildWorldCreateRequest(makeDraft(), false, false)

    expect(request.draft).not.toHaveProperty('id')
    expect(request).not.toHaveProperty('worldId')
    expect(() =>
      buildWorldCreateRequest(
        { ...makeDraft(), id: 'forged' } as unknown as WorldConfigDraft,
        false,
        false
      )
    ).toThrow()
  })
})
