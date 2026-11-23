import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactElement
} from 'react'
import type { Item } from '@shared/contracts'
import type { TradeCartLine, TradeDirection, TradeSlice } from '@shared/phase6'
import { useI18n } from '../../i18n'
import { localizedDescription } from '../../i18n/content'
import { localizedName } from '../../i18n/contentRu'

import { ItemIcon } from './ItemIcon'
import { RarityFrame } from './RarityFrame'
import {
  TRADE_CATEGORY_LABELS,
  addCartLine,
  buildBuyRows,
  buildSellRows,
  cartQty,
  cartTotalCp,
  changeCartQty,
  createOfferId,
  describeTradeAvailability,
  describeTradeError,
  filterTradeRows,
  formatCp,
  formatWallet,
  qualityTierLabel,
  quoteMatchesCart,
  rarityLabel,
  removeCartLine,
  tradeCategoryLabel,
  tradeDirectionLabel,
  tradeItemDetails,
  type TradeCategoryFilter,
  type TradeRow
} from './tradeWindowModel'

import './TradeWindow.css'

export interface TradeQuoteAction {
  merchantId: string
  direction: TradeDirection
  lines: TradeCartLine[]
  offerId: string
}

export interface TradeCommitAction {
  offerId: string
  direction: TradeDirection
  lines: TradeCartLine[]
  expectedTotalCp: number
}

export interface TradeWindowProps {
  trade: TradeSlice
  /** The player's inventory supplies the sell tab. */
  inventory: readonly Item[]
  /** Disables every mutating control while the host resolves an intent. */
  busy?: boolean
  /** Host rejection message for the current action. */
  error?: string | null
  onQuote: (action: TradeQuoteAction) => void
  onCommit: (action: TradeCommitAction) => void
  onClose: () => void
}

function focusableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    )
  ).filter(
    (element) =>
      element.tabIndex >= 0 &&
      element.getClientRects().length > 0 &&
      element.closest('[hidden]') === null &&
      element.getAttribute('aria-hidden') !== 'true'
  )
}

function itemLabel(row: { itemId: string; name: string }): string {
  return localizedName('item', row.itemId, row.name)
}

function cartLineName(row: TradeRow | undefined, itemId: string): string {
  return row === undefined ? itemId : itemLabel(row)
}

