import { describe, expect, it } from 'vitest'

import type { WorldGenre } from '@shared/world'

import {
  WORLD_BOUNDARY_LIMITS,
  WORLD_DRAFT_STORAGE_KEY,
  WORLD_WIZARD_STEPS,
  addBoundaryEntry,
  buildWorldDraft,
  clearStoredDraft,
  createInitialWorldDraft,
  deserializeDraft,
  hasBoundaryDuplicate,
  nextStep,
  previousStep,
  readStoredDraft,
  removeBoundaryEntry,
  serializeDraft,
  validateDraft,
  validateStep,
  worldWizardStepInfo,
  writeStoredDraft,
  type WorldDraftStorage,
  type WorldWizardDraft
} from '../../src/renderer/components/worldWizardModel'

function completeDraft(
  overrides: Partial<WorldWizardDraft> = {}
): WorldWizardDraft {
  return {
    ...createInitialWorldDraft(),
    name: 'Ashen Crown',
    genreId: 'dark-fantasy',
    region: 'Hollow Ford',
    description: 'A village on the river road.',
    goalKind: 'preset',
    goalPresetId: 'uncover-truth',
    toneId: 'grim',
    toneNotes: 'Keep hope thin.',
    sessionLength: 'campaign',
    difficulty: 'balanced',
    lines: ['graphic torture'],
    veils: ['romance'],
    boundariesNotes: 'Fade to black.',
    ...overrides
  }
}

