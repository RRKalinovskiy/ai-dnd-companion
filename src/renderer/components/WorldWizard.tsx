import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactElement } from 'react'

import type {
  Difficulty,
  SessionLength,
  WorldConfigDraft,
  WorldGenre,
  WorldTone
} from '@shared/world'

import { useI18n } from '../../i18n'
import type { TranslationKey, TranslationParams } from '../../i18n'
import {
  WORLD_BOUNDARY_LIMITS,
  WORLD_DIFFICULTIES,
  WORLD_GENRES,
  WORLD_GOAL_PRESETS,
  WORLD_SESSION_LENGTHS,
  WORLD_TONES,
  WORLD_WIZARD_STEPS,
  clearStoredDraft,
  createInitialWorldDraft,
  nextStep,
  normalizeBoundaryEntry,
  previousStep,
  readStoredDraft,
  removeBoundaryEntry,
  validateDraft,
  validateStep,
  worldWizardStepInfo,
  writeStoredDraft,
  type WorldDraftStorage,
  type WorldWizardDraft,
  type WorldWizardField,
  type WorldWizardStep
} from './worldWizardModel'
import './WorldWizard.css'

export interface WorldWizardProps {
  /** Optional form prefill; when set, localStorage restore is skipped. */
  initialDraft?: WorldWizardDraft
  /** Receives the contract draft when complete, or null while incomplete. */
  onDraftChange?: (draft: WorldConfigDraft | null) => void
  /**
   * Final step callback. The wizard clears `ai-dnd.worldDraft` after this
   * resolves, so W2.2 should resolve it after the world is actually created.
   * The component never calls IPC or a backend itself.
   */
  onComplete?: (draft: WorldConfigDraft) => void | Promise<void>
  /**
   * Optional handoff for a multi-step owner (W2.2). When set, a valid final
   * submit calls this instead of `onComplete`: the wizard stays on step 4, does
   * not clear the stored draft and does not enter its busy/completed state, so
   * the owner can show the hardcore step and return here without losing input.
   */
  onRequestComplete?: (draft: WorldConfigDraft) => void
  /** Storage override. `null` disables persistence; defaults to localStorage. */
  storage?: WorldDraftStorage | null
}

type Translate = (key: string, params?: TranslationParams) => string

type WizardStatus =
  | 'restored'
  | 'ready'
  | 'completed'
  | 'failed'
  | 'incomplete'
  | 'storage'
  | null

type FeedbackTone = 'muted' | 'success' | 'error'

const GENRE_LABEL_KEYS = {
  'dark-fantasy': 'wizard.genre.darkFantasy',
  heroic: 'wizard.genre.heroic',
  intrigue: 'wizard.genre.intrigue',
  exploration: 'wizard.genre.exploration',
  custom: 'wizard.genre.custom'
} as const satisfies Record<WorldGenre, TranslationKey>

const TONE_LABEL_KEYS = {
  grim: 'wizard.tone.grim',
  hopeful: 'wizard.tone.hopeful',
  tense: 'wizard.tone.tense',
  wondrous: 'wizard.tone.wondrous',
  grounded: 'wizard.tone.grounded'
} as const satisfies Record<WorldTone, TranslationKey>

const SESSION_LENGTH_LABEL_KEYS = {
  'one-shot': 'wizard.length.oneShot',
  short: 'wizard.length.short',
  campaign: 'wizard.length.campaign',
  endless: 'wizard.length.endless'
} as const satisfies Record<SessionLength, TranslationKey>

const SESSION_LENGTH_DETAIL_KEYS = {
  'one-shot': 'wizard.length.oneShot.detail',
  short: 'wizard.length.short.detail',
  campaign: 'wizard.length.campaign.detail',
  endless: 'wizard.length.endless.detail'
} as const satisfies Record<SessionLength, TranslationKey>

const DIFFICULTY_LABEL_KEYS = {
  story: 'wizard.difficulty.story',
  balanced: 'wizard.difficulty.balanced',
  challenging: 'wizard.difficulty.challenging',
  brutal: 'wizard.difficulty.brutal'
} as const satisfies Record<Difficulty, TranslationKey>

