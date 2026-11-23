import type { ContentBatchDefinition } from './types'

/**
 * Batch boundaries are fixed against the source order in
 * `src/content/srd/pack-2014.json`. Never reorder the pack without updating
 * this manifest and `docs/phase-8-localization.md`: a shifted range would make
 * batch files silently describe different ids.
 */
export const SPELL_BATCH_SIZE = 40
export const FEATURE_BATCH_SIZE = 45

function batches(
  kind: ContentBatchDefinition['kind'],
  filePrefix: string,
  total: number,
  size: number
): readonly ContentBatchDefinition[] {
  const result: ContentBatchDefinition[] = []
  for (let from = 1; from <= total; from += size) {
    const to = Math.min(total, from + size - 1)
    const index = String(result.length + 1).padStart(2, '0')
    result.push({
      file: `${filePrefix}-${index}.json`,
      kind,
      from,
      to,
      count: to - from + 1
    })
  }
  return result
}

/** 319 SRD spells, 8 batches of 40 (last batch 39). */
export const SPELL_BATCHES = batches('spells', 'ru-spells', 319, SPELL_BATCH_SIZE)

/** 269 SRD class/subclass features, 6 batches of 45 (last batch 44). */
export const FEATURE_BATCHES = batches('features', 'ru-features', 269, FEATURE_BATCH_SIZE)

export const CONTENT_BATCHES: readonly ContentBatchDefinition[] = [
  ...SPELL_BATCHES,
  ...FEATURE_BATCHES
]

export const SINGLE_CONTENT_FILES = {
  ruItems: 'ru-items.json',
  ruNpcs: 'ru-npcs.json',
  ruWorld: 'ru-world.json',
  enHomebrew: 'en-homebrew.json',
  enSpellOverrides: 'en-spell-overrides.json'
} as const

/** Name tables, kept separate from description batches. */
export const SINGLE_NAME_FILES = {
  ruItems: 'ru-item-names.json',
  enItems: 'en-item-names.json',
  enNpcs: 'en-npc-names.json',
  enWorld: 'en-world-names.json',
  properNames: 'proper-names.json'
} as const
