import type { ZodIssue } from 'zod'

import {
  WorldConfigDraftSchema,
  WorldGenreSchema,
  WorldToneSchema,
  SessionLengthSchema,
  DifficultySchema,
  type Difficulty,
  type SessionLength,
  type WorldConfigDraft,
  type WorldGenre,
  type WorldTone
} from '@shared/world'

import type { TranslationKey } from '../../i18n'

/**
 * Pure model for the four-step world wizard (Phase 7 W2.1).
 *
 * The wizard keeps its own form shape (`WorldWizardDraft`) because a draft in
 * progress is intentionally incomplete. `buildWorldDraft` is the only bridge
 * to the frozen `WorldConfigDraftSchema` contract: it returns `null` until the
 * whole form is valid. The contract itself is never duplicated or weakened
 * here, and `seed` is never part of the renderer draft.
 *
 * Everything in this module is deterministic and React-free. localStorage
 * helpers accept an injected storage object so tests can use a Map and the
 * component can pass `window.localStorage`.
 */

export const WORLD_DRAFT_STORAGE_KEY = 'ai-dnd.worldDraft'
export const WORLD_DRAFT_STORAGE_VERSION = 1

export const WORLD_NAME_LIMITS = { min: 2, max: 80 } as const
export const WORLD_REGION_LIMITS = { min: 2, max: 80 } as const
export const WORLD_CUSTOM_GENRE_LIMITS = { min: 2, max: 60 } as const
export const WORLD_DESCRIPTION_MAX = 600
export const WORLD_TONE_NOTES_MAX = 200
export const WORLD_GOAL_CUSTOM_LIMITS = { min: 20, max: 300 } as const

/** Content-boundary limits from the frozen contract (freeze §3.1). */
export const WORLD_BOUNDARY_LIMITS = {
  maxEntries: 8,
  entryMin: 2,
  entryMax: 80,
  notesMax: 300
} as const

export const WORLD_GENRES: readonly WorldGenre[] = WorldGenreSchema.options
export const WORLD_TONES: readonly WorldTone[] = WorldToneSchema.options
export const WORLD_SESSION_LENGTHS: readonly SessionLength[] = SessionLengthSchema.options
export const WORLD_DIFFICULTIES: readonly Difficulty[] = DifficultySchema.options

/** Authored goal presets (phase-6 world setup §1.4). */
export const WORLD_GOAL_PRESETS = [
  {
    id: 'avert-catastrophe',
    labelKey: 'wizard.goal.avertCatastrophe',
    detailKey: 'wizard.goal.avertCatastrophe.detail'
  },
  {
    id: 'uncover-truth',
    labelKey: 'wizard.goal.uncoverTruth',
    detailKey: 'wizard.goal.uncoverTruth.detail'
  },
  {
    id: 'protect',
    labelKey: 'wizard.goal.protect',
    detailKey: 'wizard.goal.protect.detail'
  },
  {
    id: 'justice',
    labelKey: 'wizard.goal.justice',
    detailKey: 'wizard.goal.justice.detail'
  },
  {
    id: 'escape',
    labelKey: 'wizard.goal.escape',
    detailKey: 'wizard.goal.escape.detail'
  },
  {
    id: 'fortune',
    labelKey: 'wizard.goal.fortune',
    detailKey: 'wizard.goal.fortune.detail'
  }
] as const satisfies ReadonlyArray<{
  id: string
  labelKey: TranslationKey
  detailKey: TranslationKey
}>

export type WorldGoalPresetId = (typeof WORLD_GOAL_PRESETS)[number]['id']

export function isWorldGoalPresetId(value: string): value is WorldGoalPresetId {
  return WORLD_GOAL_PRESETS.some((preset) => preset.id === value)
}

// ---------------------------------------------------------------------------
// Form shape
// ---------------------------------------------------------------------------

export type WorldWizardStep = 1 | 2 | 3 | 4

export type WorldWizardStepId = 'world' | 'story' | 'tone' | 'length'

export type WorldWizardField =
  | 'name'
  | 'genreId'
  | 'customGenre'
  | 'region'
  | 'description'
  | 'goalKind'
  | 'goalPresetId'
  | 'goalCustomText'
  | 'toneId'
  | 'toneNotes'
  | 'boundaryLines'
  | 'boundaryVeils'
  | 'boundaryNotes'
  | 'sessionLength'
  | 'difficulty'

