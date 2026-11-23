import { describe, expect, it } from 'vitest'

import { travelingMerchant } from '../../src/content/tradeGoods'
import {
  createAuthoredMerchantRuntime,
  type CreateAuthoredMerchantInput
} from '../../src/core/trade/stock'
import type { MerchantRuntime } from '../../src/core/trade/types'
import { TradeService } from '../../src/main/services/tradeService'
import type { Currency, Item } from '../../src/shared/contracts'

const START = '2026-11-21T00:00:00.000Z'

function wallet(gp: number): Currency {
  return { cp: 0, sp: 0, ep: 0, gp, pp: 0 }
}

function baseInventory(): Item[] {
  return [
    {
      id: 'torch',
      name: 'Факел',
      type: 'gear',
      quantity: 1,
      equipped: false,
      description: '',
      properties: {}
    }
  ]
}

function potionInventory(): Item[] {
  return [
    {
      id: 'potion-of-healing',
      name: 'Зелье лечения',
      type: 'consumable',
      quantity: 1,
      equipped: false,
      description: '',
      properties: {}
    }
  ]
}

function makeClock(start = START) {
  let current = new Date(start).getTime()
  return {
    now: () => new Date(current),
    advance(ms: number) {
      current += ms
    }
  }
}

function makeIds() {
  let next = 0
  return () => {
    next += 1
    return `00000000-0000-4000-8000-${next.toString(16).padStart(12, '0')}`
  }
}

function makeRng(values: readonly number[]) {
  let calls = 0
  return {
    rng: () => {
      const value = values[calls] ?? 0
      calls += 1
      return value
    },
    calls: () => calls
  }
}

function setup(options: {
  wallet?: Currency
  inventory?: Item[]
  runtime?: MerchantRuntime
  rng?: () => number
  authored?: CreateAuthoredMerchantInput
} = {}) {
  const clock = makeClock()
  const ids = makeIds()
  const runtime =
    options.runtime ??
    createAuthoredMerchantRuntime(travelingMerchant, options.authored ?? { now: clock.now() })
  const service = new TradeService({
    merchants: [runtime],
    wallet: options.wallet ?? wallet(25),
    inventory: options.inventory ?? baseInventory(),
    now: clock.now,
    newId: ids,
    rng: options.rng ?? (() => 0.5),
    quoteTtlMs: 10 * 60 * 1000
  })
  return { service, clock, ids, runtime }
}

