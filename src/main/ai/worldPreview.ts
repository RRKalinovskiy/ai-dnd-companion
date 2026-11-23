import {
  CampaignStateSchema,
  WorldConfigSchema,
  type CampaignState,
  type WorldConfigDraft
} from '@shared/world'
import {
  WorldPreviewSchema,
  type WorldPreview
} from '@shared/worldIpc'

import { compileWorldPrompt } from './worldPrompt'

/**
 * Draft preview compiler (Phase 7 W2.2).
 *
 * The wizard preview must show the same world projection the game will send to
 * the AI. This module therefore calls the canonical `compileWorldPrompt`
 * instead of re-implementing labels or budgets. It creates no world, writes
 * nothing and never calls a provider.
 *
 * A draft has no `id`, `seed` or `createdAt`, so deterministic placeholders are
 * used only to satisfy `WorldConfigSchema`; the compiler does not read them and
 * they are not present in the returned preview.
 */

const PREVIEW_WORLD_ID = '00000000-0000-4000-8000-000000000000'
const PREVIEW_WORLD_SEED = 'preview-seed-00000000'
const PREVIEW_CREATED_AT = '2026-11-23T00:00:00.000Z'
const PREVIEW_SESSION_ID = 'session-preview'

/**
 * A freshly created world shell (`WorldRepository.create`) is active, in the
 * prologue, with no milestones and a milestone deadline of zero. Previewing
 * that exact shell keeps the preview's campaign block equal to runtime.
 */
export function createPreviewCampaignState(): CampaignState {
  return CampaignStateSchema.parse({
    status: 'active',
    stage: 'prologue',
    arcNumber: 1,
    milestones: [],
    deadline: { kind: 'milestones', remaining: 0 },
    ending: null,
    startedAt: PREVIEW_CREATED_AT,
    lastSessionId: PREVIEW_SESSION_ID
  })
}

/** Builds the main-only `WorldConfig` used for compilation. Never exposed. */
function previewWorldConfig(draft: WorldConfigDraft) {
  return WorldConfigSchema.parse({
    ...draft,
    schemaVersion: 1,
    id: PREVIEW_WORLD_ID,
    // A renderer-supplied seed is ignored; the placeholder is not returned.
    seed: PREVIEW_WORLD_SEED,
    createdAt: PREVIEW_CREATED_AT
  })
}

/**
 * Compiles one draft into a renderer-safe preview. Pure and deterministic for
 * the same draft; no storage, IPC or AI is involved.
 */
export function compileWorldDraftPreview(draft: WorldConfigDraft): WorldPreview {
  const config = previewWorldConfig(draft)
  const prompt = compileWorldPrompt(config, createPreviewCampaignState())

  return WorldPreviewSchema.parse({
    name: config.name,
    genreId: config.genreId,
    ...(config.customGenre === undefined ? {} : { customGenre: config.customGenre }),
    toneId: config.toneId,
    ...(config.toneNotes === undefined ? {} : { toneNotes: config.toneNotes }),
    setting: {
      region: config.setting.region,
      ...(config.setting.description === undefined
        ? {}
        : { description: config.setting.description })
    },
    sessionLength: config.sessionLength,
    goal: config.goal,
    difficulty: config.difficulty,
    hardcore: config.hardcore,
    contentBoundaries: config.contentBoundaries,
    prompt: {
      worldBlock: prompt.worldBlock,
      campaignBlock: prompt.campaignBlock,
      systemPrefix: prompt.systemPrefix,
      worldChars: prompt.worldChars,
      campaignChars: prompt.campaignChars,
      systemChars: prompt.systemChars,
      truncated: prompt.truncated
    }
  })
}
