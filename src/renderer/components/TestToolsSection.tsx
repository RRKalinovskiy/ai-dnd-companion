import { useEffect, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactElement } from 'react'

import type { GameIntent } from '@shared/contracts'
import type { TestSessionApi } from '@shared/ipc'
import {
  TEST_MERCHANTS,
  TEST_SCENARIOS,
  type TestMerchantId,
  type TestScenarioId,
  type TestSessionState
} from '@shared/testHarness'

import { useI18n } from '../../i18n'
import type { TranslationParams } from '../../i18n'
import CombatWindow from './CombatWindow'
import { formatCp } from './tradeWindowModel'

import './SettingsPanel.css'

type Translate = (key: string, params?: TranslationParams) => string

interface TestToolsSectionProps {
  /** Present only in dev/QA builds with `FEATURE_FLAGS.testTools`. */
  testApi: TestSessionApi | undefined
}

type TestBusy = 'combat' | 'trade' | 'dispatch' | 'reset' | 'close' | null

const TEST_MERCHANT_ID: TestMerchantId = 'merchant-mirta'

const SCENARIO_LABEL_KEYS: Record<TestScenarioId, string> = {
  'goblin-ambush': 'testTools.scenario.goblinAmbush',
  'crown-hall': 'testTools.scenario.crownHall',
  'wolf-pack': 'testTools.scenario.wolfPack'
}

const MERCHANT_LABEL_KEYS: Record<TestMerchantId, string> = {
  'merchant-mirta': 'testTools.merchant.mirta'
}

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    const message = error.message.replace(/\s+/g, ' ').trim()
    if (message.length > 0 && message.length <= 300) {
      return message
    }
  }
  return fallback
}

function statusText(state: TestSessionState | null, t: Translate): string {
  if (state === null || state.status === 'idle') {
    return t('testTools.statusIdle')
  }
  if (state.kind === 'combat') {
    const scenario = TEST_SCENARIOS.find((candidate) => candidate.id === state.scenarioId)
    const label =
      scenario === undefined
        ? state.scenarioId ?? '—'
        : t(SCENARIO_LABEL_KEYS[scenario.id])
    return t('testTools.statusCombat', { scenario: label })
  }
  return t('testTools.statusTrade')
}

/**
 * Settings-only sandbox controls (freeze §5.2; V0 plan 7.2).
 *
 * The section never calls `game:dispatch`, `ai:*` or storage. Combat goes
 * through `test:dispatch` into the main clone; trade is preview-only. The
 * component is not mounted at all when the build flag is off.
 */