describe('TradeService commit and offerId idempotency', () => {
  it('commits once, then returns the original transaction as duplicate', () => {
    const { service } = setup()
    const quoted = service.quote({
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 2 }]
    })
    expect(quoted.status).toBe('quoted')
    if (quoted.status !== 'quoted') return

    const request = {
      offerId: quoted.quote.offerId,
      direction: 'buy' as const,
      lines: [{ itemId: 'torch', qty: 2 }],
      expectedTotalCp: quoted.quote.totalCp
    }
    const first = service.commit(request)
    expect(first.status).toBe('committed')
    if (first.status !== 'committed') return

    const afterFirst = {
      wallet: service.getWallet(),
      inventory: service.getInventory(),
      merchant: service.getMerchant('merchant-mirta')
    }

    const second = service.commit(request)
    expect(second.status).toBe('duplicate')
    if (second.status !== 'duplicate') return

    expect(second.transaction).toEqual(first.transaction)
    expect(service.listTransactions()).toHaveLength(1)
    expect(service.getWallet()).toEqual(afterFirst.wallet)
    expect(service.getInventory()).toEqual(afterFirst.inventory)
    expect(service.getMerchant('merchant-mirta')).toEqual(afterFirst.merchant)
    expect(service.getWallet()).toEqual({ cp: 8, sp: 9, ep: 0, gp: 24, pp: 0 })
    expect(
      service.getMerchant('merchant-mirta')?.stock.find((line) => line.itemId === 'torch')
        ?.qty
    ).toBe(10)
  })

  it('returns the same quote for the same offerId and request, conflict otherwise', () => {
    const { service } = setup()
    const offerId = '00000000-0000-4000-8000-0000000000aa'
    const request = {
      merchantId: 'merchant-mirta',
      direction: 'buy' as const,
      lines: [{ itemId: 'torch', qty: 2 }],
      offerId
    }

    const first = service.quote(request)
    const second = service.quote(request)
    expect(first).toEqual(second)

    const conflict = service.quote({
      ...request,
      lines: [{ itemId: 'torch', qty: 1 }]
    })
    expect(conflict).toMatchObject({ status: 'rejected', code: 'conflict' })
  })

  it('rejects a reused offerId with a different cart or total as conflict', () => {
    const { service } = setup()
    const quoted = service.quote({
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 2 }]
    })
    expect(quoted.status).toBe('quoted')
    if (quoted.status !== 'quoted') return

    const request = {
      offerId: quoted.quote.offerId,
      direction: 'buy' as const,
      lines: [{ itemId: 'torch', qty: 2 }],
      expectedTotalCp: quoted.quote.totalCp
    }
    const first = service.commit(request)
    expect(first.status).toBe('committed')
    if (first.status !== 'committed') return

    const afterFirst = {
      wallet: service.getWallet(),
      inventory: service.getInventory(),
      merchant: service.getMerchant('merchant-mirta')
    }

    const differentCart = service.commit({
      ...request,
      lines: [{ itemId: 'torch', qty: 1 }]
    })
    expect(differentCart).toMatchObject({ status: 'rejected', code: 'conflict' })

    const differentTotal = service.commit({
      ...request,
      expectedTotalCp: request.expectedTotalCp + 1
    })
    expect(differentTotal).toMatchObject({ status: 'rejected', code: 'conflict' })

    expect(service.listTransactions()).toHaveLength(1)
    expect(service.getWallet()).toEqual(afterFirst.wallet)
    expect(service.getInventory()).toEqual(afterFirst.inventory)
    expect(service.getMerchant('merchant-mirta')).toEqual(afterFirst.merchant)

    const duplicate = service.commit(request)
    expect(duplicate.status).toBe('duplicate')
    if (duplicate.status !== 'duplicate') return
    expect(duplicate.transaction).toEqual(first.transaction)
    expect(service.listTransactions()).toHaveLength(1)
  })

  it('rejects unknown offers, expired quotes, and stale expected totals without mutation', () => {
    const { service, clock } = setup()
    const unknown = service.commit({
      offerId: '00000000-0000-4000-8000-0000000000bb',
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 1 }],
      expectedTotalCp: 1
    })
    expect(unknown).toMatchObject({ status: 'rejected', code: 'stale-quote' })

    const quoted = service.quote({
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }]
    })
    expect(quoted.status).toBe('quoted')
    if (quoted.status !== 'quoted') return

    const wrongTotal = service.commit({
      offerId: quoted.quote.offerId,
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      expectedTotalCp: quoted.quote.totalCp + 1
    })
    expect(wrongTotal.status).toBe('rejected')
    if (wrongTotal.status !== 'rejected') return
    expect(wrongTotal.code).toBe('stale-quote')
    expect(wrongTotal.quote?.totalCp).toBe(quoted.quote.totalCp)
    expect(service.listTransactions()).toHaveLength(0)
    expect(service.getWallet()).toEqual(wallet(25))

    clock.advance(11 * 60 * 1000)
    const expired = service.commit({
      offerId: quoted.quote.offerId,
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      expectedTotalCp: quoted.quote.totalCp
    })
    expect(expired).toMatchObject({ status: 'rejected', code: 'stale-quote' })
    expect(service.listTransactions()).toHaveLength(0)
    expect(service.getWallet()).toEqual(wallet(25))
  })
})

