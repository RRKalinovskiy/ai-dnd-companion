import { useEffect, useId, useMemo, useState } from 'react'
import type { ReactElement } from 'react'

import type { WorldId } from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'
import type { HeroCardView, HeroesApi } from '@shared/worldManagement'

import { useI18n } from '../../i18n'
import { localizedName } from '../../i18n/contentRu'
import { resolveDndApi } from '../mock/mockApi'
import { Portrait } from './Portrait'
import {
  buildHeroSelectModel,
  formatClassId,
  type HeroStatusTone
} from './heroSelectModel'
import {
  WORLD_SESSION_LENGTH_LABEL_KEYS,
  WORLD_STATUS_LABEL_KEYS,
  WORLD_TONE_LABEL_KEYS,
  worldGenreText,
  worldStatusTone
} from './worldSwitcherModel'
import './HeroSelect.css'

function errorDetail(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/\s+/g, ' ').trim().slice(0, 300)
  }
  return ''
}

function statusBadgeClass(tone: HeroStatusTone): string {
  return tone === 'muted' ? 'badge' : `badge badge--${tone}`
}

export interface HeroSelectProps {
  /** The world whose roster is shown. Changing it reloads the list. */
  readonly worldId: WorldId
  /** Optional world card for the header; the roster is always world-scoped. */
  readonly world?: WorldSummaryView
  /** Optional injected API for tests/Storybook; defaults to the preload bridge. */
  readonly api?: HeroesApi
  /** Opens the hero builder. W3.1 never navigates by itself (W7.1 owns routing). */
  readonly onCreateHero?: (worldId: WorldId) => void
  /** "Continue" for the active hero; no game snapshot is loaded here. */
  readonly onContinue?: (hero: HeroCardView) => void
  /** Called after a successful switch/archive with the updated card. */
  readonly onHeroChanged?: (hero: HeroCardView) => void
  /** Returns to the world switcher. */
  readonly onBackToWorlds?: () => void
}

/**
 * Hero selection for exactly one world (W3.1).
 *
 * The effect resets the roster and refetches whenever `worldId` changes, so a
 * slow response from the previous world cannot appear under the new heading.
 * Every response is filtered by `worldId` before rendering; main already denies
 * foreign cards, and the model counts anything that slips through.
 *
 * Dead and archived heroes are read-only summaries. Only a draft can be
 * switched to or archived; the active card offers "Continue" instead.
 */
