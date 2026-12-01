import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'

import type {
  Difficulty,
  SessionLength,
  WorldConfigDraft,
  WorldGenre,
  WorldTone
} from '@shared/world'
import type { MapPackSummary } from '@shared/map'
import type {
  WorldPreview,
  WorldSummaryView,
  WorldsApi
} from '@shared/worldIpc'

import { useI18n } from '../../i18n'
import type { TranslationKey } from '../../i18n'
import { resolveDndApi } from '../mock/mockApi'
import { WorldWizard } from './WorldWizard'
import type { WorldWizardProps } from './WorldWizard'
import {
  WORLD_GOAL_PRESETS,
  WORLD_WIZARD_STEPS,
  type WorldWizardDraft
} from './worldWizardModel'
import {
  WORLD_HARDCORE_CONSEQUENCE_KEYS,
  WORLD_HARDCORE_STEP,
  acknowledgeWorldHardcore,
  canCreateWorld,
  createWorldHardcoreState,
  setWorldHardcore,
  validateWorldHardcore,
  type WorldHardcoreState
} from './worldHardcoreModel'
import {
  createWorldFromDraft,
  loadWorldPreview
} from './worldPreview'
import './WorldWizardHardcore.css'

const FALLBACK_MAP_PACKS: readonly MapPackSummary[] = [
  {
    id: 'valcaia-region',
    nameRu: 'Восточное побережье',
    nameEn: 'Eastern Coast',
    descriptionRu: '',
    descriptionEn: '',
    regionTemplateId: 'valcaia-region',
    startNodeId: 'n-burg-1'
  },
  {
    id: 'valcaia-west',
    nameRu: 'Западные пределы',
    nameEn: 'Western Marches',
    descriptionRu: '',
    descriptionEn: '',
    regionTemplateId: 'valcaia-west',
    startNodeId: 'n-burg-59'
  }
]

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

const DIFFICULTY_LABEL_KEYS = {
  story: 'wizard.difficulty.story',
  balanced: 'wizard.difficulty.balanced',
  challenging: 'wizard.difficulty.challenging',
  brutal: 'wizard.difficulty.brutal'
} as const satisfies Record<Difficulty, TranslationKey>

interface SummaryRow {
  readonly id: string
  readonly label: string
  readonly value: string
}

