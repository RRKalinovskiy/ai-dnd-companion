import { useEffect, useId, useMemo, useState } from 'react'
import type { ReactElement } from 'react'

import type { LoadHeroSessionRequest, LoadHeroSessionResult } from '@shared/newGame'
import { isSessionNotFoundFailure } from '@shared/newGame'
import type { HeroCardView } from '@shared/worldManagement'
import type { WorldId } from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'

import { useI18n } from '../../i18n'
import { localizedName } from '../../i18n/contentRu'
import { resolveDndApi } from '../mock/mockApi'
import { formatClassId } from './heroSelectModel'
import {
  NEW_GAME_MENU_PRESET,
  buildNewGameMenuModel,
  heroSessionKey,
  isPlayableWorld,
  planNewGameMenuSelection,
  type NewGameMenuCardModel
} from './newGameMenuModel'
import './NewGameMenu.css'

/**
 * Narrow host surface used by the menu. Tests and Storybook pass a fake; the
 * app passes the preload bridge.
 */
export interface NewGameMenuApi {
  listWorlds(): Promise<WorldSummaryView[]>
  listHeroes(worldId: WorldId): Promise<HeroCardView[]>
  loadHeroSession(request: LoadHeroSessionRequest): Promise<LoadHeroSessionResult>
}

export interface NewGameMenuProps {
  /** Opens the existing world wizard with the preset prefill. */
  onCreateWorld(): void
  /** Fired after the host loaded and swapped the session. */
  onHeroLoaded(result: LoadHeroSessionResult): void
  /** Live combat (`status !== 'ended'`) blocks world and hero changes. */
  blocked?: boolean
  /** Optional injected API; defaults to the preload bridge. */
  api?: NewGameMenuApi
}

function defaultApi(): NewGameMenuApi {
  const api = resolveDndApi()
  return {
    listWorlds: () => api.worlds.list(),
    listHeroes: (worldId) => api.heroes.list({ worldId }),
    loadHeroSession: (request) => api.game.loadHeroSession(request)
  }
}

function errorDetail(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/\s+/g, ' ').trim().slice(0, 300)
  }
  return ''
}

