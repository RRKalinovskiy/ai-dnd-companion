import { useId } from 'react'
import type { ReactElement } from 'react'

import type { CombatResult } from '@shared/phase6'

import { useI18n } from '../../i18n'
import { titleCaseId } from './combatWindowModel'
import {
  combatResultCopy,
  defeatedEnemyCount,
  isTerminalOutcome,
  objectiveLabel,
  partyResultRows,
  showsLoot,
  terminalCauseLabel
} from './combatResultModel'

import './CombatResultCard.css'

export interface CombatResultCardProps {
  result: CombatResult
  /** `test` hides the AI handoff and marks the card as a sandbox result. */
  mode?: 'game' | 'test'
  /** Overrides the generic sandbox badge (Polygon). */
  modeLabel?: string
  busy?: boolean
  /** Closes the result window; never ends, deletes or rewrites a campaign. */
  onReturn: () => void
  /**
   * Optional V1 hook. This task deliberately does not call AI: when absent the
   * button stays disabled as a placeholder.
   */
  onHandoffToAi?: () => void
}

export function CombatResultCard({
  result,
  mode = 'game',
  modeLabel,
  busy = false,
  onReturn,
  onHandoffToAi
}: CombatResultCardProps): ReactElement {
  const { t } = useI18n()
  const headingId = useId()
  const partyHeadingId = useId()
  const lootHeadingId = useId()
  const eventsHeadingId = useId()

  const copy = combatResultCopy(result.outcome, t)
  const partyRows = partyResultRows(result, t)
  const terminal = isTerminalOutcome(result.outcome)
  const cause = terminalCauseLabel(result.outcome, t)
  const loot = result.loot
  const defeated = defeatedEnemyCount(result)
  const handoffDisabled = busy || mode === 'test' || onHandoffToAi === undefined
  const handoffTitle =
    mode === 'test'
      ? t('combat.result.handoffTest')
      : onHandoffToAi === undefined
        ? t('combat.result.handoffSoon')
        : t('combat.result.handoffTitle')

  return (
    <section
      className={`crc crc--${copy.tone}`}
      aria-labelledby={headingId}
      data-outcome={result.outcome}
    >
      <header className="crc__head">
        <p className="cw-panel__eyebrow">{t('combat.result.eyebrow')}</p>
        <div className="crc__title-row">
          <h2 className="cw-panel__title crc__title" id={headingId}>
            {copy.title}
          </h2>
          <span className={copy.badgeClass}>{copy.title}</span>
        </div>
        {mode === 'test' ? (
          <span className="chip chip--warning">
            {modeLabel ?? t('combat.testMode')}
          </span>
        ) : null}
        <p className="crc__lead">{copy.description}</p>
      </header>

      <dl className="crc__stats" aria-label={t('combat.result.summaryAria')}>
        <div>
          <dt>{t('combat.result.rounds')}</dt>
          <dd>{result.rounds}</dd>
        </div>
        <div>
          <dt>{t('combat.result.xp')}</dt>
          <dd>{result.xp}</dd>
        </div>
        <div>
          <dt>{t('combat.result.objective')}</dt>
          <dd>{objectiveLabel(result.objective, t)}</dd>
        </div>
        <div>
          <dt>{t('combat.result.enemies')}</dt>
          <dd>
            {defeated}/{result.enemies.length}
          </dd>
        </div>
      </dl>

      {terminal && cause !== null ? (
        <div className="crc__ending" role="note">
          <span className="badge badge--danger">
            {t('combat.result.terminalBadge')}
          </span>
          <p>
            {t('combat.result.causeLabel')} <strong>{cause}</strong>.{' '}
            {t('combat.result.terminalNote')}
          </p>
        </div>
      ) : (
        <p className="crc__continues" role="note">
          {t('combat.result.continues')}
        </p>
      )}

      <section className="crc__block" aria-labelledby={partyHeadingId}>
        <h3 className="crc__subheading" id={partyHeadingId}>
          {t('combat.result.partyTitle')}
        </h3>
        <ul className="crc__party" aria-label={t('combat.result.partyAria')}>
          {partyRows.map((row) => (
            <li key={row.id} className={`crc__party-row crc__party-row--${row.statusTone}`}>
              <span className="crc__party-name">{row.name}</span>
              <span className="crc__party-hp">
                {row.beforeHp}/{row.maxHp}
                <span aria-hidden="true"> → </span>
                <span className="sr-only">
                  {' '}
                  {t('combat.result.afterBattle')}{' '}
                </span>
                {row.afterHp === null ? '—' : `${row.afterHp}/${row.maxHp}`}
              </span>
              <span className="crc__party-status">{row.status}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="crc__block" aria-labelledby={lootHeadingId}>
        <h3 className="crc__subheading" id={lootHeadingId}>
          {t('combat.result.lootTitle')}
        </h3>
        {showsLoot(result.outcome) && loot.length > 0 ? (
          <ul className="crc__loot" aria-label={t('combat.result.lootAria')}>
            {loot.map((line, index) => (
              <li key={`${index}-${line.itemId}`}>
                <span>{titleCaseId(line.itemId)}</span>
                <strong>×{line.quantity}</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className="crc__empty">
            {result.outcome === 'retreat'
              ? t('combat.result.noLootRetreat')
              : t('combat.result.noLoot')}
          </p>
        )}
        <p className="crc__xp">
          {t('combat.result.xpLine', { xp: result.xp })}
        </p>
      </section>

      <section className="crc__block" aria-labelledby={eventsHeadingId}>
        <h3 className="crc__subheading" id={eventsHeadingId}>
          {t('combat.result.eventsTitle')}
        </h3>
        {result.keyEvents.length > 0 ? (
          <ol className="crc__events" aria-label={t('combat.result.eventsAria')}>
            {result.keyEvents.map((event, index) => (
              <li key={`${index}-${event}`}>{event}</li>
            ))}
          </ol>
        ) : (
          <p className="crc__empty">{t('combat.result.noEvents')}</p>
        )}
      </section>

      <footer className="crc__actions">
        <button
          type="button"
          className="btn btn--primary crc__return"
          onClick={onReturn}
          disabled={busy}
        >
          {t('combat.returnToGame')}
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={onHandoffToAi}
          disabled={handoffDisabled}
          title={handoffTitle}
        >
          {t('combat.result.handoff')}
        </button>
      </footer>
    </section>
  )
}

export default CombatResultCard
