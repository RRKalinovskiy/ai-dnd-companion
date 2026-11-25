import { useEffect, useRef, useState } from 'react'
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactElement
} from 'react'
import { AiSettingsSchema } from '@shared/contracts'
import type { AiConnectionTest, AiSettings } from '@shared/contracts'
import type { AiModelListErrorCode } from '@shared/models'
import { FEATURE_FLAGS } from '@shared/features'
import { useI18n } from '../../i18n'
import type { TranslationKey, TranslationParams } from '../../i18n'
import { resolveDndApi } from '../mock/mockApi'
import {
  INITIAL_MODEL_LIST_STATE,
  MANUAL_MODEL_OPTION,
  buildModelPickerView,
  reduceModelList,
  selectModelOption,
  type ModelListState,
  type ModelPickerMode
} from './settingsModels'
import { TestToolsSection } from './TestToolsSection'
import './SettingsPanel.css'

type Translate = (key: string, params?: TranslationParams) => string

interface SettingsPanelProps {
  onClose: () => void
}

interface FormState {
  baseUrl: string
  model: string
  temperature: string
  maxTokens: string
  headersText: string
}

type StatusTone = 'info' | 'success' | 'error'

interface StatusMessage {
  tone: StatusTone
  text: string
}

/** Structured result of the last AI health check, shown next to the form. */
interface HealthReport {
  ok: boolean
  message: string
  model?: string
  latencyMs?: number
}

type BusyState = 'loading' | 'saving' | 'testing' | 'importing' | null

type HeadersResult =
  | { ok: true; headers: Record<string, string> }
  | { ok: false; error: string }

type ParseResult =
  | { ok: true; settings: AiSettings }
  | { ok: false; error: string }

const DEFAULT_SETTINGS: AiSettings = AiSettingsSchema.parse({})

const MODEL_LIST_ERROR_KEYS: Record<AiModelListErrorCode, TranslationKey> = {
  'api-key-not-set': 'settings.models.errorKey',
  unauthorized: 'settings.models.errorAuth',
  'not-found': 'settings.models.errorNotFound',
  timeout: 'settings.models.errorTimeout',
  network: 'settings.models.errorNetwork',
  'invalid-response': 'settings.models.errorResponse',
  http: 'settings.models.errorOther',
  'settings-unavailable': 'settings.models.errorSettings',
  'not-supported': 'settings.models.errorNotSupported'
}

const FORBIDDEN_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'token',
  'secret',
  'cookie',
  'set-cookie'
])

function toForm(settings: AiSettings): FormState {
  return {
    baseUrl: settings.baseUrl,
    model: settings.model,
    temperature: String(settings.temperature),
    maxTokens: String(settings.maxTokens),
    headersText: JSON.stringify(settings.headers, null, 2)
  }
}

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim()
  }
  return fallback
}

function parseHeaders(raw: string, t: Translate): HeadersResult {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    return { ok: true, headers: {} }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed) as unknown
  } catch {
    return { ok: false, error: t('settings.headersInvalidJson') }
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: t('settings.headersInvalidShape') }
  }

  const headers: Record<string, string> = {}
  const record = parsed as Record<string, unknown>

  for (const [rawKey, value] of Object.entries(record)) {
    const key = rawKey.trim()
    if (key.length === 0) {
      return { ok: false, error: t('settings.headerEmptyName') }
    }
    if (FORBIDDEN_HEADER_NAMES.has(key.toLowerCase())) {
      return {
        ok: false,
        error: t('settings.headerForbidden', { name: key })
      }
    }
    if (typeof value !== 'string') {
      return { ok: false, error: t('settings.headerValueString', { name: key }) }
    }
    headers[key] = value
  }

  return { ok: true, headers }
}

