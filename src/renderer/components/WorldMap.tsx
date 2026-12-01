import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement
} from 'react'

import portSvg from '@content/maps/valcaia-port.svg?url'
import eastTerrain from '@content/maps/valcaia-east-terrain.svg?url'
import villageMap from '@content/maps/valcaia-village.png?url'
import westTerrain from '@content/maps/valcaia-west-terrain.svg?url'
import type { MapMerchant, MapSummary, MapView } from '@shared/map'
import { useI18n } from '../../i18n'
import { resolveDndApi } from '../mock/mockApi'
import {
  clampTransform,
  fitMap,
  isNodeLabelVisible,
  isNodeVisible,
  nodeKindKey,
  nodeScreenPoint,
  panBy,
  pickName,
  pickSummaryName,
  zoomAt
} from './worldMapModel'
import type { MapTransform, ViewportSize } from './worldMapModel'
import './WorldMap.css'

export interface WorldMapProps {
  open: boolean
  onClose: () => void
}

const FALLBACK_VIEWPORT: ViewportSize = { width: 1000, height: 640 }

const MAP_ASSETS: Record<string, string> = {
  'valcaia-region': eastTerrain,
  'valcaia-west': westTerrain,
  'valcaia-port': portSvg,
  'valcaia-village': villageMap
}

function mapKindKey(kind: MapSummary['level']): 'worldMap.level.region' | 'worldMap.level.city' {
  return kind === 'city' ? 'worldMap.level.city' : 'worldMap.level.region'
}

/**
 * Phase 9 map screen: player-safe projections from `map:*`, vector template
 * backgrounds, region -> city navigation and no hidden points.
 */