describe('TradeService haggle and stale prices', () => {
  it('allows exactly one haggle per visit and does not spend RNG twice', () => {
    const rng = makeRng([0.999, 0])
    const { service } = setup({ rng: rng.rng })

    const first = service.haggle({
      merchantId: 'merchant-mirta',
      persuasion: 0
    })
    expect(first.status).toBe('haggled')
    if (first.status !== 'haggled') return
    expect(first.haggle).toMatchObject({
      d20: 20,
      d10: 1,
      nat20: true,
      discountPct: 50,
      priceMultiplier: 0.5
    })
    expect(first.merchant.priceVersion).toBe(1)
    expect(first.merchant.haggle).not.toBeNull()
    expect(rng.calls()).toBe(2)

    const second = service.haggle({
      merchantId: 'merchant-mirta',
      persuasion: 0
    })
    expect(second).toMatchObject({ status: 'rejected', code: 'haggle-used' })
    expect(rng.calls()).toBe(2)
  })

  it('rejects a pre-haggle quote as stale and re-quotes at the new price', () => {
    const { service } = setup({ rng: makeRng([0.999, 0]).rng })
    const quoted = service.quote({
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }]
    })
    expect(quoted.status).toBe('quoted')
    if (quoted.status !== 'quoted') return
    expect(quoted.quote.totalCp).toBe(4900)

    const haggled = service.haggle({
      merchantId: 'merchant-mirta',
      persuasion: 0
    })
    expect(haggled.status).toBe('haggled')

    const stale = service.commit({
      offerId: quoted.quote.offerId,
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      expectedTotalCp: quoted.quote.totalCp
    })
    expect(stale.status).toBe('rejected')
    if (stale.status !== 'rejected') return
    expect(stale.code).toBe('stale-quote')
    expect(stale.quote?.totalCp).toBe(2450)
    expect(stale.quote?.priceVersion).toBe(1)
    expect(stale.quote?.offerId).not.toBe(quoted.quote.offerId)
    expect(service.listTransactions()).toHaveLength(0)
    expect(service.getWallet()).toEqual(wallet(25))

    const committed = service.commit({
      offerId: stale.quote!.offerId,
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      expectedTotalCp: 2450
    })
    expect(committed.status).toBe('committed')
    if (committed.status !== 'committed') return
    expect(committed.transaction.totalCp).toBe(2450)
    expect(committed.wallet).toEqual({ cp: 0, sp: 5, ep: 0, gp: 0, pp: 0 })
    expect(committed.merchant.priceVersion).toBe(1)
    expect(committed.transaction.haggle).toMatchObject({ priceMultiplier: 0.5 })

    const accepted = service.findTransactionByOfferId(stale.quote!.offerId)
    expect(accepted?.totalCp).toBe(2450)
  })

  it('keeps an accepted transaction immutable after a later haggle', () => {
    const rng = makeRng([0.999, 0])
    const { service } = setup({ rng: rng.rng })
    const quoted = service.quote({
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 1 }]
    })
    expect(quoted.status).toBe('quoted')
    if (quoted.status !== 'quoted') return
    const committed = service.commit({
      offerId: quoted.quote.offerId,
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 1 }],
      expectedTotalCp: quoted.quote.totalCp
    })
    expect(committed.status).toBe('committed')
    if (committed.status !== 'committed') return

    const acceptedBefore = service.findTransactionByOfferId(quoted.quote.offerId)
    service.haggle({ merchantId: 'merchant-mirta', persuasion: 0 })
    const acceptedAfter = service.findTransactionByOfferId(quoted.quote.offerId)

    expect(acceptedAfter).toEqual(acceptedBefore)
    expect(acceptedAfter?.totalCp).toBe(committed.transaction.totalCp)
    expect(rng.calls()).toBe(2)
  })
})

