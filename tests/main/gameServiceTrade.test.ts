import { afterEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { createGameService } from '../../src/main/services'
import { GameSnapshotSchema, type GameSnapshot } from '../../src/shared/contracts'
import { createStorage, type Storage } from '@storage/index'

const NOW = '2026-11-21T00:00:00.000Z'
const OFFER_ID = '00000000-0000-4000-8000-00000000a001'

let openStorage: Storage | null = null

function storage(): Storage {
  openStorage = createStorage(':memory:')
  return openStorage
}

afterEach(() => {
  openStorage?.close()
  openStorage = null
})

function makeIds(): () => string {
  let next = 0
  return () => {
    next += 1
    return `00000000-0000-4000-8000-${next.toString(16).padStart(12, '0')}`
  }
}

function setup(): { service: ReturnType<typeof createGameService>; db: Storage; initial: GameSnapshot } {
  const db = storage()
  const initial = createInitialSnapshot()
  const service = createGameService({
    storage: db,
    initialSnapshot: initial,
    now: () => new Date(NOW),
    newId: makeIds()
  })
  return { service, db, initial }
}

describe('GameService trade integration', () => {
  it('opens Mirta, quotes, commits once, returns duplicate and closes', async () => {
    const { service, db, initial } = setup()

    const opened = await service.dispatch({
      type: 'trade.open',
      merchantId: 'merchant-mirta'
    })
    expect(opened.revision).toBe(1)
    expect(opened.trade?.merchant.name).toBe('Мирта')
    expect(opened.trade?.merchant.shopName).toBe('Лавка странника')
    expect(opened.trade?.merchant.qualityTier).toBe('rare')
    expect(opened.trade?.merchant.stock).toHaveLength(6)
    expect(opened.trade?.visitId).toBeTruthy()
    expect(opened.trade?.wallet).toEqual(opened.character.currency)
    expect(opened.trade?.quote).toBeNull()
    expect(opened.trade?.cart).toEqual([])

    const quoted = await service.dispatch({
      type: 'trade.quote',
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 2 }],
      offerId: OFFER_ID
    })
    expect(quoted.revision).toBe(2)
    expect(quoted.trade?.quote?.offerId).toBe(OFFER_ID)
    expect(quoted.trade?.quote?.totalCp).toBe(2)
    expect(quoted.trade?.cart).toEqual([{ itemId: 'torch', qty: 2 }])

    const committed = await service.dispatch({
      type: 'trade.commit',
      offerId: OFFER_ID,
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 2 }],
      expectedTotalCp: 2
    })
    expect(committed.revision).toBe(3)
    expect(committed.character.currency).toEqual({ cp: 8, sp: 9, ep: 0, gp: 24, pp: 0 })
    expect(
      committed.character.inventory.find((item) => item.id === 'torch')?.quantity
    ).toBe(2)
    expect(
      committed.trade?.merchant.stock.find((line) => line.itemId === 'torch')?.qty
    ).toBe(10)
    expect(committed.trade?.quote).toBeNull()
    expect(committed.trade?.cart).toEqual([])
    expect(committed.trade?.lastResult).toMatchObject({
      status: 'committed',
      offerId: OFFER_ID,
      totalCp: 2
    })
    expect(committed.trade?.recentTransactions).toHaveLength(1)
    expect(committed.trade?.wallet).toEqual(committed.character.currency)

    const duplicate = await service.dispatch({
      type: 'trade.commit',
      offerId: OFFER_ID,
      direction: 'buy',
      lines: [{ itemId: 'torch', qty: 2 }],
      expectedTotalCp: 2
    })
    expect(duplicate.revision).toBe(4)
    expect(duplicate.trade?.lastResult?.status).toBe('duplicate')
    expect(duplicate.trade?.recentTransactions).toHaveLength(1)
    expect(duplicate.character.currency).toEqual({ cp: 8, sp: 9, ep: 0, gp: 24, pp: 0 })

    const closed = await service.dispatch({ type: 'trade.close' })
    expect(closed.revision).toBe(5)
    expect(closed.trade).toBeNull()

    const persisted = db.snapshots.latest(initial.sessionId)?.snapshot
    expect(persisted?.revision).toBe(5)
    expect(persisted?.trade).toBeNull()

    const events = db.events.list(initial.sessionId, 0)
    expect(events.map((event) => event.type)).toEqual([
      'trade.open',
      'trade.quote',
      'trade.commit',
      'trade.commit',
      'trade.close'
    ])
    expect(events[2]?.payload.transaction).toMatchObject({ offerId: OFFER_ID, totalCp: 2 })
    expect(events[2]?.payload.result).toMatchObject({ status: 'committed' })
  })

  it('rejects a commit that exceeds the wallet without mutating the snapshot', async () => {
    const { service } = setup()
    await service.dispatch({ type: 'trade.open', merchantId: 'merchant-mirta' })
    const quoted = await service.dispatch({
      type: 'trade.quote',
      merchantId: 'merchant-mirta',
      direction: 'buy',
      lines: [{ itemId: 'potion-of-healing', qty: 1 }],
      offerId: OFFER_ID
    })
    expect(quoted.trade?.quote?.totalCp).toBe(4900)

    await expect(
      service.dispatch({
        type: 'trade.commit',
        offerId: OFFER_ID,
        direction: 'buy',
        lines: [{ itemId: 'potion-of-healing', qty: 1 }],
        expectedTotalCp: 4900
      })
    ).rejects.toThrow(/insufficient-funds/)

    const after = await service.getSnapshot()
    expect(after.revision).toBe(2)
    expect(after.character.currency).toEqual({ cp: 0, sp: 0, ep: 0, gp: 25, pp: 0 })
    expect(after.trade?.recentTransactions).toEqual([])
    expect(
      after.trade?.merchant.stock.find((line) => line.itemId === 'potion-of-healing')?.qty
    ).toBe(5)
  })

  it('rejects unknown merchants and keeps legacy snapshots at trade: null', async () => {
    const { service } = setup()
    await expect(
      service.dispatch({ type: 'trade.open', merchantId: 'merchant-missing' })
    ).rejects.toThrow(/Неизвестный торговец/)
    expect((await service.getSnapshot()).trade).toBeNull()

    const legacy = createInitialSnapshot()
    const { trade, ...withoutTrade } = legacy
    void trade
    expect(GameSnapshotSchema.parse(withoutTrade).trade).toBeNull()
  })
})
