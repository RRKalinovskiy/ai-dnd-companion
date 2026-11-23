import { useEffect, useId, useMemo, useState } from 'react'
import type { ReactElement } from 'react'

import type { WorldId } from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'
import type {
  WorldManagementApi,
  WorldOverviewView
} from '@shared/worldManagement'

import { useI18n } from '../../i18n'
import type { Locale } from '../../i18n'
import { resolveDndApi } from '../mock/mockApi'
import {
  buildWorldSwitcherModel,
  formatWorldDate,
  worldGenreText,
  type WorldLastPlayed,
  type WorldStatusTone
} from './worldSwitcherModel'
import './WorldSwitcher.css'

const systemNow = (): Date => new Date()

function errorDetail(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/\s+/g, ' ').trim().slice(0, 300)
  }
  return ''
}

function statusBadgeClass(tone: WorldStatusTone): string {
  return tone === 'muted' ? 'badge' : `badge badge--${tone}`
}

function lastPlayedText(
  descriptor: WorldLastPlayed,
  t: ReturnType<typeof useI18n>['t'],
  locale: Locale
): string {
  switch (descriptor.kind) {
    case 'unknown':
      return t('worlds.lastPlayed.unknown')
    case 'justNow':
      return t('worlds.lastPlayed.justNow')
    case 'minutes':
      return t('worlds.lastPlayed.minutes', { count: descriptor.count })
    case 'hours':
      return t('worlds.lastPlayed.hours', { count: descriptor.count })
    case 'days':
      return t('worlds.lastPlayed.days', { count: descriptor.count })
    case 'date':
      return formatWorldDate(descriptor.iso, locale) || t('worlds.lastPlayed.unknown')
  }
}

export interface WorldSwitcherProps {
  /** Optional injected API for tests/Storybook; defaults to the preload bridge. */
  readonly api?: WorldManagementApi
  /** Injectable clock for deterministic last-played labels. */
  readonly now?: () => Date
  /** Opens the world wizard. W3.1 never navigates by itself (W7.1 owns routing). */
  readonly onCreateWorld?: () => void
  /** Called after a successful switch with the refreshed world overview. */
  readonly onWorldSelected?: (overview: WorldOverviewView) => void
}

/**
 * World switcher list for the "Worlds" screen and the topbar panel (W3.1).
 *
 * The component loads the registry itself and owns only transient UI state.
 * Switch/archive/unarchive rules come from `worldSwitcherModel`; main repeats
 * them in `CampaignService`, so a disabled button is never the only guard.
 * No world is auto-selected and no hero is mixed into this list.
 */
