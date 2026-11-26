import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  ReactElement
} from 'react'
import type { Cell, CombatState, Combatant } from '@shared/contracts'
import { EMPTY_COMBAT_ECONOMY } from '@shared/contracts'

import { useI18n } from '../../i18n'
import { Portrait } from './Portrait'
import { CombatSetup } from './CombatSetup'
import { CombatResultCard } from './CombatResultCard'
import CombatHotbar from './CombatHotbar'
import type { HotbarTab } from './combatHotbarModel'
import { spellAreaCells } from './spellArea'
import type { SpellArea } from './spellArea'
import {
  activeCombatant,
  bossPhaseLabel,
  bossStatus,
  buildTokenMap,
  canMoveToCell,
  cellKey,
  combatantSide,
  combatantSpeed,
  conditionDescription,
  conditionLabel,
  encounterLabel,
  formatRound,
  formatSigned,
  hpMeterFillClass,
  hpPercent,
  initiativeValueLabel,
  isIncapacitating,
  isLiving,
  kindLabel,
  livingEnemies,
  mapLabel,
  movementRemaining,
  sortForInitiative,
  spellLabel,
  statusBadgeClass,
  statusLabel,
  uniqueConditions
} from './combatWindowModel'
import type { BossStatus, CombatTokenView, MoveCheck } from './combatWindowModel'

import './CombatWindow.css'

export type CombatWindowMode = 'game' | 'test'

export interface CombatWindowProps {
  /** `test` renders the sandbox badge; game mode is the real campaign. */
  mode: CombatWindowMode
  /** Overrides the generic test badge, e.g. "Polygon · demo, death disabled". */
  modeLabel?: string
  combat: CombatState
  /** Disables every mutating control while main is resolving an intent. */
  busy?: boolean
  /** Host rejection message; the window stays open and the combat is unchanged. */
  error?: string | null
  /** Optional spell ids for a sandbox console (Polygon). Hidden when omitted. */
  spellChoices?: readonly string[]
  onBegin: () => void
  onMove: (combatantId: string, to: Cell) => void
  onAttack: (actorId: string, targetId: string) => void
  onNextTurn: () => void
  onEnd: () => void
  onClose: () => void
  /** Polygon-only guided cast; the callback routes to `polygon:dispatch`. */
  onCastSpell?: (spellId: string, targetIds: readonly string[]) => void
  /** Optional V1 placeholder; no AI call is made by the result card. */
  onHandoffToAi?: () => void
}

function hpRingStyle(percent: number): CSSProperties {
  return { '--cw-hp': percent } as CSSProperties
}

function focusableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    )
  ).filter(
    (element) =>
      element.tabIndex >= 0 &&
      element.getClientRects().length > 0 &&
      element.closest('[hidden]') === null &&
      element.getAttribute('aria-hidden') !== 'true'
  )
}

interface InitiativeCardProps {
  combatant: Combatant
  status: CombatState['status']
}

