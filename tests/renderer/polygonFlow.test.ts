import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type { CombatState, Combatant } from '@shared/contracts'
import type { PolygonApi } from '@shared/ipc'
import type { TestSessionState } from '@shared/testHarness'

import { en, ru } from '../../src/i18n'
import Layout from '../../src/renderer/components/Layout'
import { PolygonCombatHost } from '../../src/renderer/components/PolygonCombatHost'
import {
  canStartPolygon,
  closePolygonFlow,
  dispatchPolygonFlow,
  hasSelectedHero,
  isLiveCombat,
  polygonHintKey,
  polygonSpellIds,
  startPolygonFlow
} from '../../src/renderer/components/polygonModel'
import { makeCombatResult } from './combatResultFixtures'

const noop = (): void => undefined

function makeCombatant(
  input: Pick<Combatant, 'id' | 'name' | 'kind'> & Partial<Combatant>
): Combatant {
  return {
    hp: { current: 10, max: 10, temp: 0 },
    ac: 13,
    initiative: 0,
    conditions: [],
    isActive: false,
    economy: {
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      attacksRemaining: 0,
      movementUsed: 0,
      bonusActionSpellCast: false,
      leveledSpellCast: false
    },
    ...input
  }
}

function makeCombat(status: CombatState['status']): CombatState {
  const hero = makeCombatant({
    id: 'pc-liel',
    name: 'Лиэль',
    kind: 'player',
    hp: { current: 24, max: 24, temp: 0 },
    isActive: status === 'active'
  })
  const wolf = makeCombatant({
    id: 'wolf-1',
    name: 'Волк',
    kind: 'enemy',
    archetypeId: 'wolf',
    hp: { current: 11, max: 11, temp: 0 }
  })

  return {
    id: 'combat-polygon-wolf-pack',
    encounterId: 'wolf-pack',
    round: 1,
    turnIndex: 0,
    status,
    combatants: [hero, wolf],
    log: [],
    setup: {
      mapId: 'forest-road',
      width: 20,
      height: 12,
      objective: 'Отбиться от голодной стаи.'
    },
    tokens: [
      { combatantId: 'pc-liel', cell: { x: 1, y: 4 }, size: 1 },
      { combatantId: 'wolf-1', cell: { x: 5, y: 4 }, size: 1 }
    ],
    phase: null,
    ...(status === 'ended'
      ? { result: makeCombatResult('character-death') }
      : {})
  }
}

function makePolygonState(): TestSessionState {
  return {
    enabled: false,
    status: 'ready',
    sessionId: 'test-polygon-1',
    kind: 'combat',
    scenarioId: 'wolf-pack',
    merchantId: null,
    dirty: false,
    snapshot: createInitialSnapshot(),
    combat: makeCombat('setup'),
    tradePreview: null
  }
}

function renderLayout(options: {
  visible: boolean
  disabled?: boolean
  hintKey?: keyof typeof ru
}): string {
  return renderToStaticMarkup(
    createElement(Layout, {
      campaignName: 'Кампания',
      sessionLabel: 'Сессия',
      activeView: 'adventure',
      rightCollapsed: false,
      center: createElement('div'),
      right: createElement('div'),
      overlays: null,
      onNavigate: noop,
      onToggleRight: noop,
      onCloseRight: noop,
      onOpenSettings: noop,
      onCreateCharacter: noop,
      createCharacterLabel: ru['app.changeWorld'],
      createCharacterHint: ru['app.changeWorldHint'],
      createCharacterAriaLabel: ru['app.changeWorld'],
      polygonVisible: options.visible,
      polygonDisabled: options.disabled ?? false,
      polygonHint: ru[options.hintKey ?? 'polygon.hint'],
      onOpenPolygon: noop
    })
  )
}

function renderPolygon(combat: CombatState | null, options: {
  open?: boolean
  busy?: boolean
  error?: string | null
  spells?: readonly string[]
  cast?: boolean
} = {}): string {
  return renderToStaticMarkup(
    createElement(PolygonCombatHost, {
      combat,
      open: options.open ?? true,
      busy: options.busy ?? false,
      error: options.error ?? null,
      spells: options.spells ?? [],
      onBegin: noop,
      onMove: noop,
      onAttack: noop,
      onNextTurn: noop,
      onEnd: noop,
      onClose: noop,
      ...(options.cast === false ? {} : { onCastSpell: noop })
    })
  )
}