/**
 * Renderer form state. Enum fields use `''` for "not chosen yet" instead of a
 * fake default, so the user must make an explicit choice.
 */
export interface WorldWizardDraft {
  readonly name: string
  readonly genreId: WorldGenre | ''
  readonly customGenre: string
  readonly region: string
  readonly description: string
  readonly goalKind: 'preset' | 'custom'
  readonly goalPresetId: string
  readonly goalCustomText: string
  readonly toneId: WorldTone | ''
  readonly toneNotes: string
  readonly sessionLength: SessionLength | ''
  readonly difficulty: Difficulty | ''
  readonly lines: readonly string[]
  readonly veils: readonly string[]
  readonly boundariesNotes: string
}

export interface WorldWizardStepInfo {
  readonly step: WorldWizardStep
  readonly id: WorldWizardStepId
  readonly titleKey: TranslationKey
  readonly leadKey: TranslationKey
  readonly fields: readonly WorldWizardField[]
}

const STEP_INFO: Record<WorldWizardStep, WorldWizardStepInfo> = {
  1: {
    step: 1,
    id: 'world',
    titleKey: 'wizard.step.world.title',
    leadKey: 'wizard.step.world.lead',
    fields: ['name', 'genreId', 'customGenre', 'region', 'description']
  },
  2: {
    step: 2,
    id: 'story',
    titleKey: 'wizard.step.story.title',
    leadKey: 'wizard.step.story.lead',
    fields: ['goalKind', 'goalPresetId', 'goalCustomText']
  },
  3: {
    step: 3,
    id: 'tone',
    titleKey: 'wizard.step.tone.title',
    leadKey: 'wizard.step.tone.lead',
    fields: ['toneId', 'toneNotes', 'boundaryLines', 'boundaryVeils', 'boundaryNotes']
  },
  4: {
    step: 4,
    id: 'length',
    titleKey: 'wizard.step.length.title',
    leadKey: 'wizard.step.length.lead',
    fields: ['sessionLength', 'difficulty']
  }
}

export const WORLD_WIZARD_STEP_ORDER: readonly WorldWizardStep[] = [1, 2, 3, 4]
export const WORLD_WIZARD_STEPS: readonly WorldWizardStepInfo[] = [
  STEP_INFO[1],
  STEP_INFO[2],
  STEP_INFO[3],
  STEP_INFO[4]
]

export const WORLD_WIZARD_STEP_FIELDS: Record<
  WorldWizardStep,
  readonly WorldWizardField[]
> = {
  1: STEP_INFO[1].fields,
  2: STEP_INFO[2].fields,
  3: STEP_INFO[3].fields,
  4: STEP_INFO[4].fields
}

export function worldWizardStepInfo(step: WorldWizardStep): WorldWizardStepInfo {
  return STEP_INFO[step]
}

export function nextStep(step: WorldWizardStep): WorldWizardStep {
  return step === 4 ? 4 : ((step + 1) as WorldWizardStep)
}