export function HeroSelect({
  worldId,
  world,
  api,
  onCreateHero,
  onContinue,
  onHeroChanged,
  onBackToWorlds
}: HeroSelectProps): ReactElement {
  const { t, locale } = useI18n()
  const titleId = useId()
  const [heroes, setHeroes] = useState<HeroCardView[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadDetail, setLoadDetail] = useState('')
  const [actionDetail, setActionDetail] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)
  const [pendingHeroId, setPendingHeroId] = useState<string | null>(null)

  const heroesApi = useMemo<HeroesApi | null>(() => {
    if (api !== undefined) {
      return api
    }
    const resolved = resolveDndApi().heroes
    return typeof resolved.list === 'function' ? resolved : null
  }, [api])

  // `locale` is a dependency because class labels come from the localized
  // content tables, not from the translation function.
  const model = useMemo(
    () =>
      buildHeroSelectModel(worldId, heroes, {
        resolveClassLabel: (classId) =>
          localizedName('class', classId, formatClassId(classId))
      }),
    [worldId, heroes, locale]
  )

  useEffect(() => {
    // Never keep the previous world's cards visible while the new list loads.
    setHeroes([])
    setLoadFailed(false)
    setLoadDetail('')
    setActionDetail('')

    if (heroesApi === null) {
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)

    void heroesApi
      .list({ worldId })
      .then((list) => {
        if (cancelled) return
        setHeroes(list.filter((hero) => hero.worldId === worldId))
        setLoading(false)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setLoadFailed(true)
        setLoadDetail(errorDetail(error))
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [heroesApi, worldId, reloadNonce])

  const busy = pendingHeroId !== null
  const worldReadOnly =
    world !== undefined &&
    (world.status === 'archived' || world.status === 'ended')

  const runAction = async (
    hero: HeroCardView,
    action: 'switch' | 'archive'
  ): Promise<void> => {
    if (heroesApi === null || busy) {
      return
    }
    setPendingHeroId(hero.id)
    setActionDetail('')
    try {
      const updated =
        action === 'switch'
          ? await heroesApi.switch({ worldId, heroId: hero.id })
          : await heroesApi.archive({ worldId, heroId: hero.id })
      onHeroChanged?.(updated)
      // Reload the whole roster: switching also demotes the previous active
      // hero, so patching one card in place would be wrong.
      setReloadNonce((value) => value + 1)
    } catch (error: unknown) {
      setActionDetail(errorDetail(error))
    } finally {
      setPendingHeroId(null)
    }
  }

  return (
    <section className="hero-select" aria-labelledby={titleId} aria-busy={loading}>
      <header className="hero-select__header">
        <div className="hero-select__heading">
          <p className="hero-select__eyebrow">{t('heroSelect.eyebrow')}</p>
          <h1 className="hero-select__title" id={titleId}>
            {t('heroSelect.title')}
          </h1>
          {world === undefined ? null : (
            <p className="hero-select__subtitle">
              {t('heroSelect.subtitle', { world: world.name })}
            </p>
          )}
          {world === undefined ? null : (
            <>
              <p className="hero-select__world-meta">
                {worldGenreText(world, (key) => t(key))} ·{' '}
                {t(WORLD_TONE_LABEL_KEYS[world.toneId])} ·{' '}
                {t(WORLD_SESSION_LENGTH_LABEL_KEYS[world.sessionLength])}
              </p>
              <div className="hero-select__world-badges">
                {world.isActive ? (
                  <span className="badge badge--success">{t('worlds.activeBadge')}</span>
                ) : null}
                {world.hardcore ? (
                  <span className="badge badge--danger">{t('worlds.hardcoreBadge')}</span>
                ) : null}
                <span
                  className={
                    worldStatusTone(world.status) === 'muted'
                      ? 'badge'
                      : `badge badge--${worldStatusTone(world.status)}`
                  }
                >
                  {t(WORLD_STATUS_LABEL_KEYS[world.status])}
                </span>
              </div>
            </>
          )}
          <p className="hero-select__active-hero">
            {model.activeHero === null
              ? t('heroSelect.activeHero.none')
              : t('heroSelect.activeHero', { name: model.activeHero.name })}
          </p>
        </div>

        <div className="hero-select__header-actions">
          {onBackToWorlds === undefined ? null : (
            <button type="button" className="btn btn--sm" onClick={onBackToWorlds}>
              {t('heroSelect.back')}
            </button>
          )}
          <button
            type="button"
            className="btn btn--primary"
            disabled={onCreateHero === undefined || busy || worldReadOnly}
            onClick={() => onCreateHero?.(worldId)}
          >
            {t('heroSelect.create')}
          </button>
        </div>
      </header>

      {heroesApi === null ? (
        <p className="hero-select__message" role="status">
          {t('heroSelect.error.unavailable')}
        </p>
      ) : loading ? (
        <p className="hero-select__message" role="status">
          {t('heroSelect.loading')}
        </p>
      ) : loadFailed ? (
        <div className="hero-select__failure" role="alert">
          <p>{t('heroSelect.error.load')}</p>
          {loadDetail === '' ? null : (
            <p className="hero-select__detail">{loadDetail}</p>
          )}
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setReloadNonce((value) => value + 1)}
          >
            {t('heroSelect.retry')}
          </button>
        </div>
      ) : model.isEmpty ? (
        <div className="hero-select__empty">
          <h2 className="hero-select__empty-title">{t('heroSelect.empty.title')}</h2>
          <p className="hero-select__empty-body">{t('heroSelect.empty.body')}</p>
          <button
            type="button"
            className="btn btn--primary"
            disabled={onCreateHero === undefined || busy || worldReadOnly}
            onClick={() => onCreateHero?.(worldId)}
          >
            {t('heroSelect.create')}
          </button>
        </div>
      ) : (
        <ul className="hero-select__grid" aria-label={t('heroSelect.listLabel')}>
          {model.cards.map((card) => {
            const hero = card.hero
            const cardClass = [
              'hero-card',
              card.isActive ? 'hero-card--active' : '',
              card.isReadOnly ? 'hero-card--readonly' : ''
            ]
              .filter((value) => value !== '')
              .join(' ')
            const company = card.company

            return (
              <li key={hero.id} className={cardClass}>
                <div className="hero-card__header">
                  <Portrait
                    characterId={hero.id}
                    name={hero.name}
                    size="md"
                    decorative
                  />
                  <div className="hero-card__identity">
                    <h2 className="hero-card__name">{hero.name}</h2>
                    <p className="hero-card__meta">
                      {t(card.genderLabelKey)} ·{' '}
                      {t('heroSelect.level', { level: hero.level })}
                    </p>
                  </div>
                  <div className="hero-card__badges">
                    {card.isActive ? (
                      <span className="badge badge--success">
                        {t('heroSelect.activeBadge')}
                      </span>
                    ) : null}
                    {card.isActive && hero.status === 'active' ? null : (
                      <span className={statusBadgeClass(card.statusTone)}>
                        {t(card.statusLabelKey)}
                      </span>
                    )}
                  </div>
                </div>

                <p className="hero-card__classes">
                  {card.classLine === '' ? t('heroSelect.classes.none') : card.classLine}
                </p>

                <p className="hero-card__company">
                  {t('heroSelect.company.label')}:{' '}
                  {company === null
                    ? t('heroSelect.company.none')
                    : t('heroSelect.company.capacity', {
                        active: company.activeCount,
                        capacity: company.capacity
                      })}
                </p>

                {hero.status === 'dead' ? (
                  <p className="hero-card__hint">{t('heroSelect.deadHint')}</p>
                ) : hero.status === 'archived' ? (
                  <p className="hero-card__hint">{t('heroSelect.archivedHint')}</p>
                ) : null}

                <div className="hero-card__actions">
                  {card.isActive && onContinue !== undefined ? (
                    <button
                      type="button"
                      className="btn btn--sm btn--primary"
                      disabled={busy || worldReadOnly}
                      onClick={() => onContinue(hero)}
                    >
                      {t('heroSelect.continue')}
                    </button>
                  ) : null}

                  {card.isReadOnly ? null : (
                    <>
                      {card.isActive ? null : (
                        <button
                          type="button"
                          className="btn btn--sm btn--primary"
                          disabled={!card.canSwitch || busy || worldReadOnly}
                          aria-busy={pendingHeroId === hero.id}
                          onClick={() => {
                            void runAction(hero, 'switch')
                          }}
                        >
                          {t('heroSelect.switch')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn--sm"
                        disabled={!card.canArchive || busy || worldReadOnly}
                        onClick={() => {
                          void runAction(hero, 'archive')
                        }}
                      >
                        {t('heroSelect.archive')}
                      </button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {actionDetail === '' ? null : (
        <p className="hero-select__failure-text" role="alert">
          {t('heroSelect.error.action')} {actionDetail}
        </p>
      )}
    </section>
  )
}