describe('Polygon topbar and availability', () => {
  it('shows the Polygon button near Change world when a hero is selected', () => {
    const markup = renderLayout({ visible: true })

    expect(markup).toContain('aria-label="Полигон"')
    expect(markup).toContain('>Полигон</span>')
    expect(markup).toContain('title="Демо-бой на копии героя')
    expect(markup).toContain('aria-label="Сменить мир"')
    expect(markup).not.toMatch(/topbar__polygon[^>]*disabled=""/)
  })

  it('hides the Polygon without a hero and disables it during a real combat', () => {
    expect(renderLayout({ visible: false })).not.toContain('Полигон')

    const blocked = renderLayout({
      visible: true,
      disabled: true,
      hintKey: 'polygon.disabledCombat'
    })
    expect(blocked).toContain('class="btn topbar__polygon"')
    expect(blocked).toMatch(/topbar__polygon[^>]*disabled=""/)
    expect(blocked).toContain('title="Завершите текущий бой')
  })

  it('uses one pure guard for the real-combat and busy cases', () => {
    const snapshot = createInitialSnapshot()
    const live = makeCombat('active')
    const ended = makeCombat('ended')

    expect(hasSelectedHero(snapshot)).toBe(true)
    expect(hasSelectedHero(null)).toBe(false)
    expect(isLiveCombat(live)).toBe(true)
    expect(isLiveCombat(ended)).toBe(false)
    expect(isLiveCombat(null)).toBe(false)

    expect(
      canStartPolygon({ hasHero: true, combat: null, busy: false })
    ).toBe(true)
    expect(
      canStartPolygon({ hasHero: true, combat: live, busy: false })
    ).toBe(false)
    expect(
      canStartPolygon({ hasHero: true, combat: ended, busy: false })
    ).toBe(true)
    expect(
      canStartPolygon({ hasHero: true, combat: null, busy: true })
    ).toBe(false)
    expect(
      polygonHintKey({ hasHero: true, combat: live, busy: false })
    ).toBe('polygon.disabledCombat')
    expect(polygonHintKey({ hasHero: true, combat: null, busy: true })).toBe(
      'polygon.busy'
    )
  })
})

describe('Polygon combat window', () => {
  it('renders CombatWindow in test mode with the Polygon demo badge', () => {
    const html = renderPolygon(makeCombat('setup'))

    expect((html.match(/class="cw"/g) ?? [])).toHaveLength(1)
    expect(html).toContain('data-mode="test"')
    expect(html).toContain('Полигон · демо, смерть отключена')
    expect(html).toContain('Волчья стая')
    expect(html).toContain('Начать бой')
  })

  it('offers a spell cast control wired to the polygon callback', () => {
    const html = renderPolygon(makeCombat('active'), {
      spells: ['vicious-mockery']
    })

    expect(html).toContain('Каст заклинаний')
    expect(html).toContain('value="vicious-mockery"')
    expect(html).toContain('Скастовать')
    expect(html).toContain('Полигон · демо, смерть отключена')
  })

  it('draws a terminal result in the sandbox, not a real death screen', () => {
    const html = renderPolygon(makeCombat('ended'))

    expect(html).toContain('data-outcome="character-death"')
    expect(html).toContain('Полигон · демо, смерть отключена')
    expect(html).toContain('Вернуться в игру')
  })

  it('renders nothing when closed and keeps host errors visible', () => {
    expect(renderPolygon(makeCombat('setup'), { open: false })).toBe('')
    expect(renderPolygon(null)).toBe('')

    const html = renderPolygon(makeCombat('setup'), {
      error: 'Полигон не открыт.'
    })
    expect(html).toContain('role="alert"')
    expect(html).toContain('Полигон не открыт.')
  })

  it('offers only prepared spells when the sheet declares preparation', () => {
    const sheet = createInitialSnapshot().character
    const all = polygonSpellIds(sheet)
    expect(all).toContain('vicious-mockery')

    const prepared = polygonSpellIds({
      ...sheet,
      preparedSpellIds: ['vicious-mockery']
    })
    expect(prepared).toEqual(['vicious-mockery'])
    expect(polygonSpellIds(null)).toEqual([])
  })
})

