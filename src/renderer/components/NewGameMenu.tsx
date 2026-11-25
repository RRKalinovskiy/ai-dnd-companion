import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'

import type { LoadHeroSessionRequest, LoadHeroSessionResult } from '@shared/newGame'
import { isSessionNotFoundFailure } from '@shared/newGame'
import type { WorldId } from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'
import type {
  HeroCardView,
  HeroDeleteRequest,
  HeroDeleteResult,
  WorldDeleteRequest,
  WorldDeleteResult,
  WorldOverviewView,
  WorldSwitchRequest
} from '@shared/worldManagement'

import { useI18n } from '../../i18n'
import { localizedName } from '../../i18n/contentRu'
import { resolveDndApi } from '../mock/mockApi'
import { formatClassId } from './heroSelectModel'
import {
  NEW_GAME_MENU_PRESET,
  buildNewGameMenuModel,
  buildNewGameMenuWorldList,
  deleteHeroInMenu,
  deleteWorldInMenu,
  heroSessionKey,
  loadNewGameMenu,
  planNewGameMenuSelection,
  switchNewGameWorld,
  type NewGameMenuCardModel,
  type NewGameMenuRefresh,
  type NewGameMenuWorldCardModel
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
  switchWorld(request: WorldSwitchRequest): Promise<WorldOverviewView>
  deleteWorld(request: WorldDeleteRequest): Promise<WorldDeleteResult>
  deleteHero(request: HeroDeleteRequest): Promise<HeroDeleteResult>
}

export interface NewGameMenuProps {
  /** Opens the existing world wizard with the preset prefill. */
  onCreateWorld(): void
  /** Fired after the host loaded and swapped the session. */
  onHeroLoaded(result: LoadHeroSessionResult): void
  /**
   * Reloads the host snapshot after the active world or hero was deleted. The
   * menu stays open, so the deleted session cannot leak back into the shell.
   */
  onSessionInvalidated?(): Promise<void> | void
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
    loadHeroSession: (request) => api.game.loadHeroSession(request),
    switchWorld: (request) => api.worlds.switch(request),
    deleteWorld: (request) => api.worlds.delete(request),
    deleteHero: (request) => api.heroes.delete(request)
  }
}

function errorDetail(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/\s+/g, ' ').trim().slice(0, 300)
  }
  return ''
}

function worldStatusClass(tone: NewGameMenuWorldCardModel['statusTone']): string {
  return tone === 'muted' ? 'badge' : `badge badge--${tone}`
}