const DIFFICULTY_DETAIL_KEYS = {
  story: 'wizard.difficulty.story.detail',
  balanced: 'wizard.difficulty.balanced.detail',
  challenging: 'wizard.difficulty.challenging.detail',
  brutal: 'wizard.difficulty.brutal.detail'
} as const satisfies Record<Difficulty, TranslationKey>

const STATUS_KEYS: Record<Exclude<WizardStatus, null>, TranslationKey> = {
  restored: 'wizard.status.restored',
  ready: 'wizard.status.ready',
  completed: 'wizard.status.completed',
  failed: 'wizard.status.failed',
  incomplete: 'wizard.status.incomplete',
  storage: 'wizard.status.storage'
}

function browserStorage(): WorldDraftStorage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function joinIds(...ids: Array<string | undefined>): string | undefined {
  const value = ids.filter((id): id is string => id !== undefined).join(' ')
  return value === '' ? undefined : value
}

interface WizardChoice {
  readonly value: string
  readonly label: string
  readonly detail?: string
}

// ---------------------------------------------------------------------------
// Field primitives
// ---------------------------------------------------------------------------

interface WizardTextFieldProps {
  id: string
  label: string
  hint: string
  error?: string | undefined
  value: string
  maxLength: number
  required?: boolean
  multiline?: boolean
  rows?: number
  showCounter?: boolean
  autoComplete?: string
  t: Translate
  onChange: (value: string) => void
  onBlur: () => void
}