function worldStepDraft(
  overrides: Partial<WorldWizardDraft> = {}
): WorldWizardDraft {
  return {
    ...createInitialWorldDraft(),
    name: 'Ashen Crown',
    genreId: 'dark-fantasy',
    region: 'Hollow Ford',
    ...overrides
  }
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

describe('world wizard steps', () => {
  it('defines four ordered steps with the expected fields', () => {
    expect(WORLD_WIZARD_STEPS.map((step) => step.step)).toEqual([1, 2, 3, 4])
    expect(WORLD_WIZARD_STEPS.map((step) => step.id)).toEqual([
      'world',
      'story',
      'tone',
      'length'
    ])
    expect(worldWizardStepInfo(1).fields).toContain('genreId')
    expect(worldWizardStepInfo(2).fields).toContain('goalCustomText')
    expect(worldWizardStepInfo(3).fields).toContain('boundaryVeils')
    expect(worldWizardStepInfo(4).fields).toEqual([
      'sessionLength',
      'difficulty'
    ])
  })

  it('clamps transitions to the first and last step', () => {
    expect(nextStep(1)).toBe(2)
    expect(nextStep(2)).toBe(3)
    expect(nextStep(3)).toBe(4)
    expect(nextStep(4)).toBe(4)
    expect(previousStep(1)).toBe(1)
    expect(previousStep(2)).toBe(1)
    expect(previousStep(4)).toBe(3)
  })

  it('starts incomplete and asks for the world step first', () => {
    const initial = createInitialWorldDraft()

    expect(initial.genreId).toBe('')
    expect(initial.toneId).toBe('')
    expect(initial.sessionLength).toBe('')
    expect(initial.difficulty).toBe('')
    expect(initial.lines).toEqual([])
    expect(initial.veils).toEqual([])
    expect('seed' in initial).toBe(false)
    expect(buildWorldDraft(initial)).toBeNull()

    const validation = validateDraft(initial)
    expect(validation.valid).toBe(false)
    expect(validation.draft).toBeNull()
    expect(validation.firstInvalidStep).toBe(1)
    expect(validation.steps[1].errors.name).toBe('wizard.error.nameLength')
    expect(validation.steps[1].errors.genreId).toBe('wizard.error.genreRequired')
  })

  it('validates the world step independently from later steps', () => {
    const worldOnly = worldStepDraft()

    expect(validateStep(1, worldOnly).valid).toBe(true)
    expect(validateStep(2, worldOnly).valid).toBe(false)
    expect(validateStep(3, worldOnly).valid).toBe(false)
    expect(validateStep(4, worldOnly).valid).toBe(false)
    expect(validateDraft(worldOnly).firstInvalidStep).toBe(2)
  })

  it('requires tone and the last-step choices', () => {
    const toneMissing = completeDraft({ toneId: '' })
    expect(validateStep(3, toneMissing).errors.toneId).toBe(
      'wizard.error.toneRequired'
    )
    expect(
      validateStep(3, completeDraft({ toneNotes: 'x'.repeat(201) })).errors
        .toneNotes
    ).toBe('wizard.error.toneNotesLength')

    const lengthMissing = completeDraft({ sessionLength: '', difficulty: '' })
    expect(validateStep(4, lengthMissing).errors.sessionLength).toBe(
      'wizard.error.sessionLengthRequired'
    )
    expect(validateStep(4, lengthMissing).errors.difficulty).toBe(
      'wizard.error.difficultyRequired'
    )
    expect(validateStep(4, completeDraft()).valid).toBe(true)
  })

  it('reports name and region limits from the frozen schema', () => {
    expect(
      validateStep(1, worldStepDraft({ name: 'A' })).errors.name
    ).toBe('wizard.error.nameLength')
    expect(
      validateStep(1, worldStepDraft({ name: 'x'.repeat(81) })).errors.name
    ).toBe('wizard.error.nameLength')
    expect(
      validateStep(1, worldStepDraft({ name: '---' })).errors.name
    ).toBe('wizard.error.nameChar')
    expect(
      validateStep(1, worldStepDraft({ region: 'x' })).errors.region
    ).toBe('wizard.error.regionLength')
    expect(
      validateStep(1, worldStepDraft({ description: 'x'.repeat(601) })).errors
        .description
    ).toBe('wizard.error.descriptionLength')
  })

  it('rejects an unknown genre instead of coercing it', () => {
    const draft = worldStepDraft({ genreId: 'space-opera' as WorldGenre })
    const validation = validateStep(1, draft)

    expect(validation.valid).toBe(false)
    expect(validation.errors.genreId).toBe('wizard.error.genreRequired')
    expect(buildWorldDraft(draft)).toBeNull()
  })
})

describe('custom genre rules', () => {
  it('requires customGenre for the custom genre', () => {
    const validation = validateStep(1, worldStepDraft({ genreId: 'custom' }))

    expect(validation.valid).toBe(false)
    expect(validation.errors.customGenre).toBe(
      'wizard.error.customGenreRequired'
    )
  })

  it('accepts a valid custom genre', () => {
    const validation = validateStep(
      1,
      worldStepDraft({ genreId: 'custom', customGenre: 'Weird west' })
    )

    expect(validation.valid).toBe(true)
  })

  it('rejects customGenre when another genre is selected', () => {
    const validation = validateStep(
      1,
      worldStepDraft({ customGenre: 'Weird west' })
    )

    expect(validation.valid).toBe(false)
    expect(validation.errors.customGenre).toBe(
      'wizard.error.customGenreForbidden'
    )
  })

  it('enforces the 2..60 custom genre length', () => {
    expect(
      validateStep(1, worldStepDraft({ genreId: 'custom', customGenre: 'x' }))
        .errors.customGenre
    ).toBe('wizard.error.customGenreLength')
    expect(
      validateStep(
        1,
        worldStepDraft({ genreId: 'custom', customGenre: 'x'.repeat(61) })
      ).errors.customGenre
    ).toBe('wizard.error.customGenreLength')
  })
})

describe('story goal', () => {
  it('requires a known preset id', () => {
    const missing = completeDraft({ goalPresetId: '' })
    expect(validateStep(2, missing).errors.goalPresetId).toBe(
      'wizard.error.goalPresetRequired'
    )

    const unknown = completeDraft({ goalPresetId: 'not-a-preset' })
    expect(validateStep(2, unknown).errors.goalPresetId).toBe(
      'wizard.error.goalPresetUnknown'
    )

    expect(
      validateStep(2, completeDraft({ goalPresetId: 'uncover-truth' })).valid
    ).toBe(true)
  })

  it('enforces custom goal 20..300 characters', () => {
    const nineteen = completeDraft({
      goalKind: 'custom',
      goalCustomText: 'a'.repeat(19)
    })
    expect(validateStep(2, nineteen).errors.goalCustomText).toBe(
      'wizard.error.goalCustomLength'
    )

    const twenty = completeDraft({
      goalKind: 'custom',
      goalCustomText: 'a'.repeat(20)
    })
    expect(validateStep(2, twenty).valid).toBe(true)

    const threeHundred = completeDraft({
      goalKind: 'custom',
      goalCustomText: 'a'.repeat(300)
    })
    expect(validateStep(2, threeHundred).valid).toBe(true)

    const threeOhOne = completeDraft({
      goalKind: 'custom',
      goalCustomText: 'a'.repeat(301)
    })
    expect(validateStep(2, threeOhOne).errors.goalCustomText).toBe(
      'wizard.error.goalCustomLength'
    )
  })

  it('requires a letter or digit in a custom goal', () => {
    const punctuation = completeDraft({
      goalKind: 'custom',
      goalCustomText: '!'.repeat(20)
    })
    const validation = validateStep(2, punctuation)

    expect(validation.errors.goalCustomText).toBe(
      'wizard.error.goalCustomChar'
    )
    expect(validation.valid).toBe(false)
    expect(validation.draft).toBeNull()
  })

  it('builds a discriminated custom goal without a seed', () => {
    const built = buildWorldDraft(
      completeDraft({
        goalKind: 'custom',
        goalCustomText: 'Save the lost caravan'
      })
    )

    expect(built).not.toBeNull()
    if (built === null) throw new Error('expected a complete draft')
    expect(built.goal).toEqual({
      kind: 'custom',
      customText: 'Save the lost caravan'
    })
    expect('seed' in built).toBe(false)
  })
})

describe('content boundaries', () => {
  const toneStep = completeDraft({
    lines: [],
    veils: [],
    boundariesNotes: ''
  })

  it('accepts a tone step with empty boundary lists', () => {
    expect(validateStep(3, toneStep).valid).toBe(true)
  })

  it('limits each list to eight entries', () => {
    const nine = {
      ...toneStep,
      lines: Array.from({ length: 9 }, (_, index) => `line ${index + 1}`)
    }

    expect(validateStep(3, nine).errors.boundaryLines).toBe(
      'wizard.error.boundaryLimit'
    )

    const eight = {
      ...toneStep,
      lines: Array.from({ length: 8 }, (_, index) => `line ${index + 1}`)
    }
    expect(validateStep(3, eight).valid).toBe(true)
  })

  it('enforces 2..80 characters per entry', () => {
    expect(
      validateStep(3, { ...toneStep, lines: ['x'] }).errors.boundaryLines
    ).toBe('wizard.error.boundaryEntryLength')
    expect(
      validateStep(3, { ...toneStep, veils: ['x'.repeat(81)] }).errors
        .boundaryVeils
    ).toBe('wizard.error.boundaryEntryLength')
  })

  it('rejects duplicate entries case-insensitively', () => {
    const duplicate = {
      ...toneStep,
      lines: ['Gore', ' gore ']
    }

    expect(hasBoundaryDuplicate(duplicate.lines)).toBe(true)
    expect(validateStep(3, duplicate).errors.boundaryLines).toBe(
      'wizard.error.boundaryDuplicate'
    )
  })

  it('limits boundary notes to 300 characters', () => {
    expect(
      validateStep(3, { ...toneStep, boundariesNotes: 'x'.repeat(301) }).errors
        .boundaryNotes
    ).toBe('wizard.error.boundaryNotesLength')
  })

  it('normalizes, adds and removes entries with pure helpers', () => {
    const added = addBoundaryEntry([], '  graphic   torture  ')
    expect(added).toEqual(['graphic torture'])

    expect(addBoundaryEntry([], 'x')).toEqual([])
    expect(addBoundaryEntry([], 'x'.repeat(81))).toEqual([])

    const full = Array.from(
      { length: WORLD_BOUNDARY_LIMITS.maxEntries },
      (_, index) => `entry ${index + 1}`
    )
    expect(addBoundaryEntry(full, 'another entry')).toBe(full)

    expect(removeBoundaryEntry(added, 0)).toEqual([])
    expect(removeBoundaryEntry(added, 4)).toBe(added)
  })
})

describe('draft persistence', () => {
  it('serializes and restores a complete draft', () => {
    const draft = completeDraft()
    const raw = serializeDraft(draft)
    const payload = JSON.parse(raw) as { version: number; draft: unknown }

    expect(payload.version).toBe(1)
    expect(deserializeDraft(raw)).toEqual(draft)
  })

  it('restores an incomplete draft instead of discarding it', () => {
    const partial: WorldWizardDraft = {
      ...createInitialWorldDraft(),
      name: 'A',
      region: 'B'
    }

    expect(deserializeDraft(serializeDraft(partial))).toEqual(partial)
    expect(buildWorldDraft(partial)).toBeNull()
  })

  it('uses the ai-dnd.worldDraft key and round-trips through storage', () => {
    const storage = memoryStorage()
    const draft = completeDraft()

    expect(WORLD_DRAFT_STORAGE_KEY).toBe('ai-dnd.worldDraft')
    expect(writeStoredDraft(storage, draft)).toBe(true)
    expect(storage.values.has('ai-dnd.worldDraft')).toBe(true)
    expect(readStoredDraft(storage)).toEqual(draft)

    expect(clearStoredDraft(storage)).toBe(true)
    expect(readStoredDraft(storage)).toBeNull()
  })

  it('returns null for malformed, future or tampered payloads', () => {
    expect(deserializeDraft(null)).toBeNull()
    expect(deserializeDraft('')).toBeNull()
    expect(deserializeDraft('{')).toBeNull()
    expect(deserializeDraft('[]')).toBeNull()

    const future = JSON.stringify({ version: 2, draft: completeDraft() })
    expect(deserializeDraft(future)).toBeNull()

    const unknownGenre = JSON.stringify({
      version: 1,
      draft: { ...completeDraft(), genreId: 'space-opera' }
    })
    expect(deserializeDraft(unknownGenre)).toBeNull()

    const unknownTone = JSON.stringify({
      version: 1,
      draft: { ...completeDraft(), toneId: 'cosmic' }
    })
    expect(deserializeDraft(unknownTone)).toBeNull()
  })

  it('never stores or builds a seed', () => {
    const withSeed = {
      ...completeDraft(),
      seed: '0123456789abcdef'
    } as WorldWizardDraft
    const raw = serializeDraft(withSeed)

    expect(raw).not.toContain('seed')
    expect(deserializeDraft(raw)).not.toHaveProperty('seed')

    const built = buildWorldDraft(withSeed)
    expect(built).not.toBeNull()
    if (built === null) throw new Error('expected a complete draft')
    expect('seed' in built).toBe(false)
  })

  it('survives a storage that throws', () => {
    const failing: WorldDraftStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      }
    }

    expect(readStoredDraft(failing)).toBeNull()
    expect(writeStoredDraft(failing, completeDraft())).toBe(false)
    expect(clearStoredDraft(failing)).toBe(false)
  })
})