function parseNumber(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.')
  if (normalized.length === 0) return null
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

function parseForm(form: FormState, providerId: string, t: Translate): ParseResult {
  const baseUrl = form.baseUrl.trim()
  if (baseUrl.length === 0) {
    return { ok: false, error: t('settings.baseUrlRequired') }
  }

  try {
    const url = new URL(baseUrl)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { ok: false, error: t('settings.baseUrlProtocol') }
    }
  } catch {
    return { ok: false, error: t('settings.baseUrlInvalid') }
  }

  const model = form.model.trim()
  if (model.length === 0) {
    return { ok: false, error: t('settings.modelRequired') }
  }

  const temperature = parseNumber(form.temperature)
  if (temperature === null || temperature < 0 || temperature > 2) {
    return { ok: false, error: t('settings.temperatureRange') }
  }

  const maxTokens = parseNumber(form.maxTokens)
  if (maxTokens === null || !Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 8192) {
    return { ok: false, error: t('settings.maxTokensRange') }
  }

  // Budget enforcement is deferred to Phase 1; keep the contract default.
  const budgetUsd = 0.5

  const headersResult = parseHeaders(form.headersText, t)
  if (!headersResult.ok) {
    return { ok: false, error: headersResult.error }
  }

  const candidate: AiSettings = {
    providerId,
    baseUrl,
    model,
    headers: headersResult.headers,
    temperature,
    maxTokens,
    budgetUsd
  }
  const validated = AiSettingsSchema.safeParse(candidate)
  if (!validated.success) {
    return {
      ok: false,
      error: validated.error.issues[0]?.message ?? t('settings.invalid')
    }
  }

  return { ok: true, settings: validated.data }
}

function formatTestResult(result: AiConnectionTest, t: Translate): string {
  const details: string[] = []
  if (result.model !== undefined && result.model.length > 0) {
    details.push(t('settings.resultModel', { model: result.model }))
  }
  if (result.latencyMs !== undefined) {
    details.push(t('settings.latencyValue', { ms: result.latencyMs }))
  }
  const suffix = details.length > 0 ? ` (${details.join(', ')})` : ''
  const message = result.message.trim()
  if (result.ok) {
    return `${t('settings.connectionWorks', { suffix })}${message.length > 0 ? ` ${message}` : ''}`
  }
  return message.length > 0 ? message : t('settings.providerFailed')
}

