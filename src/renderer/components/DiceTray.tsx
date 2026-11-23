import { useEffect, useId, useRef, useState } from 'react'
import type {
  ChangeEvent,
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactElement
} from 'react'
import { buildDiceExpression, DICE_SIDES } from '@core/diceExpression'
import type { DiceSides } from '@core/diceExpression'
import type { DiceMode, DiceRollResult } from '@shared/contracts'
import { useI18n } from '../../i18n'
import type { Locale, TranslationParams } from '../../i18n'
import { pluralRu } from '../../i18n/translator'
import { useDice } from '../hooks/useGame'
import '../styles/dice.css'

type Translate = (key: string, params?: TranslationParams) => string

export type DiceTrayVariant = 'inline' | 'modal'

export interface DiceTrayProps {
  /**
   * `inline` keeps the builder in the page flow. `modal` adds dialog semantics
   * and a close button; the surrounding backdrop is the host's responsibility.
   */
  variant?: DiceTrayVariant
  onClose?: () => void
}

type DiceCounts = Record<DiceSides, number>

interface DisplayDie {
  sides: number
  value: number
  kept: boolean
}

const DICE_MODES: readonly DiceMode[] = ['normal', 'advantage', 'disadvantage']

const MODE_KEYS: Record<DiceMode, string> = {
  normal: 'dice.mode.normal',
  advantage: 'dice.mode.advantage',
  disadvantage: 'dice.mode.disadvantage'
}

const MODE_BUTTON_KEYS: Record<DiceMode, string> = {
  normal: 'dice.modeButton.normal',
  advantage: 'dice.modeButton.advantage',
  disadvantage: 'dice.modeButton.disadvantage'
}

const MAX_DICE_PER_TYPE = 20
const MAX_TOTAL_DICE = 30
const MAX_MODIFIER = 99
const PIP_LIMIT = 16
const HISTORY_LIMIT = 6

const EMPTY_COUNTS: DiceCounts = {
  2: 0,
  4: 0,
  6: 0,
  8: 0,
  10: 0,
  12: 0,
  20: 0,
  100: 0
}

function clampModifier(value: number): number {
  return Math.max(-MAX_MODIFIER, Math.min(MAX_MODIFIER, value))
}

/** Keeps a partially typed `-` or `+` in the field without inventing a value. */
function sanitizeModifierInput(raw: string): string {
  const normalized = raw.replace(/[^\d+-]/g, '')
  if (normalized === '' || normalized === '-' || normalized === '+') return normalized

  const sign = normalized.startsWith('-') ? '-' : normalized.startsWith('+') ? '+' : ''
  const digits = normalized.replace(/[^\d]/g, '').slice(0, 3)
  if (digits === '') return sign
  return `${sign}${Math.min(Number.parseInt(digits, 10), MAX_MODIFIER)}`
}

function parseModifier(draft: string): number {
  const parsed = Number.parseInt(draft, 10)
  if (!Number.isFinite(parsed)) return 0
  return clampModifier(parsed)
}

function totalDice(counts: DiceCounts): number {
  return DICE_SIDES.reduce((sum, sides) => sum + counts[sides], 0)
}

/** Advantage/disadvantage is meaningful only for exactly one d20. */
function isSingleD20(counts: DiceCounts): boolean {
  return counts[20] === 1 && totalDice(counts) === 1
}