export function previousStep(step: WorldWizardStep): WorldWizardStep {
  return step === 1 ? 1 : ((step - 1) as WorldWizardStep)
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export const WORLD_WIZARD_ERROR_KEYS = {
  nameLength: 'wizard.error.nameLength',
  nameChar: 'wizard.error.nameChar',
  genreRequired: 'wizard.error.genreRequired',
  customGenreRequired: 'wizard.error.customGenreRequired',
  customGenreForbidden: 'wizard.error.customGenreForbidden',
  customGenreLength: 'wizard.error.customGenreLength',
  regionLength: 'wizard.error.regionLength',
  descriptionLength: 'wizard.error.descriptionLength',
  goalRequired: 'wizard.error.goalRequired',
  goalPresetRequired: 'wizard.error.goalPresetRequired',
  goalPresetUnknown: 'wizard.error.goalPresetUnknown',
  goalCustomLength: 'wizard.error.goalCustomLength',
  goalCustomChar: 'wizard.error.goalCustomChar',
  toneRequired: 'wizard.error.toneRequired',
  toneNotesLength: 'wizard.error.toneNotesLength',
  boundaryEntryLength: 'wizard.error.boundaryEntryLength',
  boundaryLimit: 'wizard.error.boundaryLimit',
  boundaryDuplicate: 'wizard.error.boundaryDuplicate',
  boundaryNotesLength: 'wizard.error.boundaryNotesLength',
  sessionLengthRequired: 'wizard.error.sessionLengthRequired',
  difficultyRequired: 'wizard.error.difficultyRequired'
} as const satisfies Record<string, TranslationKey>

export type WorldWizardErrorKey =
  (typeof WORLD_WIZARD_ERROR_KEYS)[keyof typeof WORLD_WIZARD_ERROR_KEYS]

export type WorldWizardErrors = Partial<Record<WorldWizardField, WorldWizardErrorKey>>

export interface WorldWizardStepValidation {
  readonly step: WorldWizardStep
  readonly valid: boolean
  readonly errors: WorldWizardErrors
  readonly firstInvalidField: WorldWizardField | null
  /**
   * The parsed contract draft. It is non-null only when the complete form is
   * valid, not just the current step.
   */
  readonly draft: WorldConfigDraft | null
}

export interface WorldWizardDraftValidation {
  readonly valid: boolean
  readonly draft: WorldConfigDraft | null
  readonly steps: Record<WorldWizardStep, WorldWizardStepValidation>
  readonly firstInvalidStep: WorldWizardStep | null
  readonly firstInvalidField: WorldWizardField | null
}

const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u

export function createInitialWorldDraft(): WorldWizardDraft {
  return {
    name: '',
    genreId: '',
    customGenre: '',
    region: '',
    description: '',
    goalKind: 'preset',
    goalPresetId: '',
    goalCustomText: '',
    toneId: '',
    toneNotes: '',
    sessionLength: '',
    difficulty: '',
    lines: [],
    veils: [],
    boundariesNotes: ''
  }
}

/**
 * Builds the schema input. The seed is deliberately absent: only main owns it.
 * Optional text is omitted when blank so the parsed draft stays clean.
 */
function buildCandidate(draft: WorldWizardDraft): Record<string, unknown> {
  const customGenre =
    draft.customGenre === '' ? undefined : draft.customGenre
  const toneNotes = draft.toneNotes.trim() === '' ? undefined : draft.toneNotes
  const description =
    draft.description.trim() === '' ? undefined : draft.description
  const boundariesNotes =
    draft.boundariesNotes.trim() === '' ? undefined : draft.boundariesNotes

  return {
    name: draft.name,
    ...(draft.genreId === '' ? {} : { genreId: draft.genreId }),
    ...(customGenre === undefined ? {} : { customGenre }),
    ...(draft.toneId === '' ? {} : { toneId: draft.toneId }),
    ...(toneNotes === undefined ? {} : { toneNotes }),
    setting: {
      region: draft.region,
      ...(description === undefined ? {} : { description })
    },
    ...(draft.sessionLength === '' ? {} : { sessionLength: draft.sessionLength }),
    goal:
      draft.goalKind === 'custom'
        ? { kind: 'custom', customText: draft.goalCustomText }
        : { kind: 'preset', presetId: draft.goalPresetId },
    ...(draft.difficulty === '' ? {} : { difficulty: draft.difficulty }),
    hardcore: false,
    contentBoundaries: {
      lines: [...draft.lines],
      veils: [...draft.veils],
      ...(boundariesNotes === undefined ? {} : { notes: boundariesNotes })
    }
  }
}

/** Returns the contract draft only when every field is valid; never adds seed. */
export function buildWorldDraft(draft: WorldWizardDraft): WorldConfigDraft | null {
  const parsed = WorldConfigDraftSchema.safeParse(buildCandidate(draft))
  return parsed.success ? parsed.data : null
}

function fieldForIssue(path: readonly (string | number)[]): WorldWizardField | null {
  const head = path[0]
  const second = path[1]

  switch (head) {
    case 'name':
      return 'name'
    case 'genreId':
      return 'genreId'
    case 'customGenre':
      return 'customGenre'
    case 'setting':
      if (second === 'region') return 'region'
      if (second === 'description') return 'description'
      return null
    case 'goal':
      if (second === 'presetId') return 'goalPresetId'
      if (second === 'customText') return 'goalCustomText'
      return 'goalKind'
    case 'toneId':
      return 'toneId'
    case 'toneNotes':
      return 'toneNotes'
    case 'sessionLength':
      return 'sessionLength'
    case 'difficulty':
      return 'difficulty'
    case 'contentBoundaries':
      if (second === 'lines') return 'boundaryLines'
      if (second === 'veils') return 'boundaryVeils'
      if (second === 'notes') return 'boundaryNotes'
      return null
    default:
      return null
  }
}

function errorKeyFor(
  field: WorldWizardField,
  draft: WorldWizardDraft,
  issue: ZodIssue
): WorldWizardErrorKey {
  const isBoundaryListIssue = issue.path.length <= 2
  switch (field) {
    case 'name':
      return issue.code === 'invalid_string'
        ? WORLD_WIZARD_ERROR_KEYS.nameChar
        : WORLD_WIZARD_ERROR_KEYS.nameLength

    case 'genreId':
      return WORLD_WIZARD_ERROR_KEYS.genreRequired

    case 'customGenre':
      if (draft.genreId === 'custom' && draft.customGenre.trim() === '') {
        return WORLD_WIZARD_ERROR_KEYS.customGenreRequired
      }
      if (draft.genreId !== 'custom') {
        return WORLD_WIZARD_ERROR_KEYS.customGenreForbidden
      }
      return WORLD_WIZARD_ERROR_KEYS.customGenreLength

    case 'region':
      return WORLD_WIZARD_ERROR_KEYS.regionLength

    case 'description':
      return WORLD_WIZARD_ERROR_KEYS.descriptionLength

    case 'goalKind':
      return WORLD_WIZARD_ERROR_KEYS.goalRequired

    case 'goalPresetId':
      return draft.goalPresetId.trim() === ''
        ? WORLD_WIZARD_ERROR_KEYS.goalPresetRequired
        : WORLD_WIZARD_ERROR_KEYS.goalPresetUnknown

    case 'goalCustomText':
      return WORLD_WIZARD_ERROR_KEYS.goalCustomLength

    case 'toneId':
      return WORLD_WIZARD_ERROR_KEYS.toneRequired

    case 'toneNotes':
      return WORLD_WIZARD_ERROR_KEYS.toneNotesLength

    case 'boundaryLines':
    case 'boundaryVeils':
      return issue.code === 'too_big' && isBoundaryListIssue
        ? WORLD_WIZARD_ERROR_KEYS.boundaryLimit
        : WORLD_WIZARD_ERROR_KEYS.boundaryEntryLength

    case 'boundaryNotes':
      return WORLD_WIZARD_ERROR_KEYS.boundaryNotesLength

    case 'sessionLength':
      return WORLD_WIZARD_ERROR_KEYS.sessionLengthRequired

    case 'difficulty':
      return WORLD_WIZARD_ERROR_KEYS.difficultyRequired
  }
}

function hasDuplicateBoundary(entries: readonly string[]): boolean {
  const seen = new Set<string>()
  for (const entry of entries) {
    const key = entry.trim().toLocaleLowerCase()
    if (key === '') continue
    if (seen.has(key)) return true
    seen.add(key)
  }
  return false
}

/**
 * Rules from the authored setup spec that the frozen schema does not express:
 * preset ids are restricted to the authored six, custom goals need a letter or
 * digit, and boundary entries must be unique (case-insensitive).
 */
function addSupplementalErrors(
  step: WorldWizardStep,
  draft: WorldWizardDraft,
  errors: WorldWizardErrors
): void {
  if (step === 1) {
    // The schema's genre refinement only runs after the base object parses;
    // during an incomplete draft it may be skipped. Report the same rule here
    // so the field is always actionable.
    const customGenre = draft.customGenre.trim()
    if (draft.genreId === 'custom' && customGenre === '') {
      errors.customGenre ??= WORLD_WIZARD_ERROR_KEYS.customGenreRequired
    } else if (draft.genreId !== 'custom' && customGenre !== '') {
      errors.customGenre ??= WORLD_WIZARD_ERROR_KEYS.customGenreForbidden
    }
  }

  if (step === 2) {
    if (
      draft.goalKind === 'preset' &&
      draft.goalPresetId.trim() !== '' &&
      !isWorldGoalPresetId(draft.goalPresetId)
    ) {
      errors.goalPresetId ??= WORLD_WIZARD_ERROR_KEYS.goalPresetUnknown
    }

    if (draft.goalKind === 'custom') {
      const text = draft.goalCustomText.trim()
      if (
        text.length >= WORLD_GOAL_CUSTOM_LIMITS.min &&
        text.length <= WORLD_GOAL_CUSTOM_LIMITS.max &&
        !HAS_LETTER_OR_DIGIT.test(text)
      ) {
        errors.goalCustomText ??= WORLD_WIZARD_ERROR_KEYS.goalCustomChar
      }
    }
  }

  if (step === 3) {
    if (hasDuplicateBoundary(draft.lines)) {
      errors.boundaryLines ??= WORLD_WIZARD_ERROR_KEYS.boundaryDuplicate
    }
    if (hasDuplicateBoundary(draft.veils)) {
      errors.boundaryVeils ??= WORLD_WIZARD_ERROR_KEYS.boundaryDuplicate
    }
  }
}

/**
 * Validates one step through `WorldConfigDraftSchema.safeParse`. Issues are
 * mapped back to form fields, and only fields owned by `step` are reported.
 */
export function validateStep(
  step: WorldWizardStep,
  draft: WorldWizardDraft
): WorldWizardStepValidation {
  const fields = WORLD_WIZARD_STEP_FIELDS[step]
  const errors: WorldWizardErrors = {}
  const parsed = WorldConfigDraftSchema.safeParse(buildCandidate(draft))

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = fieldForIssue(issue.path)
      if (field === null || !fields.includes(field)) continue
      if (errors[field] === undefined) {
        errors[field] = errorKeyFor(field, draft, issue)
      }
    }
  }

  addSupplementalErrors(step, draft, errors)

  const firstInvalidField =
    fields.find((field) => errors[field] !== undefined) ?? null

  return {
    step,
    valid: firstInvalidField === null,
    errors,
    firstInvalidField,
    draft:
      parsed.success && firstInvalidField === null ? parsed.data : null
  }
}