export function WorldSwitcher({
  api,
  now,
  onCreateWorld,
  onWorldSelected
}: WorldSwitcherProps): ReactElement {
  const { t, locale } = useI18n()
  const titleId = useId()
  const [worlds, setWorlds] = useState<WorldSummaryView[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadDetail, setLoadDetail] = useState('')
  const [actionDetail, setActionDetail] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)
  const [pendingWorldId, setPendingWorldId] = useState<WorldId | null>(null)

  const worldsApi = useMemo<WorldManagementApi | null>(() => {
    if (api !== undefined) {
      return api
    }
    const resolved = resolveDndApi().worlds
    return typeof resolved.list === 'function' ? resolved : null
  }, [api])

  const clock = now ?? systemNow
  const model = useMemo(
    () => buildWorldSwitcherModel(worlds, clock()),
    [worlds, clock]
  )

  useEffect(() => {
    if (worldsApi === null) {
      setWorlds([])
      setLoading(false)
      setLoadFailed(false)
      return
    }

    let cancelled = false
    setLoading(true)
    setLoadFailed(false)
    setLoadDetail('')

    void worldsApi
      .list()
      .then((list) => {
        if (cancelled) return
        setWorlds(list)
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
  }, [worldsApi, reloadNonce])

  const busy = pendingWorldId !== null

  const runAction = async (
    worldId: WorldId,
    action: () => Promise<unknown>
  ): Promise<void> => {
    if (worldsApi === null || busy) {
      return
    }
    setPendingWorldId(worldId)
    setActionDetail('')
    try {
      await action()
      setReloadNonce((value) => value + 1)
    } catch (error: unknown) {
      setActionDetail(errorDetail(error))
    } finally {
      setPendingWorldId(null)
    }
  }

  const handleSwitch = async (worldId: WorldId): Promise<void> => {
    if (worldsApi === null) return
    setPendingWorldId(worldId)
    setActionDetail('')
    try {
      const overview = await worldsApi.switch({ worldId })
      onWorldSelected?.(overview)
      setReloadNonce((value) => value + 1)
    } catch (error: unknown) {
      setActionDetail(errorDetail(error))
    } finally {
      setPendingWorldId(null)
    }
  }

  return (
    <section
      className="world-switcher"
      aria-labelledby={titleId}
      aria-busy={loading}
    >
      <header className="world-switcher__header">
        <div className="world-switcher__heading">
          <p className="world-switcher__eyebrow">{t('worlds.eyebrow')}</p>
          <h1 className="world-switcher__title" id={titleId}>
            {t('worlds.title')}
          </h1>
          <p className="world-switcher__subtitle">{t('worlds.subtitle')}</p>
        </div>
        <button
          type="button"
          className="btn btn--primary"
          disabled={onCreateWorld === undefined || busy}
          onClick={() => onCreateWorld?.()}
        >
          {t('worlds.create')}
        </button>
      </header>

      {worldsApi === null ? (
        <p className="world-switcher__message" role="status">
          {t('worlds.error.unavailable')}
        </p>
      ) : loading ? (
        <p className="world-switcher__message" role="status">
          {t('worlds.loading')}
        </p>
      ) : loadFailed ? (
        <div className="world-switcher__failure" role="alert">
          <p>{t('worlds.error.load')}</p>
          {loadDetail === '' ? null : (
            <p className="world-switcher__detail">{loadDetail}</p>
          )}
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setReloadNonce((value) => value + 1)}
          >
            {t('worlds.retry')}
          </button>
        </div>
      ) : model.isEmpty ? (
        <div className="world-switcher__empty">
          <h2 className="world-switcher__empty-title">{t('worlds.empty.title')}</h2>
          <p className="world-switcher__empty-body">{t('worlds.empty.body')}</p>
          <button
            type="button"
            className="btn btn--primary"
            disabled={onCreateWorld === undefined || busy}
            onClick={() => onCreateWorld?.()}
          >
            {t('worlds.create')}
          </button>
        </div>
      ) : (
        <ul className="world-switcher__grid" aria-label={t('worlds.listLabel')}>
          {model.cards.map((card) => {
            const world = card.world
            const cardClass = [
              'world-card',
              card.isActive ? 'world-card--active' : '',
              card.isArchived ? 'world-card--archived' : ''
            ]
              .filter((value) => value !== '')
              .join(' ')

            return (
              <li
                key={world.id}
                className={cardClass}
                aria-current={card.isActive ? 'true' : undefined}
              >
                <div className="world-card__header">
                  <h2 className="world-card__name">{world.name}</h2>
                  <div className="world-card__badges">
                    {card.isActive ? (
                      <span className="badge badge--success">
                        {t('worlds.activeBadge')}
                      </span>
                    ) : null}
                    {world.hardcore ? (
                      <span className="badge badge--danger">
                        {t('worlds.hardcoreBadge')}
                      </span>
                    ) : null}
                    {card.isActive && world.status === 'active' ? null : (
                      <span className={statusBadgeClass(card.statusTone)}>
                        {t(card.statusLabelKey)}
                      </span>
                    )}
                  </div>
                </div>

                <p className="world-card__meta">
                  {worldGenreText(world, (key) => t(key))} · {t(card.toneLabelKey)}
                </p>
                <p className="world-card__meta">
                  {t('worlds.lengthValue', {
                    value: t(card.sessionLengthLabelKey)
                  })}
                </p>
                <p className="world-card__meta">
                  {t('worlds.heroCount', { count: world.heroCount })}
                </p>
                <p className="world-card__meta world-card__meta--muted">
                  {t('worlds.lastPlayed', {
                    value: lastPlayedText(card.lastPlayed, t, locale)
                  })}
                </p>

                <div className="world-card__actions">
                  <button
                    type="button"
                    className="btn btn--sm btn--primary"
                    disabled={!card.canSwitch || busy}
                    aria-busy={pendingWorldId === world.id}
                    onClick={() => {
                      void handleSwitch(world.id)
                    }}
                  >
                    {t('worlds.switch')}
                  </button>

                  {card.canUnarchive ? (
                    <button
                      type="button"
                      className="btn btn--sm"
                      disabled={busy}
                      onClick={() => {
                        if (worldsApi === null) return
                        void runAction(world.id, () =>
                          worldsApi.unarchive({ worldId: world.id })
                        )
                      }}
                    >
                      {t('worlds.unarchive')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--sm"
                      disabled={!card.canArchive || busy}
                      onClick={() => {
                        if (worldsApi === null) return
                        void runAction(world.id, () =>
                          worldsApi.archive({ worldId: world.id })
                        )
                      }}
                    >
                      {t('worlds.archive')}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {actionDetail === '' ? null : (
        <p className="world-switcher__failure-text" role="alert">
          {t('worlds.error.action')} {actionDetail}
        </p>
      )}
    </section>
  )
}