function formatModifier(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`
}

/** Delegates canonical formatting and validation to B1's pure builder. */
function buildExpression(counts: DiceCounts, modifier: number): string {
  const terms = DICE_SIDES.filter((sides) => counts[sides] > 0).map((sides) => ({
    count: counts[sides],
    sides
  }))
  if (terms.length === 0) return ''
  try {
    return buildDiceExpression(terms, modifier)
  } catch {
    return ''
  }
}

function diceRange(counts: DiceCounts, modifier: number): string {
  const minimum = totalDice(counts) + modifier
  const maximum =
    DICE_SIDES.reduce((sum, sides) => sum + counts[sides] * sides, 0) + modifier
  return `${minimum}–${maximum}`
}

function diceCountLabel(count: number, t: Translate, locale: Locale): string {
  if (locale === 'en') {
    return t('dice.count.other', { count })
  }
  return pluralRu(
    count,
    t('dice.count.one', { count }),
    t('dice.count.few', { count }),
    t('dice.count.many', { count })
  )
}

/** Marks which dice the host kept; animation never decides this. */
function describeDice(roll: DiceRollResult): DisplayDie[] {
  const remaining = [...roll.kept]
  return roll.rolls.map((die) => {
    const index = remaining.indexOf(die.value)
    if (index === -1) {
      return { ...die, kept: false }
    }
    remaining.splice(index, 1)
    return { ...die, kept: true }
  })
}

function formatTime(value: string, locale: Locale): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleTimeString(locale === 'en' ? 'en-US' : 'ru-RU', {
    hour: '2-digit',
    minute: '2-digit'
  })
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const handleChange = (event: MediaQueryListEvent): void => {
      setReduced(event.matches)
    }
    setReduced(query.matches)
    query.addEventListener('change', handleChange)
    return () => {
      query.removeEventListener('change', handleChange)
    }
  }, [])

  return reduced
}

export function DiceTray({ variant = 'inline', onClose }: DiceTrayProps): ReactElement {
  const { t, locale } = useI18n()
  const headingId = useId()
  const modifierInputId = useId()
  const modifierHintId = useId()
  const pickerLabelId = useId()
  const modeLabelId = useId()
  const historyHeadingId = useId()

  const [counts, setCounts] = useState<DiceCounts>({ ...EMPTY_COUNTS })
  const [modifierDraft, setModifierDraft] = useState<string>('0')
  const [mode, setMode] = useState<DiceMode>('normal')
  const [pending, setPending] = useState<boolean>(false)
  const [revealedRoll, setRevealedRoll] = useState<DiceRollResult | null>(null)
  const [failed, setFailed] = useState<boolean>(false)

  const reducedMotion = usePrefersReducedMotion()
  const { lastRoll, history, isRolling, error, rollDice } = useDice()
  const mountedRef = useRef<boolean>(true)
  const rollingRef = useRef<boolean>(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const modifier = parseModifier(modifierDraft)
  const selectedDice = totalDice(counts)
  const hasDice = selectedDice > 0
  const expression = hasDice ? buildExpression(counts, modifier) : ''
  const modeAvailable = isSingleD20(counts)
  const busy = pending || isRolling
  const canRoll = expression.length > 0 && !busy
  const hasBuild = hasDice || modifier !== 0 || mode !== 'normal'
  const recentHistory = history.slice(0, HISTORY_LIMIT)

  function updateCounts(next: DiceCounts): void {
    setCounts(next)
    if (mode !== 'normal' && !isSingleD20(next)) {
      setMode('normal')
    }
  }

  function changeCount(sides: DiceSides, delta: number): void {
    if (delta > 0 && selectedDice >= MAX_TOTAL_DICE) return
    const nextValue = Math.max(
      0,
      Math.min(MAX_DICE_PER_TYPE, counts[sides] + delta)
    )
    if (nextValue === counts[sides]) return
    updateCounts({ ...counts, [sides]: nextValue })
  }

  function resetBuild(): void {
    setCounts({ ...EMPTY_COUNTS })
    setModifierDraft('0')
    setMode('normal')
    setFailed(false)
  }

  function changeModifier(next: number): void {
    setModifierDraft(String(clampModifier(next)))
  }

  function handleModifierChange(event: ChangeEvent<HTMLInputElement>): void {
    setModifierDraft(sanitizeModifierInput(event.target.value))
  }

  function handleModifierBlur(): void {
    setModifierDraft(String(parseModifier(modifierDraft)))
  }

  async function performRoll(): Promise<void> {
    if (!canRoll || rollingRef.current) return

    rollingRef.current = true
    setFailed(false)
    setPending(true)

    try {
      const result = await rollDice({
        expression,
        mode: modeAvailable ? mode : 'normal',
        reason: t('dice.builderReason')
      })

      if (!mountedRef.current) return
      if (!result) {
        setFailed(true)
        return
      }

      // The host result is rendered immediately. Any motion below is purely
      // cosmetic and must never delay or invent the numbers.
      setRevealedRoll(result)
    } catch {
      if (mountedRef.current) setFailed(true)
    } finally {
      rollingRef.current = false
      if (mountedRef.current) setPending(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    void performRoll()
  }

  function handleTrayKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    if (variant !== 'modal' || !onClose) return
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    }
  }

  const isModal = variant === 'modal'
  const shownRoll = revealedRoll ?? lastRoll
  const displayDice = shownRoll ? describeDice(shownRoll) : []
  const droppedDice = displayDice.filter((die) => !die.kept)
  const showPips = displayDice.length <= PIP_LIMIT

  return (
    <section
      className={`dice-tray dice-tray--${variant}`}
      role={isModal ? 'dialog' : undefined}
      aria-modal={isModal ? true : undefined}
      aria-labelledby={headingId}
      onKeyDown={handleTrayKeyDown}
    >
      <header className="dice-tray__header">
        <div className="dice-tray__heading">
          <h2 className="dice-tray__title" id={headingId}>
            {t('dice.title')}
          </h2>
          <p className="dice-tray__subtitle">{t('dice.subtitle')}</p>
        </div>
        <div className="dice-tray__header-actions">
          <span
            className={`dice-tray__badge${selectedDice === 0 ? ' dice-tray__badge--empty' : ''}`}
            title={t('dice.countBadgeTitle')}
            aria-label={t('dice.countBadgeAria', { count: selectedDice })}
          >
            {selectedDice}
          </span>
          {isModal && onClose ? (
            <button
              type="button"
              className="dice-tray__close"
              aria-label={t('dice.close')}
              title={t('action.close')}
              onClick={onClose}
            >
              <span aria-hidden="true">×</span>
            </button>
          ) : null}
        </div>
      </header>

      <form
        className="dice-builder"
        aria-label={t('dice.builderAria')}
        onSubmit={handleSubmit}
      >
        <div className="dice-picker">
          <div className="dice-picker__head">
            <span className="dice-picker__legend" id={pickerLabelId}>
              {t('dice.diceLabel')}
            </span>
            <button
              type="button"
              className="dice-picker__reset"
              disabled={!hasBuild}
              onClick={resetBuild}
            >
              {t('dice.reset')}
            </button>
          </div>

          <div className="dice-picker__grid" role="group" aria-labelledby={pickerLabelId}>
            {DICE_SIDES.map((sides) => {
              const count = counts[sides]
              const atTypeLimit = count >= MAX_DICE_PER_TYPE
              const atTotalLimit = selectedDice >= MAX_TOTAL_DICE
              const canAdd = !atTypeLimit && !atTotalLimit
              const limitTitle = atTypeLimit
                ? t('dice.limitType', { count: MAX_DICE_PER_TYPE })
                : atTotalLimit
                  ? t('dice.limitTotal', { count: MAX_TOTAL_DICE })
                  : undefined

              return (
                <div
                  key={sides}
                  className={`dice-tile${count > 0 ? ' dice-tile--active' : ''}`}
                  role="group"
                  aria-label={`d${sides}: ${count}`}
                >
                  <button
                    type="button"
                    className="dice-tile__face"
                    title={canAdd ? t('dice.add', { sides }) : limitTitle}
                    aria-label={t('dice.add', { sides })}
                    disabled={!canAdd}
                    onClick={() => changeCount(sides, 1)}
                  >
                    <span aria-hidden="true">d{sides}</span>
                  </button>

                  <div className="dice-tile__stepper">
                    <button
                      type="button"
                      className="dice-step"
                      aria-label={t('dice.remove', { sides })}
                      disabled={count === 0}
                      onClick={() => changeCount(sides, -1)}
                    >
                      <span aria-hidden="true">−</span>
                    </button>
                    <span className="dice-tile__count" aria-hidden="true">
                      {count}
                    </span>
                    <button
                      type="button"
                      className="dice-step"
                      title={limitTitle}
                      aria-label={t('dice.addMore', { sides })}
                      disabled={!canAdd}
                      onClick={() => changeCount(sides, 1)}
                    >
                      <span aria-hidden="true">+</span>
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="dice-builder__controls">
          <div className="dice-field">
            <label className="dice-field__label" htmlFor={modifierInputId}>
              {t('dice.modifier')}
            </label>
            <div className="dice-field__stepper">
              <button
                type="button"
                className="dice-field__button"
                aria-label={t('dice.modifierDecrease')}
                disabled={modifier <= -MAX_MODIFIER}
                onClick={() => changeModifier(modifier - 1)}
              >
                <span aria-hidden="true">−</span>
              </button>
              <input
                id={modifierInputId}
                className="dice-field__input"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                value={modifierDraft}
                aria-describedby={modifierHintId}
                onChange={handleModifierChange}
                onBlur={handleModifierBlur}
              />
              <button
                type="button"
                className="dice-field__button"
                aria-label={t('dice.modifierIncrease')}
                disabled={modifier >= MAX_MODIFIER}
                onClick={() => changeModifier(modifier + 1)}
              >
                <span aria-hidden="true">+</span>
              </button>
            </div>
            <span className="sr-only" id={modifierHintId}>
              {t('dice.modifierHint', { max: MAX_MODIFIER })}
            </span>
          </div>

          <div className="dice-field">
            <span className="dice-field__label" id={modeLabelId}>
              {t('dice.mode')}
            </span>
            <div className="dice-modes" role="group" aria-labelledby={modeLabelId}>
              {DICE_MODES.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`dice-mode${mode === value ? ' dice-mode--active' : ''}`}
                  aria-pressed={mode === value}
                  aria-label={t(MODE_KEYS[value])}
                  title={
                    value !== 'normal' && !modeAvailable
                      ? t('dice.modeSingleOnly')
                      : t(MODE_KEYS[value])
                  }
                  disabled={value !== 'normal' && !modeAvailable}
                  onClick={() => setMode(value)}
                >
                  {t(MODE_BUTTON_KEYS[value])}
                </button>
              ))}
            </div>
            <p className="dice-mode-hint">
              {modeAvailable
                ? t('dice.modeHintAvailable')
                : t('dice.modeHintUnavailable')}
            </p>
          </div>
        </div>

        <div className="dice-submit">
          <div
            className={`dice-preview${hasDice ? '' : ' dice-preview--empty'}`}
            title={
              hasDice
                ? t('dice.previewTitle', { expression })
                : undefined
            }
          >
            <span className="dice-preview__label">{t('dice.expression')}</span>
            <code className="dice-preview__expression">
              {hasDice ? expression : t('dice.previewEmpty')}
            </code>
            <span className="dice-preview__meta">
              {hasDice
                ? t('dice.previewMeta', {
                    count: diceCountLabel(selectedDice, t, locale),
                    range: diceRange(counts, modifier)
                  })
                : t('dice.previewHint')}
            </span>
          </div>

          <button
            type="submit"
            className="dice-roll"
            disabled={!canRoll}
            aria-busy={busy}
            aria-label={
              hasDice ? t('dice.rollAria', { expression }) : t('dice.roll')
            }
          >
            {busy ? t('dice.rolling') : t('dice.roll')}
          </button>
        </div>
      </form>

      <div
        className="dice-result"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-busy={busy}
        aria-label={t('dice.resultAria')}
      >
        {shownRoll ? (
          <article key={shownRoll.id} className="dice-result__card">
            <div className="dice-result__total">
              <span className="dice-result__total-label">{t('dice.total')}</span>
              <strong>{shownRoll.total}</strong>
            </div>

            <div className="dice-result__details">
              <p className="dice-result__expression">
                <code>{shownRoll.expression}</code>
                <span className="dice-chip">{t(MODE_KEYS[shownRoll.mode])}</span>
                {shownRoll.modifier !== 0 ? (
                  <span className="dice-chip dice-chip--muted">
                    {t('dice.modifierToTotal', {
                      value: formatModifier(shownRoll.modifier)
                    })}
                  </span>
                ) : null}
              </p>

              {showPips ? (
                <ul className="dice-result__dice" aria-hidden="true">
                  {displayDice.map((die, index) => (
                    <li
                      key={`${die.sides}-${die.value}-${index}`}
                      className={`dice-pip${die.kept ? ' dice-pip--kept' : ' dice-pip--dropped'}`}
                      title={die.kept ? t('dice.kept') : t('dice.dropped')}
                      style={
                        reducedMotion
                          ? undefined
                          : { animationDelay: `${Math.min(index, 10) * 24}ms` }
                      }
                    >
                      <span>{die.value}</span>
                      <small>d{die.sides}</small>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="dice-result__kept-list">
                  {t('dice.keptList', { list: shownRoll.kept.join(', ') })}
                </p>
              )}

              {droppedDice.length > 0 ? (
                <p className="dice-result__kept">
                  {t('dice.droppedList', {
                    list: droppedDice.map((die) => die.value).join(', ')
                  })}
                </p>
              ) : null}

              <p className="sr-only">
                {t('dice.srSummary', {
                  total: shownRoll.total,
                  expression: shownRoll.expression,
                  mode: t(MODE_KEYS[shownRoll.mode]),
                  kept:
                    shownRoll.kept.length > 0
                      ? shownRoll.kept.join(', ')
                      : t('dice.nothing'),
                  modifier:
                    shownRoll.modifier !== 0
                      ? t('dice.srModifier', {
                          value: formatModifier(shownRoll.modifier)
                        })
                      : ''
                })}
              </p>
            </div>
          </article>
        ) : (
          <p className="dice-result__placeholder">
            {busy ? t('dice.inFlight') : t('dice.resultPlaceholder')}
          </p>
        )}
      </div>

      {failed ? (
        <p className="dice-error" role="alert">
          {error ?? t('dice.rollError')}
        </p>
      ) : null}

      <section className="dice-history" aria-labelledby={historyHeadingId}>
        <div className="dice-history__head">
          <h3 className="dice-history__title" id={historyHeadingId}>
            {t('dice.recentHistory')}
          </h3>
          {history.length > 0 ? (
            <span className="dice-history__count">{history.length}</span>
          ) : null}
        </div>

        {recentHistory.length === 0 ? (
          <p className="dice-history__empty">{t('dice.historyEmpty')}</p>
        ) : (
          <ol
            className="dice-history__list"
            tabIndex={0}
            aria-label={t('dice.historyAria')}
          >
            {recentHistory.map((roll) => (
              <li className="dice-history__row" key={roll.id}>
                <div className="dice-history__top">
                  <code className="dice-history__expression" title={roll.expression}>
                    {roll.expression}
                  </code>
                  <span className="dice-history__mode">
                    {t(MODE_BUTTON_KEYS[roll.mode])}
                  </span>
                  <strong className="dice-history__total">{roll.total}</strong>
                  <time className="dice-history__time" dateTime={roll.timestamp}>
                    {formatTime(roll.timestamp, locale)}
                  </time>
                </div>
                <p
                  className="dice-history__kept"
                  title={t('dice.historyKeptTitle', {
                    list: roll.kept.join(', ')
                  })}
                >
                  {t('dice.keptList', {
                    list: roll.kept.length > 0 ? roll.kept.join(', ') : '—'
                  })}
                  {roll.modifier !== 0
                    ? t('dice.historyModifier', {
                        value: formatModifier(roll.modifier)
                      })
                    : ''}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </section>
  )
}

export default DiceTray