describe('Polygon flow wiring and i18n', () => {
  it('starts, dispatches and closes through the polygon API only', async () => {
    const state = makePolygonState()
    const calls: string[] = []
    const api: Pick<PolygonApi, 'start' | 'dispatch' | 'close'> = {
      start: async (request) => {
        calls.push(`start:${request?.scenarioId ?? 'default'}`)
        return state
      },
      dispatch: async (request) => {
        calls.push(`dispatch:${request.intent.type}`)
        return state
      },
      close: async () => {
        calls.push('close')
        return { closed: true }
      }
    }

    const started = await startPolygonFlow(api, 'fallback')
    expect(started.state).toBe(state)
    expect(started.error).toBeNull()
    expect(calls).toEqual(['start:default'])

    const dispatched = await dispatchPolygonFlow(
      api,
      { type: 'combat.begin' },
      'fallback'
    )
    expect(dispatched.state).toBe(state)
    expect(dispatched.error).toBeNull()
    expect(calls).toEqual(['start:default', 'dispatch:combat.begin'])

    expect(await closePolygonFlow(api)).toBe(true)
    expect(calls).toEqual(['start:default', 'dispatch:combat.begin', 'close'])
  })

  it('surfaces typed failures without falling back to the real game', async () => {
    const failing = {
      start: async (): Promise<TestSessionState> => {
        throw new Error('Полигон не открыт.')
      }
    }
    const started = await startPolygonFlow(failing, 'fallback')
    expect(started.state).toBeNull()
    expect(started.error).toContain('Полигон не открыт')

    const failingDispatch = {
      dispatch: async (): Promise<TestSessionState> => {
        throw new Error('Сейчас не ход героя.')
      }
    }
    const dispatched = await dispatchPolygonFlow(
      failingDispatch,
      { type: 'combat.attack', actorId: 'pc-liel', targetId: 'wolf-1' },
      'fallback'
    )
    expect(dispatched.state).toBeNull()
    expect(dispatched.error).toContain('не ход')

    expect(await closePolygonFlow({ close: async () => { throw new Error('x') } })).toBe(false)
  })

  it('wires the helpers and the Polygon host into App', () => {
    const app = readFileSync(resolve(process.cwd(), 'src/renderer/App.tsx'), 'utf8')
    const model = readFileSync(
      resolve(process.cwd(), 'src/renderer/components/polygonModel.ts'),
      'utf8'
    )
    const preload = readFileSync(
      resolve(process.cwd(), 'src/preload/index.ts'),
      'utf8'
    )

    expect(app).toContain('startPolygonFlow(')
    expect(app).toContain('dispatchPolygonFlow(')
    expect(app).toContain('closePolygonFlow(')
    expect(app).toContain('<PolygonCombatHost')
    expect(app).toContain('onCastSpell={handlePolygonCastSpell}')
    expect(app).toContain('polygonVisible={polygonAvailability.hasHero}')
    expect(app).not.toContain('game.dispatch({')

    expect(model).toContain('api.start(')
    expect(model).toContain('api.dispatch({ intent })')
    expect(model).toContain('api.close()')

    expect(preload).toContain('IpcChannels.polygonStart')
    expect(preload).toContain('IpcChannels.polygonDispatch')
    expect(preload).toContain('IpcChannels.polygonClose')
  })

  it('provides the Polygon and wolf-pack copy in both locales', () => {
    expect(ru['polygon.button']).toBe('Полигон')
    expect(en['polygon.button']).toBe('Polygon')
    expect(ru['polygon.badge']).toContain('смерть отключена')
    expect(en['polygon.badge']).toContain('death disabled')
    expect(ru['combat.encounter.wolfPack']).toBe('Волчья стая')
    expect(en['combat.encounter.wolfPack']).toBe('Wolf Pack')
    expect(ru['testTools.scenario.wolfPack']).toBeTruthy()
    expect(en['testTools.scenario.wolfPack']).toBeTruthy()
  })
})
