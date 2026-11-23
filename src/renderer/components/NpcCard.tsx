import type { ReactElement } from 'react'
import type { NpcCard as NpcCardData } from '@shared/contracts'
import { useI18n } from '../../i18n'
import { localizedName } from '../../i18n/contentRu'

interface NpcCardProps {
  npc: NpcCardData
}

type AttitudeTone = 'positive' | 'neutral' | 'negative'

interface AttitudeInfo {
  label: string
  tone: AttitudeTone
}

type Translate = (key: string) => string

function attitudeInfo(value: number, t: Translate): AttitudeInfo {
  if (value >= 3) return { label: t('npc.attitude.ally'), tone: 'positive' }
  if (value >= 1) return { label: t('npc.attitude.friendly'), tone: 'positive' }
  if (value === 0) return { label: t('npc.attitude.neutral'), tone: 'neutral' }
  if (value >= -2) return { label: t('npc.attitude.wary'), tone: 'negative' }
  return { label: t('npc.attitude.hostile'), tone: 'negative' }
}

function formatAttitudeValue(value: number): string {
  return value > 0 ? `+${value}` : `${value}`
}

export default function NpcCard({ npc }: NpcCardProps): ReactElement {
  const { t } = useI18n()
  const headingId = `npc-${npc.id}`
  const attitude = attitudeInfo(npc.attitude, t)

  return (
    <article className="npc-card" aria-labelledby={headingId}>
      <div className="npc-card__head">
        <div>
          <h3 className="npc-card__name" id={headingId}>
            {localizedName('npc', npc.id, npc.name)}
          </h3>
          <p className="npc-card__role">{npc.role || t('npc.unknownRole')}</p>
        </div>
        <span
          className={`attitude attitude--${attitude.tone}`}
          title={t('npc.attitudeTitle', { value: formatAttitudeValue(npc.attitude) })}
          aria-label={t('npc.attitudeAria', {
            label: attitude.label,
            value: formatAttitudeValue(npc.attitude)
          })}
        >
          {attitude.label} {formatAttitudeValue(npc.attitude)}
        </span>
      </div>

      <div className="npc-card__meta">
        <span className="chip chip--accent">{npc.faction || t('npc.noFaction')}</span>
        {npc.location ? (
          <span className="chip" title={t('npc.locationTitle')}>
            {npc.location}
          </span>
        ) : null}
      </div>

      {npc.goals.length > 0 ? (
        <div className="npc-card__section">
          <h4 className="npc-card__section-title">{t('npc.goals')}</h4>
          <ul className="npc-card__list">
            {npc.goals.map((goal) => (
              <li key={goal}>{goal}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {npc.fears.length > 0 ? (
        <div className="npc-card__section">
          <h4 className="npc-card__section-title">{t('npc.fears')}</h4>
          <ul className="npc-card__list">
            {npc.fears.map((fear) => (
              <li key={fear}>{fear}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="npc-card__last-seen">
        {t('npc.lastSeen', {
          value:
            npc.lastSeen && npc.lastSeen.length > 0
              ? npc.lastSeen
              : t('npc.unknown')
        })}
      </p>
    </article>
  )
}
