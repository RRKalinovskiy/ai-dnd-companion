import { useEffect, useRef } from 'react'
import type { ReactNode, ReactElement } from 'react'

import { useI18n } from '../../i18n'

export type RailView = 'adventure' | 'journal' | 'heroes'

interface LayoutProps {
  campaignName: string
  sessionLabel: string
  activeView: RailView
  rightCollapsed: boolean
  center: ReactNode
  right: ReactNode
  overlays: ReactNode
  journalCount?: number
  worldCount?: number
  /** Hero gold pieces shown in the topbar; omit or `undefined` to hide. */
  gold?: number
  onNavigate: (view: RailView) => void
  onToggleRight: () => void
  onCloseRight: () => void
  onOpenSettings: () => void
  onCreateCharacter: () => void
  createCharacterDisabled?: boolean
  /** Session-aware topbar copy; defaults keep the legacy new-character label. */
  createCharacterLabel?: string
  createCharacterHint?: string
  createCharacterAriaLabel?: string
  /** Release-safe demo combat entry point, shown when a hero is selected. */
  polygonVisible?: boolean
  polygonDisabled?: boolean
  polygonHint?: string
  onOpenPolygon?: () => void
  /** Demo world map entry point, shown when a hero is selected. */
  worldMapVisible?: boolean
  worldMapDisabled?: boolean
  worldMapHint?: string
  onOpenWorldMap?: () => void
}

interface RailItem {
  id: RailView
  label: string
  icon: ReactElement
  badge?: number
}

function D20Icon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M12 2.5 21 7.7v8.6L12 21.5 3 16.3V7.7l9-5.2Z" strokeLinejoin="round" />
      <path d="M12 2.5v19M3 7.7l9 4.8 9-4.8" strokeLinejoin="round" />
    </svg>
  )
}

function AdventureIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1 5.1-2.1Z" strokeLinejoin="round" />
    </svg>
  )
}

function JournalIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <path d="M4 4.5h5.5A2.5 2.5 0 0 1 12 7v13a2.5 2.5 0 0 0-2.5-2.5H4Z" strokeLinejoin="round" />
      <path d="M20 4.5h-5.5A2.5 2.5 0 0 0 12 7v13a2.5 2.5 0 0 1 2.5-2.5H20Z" strokeLinejoin="round" />
      <path d="M7 8.5h2M15 8.5h2M7 12h2M15 12h2" strokeLinecap="round" />
    </svg>
  )
}

function HeroesIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19.5a5.5 5.5 0 0 1 11 0" strokeLinecap="round" />
      <circle cx="17" cy="9" r="2.4" />
      <path d="M15 14.3a4.6 4.6 0 0 1 5.5 4.2" strokeLinecap="round" />
    </svg>
  )
}

function MapIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z" strokeLinejoin="round" />
      <path d="M9 3v15M15 6v15" strokeLinejoin="round" />
    </svg>
  )
}

function SettingsIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" />
      <path
        d="M19.4 14.8a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.11a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.11a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.11a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.11a1.7 1.7 0 0 0-1.49.8Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ChevronRightIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ChevronLeftIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="m15 5-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CoinIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <circle cx="12" cy="12" r="8.2" />
      <circle cx="12" cy="12" r="4.6" strokeDasharray="1.7 2.1" />
    </svg>
  )
}