export function NewGameMenu({
  onCreateWorld,
  onHeroLoaded,
  blocked = false,
  api
}: NewGameMenuProps): ReactElement {
  const { t, locale } = useI18n()
  const baseId = useId()
  const titleId = `${baseId}-title`
  const listTitleId = `${baseId}-list-title`

  const apiAdapter = useMemo<NewGameMenuApi>(
    () => api ?? defaultApi(),
    [api]
  )

  const [worlds, setWorlds] = useState<WorldSummaryView[]>([])
  const [heroes, setHeroes] = useState<HeroCardView[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadDetail, setLoadDetail] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)
  const [query, setQuery] = useState('')
  const [unavailableSessions, setUnavailableSessions] = useState<
    ReadonlySet<string>
  >(new Set())
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')

  // `locale` is a dependency because class labels come from localized content
  // tables, not from the translation function itself.
  const model = useMemo(
    () =>
      buildNewGameMenuModel(heroes, worlds, {
        unavailableSessionKeys: unavailableSessions,
        query,
        resolveClassLabel: (classId) =>
          localizedName('class', classId, formatClassId(classId))
      }),
    [heroes, worlds, unavailableSessions, query, locale]
  )

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setLoadDetail('')

    void apiAdapter
      .listWorlds()
      .then(async (list) => {
        const playable = list.filter(isPlayableWorld)
        const rosters = await Promise.all(
          playable.map((world) => apiAdapter.listHeroes(world.id))
        )
        if (cancelled) return
        setWorlds(playable)
        setHeroes(rosters.flat())
        setStatus('ready')
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setWorlds([])
        setHeroes([])
        setLoadDetail(errorDetail(error))
        setStatus('error')
      })

    return () => {
      cancelled = true
    }
  }, [apiAdapter, reloadNonce])

  const selectHero = async (card: NewGameMenuCardModel): Promise<void> => {
    const selection = planNewGameMenuSelection(card)
    const key = heroSessionKey(card.hero.worldId, card.hero.id)

    if (blocked) {
      setActionError(t('newGame.blockedCombat'))
      return
    }
    if (selection.kind === 'blocked') {
      setActionError(t(selection.hintKey))
      return
    }
    if (pendingKey !== null) {
      return
    }

    setSelectedKey(key)
    setPendingKey(key)
    setActionError('')

    try {
      const result = await apiAdapter.loadHeroSession(selection.request)
      setPendingKey(null)
      onHeroLoaded(result)
    } catch (error: unknown) {
      if (isSessionNotFoundFailure(error)) {
        setUnavailableSessions((current) => {
          const next = new Set(current)
          next.add(key)
          next.add(card.hero.id)
          return next
        })
        setActionError(t('newGame.menu.hero.noSession'))
      } else {
        const detail = errorDetail(error)
        setActionError(
          detail === ''
            ? t('newGame.menu.hero.error')
            : `${t('newGame.menu.hero.error')} ${detail}`
        )
      }
      setPendingKey(null)
    }
  }

  const statusText = (card: NewGameMenuCardModel): string =>
    `${t(card.statusLabelKey)} · ${t(card.genderLabelKey)}`

  return (
    <div className="ng-menu" aria-labelledby={titleId}>
      <section className="ng-menu__card ng-menu__new-world">
        <header className="ng-menu__header">
          <h3 className="ng-menu__title" id={titleId}>
            {t('newGame.menu.newWorld.title')}
          </h3>
          <p className="ng-menu__subtitle">
            {t('newGame.menu.newWorld.subtitle')}
          </p>
        </header>

        <label className="ng-menu__preset">
          <input
            type="radio"
            name={`${baseId}-preset`}
            checked
            onChange={() => undefined}
          />
          <span className="ng-menu__preset-body">
            <strong className="ng-menu__preset-label">
              {t(NEW_GAME_MENU_PRESET.labelKey)}
            </strong>
            <span className="ng-menu__preset-description">
              {t(NEW_GAME_MENU_PRESET.descriptionKey)}
            </span>
          </span>
        </label>

        <ol className="ng-menu__steps" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((step) => (
            <li className="ng-menu__step" key={step}>
              <span className="ng-menu__dot" />
            </li>
          ))}
        </ol>

        <hr className="ng-menu__divider" />

        <p className="ng-menu__description">{t('newGame.menu.description')}</p>

        <div className="ng-menu__actions">
          <button
            type="button"
            className="btn btn--primary ng-menu__create"
            disabled={blocked}
            title={
              blocked ? t('newGame.blockedCombat') : t('newGame.menu.createWorld')
            }
            onClick={onCreateWorld}
          >
            {t('newGame.menu.createWorld')}
          </button>
          {blocked ? (
            <p className="field__hint" role="note">
              {t('newGame.blockedCombat')}
            </p>
          ) : null}
        </div>
      </section>

      <section className="ng-menu__card ng-menu__heroes" aria-labelledby={listTitleId}>
        <header className="ng-menu__header ng-menu__header--row">
          <div>
            <h3 className="ng-menu__title" id={listTitleId}>
              {t('newGame.menu.heroes.title')}
            </h3>
            <p className="ng-menu__subtitle">
              {t('newGame.menu.heroes.subtitle')}
            </p>
          </div>
          {status === 'ready' ? (
            <span className="ng-menu__count">
              {t('newGame.menu.heroes.count', { count: model.totalHeroCount })}
            </span>
          ) : null}
        </header>

        <label className="ng-menu__search">
          <span className="sr-only">{t('newGame.menu.heroes.search')}</span>
          <input
            className="input"
            type="search"
            value={query}
            placeholder={t('newGame.menu.heroes.searchPlaceholder')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        {status === 'loading' ? (
          <p className="ng-menu__message" role="status">
            {t('newGame.menu.heroes.loading')}
          </p>
        ) : status === 'error' ? (
          <div className="ng-menu__message ng-menu__message--error" role="alert">
            <p>{t('newGame.menu.heroes.error')}</p>
            {loadDetail === '' ? null : (
              <p className="ng-menu__detail">{loadDetail}</p>
            )}
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setReloadNonce((value) => value + 1)}
            >
              {t('newGame.menu.heroes.retry')}
            </button>
          </div>
        ) : model.isEmpty ? (
          <div className="ng-menu__message ng-menu__empty">
            <p className="ng-menu__empty-title">{t('newGame.menu.heroes.empty.title')}</p>
            <p>{t('newGame.menu.heroes.empty.body')}</p>
          </div>
        ) : model.noMatches ? (
          <p className="ng-menu__message" role="status">
            {t('newGame.menu.heroes.noMatches', { query: model.query })}
          </p>
        ) : (
          <div className="ng-menu__scroller">
            <ul className="ng-menu__list" aria-label={t('newGame.menu.heroes.listLabel')}>
              {model.cards.map((card) => {
                const key = heroSessionKey(card.hero.worldId, card.hero.id)
                const heroBlocked = blocked || !card.canContinue
                const hintKey = blocked
                  ? 'newGame.blockedCombat'
                  : card.hintKey
                const hintId =
                  hintKey === null ? undefined : `${baseId}-hint-${card.hero.id}`
                const cardClass = [
                  'ng-menu__hero',
                  card.isActiveHero ? 'ng-menu__hero--active' : '',
                  selectedKey === key ? 'ng-menu__hero--selected' : ''
                ]
                  .filter((value) => value !== '')
                  .join(' ')

                return (
                  <li className="ng-menu__hero-item" key={key}>
                    <button
                      type="button"
                      className={cardClass}
                      disabled={heroBlocked || pendingKey !== null}
                      aria-busy={pendingKey === key}
                      aria-describedby={hintId}
                      title={hintKey === null ? undefined : t(hintKey)}
                      onClick={() => {
                        void selectHero(card)
                      }}
                    >
                      <span className="ng-menu__hero-body">
                        <span className="ng-menu__hero-name">{card.hero.name}</span>
                        <span className="ng-menu__hero-classes">
                          {card.classLine === ''
                            ? t('newGame.menu.hero.classes.none')
                            : card.classLine}
                        </span>
                        <span className="ng-menu__hero-meta">
                          {card.hero.species} · {card.hero.background}
                        </span>
                        <span className="ng-menu__hero-meta">
                          {statusText(card)}
                        </span>
                      </span>
                      <span className="ng-menu__hero-badges">
                        {card.isActiveHero ? (
                          <span className="badge badge--success">
                            {t('newGame.menu.hero.active')}
                          </span>
                        ) : null}
                        {card.showWorldBadge ? (
                          <span className="badge">{card.worldName}</span>
                        ) : null}
                      </span>
                    </button>
                    {hintKey === null ? null : (
                      <p className="ng-menu__hero-hint" id={hintId}>
                        {t(hintKey)}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {actionError === '' ? null : (
          <p className="ng-menu__action-error" role="alert">
            {actionError}
          </p>
        )}
      </section>
    </div>
  )
}

export default NewGameMenu
