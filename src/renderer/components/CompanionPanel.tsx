import type { ReactElement } from 'react'
import type { CharacterSheet, Companion, CompanionProfile } from '@shared/contracts'
import { useI18n } from '../../i18n'
import { localizedName } from '../../i18n/contentRu'
import { useCompanions } from '../hooks/useGame'
import './CompanionPanel.css'

const CONTROL_MODES: readonly CompanionProfile['controlMode'][] = ['ai', 'orders', 'manual']

const CONTROL_KEYS: Record<CompanionProfile['controlMode'], string> = {
  ai: 'companions.control.ai',
  orders: 'companions.control.orders',
  manual: 'companions.control.manual'
}

const TACTICS_KEYS: Record<CompanionProfile['tactics'], string> = {
  aggressive: 'companions.tactics.aggressive',
  balanced: 'companions.tactics.balanced',
  defensive: 'companions.tactics.defensive',
  support: 'companions.tactics.support'
}

function humanizeId(value: string): string {
  return value
    .split('-')
    .map((part) => (part.length > 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(' ')
}

function formatClasses(sheet: CharacterSheet): string {
  return sheet.classes
    .map((entry) => {
      const className = localizedName('class', entry.classId, humanizeId(entry.classId))
      const subclass = entry.subclassId
        ? ` (${localizedName('subclass', entry.subclassId, humanizeId(entry.subclassId))})`
        : ''
      return `${className}${subclass} ${entry.level}`
    })
    .join(' / ')
}

function CompanionCard({ companion }: { companion: Companion }): ReactElement {
  const { t } = useI18n()
  const { sheet, profile } = companion
  const maxHp = Math.max(1, sheet.hp.max)
  const hpRatio = Math.max(0, Math.min(1, sheet.hp.current / maxHp))
  const hpTone = hpRatio <= 0.25 ? 'low' : hpRatio <= 0.5 ? 'warn' : 'ok'

  return (
    <li className="companion-roster-card">
      <div className="companion-roster-card__head">
        <div>
          <h3 className="companion-roster-card__name">{sheet.name}</h3>
          <p className="companion-roster-card__class">{formatClasses(sheet)}</p>
        </div>
        <span className="companion-roster-card__ac" title={t('common.acLong')}>
          {t('companions.acLine', { ac: sheet.ac })}
        </span>
      </div>

      <div className="companion-roster-hp">
        <div className="companion-roster-hp__label">
          <span>{t('common.hp')}</span>
          <strong>
            {sheet.hp.current}/{sheet.hp.max}
            {sheet.hp.temp > 0 ? ` (+${sheet.hp.temp})` : ''}
          </strong>
        </div>
        <div
          className="companion-roster-hp__track"
          role="progressbar"
          aria-label={t('companions.hpLabel', { name: sheet.name })}
          aria-valuemin={0}
          aria-valuemax={sheet.hp.max}
          aria-valuenow={sheet.hp.current}
        >
          <span
            className={`companion-roster-hp__fill companion-roster-hp__fill--${hpTone}`}
            style={{ width: `${hpRatio * 100}%` }}
          />
        </div>
      </div>

      <div className="companion-roster-card__stats">
        <div className="companion-roster-field">
          <label className="companion-roster-field__label" htmlFor={`companion-control-${sheet.id}`}>
            {t('companions.control')}
          </label>
          <select
            id={`companion-control-${sheet.id}`}
            className="companion-roster-field__control"
            value={profile.controlMode}
            disabled
            title={t('companions.controlDisabled')}
            aria-describedby="companion-control-note"
            onChange={() => undefined}
          >
            {CONTROL_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(CONTROL_KEYS[mode])}
              </option>
            ))}
          </select>
        </div>

        <div className="companion-roster-field">
          <span className="companion-roster-field__label">{t('companions.tactics')}</span>
          <span className={`companion-roster-tactics companion-roster-tactics--${profile.tactics}`}>
            {t(TACTICS_KEYS[profile.tactics])}
          </span>
        </div>
      </div>

      {profile.personality.trim().length > 0 ? (
        <p className="companion-roster-card__personality">{profile.personality}</p>
      ) : null}

      <div className="companion-roster-goals">
        <span className="companion-roster-goals__label">{t('companions.goals')}</span>
        {profile.goals.length > 0 ? (
          <ul className="companion-roster-goals__list">
            {profile.goals.map((goal, index) => (
              <li key={`${sheet.id}-goal-${index}`}>{goal}</li>
            ))}
          </ul>
        ) : (
          <p className="companion-roster-goals__empty">{t('companions.noGoals')}</p>
        )}
      </div>
    </li>
  )
}

export function CompanionPanel(): ReactElement {
  const { t } = useI18n()
  const { companions, loading, error, clearError } = useCompanions()

  return (
    <section className="companion-panel" aria-labelledby="companion-panel-heading">
      <header className="companion-panel__header">
        <div>
          <h2 className="companion-panel__title" id="companion-panel-heading">
            {t('companions.title')}
          </h2>
          <p className="companion-panel__subtitle">{t('companions.subtitle')}</p>
        </div>
        <span
          className="companion-panel__badge"
          aria-label={t('companions.count', { count: companions.length })}
        >
          {companions.length}
        </span>
      </header>

      {error ? (
        <div className="companion-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="companion-error__dismiss"
            aria-label={t('companions.dismissError')}
            onClick={clearError}
          >
            ×
          </button>
        </div>
      ) : null}

      <p className="companion-note" id="companion-control-note">
        {t('companions.readOnlyNote')}
      </p>

      {loading && companions.length === 0 ? (
        <p className="companion-state">{t('companions.loading')}</p>
      ) : null}

      {!loading && companions.length === 0 && !error ? (
        <p className="companion-state">{t('companions.empty')}</p>
      ) : null}

      {companions.length > 0 ? (
        <ul className="companion-roster">
          {companions.map((companion) => (
            <CompanionCard key={companion.sheet.id} companion={companion} />
          ))}
        </ul>
      ) : null}
    </section>
  )
}

export default CompanionPanel