export default function SettingsPanel({ onClose }: SettingsPanelProps): ReactElement {
  const { t, locale, setLocale } = useI18n()
  const [api] = useState(() => resolveDndApi())
  const [form, setForm] = useState<FormState>(() => toForm(DEFAULT_SETTINGS))
  const [providerId, setProviderId] = useState<string>(DEFAULT_SETTINGS.providerId)
  const [apiKey, setApiKey] = useState<string>('')
  const [hasKey, setHasKey] = useState<boolean>(false)
  const [busy, setBusy] = useState<BusyState>('loading')
  const [status, setStatus] = useState<StatusMessage | null>({
    tone: 'info',
    text: t('settings.loading')
  })
  const [health, setHealth] = useState<HealthReport | null>(null)
  const [headersTouched, setHeadersTouched] = useState<boolean>(false)
  const [networkEnabled, setNetworkEnabled] = useState<boolean>(false)
  const [modelList, setModelList] = useState<ModelListState>(INITIAL_MODEL_LIST_STATE)
  const [modelMode, setModelMode] = useState<ModelPickerMode>('list')

  // The network transport is not implemented yet. The flag is compiled in so
  // enabling it later makes the toggle usable without touching this component.
  const networkAvailable = FEATURE_FLAGS.network

  const panelRef = useRef<HTMLElement | null>(null)
  const baseUrlRef = useRef<HTMLInputElement | null>(null)
  const apiKeyRef = useRef<HTMLInputElement | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const saveButtonRef = useRef<HTMLButtonElement | null>(null)
  const testButtonRef = useRef<HTMLButtonElement | null>(null)
  const pendingFocusRef = useRef<'save' | 'test' | null>(null)

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeButtonRef.current?.focus()
    return () => {
      previouslyFocused?.focus()
    }
  }, [])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  useEffect(() => {
    let cancelled = false

    async function load(): Promise<void> {
      try {
        const [settingsResult, keyResult] = await Promise.allSettled([
          api.ai.getSettings(),
          api.ai.hasApiKey()
        ])
        if (cancelled) return

        if (settingsResult.status === 'rejected') {
          setStatus({
            tone: 'error',
            text: describeError(settingsResult.reason, t('settings.loadError'))
          })
          return
        }

        const settings = settingsResult.value
        setProviderId(settings.providerId)
        setForm(toForm(settings))

        if (keyResult.status === 'fulfilled') {
          setHasKey(keyResult.value)
          setStatus(null)
        } else {
          // A key-store failure must not discard settings the user can still
          // review and edit.
          setHasKey(false)
          setStatus({
            tone: 'error',
            text: describeError(
              keyResult.reason,
              t('settings.keyCheckError')
            )
          })
        }
      } catch (error) {
        if (cancelled) return
        setStatus({
          tone: 'error',
          text: describeError(error, t('settings.loadError'))
        })
      } finally {
        if (!cancelled) {
          setBusy(null)
          // The fieldset is disabled while loading; focus the first field only
          // after React re-enables it.
          window.setTimeout(() => {
            if (!cancelled) baseUrlRef.current?.focus()
          }, 0)
        }
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [api])

  useEffect(() => {
    if (busy !== null) return
    const target = pendingFocusRef.current
    if (target === null) return
    pendingFocusRef.current = null
    if (target === 'save') {
      saveButtonRef.current?.focus()
    } else {
      testButtonRef.current?.focus()
    }
  }, [busy])

  /**
   * Discovery runs independently of saving. A failure only swaps the picker to
   * manual input; the form stays editable and Save still stores every field.
   */
  async function refreshModels(): Promise<void> {
    setModelList((previous) => reduceModelList(previous, { type: 'refresh-start' }))

    try {
      const result = await api.settings.listModels()
      setModelList((previous) =>
        result.source === 'remote'
          ? reduceModelList(previous, { type: 'refresh-success', models: result.models })
          : reduceModelList(previous, { type: 'refresh-failure', code: result.code })
      )
    } catch {
      setModelList((previous) =>
        reduceModelList(previous, { type: 'refresh-failure', code: 'network' })
      )
    }
  }

  useEffect(() => {
    void refreshModels()
    // `api` is stable for the panel lifetime; the catalogue is host-owned.
  }, [api])

  const headersResult = parseHeaders(form.headersText, t)
  const headersError = headersTouched && !headersResult.ok ? headersResult.error : null
  const modelView = buildModelPickerView({
    state: modelList,
    selectedModel: form.model,
    mode: modelMode
  })
  const modelListMessage =
    modelList.status === 'unavailable'
      ? t('settings.models.unavailable')
      : modelList.status === 'ready' && modelList.models.length === 0
        ? t('settings.models.empty')
        : modelList.status === 'ready'
          ? t('settings.models.loaded', { count: modelList.models.length })
          : t('settings.models.loading')
  const modelListError =
    modelView.errorCode === null
      ? null
      : t(MODEL_LIST_ERROR_KEYS[modelView.errorCode])

  function updateForm<K extends keyof FormState>(key: K, value: string): void {
    setForm((previous) => ({ ...previous, [key]: value }))
  }

  function focusApiKeyField(): void {
    const field = apiKeyRef.current
    if (field === null) return
    field.scrollIntoView({ block: 'center', behavior: 'smooth' })
    field.focus({ preventScroll: true })
  }

  function handleBackdropMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
    if (event.target === event.currentTarget) {
      onClose()
    }
  }

  function handlePanelKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    // Keep every shortcut owned by the background UI (Ctrl+J, etc.) inside the
    // modal's focus scope while the dialog is open.
    event.stopPropagation()

    if (event.key === 'Escape') {
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    const panel = panelRef.current
    if (panel === null) return

    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      )
    )
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (first === undefined || last === undefined) return

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  async function persistSettings(): Promise<AiSettings | null> {
    const parsed = parseForm(form, providerId, t)
    if (!parsed.ok) {
      setStatus({ tone: 'error', text: parsed.error })
      return null
    }

    try {
      const saved = await api.ai.saveSettings(parsed.settings)
      const key = apiKey.trim()
      if (key.length > 0) {
        await api.ai.setApiKey(key)
        setHasKey(true)
      }
      setApiKey('')
      setProviderId(saved.providerId)
      setForm(toForm(saved))
      if (key.length > 0) {
        void refreshModels()
      }
      return saved
    } catch (error) {
      setStatus({
        tone: 'error',
        text: describeError(error, t('settings.saveError'))
      })
      return null
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (busy !== null) return

    setHeadersTouched(true)
    pendingFocusRef.current = 'save'
    setBusy('saving')
    setStatus({ tone: 'info', text: t('settings.saving') })

    const saved = await persistSettings()
    if (saved !== null) {
      setStatus({
        tone: 'success',
        text: t('settings.savedDetails')
      })
    }
    setBusy(null)
  }

  async function handleTest(): Promise<void> {
    if (busy !== null) return

    if (!hasKey && apiKey.trim().length === 0) {
      const message = t('settings.keyMissingTest')
      setHealth({
        ok: false,
        message,
        model: form.model.trim().length > 0 ? form.model.trim() : undefined
      })
      setStatus({ tone: 'error', text: message })
      return
    }

    setHeadersTouched(true)
    setHealth(null)
    pendingFocusRef.current = 'test'
    setBusy('testing')
    setStatus({ tone: 'info', text: t('settings.testingSave') })

    const saved = await persistSettings()
    if (saved === null) {
      setBusy(null)
      return
    }

    try {
      const result = await api.ai.testConnection()
      const fallbackMessage = result.ok
        ? t('settings.providerAnswered')
        : t('settings.providerFailed')
      const message =
        result.message.trim().length > 0 ? result.message.trim() : fallbackMessage
      setHealth({
        ok: result.ok,
        message,
        model: result.model,
        latencyMs: result.latencyMs
      })
      setStatus({
        tone: result.ok ? 'success' : 'error',
        text: formatTestResult(result, t)
      })
    } catch (error) {
      const message = describeError(error, t('settings.testError'))
      setHealth({ ok: false, message })
      setStatus({ tone: 'error', text: message })
    } finally {
      setBusy(null)
    }
  }

  async function handleImportOpenCodeKey(): Promise<void> {
    if (busy !== null) return

    setBusy('importing')
    setStatus({ tone: 'info', text: t('settings.importing') })

    try {
      await api.ai.importOpenCodeKey()
      setHasKey(true)
      setApiKey('')
      setHealth(null)
      void refreshModels()
      setStatus({
        tone: 'success',
        text: t('settings.imported')
      })
    } catch (error) {
      setStatus({
        tone: 'error',
        text: describeError(error, t('settings.importError'))
      })
    } finally {
      setBusy(null)
    }
  }

  const loading = busy === 'loading'
  const saving = busy === 'saving'
  const testing = busy === 'testing'
  const importing = busy === 'importing'
  const disabled = busy !== null

  return (
    <div className="modal-backdrop" onMouseDown={handleBackdropMouseDown}>
      <section
        className="settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        ref={panelRef}
        onKeyDown={handlePanelKeyDown}
      >
        <header className="settings__header">
          <div className="settings__heading">
            <p className="eyebrow">{t('settings.eyebrow')}</p>
            <h2 className="settings__title" id="settings-title">
              {t('settings.title')}
            </h2>
            <p className="settings__subtitle">{t('settings.subtitle')}</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-btn"
            aria-label={t('settings.close')}
            title={`${t('settings.close')} (Esc)`}
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <form
          className="settings__form"
          onSubmit={(event) => {
            void handleSave(event)
          }}
          aria-busy={disabled}
        >
          <div className="settings__body">
            <fieldset className="settings__group" disabled={loading}>
              <legend className="settings__legend">{t('settings.language')}</legend>
              <div className="settings__language">
                <div className="segmented" role="group" aria-label={t('settings.language')}>
                  <button
                    type="button"
                    className="segmented__btn"
                    aria-pressed={locale === 'ru'}
                    onClick={() => setLocale('ru')}
                  >
                    {t('settings.languageRu')}
                  </button>
                  <button
                    type="button"
                    className="segmented__btn"
                    aria-pressed={locale === 'en'}
                    onClick={() => setLocale('en')}
                  >
                    {t('settings.languageEn')}
                  </button>
                </div>
                <p className="field__hint">{t('settings.languageHint')}</p>
              </div>
            </fieldset>

            {!loading && !hasKey ? (
              <section
                className="settings__key-alert"
                role="status"
                aria-labelledby="settings-key-alert-title"
              >
                <div className="settings__key-alert-copy">
                  <h3 className="settings__key-alert-title" id="settings-key-alert-title">
                    {t('settings.keyMissingTitle')}
                  </h3>
                  <p className="settings__key-alert-text">
                    {t('settings.keyMissingText')}
                  </p>
                </div>
                <button type="button" className="btn btn--sm" onClick={focusApiKeyField}>
                  {t('settings.goToKey')}
                </button>
              </section>
            ) : null}

            {FEATURE_FLAGS.testTools ? <TestToolsSection testApi={api.test} /> : null}

            <fieldset className="settings__group" disabled={loading}>
              <legend className="settings__legend">{t('settings.connection')}</legend>

              <div className="settings__provider">
                <div>
                  <p className="settings__provider-name">OpenCode Go</p>
                  <p className="field__hint">
                    {t('settings.provider')}: {providerId}
                  </p>
                </div>
                <span className="chip chip--accent">OpenAI-compatible</span>
              </div>

              <div className="settings__grid">
                <div className="field field--full">
                  <label className="field__label" htmlFor="settings-base-url">
                    {t('settings.baseUrl')}
                  </label>
                  <input
                    ref={baseUrlRef}
                    id="settings-base-url"
                    className="input"
                    type="url"
                    inputMode="url"
                    value={form.baseUrl}
                    onChange={(event) => updateForm('baseUrl', event.target.value)}
                    placeholder={t('settings.baseUrlPlaceholder')}
                    aria-describedby="settings-base-url-hint"
                    spellCheck={false}
                  />
                  <p className="field__hint" id="settings-base-url-hint">
                    {t('settings.baseUrlHint')}
                  </p>
                </div>

                <div className="field field--full">
                  <div className="settings__key-head">
                    <label
                      className="field__label"
                      htmlFor={
                        modelView.showSelect ? 'settings-model-select' : 'settings-model-manual'
                      }
                    >
                      {t('settings.model')}
                    </label>
                    <button
                      type="button"
                      className="btn btn--sm"
                      disabled={modelView.isRefreshing}
                      aria-busy={modelView.isRefreshing}
                      onClick={() => {
                        void refreshModels()
                      }}
                    >
                      {modelView.isRefreshing
                        ? t('settings.models.refreshing')
                        : t('settings.models.refresh')}
                    </button>
                  </div>

                  {modelView.showSelect ? (
                    <select
                      id="settings-model-select"
                      className="select"
                      value={modelView.selectValue}
                      onChange={(event) => {
                        const selection = selectModelOption(event.target.value, form.model)
                        setModelMode(selection.mode)
                        updateForm('model', selection.model)
                      }}
                      aria-describedby="settings-model-status settings-model-error"
                    >
                      {modelView.options.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.isCurrent && !option.fromRemote
                            ? `${option.label} (${t('settings.models.current')})`
                            : option.label}
                        </option>
                      ))}
                      <option value={MANUAL_MODEL_OPTION}>
                        {t('settings.models.manual')}
                      </option>
                    </select>
                  ) : null}

                  {modelView.showManualInput ? (
                    <input
                      id="settings-model-manual"
                      className="input"
                      type="text"
                      value={form.model}
                      onChange={(event) => {
                        setModelMode('manual')
                        updateForm('model', event.target.value)
                      }}
                      placeholder={t('settings.modelPlaceholder')}
                      spellCheck={false}
                      aria-label={t('settings.models.manual')}
                      aria-describedby="settings-model-status settings-model-error"
                    />
                  ) : null}

                  <p className="field__hint" id="settings-model-status">
                    {modelView.mode === 'manual'
                      ? `${modelListMessage} ${t('settings.models.manualHint')}`
                      : modelListMessage}
                  </p>
                  <p className="field__error" id="settings-model-error" role="alert">
                    {modelListError ?? ''}
                  </p>
                </div>

                <div className="field field--full">
                  <div className="settings__key-head">
                    <label className="field__label" htmlFor="settings-api-key">
                      {t('settings.apiKey')}
                    </label>
                    <button
                      type="button"
                      className="btn btn--sm settings__key-import"
                      disabled={disabled}
                      aria-busy={importing}
                      onClick={() => {
                        void handleImportOpenCodeKey()
                      }}
                    >
                      {importing ? t('settings.importingButton') : t('settings.importButton')}
                    </button>
                  </div>
                  <input
                    ref={apiKeyRef}
                    id="settings-api-key"
                    className={`input${hasKey ? '' : ' settings__key-input--missing'}`}
                    type="password"
                    name="apiKey"
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    placeholder={
                      hasKey
                        ? t('settings.apiKeyReplacePlaceholder')
                        : t('settings.apiKeyPlaceholder')
                    }
                    autoComplete="new-password"
                    spellCheck={false}
                    aria-describedby="settings-api-key-status settings-api-key-import-hint settings-api-key-hint"
                  />
                  <p
                    className={`field__hint${hasKey ? ' field__hint--good' : ' field__hint--bad'}`}
                    id="settings-api-key-status"
                  >
                    {hasKey ? t('settings.keyStored') : t('settings.keyMissingHint')}
                  </p>
                  <p className="field__hint" id="settings-api-key-import-hint">
                    {t('settings.importHint')}
                  </p>
                  <p className="field__hint" id="settings-api-key-hint">
                    {t('settings.keyClearHint')}
                  </p>
                </div>
              </div>
            </fieldset>

            {health !== null ? (
              <section className="settings__health" aria-labelledby="settings-health-title">
                <div className="settings__health-head">
                  <h3 className="settings__health-title" id="settings-health-title">
                    {t('settings.healthTitle')}
                  </h3>
                  <span className={`chip ${health.ok ? 'chip--success' : 'chip--danger'}`}>
                    {health.ok ? t('settings.healthSuccess') : t('settings.healthError')}
                  </span>
                </div>
                <dl className="settings__health-grid">
                  <div className="settings__health-item">
                    <dt>{t('settings.healthStatus')}</dt>
                    <dd>
                      {health.ok ? t('settings.healthOnline') : t('settings.healthOffline')}
                    </dd>
                  </div>
                  <div className="settings__health-item">
                    <dt>{t('settings.model')}</dt>
                    <dd>{health.model ?? (form.model.trim().length > 0 ? form.model.trim() : '—')}</dd>
                  </div>
                  <div className="settings__health-item">
                    <dt>{t('settings.latency')}</dt>
                    <dd>
                      {health.latencyMs !== undefined
                        ? t('settings.latencyValue', { ms: health.latencyMs })
                        : '—'}
                    </dd>
                  </div>
                  <div className="settings__health-item settings__health-item--wide">
                    <dt>{health.ok ? t('settings.healthMessage') : t('common.error')}</dt>
                    <dd className={health.ok ? undefined : 'settings__health-error'}>
                      {health.message.length > 0 ? health.message : '—'}
                    </dd>
                  </div>
                </dl>
              </section>
            ) : null}

            <fieldset className="settings__group" disabled={loading}>
              <legend className="settings__legend">{t('settings.generation')}</legend>
              <div className="settings__grid settings__grid--three">
                <div className="field">
                  <label className="field__label" htmlFor="settings-temperature">
                    {t('settings.temperature')}
                  </label>
                  <input
                    id="settings-temperature"
                    className="input"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={2}
                    step={0.1}
                    value={form.temperature}
                    onChange={(event) => updateForm('temperature', event.target.value)}
                  />
                  <p className="field__hint">0–2</p>
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="settings-max-tokens">
                    {t('settings.maxTokens')}
                  </label>
                  <input
                    id="settings-max-tokens"
                    className="input"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={8192}
                    step={1}
                    value={form.maxTokens}
                    onChange={(event) => updateForm('maxTokens', event.target.value)}
                  />
                  <p className="field__hint">1–8192</p>
                </div>

              </div>
            </fieldset>

            <fieldset className="settings__group" disabled={loading}>
              <legend className="settings__legend">{t('settings.headers')}</legend>
              <div className="field field--full">
                <label className="field__label" htmlFor="settings-headers">
                  {t('settings.headers')}
                </label>
                <textarea
                  id="settings-headers"
                  className="textarea"
                  value={form.headersText}
                  onChange={(event) => updateForm('headersText', event.target.value)}
                  onBlur={() => setHeadersTouched(true)}
                  aria-invalid={headersError !== null}
                  aria-describedby="settings-headers-hint settings-headers-error"
                  spellCheck={false}
                  rows={5}
                  placeholder={t('settings.headersPlaceholder')}
                />
                <p className="field__hint" id="settings-headers-hint">
                  {t('settings.headersHint')}
                </p>
                <p className="field__error" id="settings-headers-error" role="alert">
                  {headersError ?? ''}
                </p>
              </div>
            </fieldset>

            <fieldset className="settings__group" disabled={loading}>
              <legend className="settings__legend">{t('settings.experimental')}</legend>
              <div className="settings__toggle">
                <div className="settings__toggle-text">
                  <span className="settings__toggle-label" id="settings-network-label">
                    {t('settings.network')}
                  </span>
                  <p className="field__hint" id="settings-network-hint">
                    {networkAvailable
                      ? t('settings.networkEnabledHint')
                      : t('settings.networkDisabled')}
                  </p>
                </div>
                <label className="settings__switch">
                  <input
                    type="checkbox"
                    className="settings__switch-input"
                    checked={networkEnabled}
                    disabled={!networkAvailable || disabled}
                    onChange={(event) => setNetworkEnabled(event.target.checked)}
                    aria-labelledby="settings-network-label"
                    aria-describedby="settings-network-hint settings-network-note"
                  />
                  <span className="settings__switch-track" aria-hidden="true">
                    <span className="settings__switch-thumb" />
                  </span>
                </label>
              </div>
              <p className="settings__network-note" id="settings-network-note">
                <span className={`chip ${networkAvailable ? 'chip--success' : 'chip--warning'}`}>
                  {networkAvailable ? t('settings.flagOn') : t('settings.flagOff')}
                </span>
                <span>
                  {networkAvailable
                    ? t('settings.networkOnNote')
                    : t('settings.networkOffNote')}
                </span>
              </p>
            </fieldset>
          </div>

          <div className="settings__footer">
            <p
              className={`settings__status${
                status === null ? '' : ` settings__status--${status.tone}`
              }`}
              role={status?.tone === 'error' ? 'alert' : 'status'}
              aria-live="polite"
              aria-atomic="true"
            >
              {status?.text ?? t('settings.changesHint')}
            </p>

            <div className="settings__footer-actions">
              <button
                ref={testButtonRef}
                type="button"
                className="btn"
                disabled={disabled}
                onClick={() => {
                  void handleTest()
                }}
              >
                {testing ? t('settings.testing') : t('settings.test')}
              </button>
              <button ref={saveButtonRef} type="submit" className="btn btn--primary" disabled={disabled}>
                {saving ? t('action.saving') : t('settings.save')}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}