function WizardTextField({
  id,
  label,
  hint,
  error,
  value,
  maxLength,
  required = false,
  multiline = false,
  rows = 4,
  showCounter = false,
  autoComplete,
  t,
  onChange,
  onBlur
}: WizardTextFieldProps): ReactElement {
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = joinIds(hintId, error === undefined ? undefined : errorId)
  const invalid = error === undefined ? undefined : true

  return (
    <div className="field ww-field">
      <label className="field__label" htmlFor={id}>
        {label}
        {required ? (
          <span className="ww-required" aria-hidden="true">
            *
          </span>
        ) : (
          <span className="ww-optional">{t('wizard.optional')}</span>
        )}
      </label>

      {multiline ? (
        <textarea
          id={id}
          className="textarea"
          value={value}
          rows={rows}
          maxLength={maxLength}
          required={required}
          aria-invalid={invalid}
          aria-required={required ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
        />
      ) : (
        <input
          id={id}
          className="input"
          type="text"
          value={value}
          maxLength={maxLength}
          autoComplete={autoComplete ?? 'off'}
          required={required}
          aria-invalid={invalid}
          aria-required={required ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
        />
      )}

      <div className="ww-field__meta">
        <p className="field__hint" id={hintId}>
          {hint}
        </p>
        {showCounter ? (
          <span className="ww-field__counter" aria-hidden="true">
            {t('wizard.counter', { count: value.length, max: maxLength })}
          </span>
        ) : null}
      </div>
      <p className="field__error" id={errorId}>
        {error}
      </p>
    </div>
  )
}

interface WizardChoiceGroupProps {
  id: string
  legend: string
  hint: string
  error?: string | undefined
  value: string
  choices: readonly WizardChoice[]
  columns: 2 | 3 | 4
  required?: boolean
  t: Translate
  onChange: (value: string) => void
}

function WizardChoiceGroup({
  id,
  legend,
  hint,
  error,
  value,
  choices,
  columns,
  required = true,
  t,
  onChange
}: WizardChoiceGroupProps): ReactElement {
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = joinIds(hintId, error === undefined ? undefined : errorId)
  const invalid = error === undefined ? undefined : true

  return (
    <fieldset className="ww-group" aria-describedby={describedBy}>
      <legend className="ww-group__legend">
        {legend}
        {required ? (
          <span className="ww-required" aria-hidden="true">
            *
          </span>
        ) : null}
      </legend>
      <p className="field__hint" id={hintId}>
        {hint}
      </p>

      <div className={`ww-choices ww-choices--${columns}`}>
        {choices.map((choice) => (
          <label className="ww-choice" key={choice.value}>
            <input
              className="ww-choice__input"
              type="radio"
              name={id}
              value={choice.value}
              checked={value === choice.value}
              required={required}
              aria-invalid={invalid}
              aria-required={required ? true : undefined}
              aria-describedby={describedBy}
              onChange={() => onChange(choice.value)}
            />
            <span className="ww-choice__body">
              <span className="ww-choice__title">{choice.label}</span>
              {choice.detail === undefined ? null : (
                <span className="ww-choice__detail">{choice.detail}</span>
              )}
            </span>
          </label>
        ))}
      </div>

      <p className="field__error" id={errorId}>
        {error}
      </p>
    </fieldset>
  )
}

interface BoundaryEditorProps {
  id: string
  label: string
  hint: string
  error?: string | undefined
  values: readonly string[]
  t: Translate
  onChange: (values: readonly string[]) => void
  onBlur: () => void
}

function BoundaryEditor({
  id,
  label,
  hint,
  error,
  values,
  t,
  onChange,
  onBlur
}: BoundaryEditorProps): ReactElement {
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const countId = `${id}-count`
  const describedBy = joinIds(
    hintId,
    error === undefined ? undefined : errorId,
    countId
  )
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])
  const [focusIndex, setFocusIndex] = useState<number | null>(null)

  useEffect(() => {
    if (focusIndex === null) return
    inputRefs.current[focusIndex]?.focus()
    setFocusIndex(null)
  }, [focusIndex, values.length])

  const addEntry = (): void => {
    if (values.length >= WORLD_BOUNDARY_LIMITS.maxEntries) return
    onChange([...values, ''])
    setFocusIndex(values.length)
  }

  return (
    <div className="ww-boundary">
      <div className="ww-boundary__head">
        <span className="ww-boundary__label" id={`${id}-label`}>
          {label}
        </span>
        <span className="ww-boundary__count" id={countId}>
          {t('wizard.boundaries.count', {
            count: values.length,
            max: WORLD_BOUNDARY_LIMITS.maxEntries
          })}
        </span>
      </div>
      <p className="field__hint" id={hintId}>
        {hint}
      </p>

      {values.length === 0 ? (
        <p className="ww-boundary__empty">{t('wizard.boundaries.empty')}</p>
      ) : (
        <ul className="ww-boundary__list" aria-labelledby={`${id}-label`}>
          {values.map((entry, index) => (
            <li className="ww-boundary__row" key={`${id}-${index}`}>
              <span className="ww-boundary__index" aria-hidden="true">
                {index + 1}
              </span>
              <input
                id={`${id}-entry-${index}`}
                ref={(element) => {
                  inputRefs.current[index] = element
                }}
                className="input"
                type="text"
                value={entry}
                maxLength={WORLD_BOUNDARY_LIMITS.entryMax}
                aria-label={t('wizard.boundaries.entryLabel', {
                  label,
                  index: index + 1
                })}
                aria-invalid={error === undefined ? undefined : true}
                aria-describedby={describedBy}
                onChange={(event) => {
                  const nextValue = event.target.value
                  onChange(
                    values.map((current, entryIndex) =>
                      entryIndex === index ? nextValue : current
                    )
                  )
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  addEntry()
                }}
                onBlur={(event) => {
                  const normalized = normalizeBoundaryEntry(event.target.value)
                  if (normalized !== event.target.value) {
                    onChange(
                      values.map((current, entryIndex) =>
                        entryIndex === index ? normalized : current
                      )
                    )
                  }
                  onBlur()
                }}
              />
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                aria-label={t('wizard.boundaries.removeEntry', { index: index + 1 })}
                onClick={() => onChange(removeBoundaryEntry(values, index))}
              >
                {t('wizard.boundaries.remove')}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="ww-boundary__actions">
        <button
          type="button"
          className="btn btn--sm"
          disabled={values.length >= WORLD_BOUNDARY_LIMITS.maxEntries}
          onClick={addEntry}
        >
          {t('wizard.boundaries.add')}
        </button>
      </div>

      <p className="field__error" id={errorId}>
        {error}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

/**
 * Four-step world creation wizard (genre/name, goal, tone/boundaries, length).
 * It only emits an in-memory `WorldConfigDraft`; world creation and the
 * hardcore step belong to W2.2, and routing belongs to W7.1.
 */
export function WorldWizard({
  initialDraft,
  onDraftChange,
  onComplete,
  onRequestComplete,
  storage: storageProp
}: WorldWizardProps): ReactElement {
  const { t } = useI18n()
  const baseId = useId()
  const storage = useMemo<WorldDraftStorage | null>(
    () => (storageProp === undefined ? browserStorage() : storageProp),
    [storageProp]
  )

  const [boot] = useState(() => {
    if (initialDraft !== undefined) {
      return { draft: initialDraft, restored: false }
    }
    const stored = readStoredDraft(storage)
    return { draft: stored ?? createInitialWorldDraft(), restored: stored !== null }
  })

  const [draft, setDraft] = useState<WorldWizardDraft>(boot.draft)
  const [step, setStep] = useState<WorldWizardStep>(1)
  const [touched, setTouched] = useState<ReadonlySet<WorldWizardField>>(
    () => new Set()
  )
  const [status, setStatus] = useState<WizardStatus>(
    boot.restored ? 'restored' : null
  )
  const [busy, setBusy] = useState(false)

  const titleId = `${baseId}-title`
  const subtitleId = `${baseId}-subtitle`
  const stepHeadingId = `${baseId}-step-heading`
  const stepLeadId = `${baseId}-step-lead`
  const summaryTitleId = `${baseId}-summary-title`
  const boundariesTitleId = `${baseId}-boundaries-title`
  const boundariesHintId = `${baseId}-boundaries-hint`

  const stepInfo = worldWizardStepInfo(step)
  const stepValidation = useMemo(() => validateStep(step, draft), [step, draft])
  const readyDraft = useMemo(() => validateDraft(draft).draft, [draft])

  const onDraftChangeRef = useRef(onDraftChange)
  onDraftChangeRef.current = onDraftChange

  const headingRef = useRef<HTMLHeadingElement>(null)
  const previousStepRef = useRef(step)
  const interactedRef = useRef(boot.restored)

  const updateDraft = (patch: Partial<WorldWizardDraft>): void => {
    interactedRef.current = true
    setDraft((current) => ({ ...current, ...patch }))
    setStatus((current) => (current === 'storage' ? current : null))
  }

  const markTouched = (field: WorldWizardField): void => {
    setTouched((current) => {
      if (current.has(field)) return current
      const next = new Set(current)
      next.add(field)
      return next
    })
  }

  const markStepTouched = (target: WorldWizardStep): void => {
    setTouched((current) => {
      const next = new Set(current)
      for (const field of worldWizardStepInfo(target).fields) {
        next.add(field)
      }
      return next
    })
  }

  const errorFor = (field: WorldWizardField): string | undefined => {
    if (!touched.has(field)) return undefined
    const key = stepValidation.errors[field]
    return key === undefined ? undefined : t(key)
  }

  useEffect(() => {
    onDraftChangeRef.current?.(readyDraft)
  }, [readyDraft])

  useEffect(() => {
    if (storage === null || !interactedRef.current) return
    const written = writeStoredDraft(storage, draft)
    setStatus((current) => {
      if (!written) return current === 'storage' ? current : 'storage'
      return current === 'storage' ? null : current
    })
  }, [draft, storage])

  useEffect(() => {
    if (previousStepRef.current === step) return
    previousStepRef.current = step
    headingRef.current?.focus()
  }, [step])

  const finish = async (): Promise<void> => {
    if (busy || status === 'completed') return
    const validation = validateDraft(draft)
    if (!validation.valid || validation.draft === null) {
      setStatus('incomplete')
      const target = validation.firstInvalidStep ?? step
      setStep(target)
      markStepTouched(target)
      return
    }

    if (onRequestComplete !== undefined) {
      onRequestComplete(validation.draft)
      return
    }

    if (onComplete === undefined) {
      setStatus('ready')
      return
    }

    setBusy(true)
    try {
      await onComplete(validation.draft)
      clearStoredDraft(storage)
      setStatus('completed')
    } catch {
      setStatus('failed')
    } finally {
      setBusy(false)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (busy) return
    if (!stepValidation.valid) {
      markStepTouched(step)
      return
    }
    if (step === 4) {
      void finish()
      return
    }
    setStep(nextStep(step))
    setTouched(new Set())
    setStatus((current) => (current === 'storage' ? current : null))
  }

  const handleBack = (): void => {
    if (step === 1 || busy) return
    setStep(previousStep(step))
    setTouched(new Set())
    setStatus((current) => (current === 'storage' ? current : null))
  }

  const genreChoices: readonly WizardChoice[] = WORLD_GENRES.map((genre) => ({
    value: genre,
    label: t(GENRE_LABEL_KEYS[genre])
  }))

  const toneChoices: readonly WizardChoice[] = WORLD_TONES.map((tone) => ({
    value: tone,
    label: t(TONE_LABEL_KEYS[tone])
  }))

  const lengthChoices: readonly WizardChoice[] = WORLD_SESSION_LENGTHS.map(
    (length) => ({
      value: length,
      label: t(SESSION_LENGTH_LABEL_KEYS[length]),
      detail: t(SESSION_LENGTH_DETAIL_KEYS[length])
    })
  )

  const difficultyChoices: readonly WizardChoice[] = WORLD_DIFFICULTIES.map(
    (difficulty) => ({
      value: difficulty,
      label: t(DIFFICULTY_LABEL_KEYS[difficulty]),
      detail: t(DIFFICULTY_DETAIL_KEYS[difficulty])
    })
  )

  const goalPresetChoices: readonly WizardChoice[] = WORLD_GOAL_PRESETS.map(
    (preset) => ({
      value: preset.id,
      label: t(preset.labelKey),
      detail: t(preset.detailKey)
    })
  )

  const goalKindChoices: readonly WizardChoice[] = [
    {
      value: 'preset',
      label: t('wizard.goal.preset'),
      detail: t('wizard.goal.presetModeHint')
    },
    {
      value: 'custom',
      label: t('wizard.goal.custom'),
      detail: t('wizard.goal.customModeHint')
    }
  ]

  const summaryNone = t('wizard.summary.none')
  const nameSummary = draft.name.trim() === '' ? summaryNone : draft.name.trim()
  const regionSummary =
    draft.region.trim() === '' ? summaryNone : draft.region.trim()
  const genreSummary =
    draft.genreId === ''
      ? summaryNone
      : draft.genreId === 'custom' && draft.customGenre.trim() !== ''
        ? t('wizard.summary.withDetail', {
            label: t(GENRE_LABEL_KEYS[draft.genreId]),
            detail: draft.customGenre.trim()
          })
        : t(GENRE_LABEL_KEYS[draft.genreId])
  const toneSummary =
    draft.toneId === ''
      ? summaryNone
      : draft.toneNotes.trim() === ''
        ? t(TONE_LABEL_KEYS[draft.toneId])
        : t('wizard.summary.withDetail', {
            label: t(TONE_LABEL_KEYS[draft.toneId]),
            detail: draft.toneNotes.trim()
          })
  const goalSummary =
    draft.goalKind === 'custom'
      ? draft.goalCustomText.trim() === ''
        ? summaryNone
        : draft.goalCustomText.trim()
      : (() => {
          const preset = WORLD_GOAL_PRESETS.find(
            (item) => item.id === draft.goalPresetId
          )
          return preset === undefined ? summaryNone : t(preset.labelKey)
        })()
  const lengthSummary =
    draft.sessionLength === ''
      ? summaryNone
      : t(SESSION_LENGTH_LABEL_KEYS[draft.sessionLength])
  const difficultySummary =
    draft.difficulty === ''
      ? summaryNone
      : t(DIFFICULTY_LABEL_KEYS[draft.difficulty])
  const boundariesSummary =
    draft.lines.length + draft.veils.length === 0
      ? summaryNone
      : t('wizard.summary.boundariesValue', {
          lines: draft.lines.length,
          veils: draft.veils.length
        })

  const errorCount = Object.keys(stepValidation.errors).length
  const showErrorSummary = touched.size > 0 && errorCount > 0
  const feedback: string = busy
    ? t('wizard.busy')
    : showErrorSummary
      ? t('wizard.error.summary', { count: errorCount })
      : status === null
        ? ''
        : t(STATUS_KEYS[status])

  const feedbackTone: FeedbackTone =
    showErrorSummary ||
    status === 'failed' ||
    status === 'incomplete' ||
    status === 'storage'
      ? 'error'
      : status === 'ready' || status === 'completed'
        ? 'success'
        : 'muted'

  const stepContent = ((): ReactElement => {
    switch (step) {
      case 1:
        return (
          <div className="ww__stack">
            <WizardTextField
              id={`${baseId}-name`}
              label={t('wizard.field.name')}
              hint={t('wizard.field.nameHint')}
              error={errorFor('name')}
              value={draft.name}
              maxLength={80}
              required
              t={t}
              onChange={(name) => updateDraft({ name })}
              onBlur={() => markTouched('name')}
            />

            <WizardChoiceGroup
              id={`${baseId}-genre`}
              legend={t('wizard.field.genre')}
              hint={t('wizard.field.genreHint')}
              error={errorFor('genreId')}
              value={draft.genreId}
              choices={genreChoices}
              columns={3}
              t={t}
              onChange={(value) => {
                const genreId = value as WorldGenre
                updateDraft({
                  genreId,
                  ...(genreId === 'custom' ? {} : { customGenre: '' })
                })
                markTouched('genreId')
              }}
            />

            {draft.genreId === 'custom' ? (
              <WizardTextField
                id={`${baseId}-custom-genre`}
                label={t('wizard.field.customGenre')}
                hint={t('wizard.field.customGenreHint')}
                error={errorFor('customGenre')}
                value={draft.customGenre}
                maxLength={60}
                required
                showCounter
                t={t}
                onChange={(customGenre) => updateDraft({ customGenre })}
                onBlur={() => markTouched('customGenre')}
              />
            ) : null}

            <WizardTextField
              id={`${baseId}-region`}
              label={t('wizard.field.region')}
              hint={t('wizard.field.regionHint')}
              error={errorFor('region')}
              value={draft.region}
              maxLength={80}
              required
              t={t}
              onChange={(region) => updateDraft({ region })}
              onBlur={() => markTouched('region')}
            />

            <WizardTextField
              id={`${baseId}-description`}
              label={t('wizard.field.description')}
              hint={t('wizard.field.descriptionHint')}
              error={errorFor('description')}
              value={draft.description}
              maxLength={600}
              multiline
              rows={4}
              showCounter
              t={t}
              onChange={(description) => updateDraft({ description })}
              onBlur={() => markTouched('description')}
            />
          </div>
        )

      case 2:
        return (
          <div className="ww__stack">
            <WizardChoiceGroup
              id={`${baseId}-goal-kind`}
              legend={t('wizard.field.goalKind')}
              hint={t('wizard.field.goalKindHint')}
              error={errorFor('goalKind')}
              value={draft.goalKind}
              choices={goalKindChoices}
              columns={2}
              t={t}
              onChange={(value) => {
                updateDraft({ goalKind: value as 'preset' | 'custom' })
                markTouched('goalKind')
              }}
            />

            {draft.goalKind === 'preset' ? (
              <WizardChoiceGroup
                id={`${baseId}-goal-preset`}
                legend={t('wizard.field.goalPreset')}
                hint={t('wizard.field.goalPresetHint')}
                error={errorFor('goalPresetId')}
                value={draft.goalPresetId}
                choices={goalPresetChoices}
                columns={2}
                t={t}
                onChange={(value) => {
                  updateDraft({ goalPresetId: value })
                  markTouched('goalPresetId')
                }}
              />
            ) : (
              <WizardTextField
                id={`${baseId}-goal-custom`}
                label={t('wizard.field.goalCustom')}
                hint={t('wizard.field.goalCustomHint')}
                error={errorFor('goalCustomText')}
                value={draft.goalCustomText}
                maxLength={300}
                multiline
                rows={4}
                required
                showCounter
                t={t}
                onChange={(goalCustomText) => updateDraft({ goalCustomText })}
                onBlur={() => markTouched('goalCustomText')}
              />
            )}
          </div>
        )

      case 3:
        return (
          <div className="ww__stack">
            <WizardChoiceGroup
              id={`${baseId}-tone`}
              legend={t('wizard.field.tone')}
              hint={t('wizard.field.toneHint')}
              error={errorFor('toneId')}
              value={draft.toneId}
              choices={toneChoices}
              columns={3}
              t={t}
              onChange={(value) => {
                updateDraft({ toneId: value as WorldTone })
                markTouched('toneId')
              }}
            />

            <WizardTextField
              id={`${baseId}-tone-notes`}
              label={t('wizard.field.toneNotes')}
              hint={t('wizard.field.toneNotesHint')}
              error={errorFor('toneNotes')}
              value={draft.toneNotes}
              maxLength={200}
              multiline
              rows={2}
              showCounter
              t={t}
              onChange={(toneNotes) => updateDraft({ toneNotes })}
              onBlur={() => markTouched('toneNotes')}
            />

            <section
              className="ww-boundaries"
              aria-labelledby={boundariesTitleId}
              aria-describedby={boundariesHintId}
            >
              <h3 className="ww-boundaries__title" id={boundariesTitleId}>
                {t('wizard.field.boundaries')}
              </h3>
              <p className="field__hint" id={boundariesHintId}>
                {t('wizard.field.boundariesHint')}
              </p>

              <BoundaryEditor
                id={`${baseId}-lines`}
                label={t('wizard.field.lines')}
                hint={t('wizard.field.linesHint')}
                error={errorFor('boundaryLines')}
                values={draft.lines}
                t={t}
                onChange={(lines) => updateDraft({ lines })}
                onBlur={() => markTouched('boundaryLines')}
              />

              <BoundaryEditor
                id={`${baseId}-veils`}
                label={t('wizard.field.veils')}
                hint={t('wizard.field.veilsHint')}
                error={errorFor('boundaryVeils')}
                values={draft.veils}
                t={t}
                onChange={(veils) => updateDraft({ veils })}
                onBlur={() => markTouched('boundaryVeils')}
              />

              <WizardTextField
                id={`${baseId}-boundaries-notes`}
                label={t('wizard.field.boundariesNotes')}
                hint={t('wizard.field.boundariesNotesHint')}
                error={errorFor('boundaryNotes')}
                value={draft.boundariesNotes}
                maxLength={300}
                multiline
                rows={2}
                showCounter
                t={t}
                onChange={(boundariesNotes) => updateDraft({ boundariesNotes })}
                onBlur={() => markTouched('boundaryNotes')}
              />
            </section>
          </div>
        )

      case 4:
        return (
          <div className="ww__stack">
            <WizardChoiceGroup
              id={`${baseId}-length`}
              legend={t('wizard.field.sessionLength')}
              hint={t('wizard.field.sessionLengthHint')}
              error={errorFor('sessionLength')}
              value={draft.sessionLength}
              choices={lengthChoices}
              columns={2}
              t={t}
              onChange={(value) => {
                updateDraft({ sessionLength: value as SessionLength })
                markTouched('sessionLength')
              }}
            />

            <WizardChoiceGroup
              id={`${baseId}-difficulty`}
              legend={t('wizard.field.difficulty')}
              hint={t('wizard.field.difficultyHint')}
              error={errorFor('difficulty')}
              value={draft.difficulty}
              choices={difficultyChoices}
              columns={2}
              t={t}
              onChange={(value) => {
                updateDraft({ difficulty: value as Difficulty })
                markTouched('difficulty')
              }}
            />

            <section className="ww-summary" aria-labelledby={summaryTitleId}>
              <h3 className="ww-summary__title" id={summaryTitleId}>
                {t('wizard.summary.title')}
              </h3>
              <p className="ww-summary__hint">{t('wizard.summary.hint')}</p>
              <dl className="ww-summary__list">
                <div className="ww-summary__row">
                  <dt className="ww-summary__term">{t('wizard.summary.name')}</dt>
                  <dd className="ww-summary__value">{nameSummary}</dd>
                </div>
                <div className="ww-summary__row">
                  <dt className="ww-summary__term">{t('wizard.summary.genre')}</dt>
                  <dd className="ww-summary__value">{genreSummary}</dd>
                </div>
                <div className="ww-summary__row">
                  <dt className="ww-summary__term">{t('wizard.summary.region')}</dt>
                  <dd className="ww-summary__value">{regionSummary}</dd>
                </div>
                {draft.description.trim() === '' ? null : (
                  <div className="ww-summary__row">
                    <dt className="ww-summary__term">
                      {t('wizard.summary.description')}
                    </dt>
                    <dd className="ww-summary__value">{draft.description}</dd>
                  </div>
                )}
                <div className="ww-summary__row">
                  <dt className="ww-summary__term">{t('wizard.summary.goal')}</dt>
                  <dd className="ww-summary__value">{goalSummary}</dd>
                </div>
                <div className="ww-summary__row">
                  <dt className="ww-summary__term">{t('wizard.summary.tone')}</dt>
                  <dd className="ww-summary__value">{toneSummary}</dd>
                </div>
                <div className="ww-summary__row">
                  <dt className="ww-summary__term">{t('wizard.summary.length')}</dt>
                  <dd className="ww-summary__value">{lengthSummary}</dd>
                </div>
                <div className="ww-summary__row">
                  <dt className="ww-summary__term">
                    {t('wizard.summary.difficulty')}
                  </dt>
                  <dd className="ww-summary__value">{difficultySummary}</dd>
                </div>
                <div className="ww-summary__row">
                  <dt className="ww-summary__term">
                    {t('wizard.summary.boundaries')}
                  </dt>
                  <dd className="ww-summary__value">{boundariesSummary}</dd>
                </div>
                {draft.boundariesNotes.trim() === '' ? null : (
                  <div className="ww-summary__row">
                    <dt className="ww-summary__term">
                      {t('wizard.summary.notes')}
                    </dt>
                    <dd className="ww-summary__value">{draft.boundariesNotes}</dd>
                  </div>
                )}
              </dl>
            </section>
          </div>
        )
    }
  })()

  return (
    <section
      className="ww"
      aria-labelledby={titleId}
      aria-describedby={subtitleId}
    >
      <div className="ww__shell">
        <header className="ww__header">
          <div className="ww__heading">
            <p className="ww__eyebrow">{t('wizard.eyebrow')}</p>
            <h1 className="ww__title" id={titleId}>
              {t('wizard.title')}
            </h1>
            <p className="ww__subtitle" id={subtitleId}>
              {t('wizard.subtitle')}
            </p>
          </div>
          <p className="ww__progress">
            {t('wizard.progress', { step, total: WORLD_WIZARD_STEPS.length })}
          </p>
        </header>

        <form className="ww__form" onSubmit={handleSubmit} noValidate>
          <div className="ww__body">
            <aside className="ww__rail">
              <ol className="ww__steps" aria-label={t('wizard.stepsLabel')}>
                {WORLD_WIZARD_STEPS.map((info) => {
                  const current = info.step === step
                  const done = info.step < step
                  return (
                    <li
                      className={[
                        'ww__step',
                        current ? 'ww__step--current' : '',
                        done ? 'ww__step--done' : ''
                      ]
                        .filter((value) => value !== '')
                        .join(' ')}
                      key={info.step}
                      aria-current={current ? 'step' : undefined}
                    >
                      <span className="ww__step-number" aria-hidden="true">
                        {info.step}
                      </span>
                      <span className="ww__step-title">{t(info.titleKey)}</span>
                      {done ? (
                        <span className="ww__step-mark" aria-hidden="true">
                          ✓
                        </span>
                      ) : null}
                      <span className="sr-only">
                        {current
                          ? t('wizard.aria.currentStep')
                          : done
                            ? t('wizard.aria.completedStep')
                            : t('wizard.aria.pendingStep')}
                      </span>
                    </li>
                  )
                })}
              </ol>
              <p className="ww__rail-note">{t('wizard.draft.hint')}</p>
            </aside>

            <div className="ww__content">
              <div className="ww__step-header">
                <h2
                  className="ww__step-heading"
                  id={stepHeadingId}
                  tabIndex={-1}
                  ref={headingRef}
                >
                  {t(stepInfo.titleKey)}
                </h2>
                <p className="ww__step-lead" id={stepLeadId}>
                  {t(stepInfo.leadKey)}
                </p>
              </div>
              {stepContent}
            </div>
          </div>

          <footer className="ww__footer">
            <button
              type="button"
              className="btn"
              disabled={step === 1 || busy}
              onClick={handleBack}
            >
              {t('wizard.back')}
            </button>

            <p
              className={`ww__feedback ww__feedback--${feedbackTone}`}
              role="status"
              aria-live="polite"
            >
              {feedback}
            </p>

            <button
              type="submit"
              className="btn btn--primary"
              disabled={!stepValidation.valid || busy || status === 'completed'}
              aria-busy={busy}
            >
              {busy
                ? t('wizard.busy')
                : step === 4
                  ? t('wizard.finish')
                  : t('wizard.next')}
            </button>
          </footer>
        </form>
      </div>
    </section>
  )
}