export function canAdvance(step: WorldWizardStep, draft: WorldWizardDraft): boolean {
  return validateStep(step, draft).valid
}

/** Validates all four steps and returns the first problem for navigation. */
export function validateDraft(draft: WorldWizardDraft): WorldWizardDraftValidation {
  const steps: Record<WorldWizardStep, WorldWizardStepValidation> = {
    1: validateStep(1, draft),
    2: validateStep(2, draft),
    3: validateStep(3, draft),
    4: validateStep(4, draft)
  }
  const complete = buildWorldDraft(draft)
  const firstInvalidStep =
    WORLD_WIZARD_STEP_ORDER.find((step) => !steps[step].valid) ?? null
  const firstInvalidField =
    firstInvalidStep === null ? null : steps[firstInvalidStep].firstInvalidField

  return {
    valid: complete !== null && firstInvalidStep === null,
    draft: complete !== null && firstInvalidStep === null ? complete : null,
    steps,
    firstInvalidStep,
    firstInvalidField
  }
}

export function canComplete(draft: WorldWizardDraft): boolean {
  return validateDraft(draft).valid
}

// ---------------------------------------------------------------------------
// Content boundaries
// ---------------------------------------------------------------------------

/** Trims and collapses internal whitespace for one boundary entry. */
export function normalizeBoundaryEntry(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

export function isBoundaryEntryValid(value: string): boolean {
  const length = normalizeBoundaryEntry(value).length
  return length >= WORLD_BOUNDARY_LIMITS.entryMin && length <= WORLD_BOUNDARY_LIMITS.entryMax
}

/**
 * Appends one valid entry unless the list is full. Duplicates are kept so the
 * step validation can report them instead of silently changing user input.
 */
export function addBoundaryEntry(
  entries: readonly string[],
  value: string
): readonly string[] {
  if (entries.length >= WORLD_BOUNDARY_LIMITS.maxEntries) return entries
  const normalized = normalizeBoundaryEntry(value)
  if (
    normalized.length < WORLD_BOUNDARY_LIMITS.entryMin ||
    normalized.length > WORLD_BOUNDARY_LIMITS.entryMax
  ) {
    return entries
  }
  return [...entries, normalized]
}

export function removeBoundaryEntry(
  entries: readonly string[],
  index: number
): readonly string[] {
  if (index < 0 || index >= entries.length) return entries
  return entries.filter((_, entryIndex) => entryIndex !== index)
}

export function hasBoundaryDuplicate(entries: readonly string[]): boolean {
  return hasDuplicateBoundary(entries)
}

// ---------------------------------------------------------------------------
// Draft serialization / storage
// ---------------------------------------------------------------------------

export interface WorldDraftStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function pickDraftFields(draft: WorldWizardDraft): WorldWizardDraft {
  return {
    name: draft.name,
    genreId: draft.genreId,
    customGenre: draft.customGenre,
    region: draft.region,
    description: draft.description,
    goalKind: draft.goalKind,
    goalPresetId: draft.goalPresetId,
    goalCustomText: draft.goalCustomText,
    toneId: draft.toneId,
    toneNotes: draft.toneNotes,
    sessionLength: draft.sessionLength,
    difficulty: draft.difficulty,
    lines: [...draft.lines],
    veils: [...draft.veils],
    boundariesNotes: draft.boundariesNotes
  }
}

/**
 * Serializes only wizard form fields. `seed`, ids and other contract-owned
 * values cannot leak into localStorage through this function.
 */
export function serializeDraft(draft: WorldWizardDraft): string {
  return JSON.stringify({
    version: WORLD_DRAFT_STORAGE_VERSION,
    draft: pickDraftFields(draft)
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readString(value: unknown): string | null {
  if (value === undefined || value === null) return ''
  return typeof value === 'string' ? value : null
}

function readStringArray(value: unknown): string[] | null {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) return null
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') return null
    result.push(item)
  }
  return result
}

function readEnum<T extends string>(
  value: unknown,
  allowed: readonly T[]
): T | '' | null {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string') return null
  return (allowed as readonly string[]).includes(value) ? (value as T) : null
}

function readGoalKind(value: unknown): 'preset' | 'custom' | null {
  if (value === undefined || value === null) return 'preset'
  return value === 'preset' || value === 'custom' ? value : null
}

function normalizeRestoredDraft(data: Record<string, unknown>): WorldWizardDraft | null {
  const name = readString(data.name)
  const genreId = readEnum(data.genreId, WORLD_GENRES)
  const customGenre = readString(data.customGenre)
  const region = readString(data.region)
  const description = readString(data.description)
  const goalKind = readGoalKind(data.goalKind)
  const goalPresetId = readString(data.goalPresetId)
  const goalCustomText = readString(data.goalCustomText)
  const toneId = readEnum(data.toneId, WORLD_TONES)
  const toneNotes = readString(data.toneNotes)
  const sessionLength = readEnum(data.sessionLength, WORLD_SESSION_LENGTHS)
  const difficulty = readEnum(data.difficulty, WORLD_DIFFICULTIES)
  const lines = readStringArray(data.lines)
  const veils = readStringArray(data.veils)
  const boundariesNotes = readString(data.boundariesNotes)

  if (
    name === null ||
    genreId === null ||
    customGenre === null ||
    region === null ||
    description === null ||
    goalKind === null ||
    goalPresetId === null ||
    goalCustomText === null ||
    toneId === null ||
    toneNotes === null ||
    sessionLength === null ||
    difficulty === null ||
    lines === null ||
    veils === null ||
    boundariesNotes === null
  ) {
    return null
  }

  return {
    name,
    genreId,
    customGenre,
    region,
    description,
    goalKind,
    goalPresetId,
    goalCustomText,
    toneId,
    toneNotes,
    sessionLength,
    difficulty,
    lines,
    veils,
    boundariesNotes
  }
}

/**
 * Restores a partial draft. Unknown enum values (for example a tampered genre)
 * reject the whole payload instead of silently becoming a default; missing
 * optional fields are restored as blanks, and an injected `seed` is dropped.
 */
export function deserializeDraft(raw: string | null | undefined): WorldWizardDraft | null {
  if (raw === null || raw === undefined || raw.trim() === '') return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }

  if (!isRecord(parsed)) return null

  if ('draft' in parsed) {
    if (
      parsed.version !== undefined &&
      parsed.version !== WORLD_DRAFT_STORAGE_VERSION
    ) {
      return null
    }
    if (!isRecord(parsed.draft)) return null
    return normalizeRestoredDraft(parsed.draft)
  }

  return normalizeRestoredDraft(parsed)
}

export function readStoredDraft(
  storage: WorldDraftStorage | null | undefined
): WorldWizardDraft | null {
  if (storage === null || storage === undefined) return null
  try {
    return deserializeDraft(storage.getItem(WORLD_DRAFT_STORAGE_KEY))
  } catch {
    return null
  }
}

/** Returns false when the storage rejects the write (quota, privacy mode). */
export function writeStoredDraft(
  storage: WorldDraftStorage | null | undefined,
  draft: WorldWizardDraft
): boolean {
  if (storage === null || storage === undefined) return false
  try {
    storage.setItem(WORLD_DRAFT_STORAGE_KEY, serializeDraft(draft))
    return true
  } catch {
    return false
  }
}

/** Called by W2.2 after the world is created; safe to call more than once. */
export function clearStoredDraft(
  storage: WorldDraftStorage | null | undefined
): boolean {
  if (storage === null || storage === undefined) return false
  try {
    storage.removeItem(WORLD_DRAFT_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}