describe('TradeService stock, wallet and merchant gold', () => {
  it('rejects a quote whose stock was consumed by another commit', () => {
    const { service } = setup()
    const firstQuote = service.quote({
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 5 }]
    })
    const secondQuote = service.quote({
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 10 }]
    })
    expect(firstQuote.status).toBe('quoted')
    expect(secondQuote.status).toBe('quoted')
    if (firstQuote.status !== 'quoted' || secondQuote.status !== 'quoted') return

    const secondCommit = service.commit({
      offerId: secondQuote.quote.offerId,
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 10 }],
      expectedTotalCp: secondQuote.quote.totalCp
    })
    expect(secondCommit.status).toBe('committed')
    expect(
      service.getMerchant('merchant-mirta')?.stock.find((line) => line.itemId === 'torch')
        ?.qty
    ).toBe(2)

    const staleStock = service.commit({
      offerId: firstQuote.quote.offerId,
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 5 }],
      expectedTotalCp: firstQuote.quote.totalCp
    })
    expect(staleStock).toMatchObject({ status: 'rejected', code: 'out-of-stock' })
    expect(service.listTransactions()).toHaveLength(1)
    expect(service.getWallet()).toEqual({ cp: 0, sp: 9, ep: 0, gp: 24, pp: 0 })
  })

  it('rejects insufficient player funds and merchant gold without mutation', () => {
    const poorPlayer = setup({ wallet: wallet(0) })
    const buyQuote = poorPlayer.service.quote({
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }]
    })
    expect(buyQuote.status).toBe('quoted')
    if (buyQuote.status !== 'quoted') return
    const buy = poorPlayer.service.commit({
      offerId: buyQuote.quote.offerId,
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      expectedTotalCp: buyQuote.quote.totalCp
    })
    expect(buy).toMatchObject({ status: 'rejected', code: 'insufficient-funds' })
    expect(poorPlayer.service.listTransactions()).toHaveLength(0)
    expect(poorPlayer.service.getWallet()).toEqual(wallet(0))
    expect(
      poorPlayer.service
        .getMerchant('merchant-mirta')
        ?.stock.find((line) => line.itemId === 'potion-of-healing')?.qty
    ).toBe(5)

    const poorMerchant = setup({
      wallet: wallet(0),
      inventory: potionInventory(),
      runtime: createAuthoredMerchantRuntime(
        { ...travelingMerchant, goldCp: 100 },
        { now: new Date(START) }
      )
    })
    const sellQuote = poorMerchant.service.quote({
      merchantId: 'merchant-mirta',
      direction: 'sell',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }]
    })
    expect(sellQuote.status).toBe('quoted')
    if (sellQuote.status !== 'quoted') return
    const sell = poorMerchant.service.commit({
      offerId: sellQuote.quote.offerId,
      direction: 'sell',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      expectedTotalCp: sellQuote.quote.totalCp
    })
    expect(sell).toMatchObject({
      status: 'rejected',
      code: 'merchant-cannot-afford'
    })
    expect(poorMerchant.service.listTransactions()).toHaveLength(0)
    expect(poorMerchant.service.getInventory()).toEqual(potionInventory())
    expect(poorMerchant.service.getMerchant('merchant-mirta')?.goldCp).toBe(100)
  })

  it('is deterministic with injected clock and ids', () => {
    const first = setup()
    const second = setup()
    const request = {
      merchantId: 'merchant-mirta',
      direction: 'buy' as const,
      lines: [{ itemId: 'hempen-rope', qty: 2 }]
    }
    const firstQuote = first.service.quote(request)
    const secondQuote = second.service.quote(request)
    expect(firstQuote).toEqual(secondQuote)
    if (firstQuote.status !== 'quoted' || secondQuote.status !== 'quoted') return

    const commitRequest = {
      offerId: firstQuote.quote.offerId,
      direction: 'buy' as const,
      lines: [{ itemId: 'hempen-rope', qty: 2 }],
      expectedTotalCp: firstQuote.quote.totalCp
    }
    const firstCommit = first.service.commit(commitRequest)
    const secondCommit = second.service.commit(commitRequest)
    expect(firstCommit).toEqual(secondCommit)
  })
})