function InitiativeCard({ combatant, status }: InitiativeCardProps): ReactElement {
  const { t } = useI18n()
  const side = combatantSide(combatant)
  const percent = hpPercent(combatant.hp)
  const conditions = uniqueConditions(combatant.conditions)
  const down = !isLiving(combatant)
  const timers = combatant.conditionTimers ?? {}
  const sources = combatant.conditionSources ?? {}
  const initiativeText = initiativeValueLabel(combatant, status)
  const conditionNames = conditions
    .map((condition) => conditionLabel(condition))
    .join(', ')

  return (
    <li
      className={`cw-init cw-init--${side}${combatant.isActive ? ' is-active' : ''}${
        down ? ' is-down' : ''
      }`}
      aria-current={combatant.isActive ? 'true' : undefined}
      title={`${t('combat.initiativeCardTitle', {
        name: combatant.name,
        kind: kindLabel(combatant.kind, t),
        hp: t('combat.hpValue', {
          current: combatant.hp.current,
          max: combatant.hp.max
        }),
        ac: t('combat.acValue', { ac: combatant.ac })
      })}${conditions.length > 0 ? ` · ${conditionNames}` : ''}`}
    >
      <div className="cw-init__top">
        <span className="cw-init__side">{kindLabel(combatant.kind, t)}</span>
        <span
          className="cw-init__initiative"
          aria-label={
            status === 'setup'
              ? t('combat.initiativeNotRolled')
              : t('combat.initiativeValue', { value: combatant.initiative })
          }
        >
          {t('combat.initiativeAbbr', { value: initiativeText })}
        </span>
      </div>

      <div className="cw-init__identity">
        <span
          className="cw-init__ring"
          style={hpRingStyle(percent)}
          aria-hidden="true"
        >
          <Portrait
            characterId={combatant.characterId ?? combatant.id}
            name={combatant.name}
            size="sm"
            decorative
          />
        </span>
        <div className="cw-init__text">
          <span className="cw-init__name">{combatant.name}</span>
          <span className="cw-init__stats">
            {combatant.hp.temp > 0
              ? t('combat.hpWithTemp', {
                  current: combatant.hp.current,
                  max: combatant.hp.max,
                  temp: combatant.hp.temp
                })
              : t('combat.hpValue', {
                  current: combatant.hp.current,
                  max: combatant.hp.max
                })}
          </span>
        </div>
      </div>

      <div
        className="meter meter--sm cw-init__meter"
        role="progressbar"
        aria-label={t('combat.hpAria', { name: combatant.name })}
        aria-valuemin={0}
        aria-valuemax={Math.max(1, combatant.hp.max)}
        aria-valuenow={combatant.hp.current}
      >
        <span
          className={hpMeterFillClass(percent)}
          style={{ width: `${percent}%` }}
        />
      </div>

      {conditions.length > 0 ? (
        <ul className="cw-init__conditions" aria-label={t('combat.conditions')}>
          {conditions.map((condition) => (
            <li
              key={condition}
              title={conditionDescription(
                condition,
                timers[condition],
                sources[condition] === undefined
                  ? undefined
                  : spellLabel(sources[condition]),
                t
              )}
            >
              <span>{conditionLabel(condition)}</span>
              {timers[condition] !== undefined ? (
                <span className="cw-init__condition-timer">
                  {t('combat.conditionTimer', { count: timers[condition] })}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {combatant.isActive ? (
        <span className="cw-init__flag">{t('combat.activeNow')}</span>
      ) : null}
    </li>
  )
}

interface MapTokenProps {
  view: CombatTokenView
  active: boolean
  selected: boolean
}

function MapToken({ view, active, selected }: MapTokenProps): ReactElement {
  const { combatant, token } = view
  const percent = hpPercent(combatant.hp)
  const down = !isLiving(combatant)
  const hasConditions = combatant.conditions.length > 0
  const dominated = combatant.conditions.includes('dominated')
  const classes = [
    'cw-token',
    `cw-token--${combatant.kind}`,
    dominated ? 'cw-token--dominated' : '',
    active ? 'is-active' : '',
    selected ? 'is-selected' : '',
    down ? 'is-down' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <span className={classes} style={hpRingStyle(percent)} aria-hidden="true">
      <span className="cw-token__inner">
        <Portrait
          characterId={combatant.characterId ?? combatant.id}
          name={combatant.name}
          size="xs"
          decorative
        />
      </span>
      {hasConditions ? <span className="cw-token__condition" /> : null}
      {down ? <span className="cw-token__down">×</span> : null}
      {token.size > 1 ? (
        <span className="cw-token__size">{token.size}</span>
      ) : null}
    </span>
  )
}

function mapCellLabel(
  cell: Cell,
  occupant: CombatTokenView | undefined,
  selectedTargetId: string | null,
  activeId: string | null,
  moveCheck: MoveCheck | null,
  t: ReturnType<typeof useI18n>['t']
): string {
  const base = t('combat.cellLabel', { x: cell.x + 1, y: cell.y + 1 })
  if (occupant === undefined) {
    if (moveCheck !== null) {
      return t('combat.cellEmptyReason', { cell: base, reason: moveCheck.reason })
    }
    return t('combat.cellEmpty', { cell: base })
  }

  const combatant = occupant.combatant
  const conditions = uniqueConditions(combatant.conditions)
  const conditionText =
    conditions.length > 0
      ? t('combat.cellConditions', {
          conditions: conditions
            .map((condition) => conditionLabel(condition))
            .join(', ')
        })
      : ''
  const selected =
    selectedTargetId === combatant.id ? t('combat.selectedCell') : ''
  const active = activeId === combatant.id ? t('combat.activeNowCell') : ''
  return t('combat.cellOccupied', {
    cell: base,
    name: combatant.name,
    kind: kindLabel(combatant.kind, t),
    hp: t('combat.hpOf', {
      current: combatant.hp.current,
      max: combatant.hp.max
    }),
    conditions: conditionText,
    active,
    selected
  })
}

interface TurnConsoleProps {
  combat: CombatState
  active: Combatant
  targets: readonly Combatant[]
  selectedTarget: Combatant | null
  busy: boolean
  canAttack: boolean
  canAdvance: boolean
  canControlActive: boolean
  canOpenSpells: boolean
  attackTitle: string
  spellChoices?: readonly string[]
  onSelectTarget: (id: string) => void
  onAttack: () => void
  onNextTurn: () => void
  onEnd: () => void
  onOpenSpells: () => void
  onCastSpell?: (spellId: string, targetIds: readonly string[]) => void
}

function TurnConsole({
  combat,
  active,
  targets,
  selectedTarget,
  busy,
  canAttack,
  canAdvance,
  canControlActive,
  canOpenSpells,
  attackTitle,
  spellChoices = [],
  onSelectTarget,
  onAttack,
  onNextTurn,
  onEnd,
  onOpenSpells,
  onCastSpell
}: TurnConsoleProps): ReactElement {
  const { t } = useI18n()
  const headingId = useId()
  const targetSelectId = useId()
  const spellSelectId = useId()
  const conditionsHeadingId = useId()
  const economyHeadingId = useId()
  const [selectedSpellId, setSelectedSpellId] = useState<string>(spellChoices[0] ?? '')

  useEffect(() => {
    if (spellChoices.length === 0) {
      if (selectedSpellId !== '') setSelectedSpellId('')
      return
    }
    if (!spellChoices.includes(selectedSpellId)) {
      setSelectedSpellId(spellChoices[0] ?? '')
    }
  }, [selectedSpellId, spellChoices])

  const side = combatantSide(active)
  const economy = active.economy ?? EMPTY_COMBAT_ECONOMY
  const percent = hpPercent(active.hp)
  const conditions = uniqueConditions(active.conditions)
  const timers = active.conditionTimers ?? {}
  const sources = active.conditionSources ?? {}
  const activeIncapacitated = isIncapacitating(conditions)
  const remainingMovement = movementRemaining(active)
  const speed = combatantSpeed(active)
  const hasAttackBudget =
    economy.attacksRemaining > 0 || !economy.actionUsed
  const concentrationId = active.concentrationSpellId?.trim()
  const concentrationName =
    concentrationId !== undefined && concentrationId.length > 0
      ? spellLabel(concentrationId)
      : null
  const boss = bossStatus(combat)

  const nextTitle = canAdvance
    ? t('combat.nextTurnTitle')
    : t('combat.nextTurnDisabled')

  return (
    <section className="cw-turn" aria-labelledby={headingId}>
      <header className="cw-turn__head">
        <div className="cw-turn__heading">
          <p className="cw-panel__eyebrow">{t('combat.turnNow')}</p>
          <h2 className="cw-turn__name" id={headingId}>
            {active.name}
          </h2>
        </div>
        <span className={`cw-turn__kind cw-turn__kind--${side}`}>
          {kindLabel(active.kind, t)}
        </span>
      </header>

      <div className="cw-turn__identity">
        <span
          className={`cw-turn__ring cw-turn__ring--${side}`}
          style={hpRingStyle(percent)}
          aria-hidden="true"
        >
          <Portrait
            characterId={active.characterId ?? active.id}
            name={active.name}
            size="md"
            decorative
          />
        </span>
        <dl className="cw-turn__stats" aria-label={t('combat.turnStatsAria')}>
          <div className="cw-turn__stat">
            <dt>{t('common.hp')}</dt>
            <dd>
              {active.hp.current}/{active.hp.max}
              {active.hp.temp > 0 ? ` +${active.hp.temp}` : ''}
            </dd>
          </div>
          <div className="cw-turn__stat">
            <dt>{t('common.ac')}</dt>
            <dd>{active.ac}</dd>
          </div>
          <div className="cw-turn__stat">
            <dt>{t('common.speed')}</dt>
            <dd>{t('combat.speedValue', { speed })}</dd>
          </div>
          <div className="cw-turn__stat">
            <dt>{t('common.initiative')}</dt>
            <dd>{formatSigned(active.initiative)}</dd>
          </div>
        </dl>
      </div>

      <div
        className="meter cw-turn__meter"
        role="progressbar"
        aria-label={t('combat.hpAria', { name: active.name })}
        aria-valuemin={0}
        aria-valuemax={Math.max(1, active.hp.max)}
        aria-valuenow={active.hp.current}
      >
        <span className={hpMeterFillClass(percent)} style={{ width: `${percent}%` }} />
      </div>

      <div className="cw-turn__conditions" role="group" aria-labelledby={conditionsHeadingId}>
        <h3 className="cw-turn__subheading" id={conditionsHeadingId}>
          {t('combat.conditions')}
        </h3>
        {conditions.length > 0 ? (
          <ul
            className="cw-condition-list"
            aria-label={t('combat.conditionsAria', { name: active.name })}
          >
            {conditions.map((condition) => (
              <li
                key={condition}
                title={conditionDescription(
                  condition,
                  timers[condition],
                  sources[condition] === undefined
                    ? undefined
                    : spellLabel(sources[condition]),
                  t
                )}
              >
                <span>{conditionLabel(condition)}</span>
                {timers[condition] !== undefined ? (
                  <span className="cw-condition-list__timer">
                    {t('combat.conditionTimer', { count: timers[condition] })}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="cw-turn__empty">{t('combat.conditionsNone')}</p>
        )}
        {activeIncapacitated ? (
          <p className="cw-turn__warning" role="note">
            {t('combat.incapacitatedWarning')}
          </p>
        ) : null}
      </div>

      {concentrationName !== null ? (
        <div
          className="cw-turn__concentration"
          role="group"
          aria-label={t('combat.concentration')}
        >
          <span className="badge badge--warning">{t('combat.concentration')}</span>
          <span>{concentrationName}</span>
        </div>
      ) : null}

      <div className="cw-economy" role="group" aria-labelledby={economyHeadingId}>
        <h3 className="cw-turn__subheading" id={economyHeadingId}>
          {t('combat.economy')}
        </h3>
        <ul
          className="cw-economy__list"
          aria-label={t('combat.economyAria', { name: active.name })}
        >
          <li className={`cw-economy__item${economy.actionUsed ? ' is-used' : ''}`}>
            <span>{t('combat.economy.action')}</span>
            <small>
              {economy.actionUsed
                ? t('combat.economy.used')
                : t('combat.economy.available')}
            </small>
          </li>
          <li
            className={`cw-economy__item${economy.bonusActionUsed ? ' is-used' : ''}`}
          >
            <span>{t('combat.economy.bonus')}</span>
            <small>
              {economy.bonusActionUsed
                ? t('combat.economy.used')
                : t('combat.economy.available')}
            </small>
          </li>
          <li className={`cw-economy__item${economy.reactionUsed ? ' is-used' : ''}`}>
            <span>{t('combat.economy.reaction')}</span>
            <small>
              {economy.reactionUsed
                ? t('combat.economy.used')
                : t('combat.economy.availableF')}
            </small>
          </li>
          <li className={`cw-economy__item${hasAttackBudget ? '' : ' is-used'}`}>
            <span>{t('combat.economy.attacks')}</span>
            <small>
              {!economy.actionUsed
                ? t('combat.economy.availablePlural')
                : economy.attacksRemaining > 0
                  ? t('combat.economy.attacksLeft', {
                      count: economy.attacksRemaining
                    })
                  : t('combat.economy.noneLeft')}
            </small>
          </li>
          <li className="cw-economy__item">
            <span>{t('combat.economy.movement')}</span>
            <small>
              {t('combat.economy.movementValue', {
                remaining: remainingMovement,
                speed
              })}
            </small>
          </li>
        </ul>
      </div>

      {boss !== null ? <BossCard boss={boss} /> : null}

      {active.kind === 'player' ? (
        <div className="cw-turn__target">
          <label htmlFor={targetSelectId}>{t('combat.target')}</label>
          <select
            id={targetSelectId}
            className="select"
            value={selectedTarget?.id ?? ''}
            disabled={!canControlActive || busy || targets.length === 0}
            onChange={(event) => onSelectTarget(event.target.value)}
          >
            {targets.length === 0 ? (
              <option value="">{t('combat.noLivingEnemies')}</option>
            ) : (
              targets.map((target) => (
                <option key={target.id} value={target.id}>
                  {t('combat.targetOption', {
                    name: target.name,
                    hp: t('combat.hpValue', {
                      current: target.hp.current,
                      max: target.hp.max
                    }),
                    ac: t('combat.acValue', { ac: target.ac })
                  })}
                </option>
              ))
            )}
          </select>
        </div>
      ) : null}

      {active.kind === 'player' &&
      onCastSpell !== undefined &&
      spellChoices.length > 0 ? (
        <div className="cw-turn__target cw-turn__spell">
          <label htmlFor={spellSelectId}>{t('spells.castTitle')}</label>
          <select
            id={spellSelectId}
            className="select"
            value={selectedSpellId}
            disabled={!canControlActive || busy}
            onChange={(event) => setSelectedSpellId(event.target.value)}
          >
            {spellChoices.map((spellId) => (
              <option key={spellId} value={spellId}>
                {spellLabel(spellId)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={!canControlActive || busy || selectedSpellId.length === 0}
            onClick={() => {
              if (selectedSpellId.length === 0) return
              onCastSpell(
                selectedSpellId,
                selectedTarget === null ? [] : [selectedTarget.id]
              )
            }}
          >
            {t('action.cast')}
          </button>
        </div>
      ) : null}

      <div
        className={`cw-turn__actions${
          active.kind === 'player' ? '' : ' cw-turn__actions--single'
        }`}
      >
        {active.kind === 'player' && canOpenSpells ? (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={onOpenSpells}
          >
            {t('spells.title')}
          </button>
        ) : null}
        {active.kind === 'player' ? (
          <button
            type="button"
            className="btn"
            disabled={!canAttack || busy}
            title={attackTitle}
            onClick={onAttack}
          >
            {t('combat.attack')}
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn--primary"
          disabled={!canAdvance || busy}
          title={nextTitle}
          onClick={onNextTurn}
        >
          {t('combat.finishTurn')}
        </button>
      </div>

      <button
        type="button"
        className="btn btn--danger cw-turn__end"
        disabled={!canAdvance || busy}
        title={canAdvance ? t('combat.endTitle') : t('combat.endDisabled')}
        onClick={onEnd}
      >
        {t('combat.end')}
      </button>

      {busy ? (
        <p className="cw-turn__busy" role="status" aria-live="polite">
          {t('combat.busy')}
        </p>
      ) : null}

      <p className="cw-turn__hint" role="note">
        {active.kind === 'enemy'
          ? t('combat.hintEnemy')
          : active.kind === 'companion'
            ? t('combat.hintCompanion')
            : t('combat.hintPlayer')}
      </p>
    </section>
  )
}

function BossCard({ boss }: { boss: BossStatus }): ReactElement {
  const { t } = useI18n()
  const percent =
    boss.combatant === null ? 0 : hpPercent(boss.combatant.hp)
  const telegraph = boss.phase.telegraph ?? null

  return (
    <section className="cw-boss" aria-label={t('combat.bossState')}>
      <div className="cw-boss__head">
        <span className="badge badge--danger">{t('combat.boss')}</span>
        <span className="cw-boss__phase">{bossPhaseLabel(boss.phase, t)}</span>
      </div>
      {boss.combatant !== null ? (
        <>
          <p className="cw-boss__line">
            <strong>{boss.combatant.name}</strong>
            <span>
              {t('combat.hpValue', {
                current: boss.combatant.hp.current,
                max: boss.combatant.hp.max
              })}{' '}
              · {t('combat.acValue', { ac: boss.combatant.ac })}
            </span>
          </p>
          <div
            className="meter meter--sm"
            role="progressbar"
            aria-label={t('combat.bossHpAria', { name: boss.combatant.name })}
            aria-valuemin={0}
            aria-valuemax={Math.max(1, boss.combatant.hp.max)}
            aria-valuenow={boss.combatant.hp.current}
          >
            <span className={hpMeterFillClass(percent)} style={{ width: `${percent}%` }} />
          </div>
        </>
      ) : null}
      <p className="cw-boss__threshold">
        {t('combat.bossThreshold', { percent: boss.phase.atHpPercent })}
      </p>
      {telegraph !== null ? (
        <p className="cw-boss__telegraph" role="note">
          <strong>{telegraph.name}</strong> {telegraph.announcement}
        </p>
      ) : null}
    </section>
  )
}

interface MissingResultConsoleProps {
  onClose: () => void
}

/**
 * Defensive fallback for a legacy ended state that predates `CombatState.result`.
 * The host builds the result on load/end; this console stays read-only and never
 * invents loot, XP or a campaign effect.
 */
function MissingResultConsole({ onClose }: MissingResultConsoleProps): ReactElement {
  const { t } = useI18n()
  const headingId = useId()

  return (
    <section className="cw-ended" aria-labelledby={headingId}>
      <p className="cw-panel__eyebrow">{t('combat.resultsEyebrow')}</p>
      <h2 className="cw-panel__title" id={headingId}>
        {t('combat.endedTitle')}
      </h2>
      <p className="cw-ended__text">{t('combat.missingResultText')}</p>
      <button type="button" className="btn btn--primary cw-ended__button" onClick={onClose}>
        {t('combat.returnToGame')}
      </button>
    </section>
  )
}

function CombatLog({ log }: { log: readonly string[] }): ReactElement {
  const { t } = useI18n()
  const headingId = useId()
  const recent = log
    .map((text, index) => ({ text, index }))
    .slice(-24)
    .reverse()

  return (
    <section className="cw-log" aria-labelledby={headingId}>
      <h2 className="cw-panel__title cw-log__title" id={headingId}>
        {t('combat.log')}
      </h2>
      {recent.length > 0 ? (
        <ol className="cw-log__list" aria-live="polite" aria-relevant="additions">
          {recent.map((entry) => (
            <li key={`${entry.index}-${entry.text}`}>{entry.text}</li>
          ))}
        </ol>
      ) : (
        <p className="cw-log__empty">{t('combat.logEmpty')}</p>
      )}
    </section>
  )
}

function NoTurnConsole(): ReactElement {
  const { t } = useI18n()
  return (
    <section className="cw-ended" role="status">
      <p className="cw-panel__eyebrow">{t('combat.turnEyebrow')}</p>
      <h2 className="cw-panel__title">{t('combat.noTurnTitle')}</h2>
      <p className="cw-ended__text">{t('combat.noTurnText')}</p>
    </section>
  )
}

export function CombatWindow({
  mode,
  modeLabel,
  combat,
  busy = false,
  error = null,
  spellChoices = [],
  onBegin,
  onMove,
  onAttack,
  onNextTurn,
  onEnd,
  onClose,
  onCastSpell,
  onHandoffToAi
}: CombatWindowProps): ReactElement {
  const { t } = useI18n()
  const headingId = useId()
  const initiativeHeadingId = useId()
  const mapHeadingId = useId()

  const panelRef = useRef<HTMLElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)

  const [targetId, setTargetId] = useState<string>('')
  const [rovingCell, setRovingCell] = useState<Cell>({ x: 0, y: 0 })
  const [hotbarTab, setHotbarTab] = useState<HotbarTab>('general')
  const [spellArea, setSpellArea] = useState<SpellArea | null>(null)
  const [previewCell, setPreviewCell] = useState<Cell | null>(null)

  const active = activeCombatant(combat)
  const activeId = active?.id ?? ''
  const initiative = sortForInitiative(combat)
  const tokensByCell = buildTokenMap(combat)
  const enemies = livingEnemies(combat)
  const selectedTarget =
    enemies.find((combatant) => combatant.id === targetId) ?? enemies[0] ?? null
  const setup = combat.setup
  const isSetup = combat.status === 'setup'
  const isActive = combat.status === 'active'
  const isEnded = combat.status === 'ended'
  const activeIncapacitated = active !== null && isIncapacitating(active.conditions)
  const canControlActive =
    isActive &&
    active !== null &&
    active.kind === 'player' &&
    isLiving(active) &&
    !activeIncapacitated
  const canInteractMap = canControlActive && !busy
  const canAdvance = isActive && !busy
  const economy = active?.economy ?? EMPTY_COMBAT_ECONOMY
  const hasAttackBudget =
    economy.attacksRemaining > 0 || !economy.actionUsed
  const canAttack =
    canControlActive && !busy && selectedTarget !== null && hasAttackBudget
  const attackTitle = canAttack
    ? t('combat.attackTitle', { name: selectedTarget?.name ?? '—' })
    : activeIncapacitated
      ? t('combat.attackReason.incapacitated')
      : !hasAttackBudget
        ? t('combat.attackReason.actionUsed')
        : !canControlActive
          ? t('combat.attackReason.notPlayerTurn')
          : enemies.length === 0
            ? t('combat.attackReason.noTargets')
            : t('combat.attackReason.unavailable')
  const isBusy = busy || undefined
  const activeTokenCell = useMemo(
    () =>
      active === null
        ? null
        : ((combat.tokens ?? []).find(
            (token) => token.combatantId === active.id
          )?.cell ?? null),
    [active, combat.tokens]
  )
  const aoeCells = useMemo(() => {
    if (
      spellArea === null ||
      activeTokenCell === null ||
      setup === undefined
    ) {
      return new Set<string>()
    }
    // Self-centred spheres/cubes do not need a pointer: show the aura as soon
    // as the spell is selected. Cones, lines and ranged areas still need a cell.
    const selfCentred =
      spellArea.anchor === 'self' &&
      (spellArea.shape === 'sphere' || spellArea.shape === 'cube')
    const cursor = previewCell ?? (selfCentred ? activeTokenCell : null)
    if (cursor === null) return new Set<string>()

    return new Set(
      spellAreaCells({
        area: spellArea,
        source: activeTokenCell,
        cursor,
        width: setup.width,
        height: setup.height
      }).map((cell) => cellKey(cell))
    )
  }, [spellArea, previewCell, activeTokenCell, setup])

  const resetSpellPreview = useCallback((): void => {
    setSpellArea(null)
    setPreviewCell(null)
  }, [])
  const handleSpellAreaChange = useCallback((area: SpellArea | null): void => {
    setSpellArea(area)
  }, [])

  useEffect(() => {
    setHotbarTab('general')
    resetSpellPreview()
  }, [combat.id, resetSpellPreview])

  useEffect(() => {
    if (!isActive) resetSpellPreview()
  }, [isActive, resetSpellPreview])

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()
    return () => {
      if (previous !== null && previous.isConnected) {
        previous.focus()
      }
    }
  }, [])

  useEffect(() => {
    const panel = panelRef.current
    if (panel === null) return
    const current = document.activeElement
    if (current instanceof HTMLElement && panel.contains(current)) return
    closeRef.current?.focus()
  }, [combat.id, combat.status])

  useEffect(() => {
    if (!busy) return
    const panel = panelRef.current
    if (panel === null) return
    const current = document.activeElement
    if (current instanceof HTMLElement && panel.contains(current)) return
    closeRef.current?.focus()
  }, [busy])

  useEffect(() => {
    setTargetId('')
  }, [combat.id])

  useEffect(() => {
    const token = active === null
      ? undefined
      : (combat.tokens ?? []).find((candidate) => candidate.combatantId === active.id)
    setRovingCell(token?.cell ?? { x: 0, y: 0 })
  }, [combat.id, activeId])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    event.stopPropagation()

    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key !== 'Tab') return

    const panel = panelRef.current
    if (panel === null) return
    const focusable = focusableWithin(panel)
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

  const handleGridKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    cell: Cell
  ): void => {
    if (setup === undefined) return

    const deltas: Record<string, readonly [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1]
    }
    let next: Cell | null = null

    if (event.key === 'Home') {
      next = { x: 0, y: cell.y }
    } else if (event.key === 'End') {
      next = { x: setup.width - 1, y: cell.y }
    } else {
      const delta = deltas[event.key]
      if (delta === undefined) return
      next = {
        x: Math.max(0, Math.min(setup.width - 1, cell.x + delta[0])),
        y: Math.max(0, Math.min(setup.height - 1, cell.y + delta[1]))
      }
    }

    event.preventDefault()
    event.stopPropagation()
    setRovingCell(next)
    gridRef.current
      ?.querySelector<HTMLButtonElement>(
        `[data-cell="${next.x},${next.y}"]`
      )
      ?.focus()
  }

  const handleCellClick = (cell: Cell): void => {
    if (!isActive || busy || active === null) return
    setRovingCell({ ...cell })
    const previewingArea = spellArea !== null
    if (previewingArea) setPreviewCell({ ...cell })

    const occupant = tokensByCell.get(cellKey(cell))
    if (occupant !== undefined) {
      if (occupant.combatant.kind === 'enemy' && isLiving(occupant.combatant)) {
        setTargetId(occupant.combatant.id)
      }
      return
    }

    // While a spell area is selected, clicks place the preview instead of
    // spending movement. Closing the bar restores normal map clicks.
    if (previewingArea) return

    if (active.kind !== 'player') return
    const move = canMoveToCell(combat, active, cell, tokensByCell, t)
    if (move.allowed) {
      onMove(active.id, { x: cell.x, y: cell.y })
    }
  }

  const handleAttack = (): void => {
    if (!canAttack || active === null || selectedTarget === null) return
    onAttack(active.id, selectedTarget.id)
  }

  const sceneSubtitle =
    setup?.objective !== undefined && setup.objective.trim().length > 0
      ? setup.objective
      : t('combat.sceneSubtitle', {
          map: mapLabel(setup?.mapId, t),
          count: combat.combatants.length
        })

  const mapHint = isSetup
    ? t('combat.hintSetupMap')
    : isEnded
      ? t('combat.hintEndedMap')
      : active === null
        ? t('combat.hintNoTurnMap')
        : canControlActive
          ? t('combat.hintMoveMap')
          : t('combat.hintTurnMap', {
              name: active.name,
              kind: kindLabel(active.kind, t)
            })

  return (
    <section
      ref={panelRef}
      className="cw"
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      aria-busy={isBusy}
      data-mode={mode}
      onKeyDown={handleKeyDown}
    >
      <header className="cw__header">
        <div className="cw__scene">
          <p className="cw__eyebrow">{t('combat.scene')}</p>
          <div className="cw__title-row">
            <h1 className="cw__title" id={headingId}>
              {encounterLabel(combat.encounterId, t)}
            </h1>
            {mode === 'test' ? (
              <span className="chip chip--warning cw__mode">
                {modeLabel ?? t('combat.testMode')}
              </span>
            ) : null}
          </div>
          <p className="cw__subtitle">{sceneSubtitle}</p>
          {error !== null && error.trim().length > 0 ? (
            <p className="cw__error" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <div className="cw__header-meta">
          <span
            className="cw__round"
            aria-label={t('combat.round', { round: combat.round })}
          >
            <span className="cw__round-label">{t('combat.roundLabel')}</span>
            <strong>{formatRound(combat.round)}</strong>
          </span>
          <span className={statusBadgeClass(combat.status)}>
            {statusLabel(combat.status, t)}
          </span>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn cw__close"
            aria-label={t('combat.close')}
            title={t('combat.closeTitle')}
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </header>

      <section className="cw-initiative" aria-labelledby={initiativeHeadingId}>
        <div className="cw-initiative__head">
          <h2 className="cw-initiative__title" id={initiativeHeadingId}>
            {t('combat.initiative')}
          </h2>
          <p className="cw-initiative__hint">
            {isSetup
              ? t('combat.initiativeHintSetup')
              : t('combat.initiativeHintActive')}
          </p>
        </div>
        <ol
          className="cw-initiative__list"
          aria-label={t('combat.initiativeOrder')}
        >
          {initiative.map((combatant) => (
            <InitiativeCard
              key={combatant.id}
              combatant={combatant}
              status={combat.status}
            />
          ))}
        </ol>
      </section>

      <div className="cw__body">
        <section className="cw-map" aria-labelledby={mapHeadingId}>
          <header className="cw-map__head">
            <div className="cw-map__heading">
              <h2 className="cw-map__title" id={mapHeadingId}>
                {t('combat.map')}
              </h2>
              <p className="cw-map__meta">
                {setup === undefined
                  ? t('combat.mapMetaNoSetup', {
                      map: mapLabel(undefined, t)
                    })
                  : t('combat.mapMeta', {
                      map: mapLabel(setup.mapId, t),
                      width: setup.width,
                      height: setup.height
                    })}
              </p>
            </div>
            <div
              className="cw-map__legend"
              aria-label={t('combat.legendAria')}
            >
              <span>
                <i className="cw-map__legend-dot cw-map__legend-dot--party" />
                {t('combat.legendParty')}
              </span>
              <span>
                <i className="cw-map__legend-dot cw-map__legend-dot--enemy" />
                {t('combat.legendEnemies')}
              </span>
              <span>
                <i className="cw-map__legend-dot cw-map__legend-dot--active" />
                {t('combat.legendActive')}
              </span>
            </div>
          </header>

          <div className="cw-map__viewport">
            {setup !== undefined && combat.tokens !== undefined ? (
              <div className="cw-map__scroll">
                <div
                  ref={gridRef}
                  className="cw-map__grid"
                  role="grid"
                  aria-label={t('combat.gridAria', {
                    map: mapLabel(setup.mapId, t)
                  })}
                  aria-rowcount={setup.height}
                  aria-colcount={setup.width}
                  onMouseLeave={() => setPreviewCell(null)}
                >
                  {Array.from({ length: setup.height }, (_, y) => (
                    <div className="cw-map__row" role="row" key={y}>
                      {Array.from({ length: setup.width }, (_, x) => {
                        const cell = { x, y }
                        const occupant = tokensByCell.get(cellKey(cell))
                        const isAnchor = occupant?.isAnchor === true
                        const selected =
                          canControlActive &&
                          occupant !== undefined &&
                          selectedTarget?.id === occupant.combatant.id
                        const moveCheck =
                          canInteractMap && active !== null && occupant === undefined
                            ? canMoveToCell(combat, active, cell, tokensByCell, t)
                            : null
                        const reachable = moveCheck?.allowed === true
                        const targetable =
                          canInteractMap &&
                          occupant !== undefined &&
                          occupant.combatant.kind === 'enemy' &&
                          isLiving(occupant.combatant)
                        const isAoe = aoeCells.has(cellKey(cell))
                        const isAoeOrigin =
                          isAoe &&
                          activeTokenCell !== null &&
                          activeTokenCell.x === x &&
                          activeTokenCell.y === y
                        const classes = [
                          'cw-map__cell-btn',
                          (x + y) % 2 === 0 ? 'is-light' : 'is-dark',
                          reachable ? 'is-reachable' : '',
                          targetable ? 'is-targetable' : '',
                          selected ? 'is-selected-target' : '',
                          isAoe ? 'cw-cell--aoe' : '',
                          isAoeOrigin ? 'cw-cell--aoe-origin' : ''
                        ]
                          .filter(Boolean)
                          .join(' ')
                        const baseLabel = mapCellLabel(
                          cell,
                          occupant,
                          canControlActive ? (selectedTarget?.id ?? null) : null,
                          active?.id ?? null,
                          moveCheck,
                          t
                        )
                        const label = isAoe
                          ? `${baseLabel} · ${t(
                              isAoeOrigin
                                ? 'combat.spellArea.origin'
                                : 'combat.spellArea.cell'
                            )}`
                          : baseLabel

                        return (
                          <div
                            className="cw-map__cell"
                            role="gridcell"
                            key={`${x},${y}`}
                            onMouseEnter={
                              spellArea !== null
                                ? () => setPreviewCell(cell)
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              className={classes}
                              data-cell={`${x},${y}`}
                              tabIndex={
                                canInteractMap &&
                                rovingCell.x === x &&
                                rovingCell.y === y
                                  ? 0
                                  : -1
                              }
                              disabled={!canInteractMap}
                              aria-label={label}
                              title={label}
                              onClick={() => handleCellClick(cell)}
                              onFocus={
                                spellArea !== null
                                  ? () => setPreviewCell(cell)
                                  : undefined
                              }
                              onKeyDown={(event) => handleGridKeyDown(event, cell)}
                            >
                              {occupant !== undefined && isAnchor ? (
                                <MapToken
                                  view={occupant}
                                  active={active?.id === occupant.combatant.id}
                                  selected={selected}
                                />
                              ) : null}
                              {occupant !== undefined && !isAnchor ? (
                                <span className="cw-map__footprint" aria-hidden="true" />
                              ) : null}
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="empty-state cw-map__empty">
                <strong>{t('combat.gridUnavailable')}</strong>
                <span>{t('combat.gridUnavailableText')}</span>
                {spellArea !== null ? (
                  <span>{t('combat.spellArea.noMap')}</span>
                ) : null}
              </div>
            )}
          </div>

          <footer className="cw-map__foot">
            <span>{mapHint}</span>
            {isActive && active !== null ? (
              <span className="cw-map__movement">
                {t('combat.movementLeft')}{' '}
                <strong>{`${movementRemaining(active)} ${t('common.feet')}`}</strong>
              </span>
            ) : null}
          </footer>
        </section>

        <aside className="cw__console" aria-label={t('combat.console')}>
          {isSetup ? (
            <CombatSetup combat={combat} busy={busy} onBegin={onBegin} />
          ) : isEnded ? (
            combat.result !== null && combat.result !== undefined ? (
              <CombatResultCard
                result={combat.result}
                mode={mode}
                {...(modeLabel === undefined ? {} : { modeLabel })}
                busy={busy}
                onReturn={onClose}
                {...(onHandoffToAi === undefined ? {} : { onHandoffToAi })}
              />
            ) : (
              <MissingResultConsole onClose={onClose} />
            )
          ) : active !== null ? (
            <TurnConsole
              combat={combat}
              active={active}
              targets={enemies}
              selectedTarget={selectedTarget}
              busy={busy}
              canAttack={canAttack}
              canAdvance={canAdvance}
              canControlActive={canControlActive}
              canOpenSpells={mode === 'game'}
              attackTitle={attackTitle}
              spellChoices={spellChoices}
              onSelectTarget={setTargetId}
              onAttack={handleAttack}
              onNextTurn={onNextTurn}
              onEnd={onEnd}
              onOpenSpells={() => setHotbarTab('class')}
              {...(onCastSpell === undefined ? {} : { onCastSpell })}
            />
          ) : (
            <NoTurnConsole />
          )}

          <CombatLog log={combat.log} />
        </aside>
      </div>

      {mode === 'game' && isActive && active !== null && active.kind === 'player' ? (
        <CombatHotbar
          combat={combat}
          active={active}
          tab={hotbarTab}
          onTabChange={setHotbarTab}
          hasMap={setup !== undefined && combat.tokens !== undefined}
          busy={busy}
          canAttack={canAttack}
          attackReason={attackTitle}
          onAttack={handleAttack}
          onAreaChange={handleSpellAreaChange}
        />
      ) : null}
    </section>
  )
}

export default CombatWindow