export function TestToolsSection({ testApi }: TestToolsSectionProps): ReactElement {
  const { t } = useI18n()
  const [scenarioId, setScenarioId] = useState<TestScenarioId>('goblin-ambush')
  const [state, setState] = useState<TestSessionState | null>(null)
  const [busy, setBusy] = useState<TestBusy>(null)
  const [error, setError] = useState<string | null>(null)
  const [combatOpen, setCombatOpen] = useState(false)

  // Settings is the only entry point. Leaving it discards an unfinished
  // sandbox so a later visit never inherits a hidden session id.
  useEffect(() => {
    if (testApi === undefined) return undefined
    return () => {
      void testApi.close({}).catch(() => undefined)
    }
  }, [testApi])

  const ready = state?.status === 'ready'
  const combat = ready && state.kind === 'combat' ? state.combat : null
  const preview = ready && state.kind === 'trade' ? state.tradePreview : null
  const disabled = busy !== null

  async function run(kind: TestBusy, action: () => Promise<TestSessionState>): Promise<void> {
    setBusy(kind)
    setError(null)
    try {
      const next = await action()
      setState(next)
      if (next.kind === 'combat' && next.combat !== null) {
        setCombatOpen(true)
      }
    } catch (caught: unknown) {
      setError(describeError(caught, t('testTools.operationError')))
    } finally {
      setBusy(null)
    }
  }

  function handleStartCombat(): void {
    if (testApi === undefined || disabled || ready) return
    void run('combat', () => testApi.startCombat({ scenarioId }))
  }

  function handleStartTrade(): void {
    if (testApi === undefined || disabled || ready) return
    setCombatOpen(false)
    void run('trade', () => testApi.startTrade({ merchantId: TEST_MERCHANT_ID }))
  }

  function handleReset(): void {
    if (testApi === undefined || disabled) return
    setCombatOpen(false)
    void run('reset', () =>
      testApi.reset(state?.sessionId === undefined || state?.sessionId === null
        ? {}
        : { sessionId: state.sessionId })
    )
  }

  function handleCloseTest(): void {
    if (testApi === undefined || disabled) return
    setCombatOpen(false)
    void run('close', () =>
      testApi.close(state?.sessionId === undefined || state?.sessionId === null
        ? {}
        : { sessionId: state.sessionId })
    )
  }

  function dispatchCombat(intent: GameIntent): void {
    if (testApi === undefined || state === null || state.sessionId === null || disabled) return
    const sessionId = state.sessionId
    void run('dispatch', () => testApi.dispatch({ sessionId, intent }))
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLFieldSetElement>): void {
    // Enter inside the sandbox controls must never submit the AI settings form.
    if (event.key !== 'Enter') return
    const target = event.target
    if (target instanceof HTMLElement && target.tagName !== 'BUTTON') {
      event.preventDefault()
    }
  }

  return (
    <fieldset
      className="settings__group settings__tests"
      aria-busy={disabled || undefined}
      onKeyDown={handleKeyDown}
    >
      <legend className="settings__legend">{t('testTools.title')}</legend>

      <div className="settings__tests-head">
        <div>
          <p className="settings__tests-title">{t('testTools.sandboxTitle')}</p>
          <p className="field__hint">{t('testTools.sandboxHint')}</p>
        </div>
        <span className="chip chip--warning">{t('testTools.sandboxBadge')}</span>
      </div>

      {testApi === undefined ? (
        <p className="settings__tests-error" role="alert">
          {t('testTools.unavailableBefore')} <code>testTools</code>
          {t('testTools.unavailableAfter')}
        </p>
      ) : (
        <>
          <div className="settings__tests-grid">
            <div className="field">
              <label className="field__label" htmlFor="settings-test-scenario">
                {t('testTools.scenario')}
              </label>
              <select
                id="settings-test-scenario"
                className="select"
                value={scenarioId}
                disabled={disabled || ready}
                onChange={(event) => setScenarioId(event.target.value as TestScenarioId)}
              >
                {TEST_SCENARIOS.map((scenario) => (
                  <option key={scenario.id} value={scenario.id}>
                    {t(SCENARIO_LABEL_KEYS[scenario.id])}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <span className="field__label">{t('testTools.merchant')}</span>
              <p className="settings__tests-value">
                {TEST_MERCHANTS[0] === undefined
                  ? t('testTools.merchant.mirta')
                  : t(MERCHANT_LABEL_KEYS[TEST_MERCHANTS[0].id])}
              </p>
              <p className="field__hint">{t('testTools.previewHint')}</p>
            </div>
          </div>

          <div className="settings__tests-actions">
            <button
              type="button"
              className="btn"
              disabled={disabled || ready}
              aria-busy={busy === 'combat'}
              onClick={handleStartCombat}
            >
              {busy === 'combat' ? t('testTools.opening') : t('testTools.startCombat')}
            </button>
            <button
              type="button"
              className="btn"
              disabled={disabled || ready}
              aria-busy={busy === 'trade'}
              onClick={handleStartTrade}
            >
              {busy === 'trade' ? t('testTools.opening') : t('testTools.startTrade')}
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={disabled || !ready}
              aria-busy={busy === 'reset'}
              onClick={handleReset}
            >
              {busy === 'reset' ? t('testTools.resetting') : t('testTools.reset')}
            </button>
          </div>

          <p
            className={`settings__tests-status${error === null ? '' : ' settings__tests-error'}`}
            role={error === null ? 'status' : 'alert'}
            aria-live="polite"
            aria-atomic="true"
          >
            {error ?? statusText(state, t)}
          </p>

          {state?.sessionId !== null && state?.sessionId !== undefined ? (
            <p className="settings__tests-session">
              {t('testTools.session')} <code>{state.sessionId}</code>
              {state.dirty ? ` · ${t('testTools.dirty')}` : ''}
            </p>
          ) : null}

          {preview !== null ? (
            <div className="settings__tests-preview">
              <p className="settings__tests-preview-head">
                <strong>{preview.shopName}</strong> · {preview.name}
              </p>
              <p className="field__hint">
                {t('testTools.wallet', { amount: formatCp(preview.walletCp) })}
              </p>
              <ul className="settings__tests-goods" aria-label={t('testTools.goods')}>
                {preview.goods.map((good) => (
                  <li key={good.itemId}>
                    <span>{good.name}</span>
                    <span>
                      {t('testTools.goodLine', {
                        qty: good.qty,
                        buy: formatCp(good.buyUnitCp),
                        sell: formatCp(good.sellUnitCp)
                      })}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="settings__tests-note" role="note">
                {t('testTools.previewNote')}
              </p>
            </div>
          ) : null}

          {combat !== null && combatOpen ? (
            <CombatWindow
              mode="test"
              combat={combat}
              busy={disabled}
              error={error}
              onBegin={() => dispatchCombat({ type: 'combat.begin' })}
              onMove={(combatantId, to) =>
                dispatchCombat({ type: 'combat.move', combatantId, to })
              }
              onAttack={(actorId, targetId) =>
                dispatchCombat({ type: 'combat.attack', actorId, targetId })
              }
              onNextTurn={() => dispatchCombat({ type: 'combat.next-turn' })}
              onEnd={() => dispatchCombat({ type: 'combat.end' })}
              onClose={handleCloseTest}
            />
          ) : null}
        </>
      )}
    </fieldset>
  )
}

export default TestToolsSection
