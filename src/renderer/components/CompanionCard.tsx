import type { ReactElement } from 'react'
import type { ClassLevel, Companion } from '@shared/contracts'
import { useI18n } from '../../i18n'
import { localizedName } from '../../i18n/contentRu'

interface CompanionCardProps {
  companion: Companion
}

const CONTROL_KEYS: Record<Companion['profile']['controlMode'], string> = {
  ai: 'companions.control.ai',
  orders: 'companions.control.orders',
  manual: 'companions.control.manual'
}

const CONTROL_TITLE_KEYS: Record<Companion['profile']['controlMode'], string> = {
  ai: 'companions.controlTitle.ai',
  orders: 'companions.controlTitle.orders',
  manual: 'companions.controlTitle.manual'
}

const TACTICS_KEYS: Record<Companion['profile']['tactics'], string> = {
  aggressive: 'companions.tactics.aggressive',
  balanced: 'companions.tactics.balanced',
  defensive: 'companions.tactics.defensive',
  support: 'companions.tactics.support'
}

function titleCaseId(value: string): string {
  return value
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function conditionLabel(condition: string): string {
  return localizedName('condition', condition, titleCaseId(condition))
}

function formatClass(entry: ClassLevel): string {
  const base = localizedName('class', entry.classId, titleCaseId(entry.classId))
  const subclass = entry.subclassId
    ? localizedName('subclass', entry.subclassId, titleCaseId(entry.subclassId))
    : null
  return subclass === null ? `${base} ${entry.level}` : `${base} ${entry.level} · ${subclass}`
}

function hpFillClass(percent: number): string {
  if (percent <= 25) return 'meter__fill meter__fill--danger'
  if (percent <= 50) return 'meter__fill meter__fill--warning'
  return 'meter__fill'
}

export default function CompanionCard({ companion }: CompanionCardProps): ReactElement {
  const { t } = useI18n()
  const { sheet, profile } = companion
  const headingId = `companion-${sheet.id}`
  const level = sheet.classes.reduce((sum, entry) => sum + entry.level, 0)
  const classLine = sheet.classes.map(formatClass).join(' / ')
  const percent =
    sheet.hp.max > 0
      ? Math.max(0, Math.min(100, Math.round((sheet.hp.current / sheet.hp.max) * 100)))
      : 0
  const visibleGoals = profile.goals.slice(0, 2)
  const hiddenGoals = Math.max(0, profile.goals.length - visibleGoals.length)

  return (
    <article className="companion-card" aria-labelledby={headingId} title={profile.personality}>
      <div className="companion-card__head">
        <div>
          <h3 className="companion-card__name" id={headingId}>
            {sheet.name}
          </h3>
          <p className="companion-card__class">{classLine || t('sheet.noClass')}</p>
        </div>
        <span className="companion-card__level" title={t('companions.level', { level })}>
          {level > 0 ? level : '—'}
        </span>
      </div>

      <div className="companion-card__hp-line">
        <span>{t('common.hp')}</span>
        <strong>
          {sheet.hp.current}/{sheet.hp.max}
          {sheet.hp.temp > 0 ? ` +${sheet.hp.temp}` : ''}
        </strong>
      </div>
      <div
        className="meter meter--sm"
        role="progressbar"
        aria-label={t('companions.hpLabel', { name: sheet.name })}
        aria-valuemin={0}
        aria-valuemax={Math.max(1, sheet.hp.max)}
        aria-valuenow={sheet.hp.current}
      >
        <span className={hpFillClass(percent)} style={{ width: `${percent}%` }} />
      </div>

      <div className="companion-card__chips">
        <span
          className="chip chip--info"
          title={t(CONTROL_TITLE_KEYS[profile.controlMode])}
        >
          {t('companions.controlLine', {
            mode: t(CONTROL_KEYS[profile.controlMode])
          })}
        </span>
        <span className="chip" title={t('companions.tacticsTitle')}>
          {t('companions.tacticsLine', { mode: t(TACTICS_KEYS[profile.tactics]) })}
        </span>
        <span className="chip" title={t('companions.loyaltyTitle')}>
          {t('companions.loyaltyLine', {
            value: profile.loyalty >= 0 ? `+${profile.loyalty}` : profile.loyalty
          })}
        </span>
        <span className="chip" title={t('common.acLong')}>
          {t('companions.acLine', { ac: sheet.ac })}
        </span>
      </div>

      {sheet.conditions.length > 0 ? (
        <div className="save-row" aria-label={t('companions.conditionsLabel')}>
          {sheet.conditions.map((condition) => (
            <span className="chip chip--warning" key={condition}>
              {conditionLabel(condition)}
            </span>
          ))}
        </div>
      ) : null}

      {visibleGoals.length > 0 ? (
        <div>
          <h4 className="npc-card__section-title">{t('companions.goalsTitle')}</h4>
          <ul className="companion-card__goals">
            {visibleGoals.map((goal) => (
              <li key={goal}>{goal}</li>
            ))}
          </ul>
          {hiddenGoals > 0 ? (
            <p className="companion-card__more">
              {t('companions.moreGoals', { count: hiddenGoals })}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}