describe('complete draft', () => {
  it('validates all four steps and builds WorldConfigDraft', () => {
    const draft = completeDraft()
    const validation = validateDraft(draft)

    expect(validation.valid).toBe(true)
    expect(validation.firstInvalidStep).toBeNull()
    expect(validation.firstInvalidField).toBeNull()
    expect(validation.draft).not.toBeNull()

    const built = buildWorldDraft(draft)
    expect(built).not.toBeNull()
    if (built === null) throw new Error('expected a complete draft')
    expect(built.hardcore).toBe(false)
    expect(built.genreId).toBe('dark-fantasy')
    expect(built.contentBoundaries.lines).toEqual(['graphic torture'])
    expect(built.contentBoundaries.veils).toEqual(['romance'])
    expect(built.contentBoundaries.notes).toBe('Fade to black.')
  })

  it('trims contract strings but keeps rejection for missing fields', () => {
    const built = buildWorldDraft(
      completeDraft({ name: '  Ashen Crown  ', region: '  Hollow Ford  ' })
    )

    expect(built).not.toBeNull()
    if (built === null) throw new Error('expected a complete draft')
    expect(built.name).toBe('Ashen Crown')
    expect(built.setting.region).toBe('Hollow Ford')

    const missingRegion = completeDraft({ region: '   ' })
    expect(validateStep(1, missingRegion).valid).toBe(false)
    expect(buildWorldDraft(missingRegion)).toBeNull()
  })
})