export function TradeWindow({
  trade,
  inventory,
  busy = false,
  error = null,
  onQuote,
  onCommit,
  onClose
}: TradeWindowProps): ReactElement {
  const { locale, t } = useI18n()
  const titleId = useId()
  const detailsTitleId = useId()
  const detailsDescriptionId = useId()
  const panelRef = useRef<HTMLElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const detailsPanelRef = useRef<HTMLElement | null>(null)
  const detailsCloseRef = useRef<HTMLButtonElement | null>(null)
  const detailsTriggerRef = useRef<HTMLButtonElement | null>(null)
  const lastVisitRef = useRef<string | null>(null)
  const lastResultKeyRef = useRef<string | null>(null)

  const [direction, setDirection] = useState<TradeDirection>('buy')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<TradeCategoryFilter>('all')
  const [cart, setCart] = useState<TradeCartLine[]>([])
  const [detailsId, setDetailsId] = useState<string | null>(null)

  const allRows = useMemo(
    () =>
      direction === 'buy'
        ? buildBuyRows(trade, t)
        : buildSellRows(trade, inventory, t),
    [direction, inventory, t, trade]
  )
  const rows = useMemo(
    () => filterTradeRows(allRows, query, category),
    [allRows, category, query]
  )
  const rowById = useMemo(
    () => new Map(allRows.map((row) => [row.itemId, row])),
    [allRows]
  )
  const detailsRow = detailsId === null ? undefined : rowById.get(detailsId)
  const details =
    detailsRow === undefined ? null : tradeItemDetails(detailsRow, t, locale)
  const detailsInCart = detailsRow === undefined ? 0 : cartQty(cart, detailsRow.itemId)

  const cartReady = quoteMatchesCart(trade, direction, cart)
  const previewTotalCp = cartTotalCp(trade, direction, cart)
  const totalCp = cartReady && trade.quote !== null ? trade.quote.totalCp : previewTotalCp
  const notice = describeTradeError(error, t)
  const merchantName = localizedName(
    'npc',
    trade.merchant.merchantId,
    trade.merchant.name
  )

  useEffect(() => {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const timer = window.setTimeout(() => closeRef.current?.focus(), 0)
    return () => {
      window.clearTimeout(timer)
      const target = returnFocusRef.current
      returnFocusRef.current = null
      if (target !== null) {
        window.setTimeout(() => target.focus(), 0)
      }
    }
  }, [])

  useEffect(() => {
    if (detailsId === null) {
      return
    }
    const trigger = detailsTriggerRef.current
    const timer = window.setTimeout(() => detailsCloseRef.current?.focus(), 0)
    return () => {
      window.clearTimeout(timer)
      if (trigger !== null && trigger.isConnected) {
        trigger.focus()
      }
    }
  }, [detailsId])

  useEffect(() => {
    if (lastVisitRef.current === trade.visitId) {
      return
    }
    lastVisitRef.current = trade.visitId
    lastResultKeyRef.current = null
    setDirection('buy')
    setQuery('')
    setCategory('all')
    setCart([])
    setDetailsId(null)
  }, [trade.visitId])

  useEffect(() => {
    const result = trade.lastResult
    if (result === null) {
      return
    }
    const key = `${result.status}:${result.transactionId}:${result.createdAt}`
    if (lastResultKeyRef.current === key) {
      return
    }
    lastResultKeyRef.current = key
    // A committed/duplicate cart is already applied by the host; the local
    // cart must not be re-submitted as a second deal.
    setCart([])
  }, [trade.lastResult])

  function handleKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key !== 'Tab') return

    const panel = panelRef.current
    if (panel === null) return
    const focusable = focusableWithin(panel)
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (first === undefined || last === undefined) return

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function changeDirection(next: TradeDirection): void {
    if (busy || next === direction) return
    setDirection(next)
    setCart([])
    setQuery('')
  }

  function addRow(row: TradeRow): void {
    if (busy || !row.selectable) return
    setCart((current) => addCartLine(current, row.itemId, row.available))
  }

  function openDetails(row: TradeRow, trigger: HTMLButtonElement): void {
    detailsTriggerRef.current = trigger
    setDetailsId(row.itemId)
  }

  function closeDetails(): void {
    setDetailsId(null)
  }

  function addFromDetails(): void {
    if (detailsRow === undefined) return
    addRow(detailsRow)
    closeDetails()
  }

  function handleDetailsBackdropMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
    if (event.target === event.currentTarget) {
      closeDetails()
    }
  }

  function handleDetailsKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    // The trade window also owns Escape; the open description must consume it.
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      closeDetails()
      return
    }
    if (event.key !== 'Tab') return

    const panel = detailsPanelRef.current
    if (panel === null) return
    const focusable = focusableWithin(panel)
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (first === undefined || last === undefined) return

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function changeLineQty(itemId: string, delta: number): void {
    if (busy) return
    const available = rowById.get(itemId)?.available ?? 0
    setCart((current) => changeCartQty(current, itemId, delta, available))
  }

  function requestQuote(): void {
    if (busy || cart.length === 0) return
    onQuote({
      merchantId: trade.merchant.merchantId,
      direction,
      lines: cart.map((line) => ({ ...line })),
      offerId: createOfferId()
    })
  }

  function requestCommit(): void {
    const quote = trade.quote
    if (busy || quote === null || !cartReady) return
    onCommit({
      offerId: quote.offerId,
      direction,
      lines: cart.map((line) => ({ ...line })),
      expectedTotalCp: quote.totalCp
    })
  }

  const resultNotice =
    trade.lastResult === null
      ? null
      : trade.lastResult.status === 'duplicate'
        ? t('trade.resultDuplicate')
        : t('trade.resultCommitted', {
            amount: formatCp(trade.lastResult.totalCp, t)
          })

  return (
    <div className="tw-backdrop">
      <section
        className="tw"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy}
        ref={panelRef}
        onKeyDown={handleKeyDown}
      >
        <header className="tw__header">
          <div className="tw__heading">
            <p className="tw__eyebrow">
              {trade.merchant.shopName} ·{' '}
              {qualityTierLabel(trade.merchant.qualityTier, t)}
            </p>
            <h2 className="tw__title" id={titleId}>
              {merchantName}
            </h2>
            <p className="tw__visit" title={trade.visitId}>
              {t('trade.visit', { id: trade.visitId })}
            </p>
          </div>

          <div
            className="tw__wallet"
            aria-label={t('trade.walletAria', {
              amount: formatWallet(trade.wallet, t)
            })}
          >
            <span className="tw__wallet-label">{t('trade.wallet')}</span>
            <strong>{formatWallet(trade.wallet, t)}</strong>
          </div>

          <button
            ref={closeRef}
            type="button"
            className="icon-btn tw__close"
            aria-label={t('trade.close')}
            title={t('trade.closeTitle')}
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className="tw__controls">
          <div
            className="tw__tabs"
            role="tablist"
            aria-label={t('trade.directionAria')}
          >
            {(['buy', 'sell'] as const).map((tab) => {
              const selected = direction === tab
              const count =
                tab === 'buy'
                  ? buildBuyRows(trade, t).filter((row) => row.selectable).length
                  : buildSellRows(trade, inventory, t).filter((row) => row.selectable).length
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`tw__tab${selected ? ' is-active' : ''}`}
                  disabled={busy}
                  onClick={() => changeDirection(tab)}
                >
                  {tradeDirectionLabel(tab, t)}
                  <span className="tw__tab-count">{count}</span>
                </button>
              )
            })}
          </div>

          <label className="tw__search">
            <span className="sr-only">{t('trade.searchLabel')}</span>
            <input
              type="search"
              value={query}
              placeholder={t('trade.searchPlaceholder')}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>

          <label className="tw__filter">
            <span className="sr-only">{t('trade.categoryFilter')}</span>
            <select
              value={category}
              onChange={(event) =>
                setCategory(event.target.value as TradeCategoryFilter)
              }
            >
              {(Object.keys(TRADE_CATEGORY_LABELS) as TradeCategoryFilter[]).map((value) => (
                <option key={value} value={value}>
                  {t(TRADE_CATEGORY_LABELS[value])}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="tw__body">
          <section
            className="tw__stock"
            aria-label={
              direction === 'buy' ? t('trade.stockMerchant') : t('trade.stockYours')
            }
          >
            {rows.length === 0 ? (
              <p className="tw__empty">
                {direction === 'buy' ? t('trade.emptyBuy') : t('trade.emptySell')}
              </p>
            ) : (
              <ul className="tw__grid">
                {rows.map((row) => {
                  const inCart = cartQty(cart, row.itemId)
                  return (
                    <li key={row.itemId} className="tw-card">
                      <button
                        type="button"
                        className={`tw-item${row.selectable ? '' : ' is-unavailable'}`}
                        disabled={busy || !row.selectable}
                        aria-label={t('trade.itemAria', {
                          name: itemLabel(row),
                          price: formatCp(row.unitPriceCp, t),
                          availability:
                            direction === 'buy'
                              ? t('trade.itemStockBuy', { count: row.available })
                              : t('trade.itemStockSell', { count: row.available })
                        }) + (row.reason === undefined ? '' : `, ${row.reason}`)}
                        onClick={() => addRow(row)}
                      >
                        <RarityFrame rarity={row.rarity} label={itemLabel(row)}>
                          <ItemIcon
                            itemId={row.itemId}
                            name={itemLabel(row)}
                            size="lg"
                            decorative
                          />
                        </RarityFrame>

                        <span className="tw-item__body">
                          <span className="tw-item__name">{itemLabel(row)}</span>
                          <span className="tw-item__meta">
                            {rarityLabel(row.rarity, t)} ·{' '}
                            {tradeCategoryLabel(row.category, t)}
                          </span>
                          <span className="tw-item__price">
                            {formatCp(row.unitPriceCp, t)}
                          </span>
                          <span className="tw-item__stock">
                            {describeTradeAvailability(row, direction, t)}
                          </span>
                          {inCart > 0 ? (
                            <span className="tw-item__incart">
                              {t('trade.inCart', { count: inCart })}
                            </span>
                          ) : null}
                        </span>
                      </button>

                      <button
                        type="button"
                        className="tw-item__details"
                        aria-haspopup="dialog"
                        aria-expanded={detailsId === row.itemId}
                        aria-label={t('trade.detailsAria', {
                          name: itemLabel(row)
                        })}
                        onClick={(event) => openDetails(row, event.currentTarget)}
                      >
                        <span className="tw-item__details-icon" aria-hidden="true">
                          ⓘ
                        </span>
                        {t('trade.details')}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <aside className="tw-cart" aria-label={t('trade.cartAria')}>
            <header className="tw-cart__head">
              <h3 className="tw-cart__title">{t('trade.cartTitle')}</h3>
              <span className="tw-cart__count">
                {t('trade.cartCount', { count: cart.length })}
              </span>
            </header>

            <ul className="tw-cart__list">
              {cart.map((line) => {
                const row = rowById.get(line.itemId)
                const name = cartLineName(row, line.itemId)
                const unit = row?.unitPriceCp ?? 0
                return (
                  <li className="tw-cart__line" key={line.itemId}>
                    <div className="tw-cart__line-head">
                      <ItemIcon
                        itemId={line.itemId}
                        name={name}
                        size="sm"
                        decorative
                      />
                      <span className="tw-cart__name">{name}</span>
                      <button
                        type="button"
                        className="tw-cart__remove"
                        aria-label={t('trade.removeAria', { name })}
                        title={t('trade.remove')}
                        disabled={busy}
                        onClick={() =>
                          setCart((current) => removeCartLine(current, line.itemId))
                        }
                      >
                        ×
                      </button>
                    </div>

                    <div className="tw-cart__line-controls">
                      <button
                        type="button"
                        className="tw-cart__step"
                        aria-label={t('trade.decreaseAria', { name })}
                        disabled={busy}
                        onClick={() => changeLineQty(line.itemId, -1)}
                      >
                        −
                      </button>
                      <span
                        className="tw-cart__qty"
                        aria-label={t('trade.quantityAria', { count: line.qty })}
                      >
                        {line.qty}
                      </span>
                      <button
                        type="button"
                        className="tw-cart__step"
                        aria-label={t('trade.increaseAria', { name })}
                        disabled={busy}
                        onClick={() => changeLineQty(line.itemId, 1)}
                      >
                        +
                      </button>
                      <span className="tw-cart__line-total">
                        {formatCp(unit * line.qty, t)}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>

            {cart.length === 0 ? (
              <p className="tw-cart__empty">
                {direction === 'buy'
                  ? t('trade.cartEmptyBuy')
                  : t('trade.cartEmptySell')}
              </p>
            ) : null}

            <div className="tw-cart__summary">
              <div className="tw-cart__sum-row tw-cart__sum-row--total">
                <span>{direction === 'buy' ? t('trade.pay') : t('trade.receive')}</span>
                <strong>{formatCp(totalCp, t)}</strong>
              </div>
              <div className="tw-cart__sum-row">
                <span>{t('trade.wallet')}</span>
                <span>{formatWallet(trade.wallet, t)}</span>
              </div>
            </div>

            <div className="tw-cart__actions">
              <button
                type="button"
                className="btn btn--sm"
                disabled={busy || cart.length === 0}
                onClick={requestQuote}
              >
                {trade.quote === null ? t('trade.quote') : t('trade.requote')}
              </button>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                disabled={busy || !cartReady}
                onClick={requestCommit}
              >
                {t('action.confirm')}
              </button>
            </div>
          </aside>
        </div>

        <div className="tw__status" aria-live="polite">
          {busy ? (
            <p className="tw__status-text" role="status">
              {t('trade.recalculating', { merchant: merchantName })}
            </p>
          ) : notice !== null ? (
            <p
              className={`tw__status-text tw__status-text--${notice.kind}`}
              role="alert"
            >
              {notice.text}
            </p>
          ) : resultNotice !== null ? (
            <p className="tw__status-text tw__status-text--success" role="status">
              {resultNotice}
            </p>
          ) : cart.length > 0 && trade.quote !== null && !cartReady ? (
            <p className="tw__status-text tw__status-text--stale" role="status">
              {t('trade.stale')}
            </p>
          ) : (
            <p className="tw__status-text">{t('trade.footerNote')}</p>
          )}
        </div>

        {details !== null && detailsRow !== undefined ? (
          <div
            className="tw-details-backdrop"
            onMouseDown={handleDetailsBackdropMouseDown}
          >
            <section
              className="tw-details"
              role="dialog"
              aria-modal="true"
              aria-labelledby={detailsTitleId}
              aria-describedby={detailsDescriptionId}
              ref={detailsPanelRef}
              onKeyDown={handleDetailsKeyDown}
            >
              <header className="tw-details__header">
                <RarityFrame
                  rarity={detailsRow.rarity}
                  label={itemLabel(detailsRow)}
                  className="tw-details__frame"
                >
                  <ItemIcon
                    itemId={detailsRow.itemId}
                    name={itemLabel(detailsRow)}
                    size="lg"
                    decorative
                  />
                </RarityFrame>

                <div className="tw-details__heading">
                  <p className="tw-details__eyebrow">
                    {rarityLabel(detailsRow.rarity, t)} ·{' '}
                    {tradeCategoryLabel(detailsRow.category, t)}
                  </p>
                  <h3 className="tw-details__title" id={detailsTitleId}>
                    {itemLabel(detailsRow)}
                  </h3>
                  <p className="tw-details__price">
                    <strong>{formatCp(detailsRow.unitPriceCp, t)}</strong>
                    <span>
                      {direction === 'buy'
                        ? t('trade.detailsPriceBuy')
                        : t('trade.detailsPriceSell')}
                    </span>
                  </p>
                </div>

                <button
                  ref={detailsCloseRef}
                  type="button"
                  className="icon-btn tw-details__close"
                  aria-label={t('trade.detailsClose')}
                  title={t('trade.closeTitle')}
                  onClick={closeDetails}
                >
                  ×
                </button>
              </header>

              <div className="tw-details__body">
                <p className="tw-details__description" id={detailsDescriptionId}>
                  {details.description.length > 0
                    ? localizedDescription(
                        'item',
                        details.itemId,
                        details.description,
                        locale
                      )
                    : ''}
                </p>

                <dl className="tw-details__facts">
                  <div className="tw-details__fact">
                    <dt>{t('trade.availability')}</dt>
                    <dd>{describeTradeAvailability(detailsRow, direction, t)}</dd>
                  </div>
                  <div className="tw-details__fact">
                    <dt>{t('trade.weight')}</dt>
                    <dd>{details.weightLabel ?? t('trade.weightUnknown')}</dd>
                  </div>
                  <div className="tw-details__fact">
                    <dt>{t('trade.inCartLabel')}</dt>
                    <dd>
                      {detailsInCart > 0
                        ? t('trade.pieces', { count: detailsInCart })
                        : t('trade.none')}
                    </dd>
                  </div>
                </dl>

                {details.effect !== null ? (
                  <section className="tw-details__section">
                    <h4 className="tw-details__section-title">{t('trade.effect')}</h4>
                    <p className="tw-details__text">{details.effect}</p>
                  </section>
                ) : null}

                {details.usage !== null ? (
                  <section className="tw-details__section">
                    <h4 className="tw-details__section-title">{t('trade.usage')}</h4>
                    <p className="tw-details__text">{details.usage}</p>
                  </section>
                ) : null}

                {details.contents.length > 0 ? (
                  <section className="tw-details__section">
                    <h4 className="tw-details__section-title">{t('trade.contents')}</h4>
                    <ul className="tw-details__contents">
                      {details.contents.map((entry) => (
                        <li key={entry.name}>
                          <span>{entry.name}</span>
                          {entry.amount !== null ? (
                            <span className="tw-details__contents-amount">
                              {entry.amount}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>

              <footer className="tw-details__actions">
                <button type="button" className="btn btn--sm" onClick={closeDetails}>
                  {t('action.close')}
                </button>
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  disabled={busy || !detailsRow.selectable}
                  onClick={addFromDetails}
                >
                  {detailsRow.selectable
                    ? t('trade.addToCart')
                    : (detailsRow.reason ?? t('trade.unavailable'))}
                </button>
              </footer>
            </section>
          </div>
        ) : null}
      </section>
    </div>
  )
}

export default TradeWindow