export function NewGameMenu({
  onCreateWorld,
  onHeroLoaded,
  onSessionInvalidated,
  blocked = false,
  api
}: NewGameMenuProps): ReactElement {
  const { t, locale } = useI18n()
  const baseId = useId()
  const titleId = `${baseId}-title`
  const worldsTitleId = `${baseId}-worlds-title`
  const listTitleId = `${baseId}-list-title`

  const apiAdapter = useMemo<NewGameMenuApi>(
    () => api ?? defaultApi(),
    [api]
  )

  const [worlds, setWorlds] = useState<WorldSummaryView[]>([])
  const [heroes, setHeroes] = useState<HeroCardView[]>([])
  const [selectedWorldId, setSelectedWorldId] = useState<WorldId | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadDetail, setLoadDetail] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)
  const [query, setQuery] = useState('')
  const [unavailableSessions, setUnavailableSessions] = useState<
    ReadonlySet<string>
  >(new Set())
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [pendingWorldId, setPendingWorldId] = useState<WorldId | null>(null)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [confirmHeroKey, setConfirmHeroKey] = useState<string | null>(null)
  const [confirmWorldId, setConfirmWorldId] = useState<WorldId | null>(null)
  const [deletingKey, setDeletingKey] = useState<string | null>(null)
  const [sessionDeleted, setSessionDeleted] = useState<'hero' | 'world' | null>(
    null
  )
  const [actionError, setActionError] = useState('')

  const preferredWorldRef = useRef<WorldId | null>(null)

  // `locale` is a dependency because class labels come from localized content
  // tables, not from the translation function itself.
  const worldModel = useMemo(
    () => buildNewGameMenuWorldList(worlds, selectedWorldId),
    [worlds, selectedWorldId]
  )

  const model = useMemo(
    () =>
      buildNewGameMenuModel(heroes, worlds, {
        selectedWorldId,
        unavailableSessionKeys: unavailableSessions,
        query,
        resolveClassLabel: (classId) =>
          localizedName('class', classId, formatClassId(classId))
      }),
    [heroes, worlds, selectedWorldId, unavailableSessions, query, locale]
  )

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setLoadDetail('')

    void loadNewGameMenu(apiAdapter, preferredWorldRef.current)
      .then((refresh) => {
        if (cancelled) return
        preferredWorldRef.current = refresh.selectedWorldId
        setWorlds(refresh.worlds)
        setSelectedWorldId(refresh.selectedWorldId)
        setHeroes(refresh.heroes)
        setStatus('ready')
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setWorlds([])
        setHeroes([])
        setSelectedWorldId(null)
        setLoadDetail(errorDetail(error))
        setStatus('error')
      })

    return () => {
      cancelled = true
    }
  }, [apiAdapter, reloadNonce])

  const busy =
    pendingKey !== null ||
    pendingWorldId !== null ||
    deletingKey !== null

  const applyRefresh = (refresh: NewGameMenuRefresh): void => {
    preferredWorldRef.current = refresh.selectedWorldId
    setWorlds(refresh.worlds)
    setSelectedWorldId(refresh.selectedWorldId)
    setHeroes(refresh.heroes)
  }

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
    if (busy) {
      return
    }

    setSelectedKey(key)
    setPendingKey(key)
    setActionError('')
    setSessionDeleted(null)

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

  const selectWorld = async (card: NewGameMenuWorldCardModel): Promise<void> => {
    if (blocked) {
      setActionError(t('newGame.blockedCombat'))
      return
    }
    if (!card.canSelect || busy) {
      return
    }
    if (card.world.id === selectedWorldId) {
      return
    }

    setPendingWorldId(card.world.id)
    setActionError('')
    setSessionDeleted(null)
    setConfirmHeroKey(null)
    setConfirmWorldId(null)
    setSelectedKey(null)

    try {
      const refresh = await switchNewGameWorld(apiAdapter, worlds, card.world.id)
      applyRefresh(refresh)
    } catch (error: unknown) {
      const detail = errorDetail(error)
      setActionError(
        detail === ''
          ? t('newGame.menu.worlds.error')
          : `${t('newGame.menu.worlds.error')} ${detail}`
      )
    } finally {
      setPendingWorldId(null)
    }
  }

  const deleteHero = async (card: NewGameMenuCardModel): Promise<void> => {
    if (blocked) {
      setActionError(t('newGame.blockedCombat'))
      return
    }
    if (busy) {
      return
    }

    const key = heroSessionKey(card.hero.worldId, card.hero.id)
    setDeletingKey(key)
    setActionError('')
    setSessionDeleted(null)

    try {
      const result = await deleteHeroInMenu(apiAdapter, card.hero, {
        selectedWorldId,
        ...(onSessionInvalidated === undefined
          ? {}
          : { reloadSession: onSessionInvalidated })
      })
      applyRefresh(result.refresh)
      setConfirmHeroKey(null)
      if (result.wasActive) {
        setSessionDeleted('hero')
      }
      if (result.sessionError !== null) {
        const detail = errorDetail(result.sessionError)
        setActionError(
          detail === ''
            ? t('newGame.menu.delete.error')
            : `${t('newGame.menu.delete.error')} ${detail}`
        )
      }
    } catch (error: unknown) {
      const detail = errorDetail(error)
      setActionError(
        detail === ''
          ? t('newGame.menu.delete.error')
          : `${t('newGame.menu.delete.error')} ${detail}`
      )
    } finally {
      setDeletingKey(null)
    }
  }

  const deleteWorld = async (card: NewGameMenuWorldCardModel): Promise<void> => {
    if (blocked) {
      setActionError(t('newGame.blockedCombat'))
      return
    }
    if (busy) {
      return
    }

    const key = `world:${card.world.id}`
    setDeletingKey(key)
    setActionError('')
    setSessionDeleted(null)

    try {
      const result = await deleteWorldInMenu(apiAdapter, card.world, {
        selectedWorldId,
        ...(onSessionInvalidated === undefined
          ? {}
          : { reloadSession: onSessionInvalidated })
      })
      applyRefresh(result.refresh)
      setConfirmWorldId(null)
      setSelectedKey(null)
      if (result.wasActive) {
        setSessionDeleted('world')
      }
      if (result.sessionError !== null) {
        const detail = errorDetail(result.sessionError)
        setActionError(
          detail === ''
            ? t('newGame.menu.delete.error')
            : `${t('newGame.menu.delete.error')} ${detail}`
        )
      }
    } catch (error: unknown) {
      const detail = errorDetail(error)
      setActionError(
        detail === ''
          ? t('newGame.menu.delete.error')
          : `${t('newGame.menu.delete.error')} ${detail}`
      )
    } finally {
      setDeletingKey(null)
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

        <hr className="ng-menu__divider" />

        <section className="ng-menu__worlds" aria-labelledby={worldsTitleId}>
          <header className="ng-menu__worlds-header">
            <div>
              <h3 className="ng-menu__title" id={worldsTitleId}>
                {t('newGame.menu.worlds.title')}
              </h3>
              <p className="ng-menu__subtitle">
                {t('newGame.menu.worlds.subtitle')}
              </p>
            </div>
            {status === 'ready' ? (
              <span className="ng-menu__count">
                {t('newGame.menu.worlds.count', {
                  count: worldModel.worlds.length
                })}
              </span>
            ) : null}
          </header>

          {status === 'loading' ? (
            <p className="ng-menu__message" role="status">
              {t('newGame.menu.worlds.loading')}
            </p>
          ) : status === 'error' ? (
            <p className="ng-menu__message ng-menu__message--error" role="alert">
              {t('newGame.menu.worlds.loadError')}
            </p>
          ) : worldModel.isEmpty ? (
            <div className="ng-menu__message ng-menu__empty">
              <p>{t('newGame.menu.worlds.empty')}</p>
              <button
                type="button"
                className="btn btn--sm btn--primary"
                disabled={blocked}
                onClick={onCreateWorld}
              >
                {t('newGame.menu.createWorld')}
              </button>
            </div>
          ) : (
            <ul
              className="ng-menu__world-list"
              aria-label={t('newGame.menu.worlds.listLabel')}
            >
              {worldModel.worlds.map((card) => {
                const worldKey = `world:${card.world.id}`
                const deleteDisabled = blocked || busy
                const selectClass = [
                  'ng-menu__world',
                  card.isSelected ? 'ng-menu__world--selected' : '',
                  card.isActive ? 'ng-menu__world--active' : ''
                ]
                  .filter((value) => value !== '')
                  .join(' ')

                return (
                  <li className="ng-menu__world-item" key={worldKey}>
                    <div className="ng-menu__world-row">
                      <button
                        type="button"
                        className={selectClass}
                        aria-pressed={card.isSelected}
                        aria-current={card.isSelected ? 'true' : undefined}
                        disabled={!card.canSelect || blocked || busy}
                        aria-busy={pendingWorldId === card.world.id}
                        title={
                          card.canSelect
                            ? t('newGame.menu.worlds.selectAria', {
                                name: card.world.name
                              })
                            : t('newGame.menu.worlds.unavailableHint')
                        }
                        onClick={() => {
                          void selectWorld(card)
                        }}
                      >
                        <span className="ng-menu__world-body">
                          <span className="ng-menu__world-name">
                            {card.world.name}
                          </span>
                          <span className="ng-menu__world-meta">
                            {t('newGame.menu.worlds.heroes', {
                              count: card.world.heroCount
                            })}
                          </span>
                        </span>
                        <span className="ng-menu__world-badges">
                          {card.isActive ? (
                            <span className="badge badge--success">
                              {t('newGame.menu.worlds.active')}
                            </span>
                          ) : null}
                          <span className={worldStatusClass(card.statusTone)}>
                            {t(card.statusLabelKey)}
                          </span>
                        </span>
                      </button>

                      <div className="ng-menu__world-actions">
                        {confirmWorldId === card.world.id ? (
                          <div
                            className="ng-menu__confirm"
                            role="group"
                            aria-label={t('newGame.menu.world.deleteConfirmAria', {
                              name: card.world.name
                            })}
                          >
                            <span className="ng-menu__confirm-text">
                              {t('newGame.menu.delete.confirm')}
                            </span>
                            <button
                              type="button"
                              className="btn btn--sm btn--danger"
                              disabled={deleteDisabled}
                              onClick={() => {
                                void deleteWorld(card)
                              }}
                            >
                              {deletingKey === worldKey
                                ? t('newGame.menu.delete.pending')
                                : t('newGame.menu.delete.yes')}
                            </button>
                            <button
                              type="button"
                              className="btn btn--sm"
                              disabled={deleteDisabled}
                              onClick={() => setConfirmWorldId(null)}
                            >
                              {t('newGame.menu.delete.no')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="icon-btn ng-menu__delete"
                            aria-label={t('newGame.menu.world.deleteAria', {
                              name: card.world.name
                            })}
                            title={
                              blocked
                                ? t('newGame.blockedCombat')
                                : t('newGame.menu.world.delete')
                            }
                            disabled={deleteDisabled}
                            onClick={() => {
                              setConfirmWorldId(card.world.id)
                              setConfirmHeroKey(null)
                              setActionError('')
                              setSessionDeleted(null)
                            }}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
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

        {sessionDeleted === null ? null : (
          <p className="ng-menu__session-notice" role="status">
            {t(
              sessionDeleted === 'hero'
                ? 'newGame.menu.sessionDeleted.hero'
                : 'newGame.menu.sessionDeleted.world'
            )}
          </p>
        )}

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
            <button
              type="button"
              className="btn btn--sm btn--primary"
              disabled={blocked}
              onClick={onCreateWorld}
            >
              {t('newGame.menu.createWorld')}
            </button>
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
                const heroBlocked = blocked || !card.canContinue || busy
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
                    <div className="ng-menu__hero-row">
                      <button
                        type="button"
                        className={cardClass}
                        disabled={heroBlocked}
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

                      <div className="ng-menu__hero-actions">
                        {confirmHeroKey === key ? (
                          <div
                            className="ng-menu__confirm ng-menu__confirm--hero"
                            role="group"
                            aria-label={t('newGame.menu.hero.deleteConfirmAria', {
                              name: card.hero.name
                            })}
                          >
                            <span className="ng-menu__confirm-text">
                              {t('newGame.menu.delete.confirm')}
                            </span>
                            <button
                              type="button"
                              className="btn btn--sm btn--danger"
                              disabled={blocked || busy}
                              onClick={() => {
                                void deleteHero(card)
                              }}
                            >
                              {deletingKey === key
                                ? t('newGame.menu.delete.pending')
                                : t('newGame.menu.delete.yes')}
                            </button>
                            <button
                              type="button"
                              className="btn btn--sm"
                              disabled={blocked || busy}
                              onClick={() => setConfirmHeroKey(null)}
                            >
                              {t('newGame.menu.delete.no')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="icon-btn ng-menu__delete"
                            aria-label={t('newGame.menu.hero.deleteAria', {
                              name: card.hero.name
                            })}
                            title={
                              blocked
                                ? t('newGame.blockedCombat')
                                : t('newGame.menu.hero.delete')
                            }
                            disabled={blocked || busy}
                            onClick={() => {
                              setConfirmHeroKey(key)
                              setConfirmWorldId(null)
                              setActionError('')
                              setSessionDeleted(null)
                            }}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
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
