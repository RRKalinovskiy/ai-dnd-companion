import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement
} from 'react'

import mapImage from '../assets/azgaar-valcaia.png'
import { useI18n } from '../../i18n'
import {
  clampView,
  DEMO_PARTY_SETTLEMENT_ID,
  DEMO_PINS,
  demoPinsAt,
  demoWorldMap,
  findSettlement,
  findState,
  fitMap,
  fitRegion,
  isSettlementLabelVisible,
  isSettlementVisible,
  markerScreenPoint,
  panBy,
  settlementTypeKey,
  totalPopulation,
  zoomAt
} from './worldMapModel'
import type { MapView, ViewportSize } from './worldMapModel'
import './WorldMap.css'

export interface WorldMapProps {
  open: boolean
  onClose: () => void
  initialSelectedId?: string | null
}

const FALLBACK_VIEWPORT: ViewportSize = { width: 1100, height: 640 }

function markerKind(settlement: (typeof demoWorldMap.settlements)[number]): string {
  if (settlement.capital) return 'capital'
  if (settlement.port) return 'port'
  return settlement.group
}

/**
 * A visual spike for the future world map. It is deliberately renderer-only:
 * the background is an Azgaar export and the settlements are a compact JSON
 * snapshot. Nothing is written to the game store.
 */