export default function Layout({
  campaignName,
  sessionLabel,
  activeView,
  rightCollapsed,
  center,
  right,
  overlays,
  journalCount = 0,
  worldCount = 0,
  gold,
  onNavigate,
  onToggleRight,
  onCloseRight,
  onOpenSettings,
  onCreateCharacter,
  createCharacterDisabled = false,
  createCharacterLabel,
  createCharacterHint,
  createCharacterAriaLabel,
  polygonVisible = false,
  polygonDisabled = false,
  polygonHint,
  onOpenPolygon,
  worldMapVisible = false,
  worldMapDisabled = false,
  worldMapHint,
  onOpenWorldMap
}: LayoutProps): ReactElement {
  const { t, formatNumber } = useI18n()
  const workspaceRef = useRef<HTMLElement | null>(null)

  // Journal scroll must not survive into the fixed-height chat view: the
  // workspace is no longer a scroller there, so a stale offset would clip the
  // chat header. Reset it whenever the chat view becomes active.
  useEffect(() => {
    if (activeView === 'adventure') {
      workspaceRef.current?.scrollTo({ top: 0, left: 0 })
    }
  }, [activeView])

  const newGameLabel = createCharacterLabel ?? t('action.newCharacter')
  const newGameHint =
    createCharacterHint ??
    (createCharacterDisabled
      ? t('app.createCharacterBlocked')
      : t('app.createCharacterHint'))
  const newGameAriaLabel = createCharacterAriaLabel ?? newGameLabel
  const railItems: readonly RailItem[] = [
    { id: 'adventure', label: t('nav.adventure'), icon: <AdventureIcon /> },
    { id: 'journal', label: t('nav.journal'), icon: <JournalIcon />, badge: journalCount },
    { id: 'heroes', label: t('nav.heroesWorld'), icon: <HeroesIcon />, badge: worldCount }
  ]

  return (
    <div className="app-shell" data-right-collapsed={rightCollapsed}>
      <a className="skip-link" href="#workspace">
        {t('app.skipToContent')}
      </a>
      <header className="topbar">
        <div className="topbar__brand">
          <span className="brand-mark" aria-hidden="true">
            <D20Icon />
          </span>
          <div className="topbar__titles">
            <h1 className="topbar__campaign">{campaignName}</h1>
            <p className="topbar__session">{sessionLabel}</p>
          </div>
        </div>

        <div className="topbar__actions">
          {gold !== undefined ? (
            <span
              className="topbar__gold"
              title={t('app.goldTitle', { gold })}
              aria-label={t('app.goldTitle', { gold })}
            >
              <span className="topbar__gold-coin" aria-hidden="true">
                <CoinIcon />
              </span>
              <strong className="topbar__gold-value">{formatNumber(gold)}</strong>
              <span className="topbar__gold-unit">{t('sheet.currency.gpShort')}</span>
            </span>
          ) : null}
          <span className="topbar__status" title={t('app.localSessionTitle')}>
            <span className="topbar__status-dot" aria-hidden="true" />
            {t('app.localGameLabel')}
          </span>
          {worldMapVisible && onOpenWorldMap !== undefined ? (
            <button
              type="button"
              className="btn topbar__world-map"
              aria-label={t('worldMap.button')}
              aria-haspopup="dialog"
              title={worldMapHint ?? t('worldMap.hint')}
              disabled={worldMapDisabled}
              onClick={onOpenWorldMap}
            >
              <MapIcon />
              <span className="topbar__create-text">{t('worldMap.button')}</span>
            </button>
          ) : null}
          {polygonVisible && onOpenPolygon !== undefined ? (
            <button
              type="button"
              className="btn topbar__polygon"
              aria-label={t('polygon.button')}
              aria-haspopup="dialog"
              title={polygonHint ?? t('polygon.hint')}
              disabled={polygonDisabled}
              onClick={onOpenPolygon}
            >
              <span aria-hidden="true">⚔</span>
              <span className="topbar__create-text">{t('polygon.button')}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn--primary"
            aria-label={newGameAriaLabel}
            aria-haspopup="dialog"
            title={newGameHint}
            disabled={createCharacterDisabled}
            onClick={onCreateCharacter}
          >
            <span aria-hidden="true">+</span>
            <span className="topbar__create-text">{newGameLabel}</span>
          </button>
          <button
            type="button"
            className="icon-btn topbar__toggle"
            aria-label={
              rightCollapsed ? t('app.showRightPanel') : t('app.collapseRightPanel')
            }
            aria-expanded={!rightCollapsed}
            aria-controls="right-rail"
            title={rightCollapsed ? t('app.showHeroPanel') : t('app.collapseHeroPanel')}
            onClick={onToggleRight}
          >
            {rightCollapsed ? <ChevronLeftIcon /> : <ChevronRightIcon />}
          </button>
        </div>
      </header>

      <div className="app-body">
        <nav className="rail" aria-label={t('nav.main')}>
          <div className="rail__nav">
            {railItems.map((item) => {
              const active = activeView === item.id
              const badge = item.badge ?? 0
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`rail-btn${active ? ' is-active' : ''}`}
                  aria-label={
                    badge > 0
                      ? t('nav.itemWithBadge', { label: item.label, count: badge })
                      : item.label
                  }
                  title={item.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onNavigate(item.id)}
                >
                  {item.icon}
                  {badge > 0 ? (
                    <span className="rail-btn__badge" aria-hidden="true">
                      {badge > 99 ? '99+' : badge}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>

          <div className="rail__footer">
            <button
              type="button"
              className="rail-btn"
              aria-label={t('action.openSettings')}
              title={t('action.openSettings')}
              onClick={onOpenSettings}
            >
              <SettingsIcon />
            </button>
          </div>
        </nav>

        <main
          className="workspace"
          id="workspace"
          data-view={activeView}
          ref={workspaceRef}
          tabIndex={-1}
        >
          <div className="workspace__inner">{center}</div>
        </main>

        {!rightCollapsed ? (
          <button
            type="button"
            className="right-scrim"
            aria-label={t('app.closeHeroPanel')}
            onClick={onCloseRight}
          />
        ) : null}

        <aside
          className="right-rail"
          id="right-rail"
          aria-label={t('app.heroPanel')}
          hidden={rightCollapsed}
        >
          <div className="right-rail__scroll">{right}</div>
        </aside>

      </div>

      {overlays}
    </div>
  )
}