function browserStorage(): WorldWizardProps['storage'] {
  if (typeof window === 'undefined') {
    return null
  }
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export interface WorldWizardHardcoreStepProps {
  readonly draft: WorldConfigDraft
  readonly hardcore: WorldHardcoreState
  readonly preview: WorldPreview | null
  readonly previewLoading: boolean
  readonly previewError: string | null
  readonly previewUnavailable: boolean
  readonly submitting: boolean
  readonly error: string | null
  readonly created: WorldSummaryView | null
  readonly mapTemplateId: string
  onToggleHardcore(value: boolean): void
  onAcknowledge(value: boolean): void
  onMapTemplateChange(value: string): void
  onBack(): void
  onCreate(): void
  onRetryPreview(): void
}

/**
 * Step 5 of world creation: the hardcore choice, its consequences, the summary
 * of what the world will contain, and the main-compiled prompt preview.
 *
 * The create button is disabled while hardcore is on without an explicit
 * acknowledgement. A failure keeps this step and the draft; only a successful
 * create leaves it.
 */
export function WorldWizardHardcoreStep({
  draft,
  hardcore,
  preview,
  previewLoading,
  previewError,
  previewUnavailable,
  submitting,
  error,
  created,
  mapTemplateId,
  onToggleHardcore,
  onAcknowledge,
  onMapTemplateChange,
  onBack,
  onCreate,
  onRetryPreview
}: WorldWizardHardcoreStepProps): ReactElement {
  const { t, locale } = useI18n()
  const [packs, setPacks] = useState<readonly MapPackSummary[]>(FALLBACK_MAP_PACKS)
  const baseId = useId()
  const titleId = `${baseId}-title`
  const subtitleId = `${baseId}-subtitle`
  const headingId = `${baseId}-heading`
  const summaryTitleId = `${baseId}-summary-title`
  const warningId = `${baseId}-warning`
  const ackErrorId = `${baseId}-ack-error`
  const previewTitleId = `${baseId}-preview-title`
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await resolveDndApi().map.packs()
        if (!cancelled && list.length > 0) setPacks(list)
      } catch {
        // Keep the bundled fallback list when the map bridge is unavailable.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const validation = validateWorldHardcore(hardcore)
  const canSubmit = !submitting && created === null && canCreateWorld(hardcore, draft)

  const summary = useMemo<readonly SummaryRow[]>(() => {
    const none = t('wizard.hardcore.summary.none')

    const genre =
      draft.genreId === 'custom'
        ? t('wizard.hardcore.summary.withDetail', {
            label: t(GENRE_LABEL_KEYS.custom),
            detail: draft.customGenre ?? none
          })
        : t(GENRE_LABEL_KEYS[draft.genreId])

    const toneBase = t(TONE_LABEL_KEYS[draft.toneId])
    const tone =
      draft.toneNotes === undefined
        ? toneBase
        : t('wizard.hardcore.summary.withDetail', {
            label: toneBase,
            detail: draft.toneNotes
          })

    const goalValue = draft.goal
    const goal =
      goalValue.kind === 'custom'
        ? goalValue.customText
        : (() => {
            const preset = WORLD_GOAL_PRESETS.find(
              (candidate) => candidate.id === goalValue.presetId
            )
            return preset === undefined
              ? goalValue.presetId
              : t(preset.labelKey)
          })()

    const boundaryParts: string[] = []
    if (draft.contentBoundaries.lines.length > 0) {
      boundaryParts.push(
        t('wizard.hardcore.summary.lines', {
          value: draft.contentBoundaries.lines.join('; ')
        })
      )
    }
    if (draft.contentBoundaries.veils.length > 0) {
      boundaryParts.push(
        t('wizard.hardcore.summary.veils', {
          value: draft.contentBoundaries.veils.join('; ')
        })
      )
    }
    if (draft.contentBoundaries.notes !== undefined) {
      boundaryParts.push(
        t('wizard.hardcore.summary.notes', {
          value: draft.contentBoundaries.notes
        })
      )
    }

    return [
      { id: 'name', label: t('wizard.hardcore.summary.name'), value: draft.name },
      { id: 'genre', label: t('wizard.hardcore.summary.genre'), value: genre },
      { id: 'tone', label: t('wizard.hardcore.summary.tone'), value: tone },
      {
        id: 'length',
        label: t('wizard.hardcore.summary.length'),
        value: t(SESSION_LENGTH_LABEL_KEYS[draft.sessionLength])
      },
      {
        id: 'difficulty',
        label: t('wizard.hardcore.summary.difficulty'),
        value: t(DIFFICULTY_LABEL_KEYS[draft.difficulty])
      },
      { id: 'goal', label: t('wizard.hardcore.summary.goal'), value: goal },
      {
        id: 'boundaries',
        label: t('wizard.hardcore.summary.boundaries'),
        value: boundaryParts.length === 0 ? none : boundaryParts.join('\n')
      },
      {
        id: 'hardcore',
        label: t('wizard.hardcore.summary.hardcore'),
        value: t(
          hardcore.hardcore
            ? 'wizard.hardcore.flag.on'
            : 'wizard.hardcore.flag.off'
        )
      }
    ]
  }, [draft, hardcore.hardcore, t])

  const feedback =
    created !== null
      ? t('wizard.hardcore.created')
      : submitting
        ? t('wizard.hardcore.creating')
        : error !== null
          ? error
          : validation.errorKey === null
            ? ''
            : t(validation.errorKey)

  const feedbackTone =
    error !== null || validation.errorKey !== null
      ? 'error'
      : created !== null
        ? 'success'
        : 'muted'

  const locked = submitting || created !== null

  return (
    <section className="ww ww--hardcore" aria-labelledby={titleId} aria-describedby={subtitleId}>
      <div className="ww__shell">
        <header className="ww__header">
          <div className="ww__heading">
            <p className="ww__eyebrow">{t('wizard.hardcore.eyebrow')}</p>
            <h1 className="ww__title" id={titleId}>
              {t('wizard.hardcore.title')}
            </h1>
            <p className="ww__subtitle" id={subtitleId}>
              {t('wizard.hardcore.subtitle')}
            </p>
          </div>
          <p className="ww__progress">
            {t('wizard.hardcore.progress', {
              step: WORLD_HARDCORE_STEP,
              total: WORLD_HARDCORE_STEP
            })}
          </p>
        </header>

        <div className="ww__form">
          <div className="ww__body">
            <aside className="ww__rail">
              <ol className="ww__steps" aria-label={t('wizard.hardcore.stepsLabel')}>
                {WORLD_WIZARD_STEPS.map((info) => (
                  <li className="ww__step ww__step--done" key={info.step}>
                    <span className="ww__step-number" aria-hidden="true">
                      {info.step}
                    </span>
                    <span className="ww__step-title">{t(info.titleKey)}</span>
                    <span className="ww__step-mark" aria-hidden="true">
                      ✓
                    </span>
                    <span className="sr-only">{t('wizard.aria.completedStep')}</span>
                  </li>
                ))}
                <li className="ww__step ww__step--current" aria-current="step">
                  <span className="ww__step-number" aria-hidden="true">
                    {WORLD_HARDCORE_STEP}
                  </span>
                  <span className="ww__step-title">
                    {t('wizard.hardcore.stepTitle')}
                  </span>
                  <span className="sr-only">{t('wizard.aria.currentStep')}</span>
                </li>
              </ol>
              <p className="ww__rail-note">{t('wizard.hardcore.lead')}</p>
            </aside>

            <div className="ww__content">
              <div className="ww__step-header">
                <h2
                  className="ww__step-heading"
                  id={headingId}
                  tabIndex={-1}
                  ref={headingRef}
                >
                  {t('wizard.hardcore.heading')}
                </h2>
                <p className="ww__step-lead">{t('wizard.hardcore.lead')}</p>
              </div>

              <div className="ww__stack">
                <section className="ww-summary" aria-labelledby={summaryTitleId}>
                  <h3 className="ww-summary__title" id={summaryTitleId}>
                    {t('wizard.hardcore.summary.title')}
                  </h3>
                  <p className="ww-summary__hint">
                    {t('wizard.hardcore.summary.hint')}
                  </p>
                  <dl className="ww-summary__list">
                    {summary.map((row) => (
                      <div className="ww-summary__row" key={row.id}>
                        <dt className="ww-summary__term">{row.label}</dt>
                        <dd className="ww-summary__value">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>

                <label className="ww-map-choice">
                  <span className="ww-map-choice__label">{t('wizard.map.label')}</span>
                  <select
                    value={mapTemplateId}
                    disabled={locked}
                    onChange={(event) => onMapTemplateChange(event.target.value)}
                  >
                    {packs.map((pack) => (
                      <option key={pack.id} value={pack.id}>
                        {locale === 'en' ? pack.nameEn : pack.nameRu}
                      </option>
                    ))}
                  </select>
                  <span className="ww-map-choice__hint">
                    {(() => {
                      const selected = packs.find((pack) => pack.id === mapTemplateId)
                      const description =
                        locale === 'en'
                          ? selected?.descriptionEn
                          : selected?.descriptionRu
                      return description && description.length > 0
                        ? description
                        : t('wizard.map.hint')
                    })()}
                  </span>
                </label>

                <label
                  className={[
                    'ww-hardcore__toggle',
                    hardcore.hardcore ? 'ww-hardcore__toggle--on' : ''
                  ]
                    .filter((value) => value !== '')
                    .join(' ')}
                >
                  <input
                    type="checkbox"
                    checked={hardcore.hardcore}
                    disabled={locked}
                    onChange={(event) => onToggleHardcore(event.target.checked)}
                  />
                  <span className="ww-hardcore__toggle-body">
                    <span className="ww-hardcore__toggle-title">
                      {t('wizard.hardcore.toggle.label')}
                    </span>
                    <span className="ww-hardcore__toggle-hint">
                      {t('wizard.hardcore.toggle.hint')}
                    </span>
                  </span>
                </label>

                <section
                  className="ww-hardcore__warning"
                  role="note"
                  aria-labelledby={warningId}
                >
                  <h3 className="ww-hardcore__warning-title" id={warningId}>
                    {t('wizard.hardcore.warning.title')}
                  </h3>
                  <p className="ww-hardcore__warning-body">
                    {t('wizard.hardcore.warning.body')}
                  </p>
                  <ul className="ww-hardcore__consequences">
                    {WORLD_HARDCORE_CONSEQUENCE_KEYS.map((key) => (
                      <li key={key}>{t(key)}</li>
                    ))}
                  </ul>
                </section>

                {hardcore.hardcore ? (
                  <div className="ww-hardcore__ack">
                    <label className="ww-hardcore__ack-label">
                      <input
                        type="checkbox"
                        checked={hardcore.acknowledged}
                        disabled={locked}
                        aria-invalid={!hardcore.acknowledged}
                        aria-describedby={ackErrorId}
                        onChange={(event) => onAcknowledge(event.target.checked)}
                      />
                      <span>{t('wizard.hardcore.ack.label')}</span>
                    </label>
                    <p className="ww-hardcore__ack-hint">
                      {t('wizard.hardcore.ack.hint')}
                    </p>
                    <p className="field__error" id={ackErrorId}>
                      {validation.errorKey === null
                        ? ''
                        : t(validation.errorKey)}
                    </p>
                  </div>
                ) : null}

                <section
                  className="ww-hardcore__preview"
                  aria-labelledby={previewTitleId}
                >
                  <h3 className="ww-hardcore__preview-title" id={previewTitleId}>
                    {t('wizard.hardcore.preview.title')}
                  </h3>
                  <p className="ww-hardcore__preview-hint">
                    {t('wizard.hardcore.preview.hint')}
                  </p>

                  {previewUnavailable ? (
                    <p className="ww-hardcore__preview-message">
                      {t('wizard.hardcore.preview.unavailable')}
                    </p>
                  ) : previewLoading ? (
                    <p className="ww-hardcore__preview-message" role="status">
                      {t('wizard.hardcore.preview.loading')}
                    </p>
                  ) : previewError !== null ? (
                    <div className="ww-hardcore__preview-error" role="alert">
                      <p>{t('wizard.hardcore.preview.error')}</p>
                      {previewError === '' ? null : <p>{previewError}</p>}
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={onRetryPreview}
                        disabled={submitting}
                      >
                        {t('wizard.hardcore.preview.retry')}
                      </button>
                    </div>
                  ) : preview === null ? null : (
                    <>
                      <p className="ww-hardcore__preview-message">
                        {t('wizard.hardcore.preview.chars', {
                          count: preview.prompt.worldChars
                        })}
                      </p>
                      {preview.prompt.truncated.world ? (
                        <p className="ww-hardcore__preview-message">
                          {t('wizard.hardcore.preview.truncated')}
                        </p>
                      ) : null}
                      <details className="ww-hardcore__details" open>
                        <summary>{t('wizard.hardcore.preview.worldBlock')}</summary>
                        <pre className="ww-hardcore__prompt">
                          {preview.prompt.worldBlock}
                        </pre>
                      </details>
                      <details className="ww-hardcore__details">
                        <summary>
                          {t('wizard.hardcore.preview.systemPrefix')}
                        </summary>
                        <pre className="ww-hardcore__prompt">
                          {preview.prompt.systemPrefix}
                        </pre>
                      </details>
                    </>
                  )}
                </section>
              </div>
            </div>
          </div>

          <footer className="ww__footer">
            <button
              type="button"
              className="btn"
              disabled={locked}
              onClick={onBack}
            >
              {t('wizard.hardcore.back')}
            </button>

            <p
              className={`ww__feedback ww__feedback--${feedbackTone}`}
              role="status"
              aria-live="polite"
            >
              {feedback}
            </p>

            <button
              type="button"
              className="btn btn--primary"
              disabled={!canSubmit}
              aria-busy={submitting}
              onClick={onCreate}
            >
              {submitting
                ? t('wizard.hardcore.creating')
                : t('wizard.hardcore.create')}
            </button>
          </footer>
        </div>
      </div>
    </section>
  )
}

export interface WorldWizardHardcoreProps {
  /** Optional prefill for W2.1; same contract as `WorldWizard`. */
  readonly initialDraft?: WorldWizardDraft
  /** Storage override shared by W2.1 and the create step. */
  readonly storage?: WorldWizardProps['storage']
  /** Injected for tests; defaults to the preload bridge or browser mock. */
  readonly api?: WorldsApi
  /** Called once after main created and activated the world. */
  readonly onCreated?: (world: WorldSummaryView) => void
}

/**
 * Full W2.2 flow: W2.1 steps 1–4, then the hardcore/preview step.
 *
 * W2.1 stays mounted while step 5 is shown, so "Back" returns to the same form
 * state. The stored draft is cleared only by `createWorldFromDraft` after main
 * returns a valid active world; a failure keeps both the draft and step 5.
 */
export function WorldWizardHardcore({
  initialDraft,
  storage,
  api,
  onCreated
}: WorldWizardHardcoreProps): ReactElement {
  const { t } = useI18n()
  const [stage, setStage] = useState<'wizard' | 'hardcore'>('wizard')
  const [draft, setDraft] = useState<WorldConfigDraft | null>(null)
  const [hardcore, setHardcoreState] = useState<WorldHardcoreState>(
    createWorldHardcoreState
  )
  const [mapTemplateId, setMapTemplateId] = useState('valcaia-region')
  const [preview, setPreview] = useState<WorldPreview | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewNonce, setPreviewNonce] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [created, setCreated] = useState<WorldSummaryView | null>(null)

  const wizardRef = useRef<HTMLDivElement>(null)
  const returnedRef = useRef(false)

  const resolvedStorage = useMemo(
    () => (storage === undefined ? browserStorage() : storage),
    [storage]
  )

  const worldsApi = useMemo<WorldsApi | null>(
    () => api ?? resolveDndApi().worlds ?? null,
    [api]
  )

  useEffect(() => {
    if (stage === 'hardcore' || !returnedRef.current) {
      return
    }
    returnedRef.current = false
    wizardRef.current?.focus()
  }, [stage])

  useEffect(() => {
    if (stage !== 'hardcore' || draft === null || worldsApi === null) {
      return
    }

    let cancelled = false
    setPreviewLoading(true)
    setPreviewError(null)

    void loadWorldPreview(worldsApi, draft, hardcore.hardcore).then((outcome) => {
      if (cancelled) {
        return
      }
      if (outcome.ok) {
        setPreview(outcome.preview)
        setPreviewError(null)
      } else {
        setPreview(null)
        setPreviewError(outcome.message)
      }
      setPreviewLoading(false)
    })

    return () => {
      cancelled = true
    }
  }, [stage, draft, hardcore.hardcore, worldsApi, previewNonce])

  const handleRequestComplete = (nextDraft: WorldConfigDraft): void => {
    setDraft(nextDraft)
    setHardcoreState(createWorldHardcoreState())
    setSubmitError(null)
    setPreview(null)
    setPreviewError(null)
    setStage('hardcore')
  }

  const handleBack = (): void => {
    if (submitting || created !== null) {
      return
    }
    returnedRef.current = true
    setStage('wizard')
    setHardcoreState(createWorldHardcoreState())
    setSubmitError(null)
    setPreview(null)
    setPreviewError(null)
  }

  const handleToggleHardcore = (value: boolean): void => {
    setHardcoreState((current) => setWorldHardcore(current, value))
    setSubmitError(null)
  }

  const handleAcknowledge = (value: boolean): void => {
    setHardcoreState((current) => acknowledgeWorldHardcore(current, value))
  }

  const handleCreate = async (): Promise<void> => {
    if (draft === null || submitting || created !== null) {
      return
    }
    if (!canCreateWorld(hardcore, draft)) {
      return
    }
    if (worldsApi === null) {
      setSubmitError(t('wizard.hardcore.error.unavailable'))
      return
    }

    setSubmitting(true)
    setSubmitError(null)
    const outcome = await createWorldFromDraft(
      {
        draft,
        hardcore: hardcore.hardcore,
        acknowledged: hardcore.acknowledged,
        mapTemplateId
      },
      { api: worldsApi, storage: resolvedStorage }
    )
    setSubmitting(false)

    if (!outcome.ok) {
      setSubmitError(
        outcome.message === ''
          ? t('wizard.hardcore.error.create')
          : `${t('wizard.hardcore.error.create')} ${outcome.message}`
      )
      return
    }

    setCreated(outcome.result.world)
    onCreated?.(outcome.result.world)
  }

  return (
    <>
      <div
        className="ww-hardcore__wizard"
        hidden={stage !== 'wizard'}
        ref={wizardRef}
        tabIndex={-1}
      >
        <WorldWizard
          {...(initialDraft === undefined ? {} : { initialDraft })}
          storage={resolvedStorage}
          onDraftChange={setDraft}
          onRequestComplete={handleRequestComplete}
        />
      </div>

      {stage === 'hardcore' && draft !== null ? (
        <WorldWizardHardcoreStep
          draft={draft}
          hardcore={hardcore}
          preview={preview}
          previewLoading={previewLoading}
          previewError={previewError}
          previewUnavailable={worldsApi === null}
          submitting={submitting}
          error={submitError}
          created={created}
          mapTemplateId={mapTemplateId}
          onToggleHardcore={handleToggleHardcore}
          onAcknowledge={handleAcknowledge}
          onMapTemplateChange={setMapTemplateId}
          onBack={handleBack}
          onCreate={() => {
            void handleCreate()
          }}
          onRetryPreview={() => setPreviewNonce((value) => value + 1)}
        />
      ) : null}
    </>
  )
}