export function WorldMap({ open, onClose, initialSelectedId = null }: WorldMapProps): ReactElement | null {
  const { t, formatNumber } = useI18n()
  const [view, setView] = useState<MapView>(() => fitRegion(FALLBACK_VIEWPORT, demoWorldMap))
  const [size, setSize] = useState<ViewportSize>(FALLBACK_VIEWPORT)
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId)
  const [dragging, setDragging] = useState(false)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const sizeRef = useRef(size)
  sizeRef.current = size
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    origin: MapView
    moved: boolean
  } | null>(null)

  const selected = findSettlement(demoWorldMap, selectedId)
  const selectedState = findState(demoWorldMap, selected?.stateId)
  const selectedPins = demoPinsAt(selected?.id ?? null)
  const isPartyHere = selected?.id === DEMO_PARTY_SETTLEMENT_ID

  const subtitle = t('worldMap.subtitle', {
    year: demoWorldMap.year ?? '—',
    states: formatNumber(demoWorldMap.states.length),
    settlements: formatNumber(demoWorldMap.settlements.length)
  })

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement
    closeRef.current?.focus()
    return () => {
      if (previous instanceof HTMLElement) previous.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    setSelectedId(initialSelectedId)
    const stage = stageRef.current
    if (stage === null) return
    const rect = stage.getBoundingClientRect()
    const next = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) }
    setSize(next)
    setView(fitRegion(next, demoWorldMap))
  }, [open, initialSelectedId])

  useEffect(() => {
    if (!open) return
    const stage = stageRef.current
    if (stage === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect === undefined) return
      const next = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) }
      setSize(next)
      setView((current) => clampView(current, next, demoWorldMap))
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    const stage = stageRef.current
    if (stage === null) return
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      const rect = stage.getBoundingClientRect()
      const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      const factor = Math.exp(-event.deltaY * 0.0015)
      setView((current) =>
        zoomAt(current, sizeRef.current, demoWorldMap, current.zoom * factor, anchor)
      )
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [open])

  const zoomBy = useCallback((factor: number): void => {
    const anchor = { x: sizeRef.current.width / 2, y: sizeRef.current.height / 2 }
    setView((current) =>
      zoomAt(current, sizeRef.current, demoWorldMap, current.zoom * factor, anchor)
    )
  }, [])

  const resetRegion = useCallback((): void => {
    setView(fitRegion(sizeRef.current, demoWorldMap))
  }, [])

  const fitWorld = useCallback((): void => {
    setView(fitMap(sizeRef.current, demoWorldMap))
  }, [])

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('[data-map-marker]') !== null) {
      return
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: view,
      moved: false
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true
    setView(panBy(drag.origin, sizeRef.current, demoWorldMap, dx, dy))
  }

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>, clearSelection: boolean): void => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (clearSelection && !drag.moved) setSelectedId(null)
  }

  const handleBackdrop = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget) onClose()
  }

  const markers = useMemo(
    () => demoWorldMap.settlements.filter((settlement) => isSettlementVisible(settlement, view.zoom)),
    [view.zoom]
  )

  if (!open) return null

  return (
    <div className="modal-backdrop world-map-backdrop" onMouseDown={handleBackdrop}>
      <section
        className="world-map"
        role="dialog"
        aria-modal="true"
        aria-labelledby="world-map-title"
      >
        <header className="world-map__header">
          <div className="world-map__heading">
            <p className="world-map__kicker">{t('worldMap.title')}</p>
            <h2 id="world-map-title">{demoWorldMap.name}</h2>
            <p className="world-map__subtitle">{subtitle}</p>
          </div>
          <div className="world-map__header-actions">
            <span className="world-map__badge">{t('worldMap.demoBadge')}</span>
            <button
              ref={closeRef}
              type="button"
              className="icon-btn world-map__close"
              aria-label={t('worldMap.close')}
              title={t('worldMap.close')}
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </header>

        <div className="world-map__content">
          <div
            ref={stageRef}
            className={`world-map__stage${dragging ? ' is-dragging' : ''}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(event) => endDrag(event, true)}
            onPointerCancel={(event) => endDrag(event, false)}
          >
            <img
              className="world-map__image"
              src={mapImage}
              alt=""
              draggable={false}
              style={{
                width: demoWorldMap.width,
                height: demoWorldMap.height,
                transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.zoom})`
              }}
            />

            <div className="world-map__markers">
              {markers.map((settlement) => {
                const point = markerScreenPoint(settlement, view)
                const pins = demoPinsAt(settlement.id)
                const state = findState(demoWorldMap, settlement.stateId)
                const isSelected = settlement.id === selectedId
                const isParty = settlement.id === DEMO_PARTY_SETTLEMENT_ID
                const showLabel =
                  isSelected ||
                  pins.length > 0 ||
                  isParty ||
                  isSettlementLabelVisible(settlement, view.zoom)
                const title = t('worldMap.markerTitle', {
                  name: settlement.name,
                  state: state?.name ?? ''
                })
                return (
                  <button
                    key={settlement.id}
                    type="button"
                    data-map-marker=""
                    className={[
                      'world-map__marker',
                      `world-map__marker--${markerKind(settlement)}`,
                      isSelected ? 'is-selected' : '',
                      isParty ? 'is-party' : '',
                      pins.length > 0 ? 'has-npc' : ''
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{ left: `${point.left}px`, top: `${point.top}px` }}
                    aria-label={title}
                    aria-pressed={isSelected}
                    title={title}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation()
                      setSelectedId(settlement.id)
                    }}
                  >
                    <span className="world-map__marker-dot" aria-hidden="true" />
                    {isParty ? (
                      <span className="world-map__marker-party" aria-hidden="true">
                        ◆
                      </span>
                    ) : null}
                    {pins.length > 0 ? (
                      <span className="world-map__marker-npc" aria-hidden="true">
                        {pins.length}
                      </span>
                    ) : null}
                    {showLabel ? (
                      <span className="world-map__marker-label">{settlement.name}</span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            <div className="world-map__controls">
              <button
                type="button"
                className="world-map__control"
                aria-label={t('worldMap.zoomIn')}
                title={t('worldMap.zoomIn')}
                onClick={() => zoomBy(1.35)}
              >
                +
              </button>
              <button
                type="button"
                className="world-map__control"
                aria-label={t('worldMap.zoomOut')}
                title={t('worldMap.zoomOut')}
                onClick={() => zoomBy(1 / 1.35)}
              >
                −
              </button>
              <button
                type="button"
                className="world-map__control"
                aria-label={t('worldMap.reset')}
                title={t('worldMap.reset')}
                onClick={resetRegion}
              >
                ⌂
              </button>
              <button
                type="button"
                className="world-map__control"
                aria-label={t('worldMap.fit')}
                title={t('worldMap.fit')}
                onClick={fitWorld}
              >
                ⤢
              </button>
              <span className="world-map__zoom">{Math.round(view.zoom * 100)}%</span>
            </div>

            <div className="world-map__legend">
              <span className="world-map__legend-title">{t('worldMap.legend')}</span>
              <span className="world-map__legend-item">
                <i className="world-map__legend-mark world-map__legend-mark--capital" />
                {t('worldMap.legend.capital')}
              </span>
              <span className="world-map__legend-item">
                <i className="world-map__legend-mark world-map__legend-mark--city" />
                {t('worldMap.legend.city')}
              </span>
              <span className="world-map__legend-item">
                <i className="world-map__legend-mark world-map__legend-mark--town" />
                {t('worldMap.legend.town')}
              </span>
              <span className="world-map__legend-item">
                <i className="world-map__legend-mark world-map__legend-mark--npc" />
                {t('worldMap.legend.npc')}
              </span>
            </div>

            <p className="world-map__pan-hint">{t('worldMap.panHint')}</p>
          </div>

          <aside className="world-map__panel" aria-live="polite">
            {selected === undefined ? (
              <>
                <p className="world-map__panel-kicker">{t('worldMap.overview')}</p>
                <h3>{demoWorldMap.name}</h3>
                <p className="world-map__panel-subtitle">{subtitle}</p>
                <div className="world-map__stats">
                  <div>
                    <strong>{formatNumber(demoWorldMap.states.length)}</strong>
                    <span>{t('worldMap.states')}</span>
                  </div>
                  <div>
                    <strong>{formatNumber(demoWorldMap.settlements.length)}</strong>
                    <span>{t('worldMap.settlements')}</span>
                  </div>
                  <div>
                    <strong>{formatNumber(totalPopulation(demoWorldMap))}</strong>
                    <span>{t('worldMap.population')}</span>
                  </div>
                </div>

                <p className="world-map__panel-label">{t('worldMap.demoPlaces')}</p>
                <div className="world-map__places">
                  {DEMO_PINS.map((pin) => {
                    const settlement = findSettlement(demoWorldMap, pin.settlementId)
                    if (settlement === undefined) return null
                    return (
                      <button
                        key={pin.settlementId}
                        type="button"
                        className="world-map__place"
                        onClick={() => setSelectedId(settlement.id)}
                      >
                        <span className="world-map__place-mark" aria-hidden="true">
                          {pin.kind === 'merchant' ? '◆' : '⚑'}
                        </span>
                        <span>
                          <strong>
                            {t(
                              pin.kind === 'merchant'
                                ? 'worldMap.pin.mirta'
                                : 'worldMap.pin.guild'
                            )}
                          </strong>
                          <small>{settlement.name}</small>
                        </span>
                      </button>
                    )
                  })}
                </div>

                <p className="world-map__panel-hint">{t('worldMap.selectHint')}</p>
                <button type="button" className="btn world-map__back" onClick={fitWorld}>
                  {t('worldMap.fit')}
                </button>
              </>
            ) : (
              <>
                <p className="world-map__panel-kicker">{t('worldMap.selected')}</p>
                <div className="world-map__place-head">
                  <span
                    className="world-map__state-swatch"
                    style={{ background: selectedState?.color ?? '#8a8a8a' }}
                    aria-hidden="true"
                  />
                  <div>
                    <h3>{selected.name}</h3>
                    <p>
                      {selectedState?.name ?? '—'} · {t(settlementTypeKey(selected))}
                    </p>
                  </div>
                </div>

                <dl className="world-map__facts">
                  <div>
                    <dt>{t('worldMap.population')}</dt>
                    <dd>
                      {t('worldMap.people', {
                        count: formatNumber(selected.population)
                      })}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('worldMap.coords')}</dt>
                    <dd>
                      {Math.round(selected.x)}, {Math.round(selected.y)}
                    </dd>
                  </div>
                </dl>

                {isPartyHere ? (
                  <div className="world-map__callout">
                    <strong>{t('worldMap.party')}</strong>
                    <p>{t('worldMap.partyDetail')}</p>
                  </div>
                ) : null}

                {selectedPins.length > 0 ? (
                  <>
                    <p className="world-map__panel-label">{t('worldMap.knownNpcs')}</p>
                    <div className="world-map__pins">
                      {selectedPins.map((pin) => (
                        <div key={pin.settlementId} className="world-map__pin">
                          <span className="world-map__pin-icon" aria-hidden="true">
                            {pin.kind === 'merchant' ? '◆' : '⚑'}
                          </span>
                          <div>
                            <strong>
                              {t(
                                pin.kind === 'merchant'
                                  ? 'worldMap.pin.mirta'
                                  : 'worldMap.pin.guild'
                              )}
                            </strong>
                            <p>
                              {t(
                                pin.kind === 'merchant'
                                  ? 'worldMap.pin.mirtaDetail'
                                  : 'worldMap.pin.guildDetail'
                              )}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}

                <button
                  type="button"
                  className="btn btn--primary world-map__travel"
                  disabled
                  title={t('worldMap.travelDemo')}
                >
                  {t('worldMap.travel')}
                </button>
                <button
                  type="button"
                  className="btn world-map__back"
                  onClick={() => setSelectedId(null)}
                >
                  {t('worldMap.back')}
                </button>
              </>
            )}
          </aside>
        </div>

        <footer className="world-map__footer">
          <p>{t('worldMap.demoNote')}</p>
          <span className="world-map__credit">{t('worldMap.credit')}</span>
        </footer>
      </section>
    </div>
  )
}

export default WorldMap