export function WorldMap({ open, onClose }: WorldMapProps): ReactElement | null {
  const { t, locale, formatNumber } = useI18n()
  const [summaries, setSummaries] = useState<MapSummary[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [data, setData] = useState<MapView | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [transform, setTransform] = useState<MapTransform>({ zoom: 1, x: 0, y: 0 })
  const [size, setSize] = useState<ViewportSize>(FALLBACK_VIEWPORT)
  const [dragging, setDragging] = useState(false)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const sizeRef = useRef(size)
  sizeRef.current = size
  const currentRef = useRef<MapSummary | null>(null)
  const transformRef = useRef(transform)
  transformRef.current = transform
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    origin: MapTransform
    moved: boolean
  } | null>(null)

  const current = useMemo(
    () => summaries.find((summary) => summary.id === currentId) ?? null,
    [summaries, currentId]
  )
  currentRef.current = current
  const selected = data?.nodes.find((node) => node.id === selectedId) ?? null
  const selectedMerchants =
    selected === null
      ? []
      : (data?.merchants.filter((merchant) => merchant.nodeId === selected.id) ?? [])
  const partyNodeId = data?.map.partyNodeId ?? null
  const parent = current?.parentMapId
    ? summaries.find((summary) => summary.id === current.parentMapId) ?? null
    : null
  const childCity =
    current?.level === 'region'
      ? summaries.find(
          (summary) => summary.parentMapId === current.id && summary.level === 'city'
        ) ?? null
      : null

  const loadMap = useCallback(
    async (mapId: string): Promise<void> => {
      setLoading(true)
      setError(null)
      try {
        const next = await resolveDndApi().map.view({ mapId })
        setData(next)
        setCurrentId(mapId)
        setSelectedId(null)
      } catch {
        setError(t('worldMap.error'))
        setData(null)
      } finally {
        setLoading(false)
      }
    },
    [t]
  )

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
    let cancelled = false
    setLoading(true)
    setError(null)
    // Never flash the previous world's map while the new list is loading.
    setSummaries([])
    setData(null)
    setCurrentId(null)
    setSelectedId(null)
    void (async () => {
      try {
        const list = await resolveDndApi().map.list()
        if (cancelled) return
        setSummaries(list)
        const start = list.find((summary) => summary.level === 'region') ?? list[0]
        if (start === undefined) {
          setData(null)
          setCurrentId(null)
          setLoading(false)
          return
        }
        const next = await resolveDndApi().map.view({ mapId: start.id })
        if (cancelled) return
        setData(next)
        setCurrentId(start.id)
      } catch {
        if (!cancelled) setError(t('worldMap.error'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, t])

  useEffect(() => {
    if (!open) return
    const stage = stageRef.current
    if (stage === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect === undefined) return
      const next = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) }
      setSize(next)
      setTransform((value) => clampTransform(value, next, currentRef.current ?? FALLBACK_VIEWPORT))
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [open])

  useEffect(() => {
    if (!open || current === null) return
    setTransform(
      fitMap(sizeRef.current, { width: current.width, height: current.height })
    )
  }, [open, current?.id, current?.width, current?.height])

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
      const currentMap = currentRef.current
      if (currentMap === null) return
      const rect = stage.getBoundingClientRect()
      const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      const factor = Math.exp(-event.deltaY * 0.0015)
      setTransform((value) =>
        zoomAt(
          value,
          sizeRef.current,
          { width: currentMap.width, height: currentMap.height },
          value.zoom * factor,
          anchor
        )
      )
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [open])

  const zoomBy = useCallback((factor: number): void => {
    const currentMap = currentRef.current
    if (currentMap === null) return
    const anchor = { x: sizeRef.current.width / 2, y: sizeRef.current.height / 2 }
    setTransform((value) =>
      zoomAt(
        value,
        sizeRef.current,
        { width: currentMap.width, height: currentMap.height },
        value.zoom * factor,
        anchor
      )
    )
  }, [])

  const resetMap = useCallback((): void => {
    const currentMap = currentRef.current
    if (currentMap === null) return
    setTransform(fitMap(sizeRef.current, { width: currentMap.width, height: currentMap.height }))
  }, [])

  const openMerchantTrade = useCallback(
    async (merchant: MapMerchant): Promise<void> => {
      if (merchant.tradeMerchantId === null) return
      setError(null)
      try {
        await resolveDndApi().game.dispatch({
          type: 'trade.open',
          merchantId: merchant.tradeMerchantId
        })
        onClose()
      } catch {
        setError(t('worldMap.tradeError'))
      }
    },
    [onClose, t]
  )

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('[data-map-marker]') !== null) {
      return
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: transformRef.current,
      moved: false
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    const currentMap = currentRef.current
    if (drag === null || drag.pointerId !== event.pointerId || currentMap === null) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true
    setTransform(
      panBy(
        drag.origin,
        sizeRef.current,
        { width: currentMap.width, height: currentMap.height },
        dx,
        dy
      )
    )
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

  if (!open) return null

  const nodes = data?.nodes ?? []
  const visibleNodes = nodes.filter((node) =>
    isNodeVisible(node, transform.zoom, selectedId, partyNodeId)
  )
  const settlements = nodes.filter((node) => node.kind === 'settlement')
  const image = current === null ? undefined : MAP_ASSETS[current.templateId]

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
            <div className="world-map__title-row">
              {parent !== null ? (
                <button
                  type="button"
                  className="world-map__back-link"
                  onClick={() => void loadMap(parent.id)}
                >
                  ← {t('worldMap.backToRegion')}
                </button>
              ) : null}
              <h2 id="world-map-title">
                {current === null ? t('worldMap.title') : pickSummaryName(current, locale)}
              </h2>
              {current !== null ? (
                <span className="world-map__level">{t(mapKindKey(current.level))}</span>
              ) : null}
            </div>
            <p className="world-map__subtitle">
              {t('worldMap.discoveredOnly')} · {formatNumber(nodes.length)} {t('worldMap.nodes')}
            </p>
          </div>
          <div className="world-map__header-actions">
            <span className="world-map__badge">{t('worldMap.liveBadge')}</span>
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
            {image !== undefined && current !== null ? (
              <img
                className="world-map__image"
                src={image}
                alt=""
                draggable={false}
                style={{
                  width: current.width,
                  height: current.height,
                  transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.zoom})`
                }}
              />
            ) : (
              <div className="world-map__image-fallback" aria-hidden="true" />
            )}

            <div className="world-map__markers">
              {visibleNodes.map((node) => {
                const point = nodeScreenPoint(node, transform)
                const isSelected = node.id === selectedId
                const isParty = node.id === partyNodeId
                const showLabel = isNodeLabelVisible(
                  node,
                  transform.zoom,
                  selectedId,
                  partyNodeId
                )
                const title = `${pickName(node, locale)} · ${t(nodeKindKey(node.kind))}`
                return (
                  <button
                    key={node.id}
                    type="button"
                    data-map-marker=""
                    className={[
                      'world-map__marker',
                      `world-map__marker--${node.kind}`,
                      isSelected ? 'is-selected' : '',
                      isParty ? 'is-party' : ''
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
                      setSelectedId(node.id)
                    }}
                  >
                    <span className="world-map__marker-dot" aria-hidden="true" />
                    {isParty ? (
                      <span className="world-map__marker-party" aria-hidden="true">
                        ◆
                      </span>
                    ) : null}
                    {showLabel ? (
                      <span className="world-map__marker-label">{pickName(node, locale)}</span>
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
                onClick={resetMap}
              >
                ⌂
              </button>
              <span className="world-map__zoom">{Math.round(transform.zoom * 100)}%</span>
            </div>

            <div className="world-map__legend">
              <span className="world-map__legend-title">{t('worldMap.legend')}</span>
              <span className="world-map__legend-item">
                <i className="world-map__legend-mark world-map__legend-mark--city" />
                {t('worldMap.type.settlement')}
              </span>
              <span className="world-map__legend-item">
                <i className="world-map__legend-mark world-map__legend-mark--town" />
                {t('worldMap.type.poi')}
              </span>
              <span className="world-map__legend-item">
                <i className="world-map__legend-mark world-map__legend-mark--npc" />
                {t('worldMap.legend.npc')}
              </span>
            </div>

            <p className="world-map__pan-hint">{t('worldMap.panHint')}</p>

            {loading ? (
              <div className="world-map__loading" role="status">
                {t('worldMap.loading')}
              </div>
            ) : null}
            {error !== null ? (
              <div className="world-map__error" role="alert">
                {error}
              </div>
            ) : null}
            {!loading && error === null && data === null ? (
              <div className="world-map__empty" role="status">
                {t('worldMap.empty')}
              </div>
            ) : null}
          </div>

          <aside className="world-map__panel" aria-live="polite">
            {selected === null ? (
              <>
                <p className="world-map__panel-kicker">{t('worldMap.overview')}</p>
                <h3>{current === null ? t('worldMap.title') : pickSummaryName(current, locale)}</h3>
                <p className="world-map__panel-subtitle">{t('worldMap.discoveredOnly')}</p>
                <div className="world-map__stats">
                  <div>
                    <strong>{formatNumber(nodes.length)}</strong>
                    <span>{t('worldMap.nodes')}</span>
                  </div>
                  <div>
                    <strong>{formatNumber(settlements.length)}</strong>
                    <span>{t('worldMap.type.settlement')}</span>
                  </div>
                </div>

                {childCity !== null ? (
                  <button
                    type="button"
                    className="btn btn--primary world-map__travel"
                    onClick={() => void loadMap(childCity.id)}
                  >
                    {t('worldMap.openCity')}
                  </button>
                ) : null}

                <p className="world-map__panel-label">{t('worldMap.settlements')}</p>
                <div className="world-map__places">
                  {settlements.map((node) => (
                    <button
                      key={node.id}
                      type="button"
                      className="world-map__place"
                      onClick={() => setSelectedId(node.id)}
                    >
                      <span className="world-map__place-mark" aria-hidden="true">
                        ◆
                      </span>
                      <span>
                        <strong>{pickName(node, locale)}</strong>
                        <small>{node.description}</small>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="world-map__panel-hint">{t('worldMap.selectNode')}</p>
              </>
            ) : (
              <>
                <p className="world-map__panel-kicker">{t('worldMap.selected')}</p>
                <div className="world-map__place-head">
                  <span className="world-map__state-swatch" aria-hidden="true" />
                  <div>
                    <h3>{pickName(selected, locale)}</h3>
                    <p>{t(nodeKindKey(selected.kind))}</p>
                  </div>
                </div>
                <p className="world-map__panel-hint">
                  {selected.description.length > 0
                    ? selected.description
                    : t('worldMap.selectNode')}
                </p>
                {selected.id === partyNodeId ? (
                  <div className="world-map__callout">
                    <strong>{t('worldMap.partyHere')}</strong>
                  </div>
                ) : null}
                {selectedMerchants.length > 0 ? (
                  <>
                    <p className="world-map__panel-label">{t('worldMap.merchants')}</p>
                    <div className="world-map__pins">
                      {selectedMerchants.map((merchant) => (
                        <div key={merchant.id} className="world-map__pin">
                          <span className="world-map__pin-icon" aria-hidden="true">
                            ◆
                          </span>
                          <div>
                            <strong>
                              {locale === 'en'
                                ? merchant.nameEn || merchant.templateSlotId
                                : merchant.nameRu || merchant.templateSlotId}
                            </strong>
                            <p>{merchant.rarity}</p>
                            {merchant.tradeMerchantId !== null ? (
                              <button
                                type="button"
                                className="btn btn--primary world-map__trade"
                                onClick={() => void openMerchantTrade(merchant)}
                              >
                                {t('worldMap.trade')}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}
                {selected.kind === 'settlement' &&
                childCity !== null &&
                selected.id === partyNodeId ? (
                  <button
                    type="button"
                    className="btn btn--primary world-map__travel"
                    onClick={() => void loadMap(childCity.id)}
                  >
                    {t('worldMap.openCity')}
                  </button>
                ) : null}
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
