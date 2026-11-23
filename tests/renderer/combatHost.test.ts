import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import type { CombatState, Combatant } from '@shared/contracts'
import { CombatHost } from '../../src/renderer/components/CombatHost'
import { makeCombatResult } from './combatResultFixtures'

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

function makeCombat(overrides: Partial<CombatState> = {}): CombatState {
  const hero = makeCombatant({
    id: 'hero',
    name: 'Герой',
    kind: 'player',
    characterId: 'hero',
    hp: { current: 20, max: 20, temp: 0 }
  })
  const goblin = makeCombatant({
    id: 'goblin-1',
    name: 'Гоблин',
    kind: 'enemy',
    archetypeId: 'goblin',
    hp: { current: 7, max: 7, temp: 0 }
  })

  return {
    id: 'combat-goblin-ambush',
    encounterId: 'goblin-ambush',
    round: 1,
    turnIndex: 0,
    status: 'setup',
    combatants: [hero, goblin],
    log: [],
    setup: { mapId: 'forest-road', width: 20, height: 12, objective: 'Выжить.' },
    tokens: [
      { combatantId: 'hero', cell: { x: 1, y: 3 }, size: 1 },
      { combatantId: 'goblin-1', cell: { x: 15, y: 3 }, size: 1 }
    ],
    phase: null,
    ...overrides
  }
}

const noop = (): void => undefined

function renderHost(options: {
  combat?: CombatState | null
  open?: boolean
  busy?: boolean
  error?: string | null
}): string {
  return renderToStaticMarkup(
    createElement(CombatHost, {
      combat: options.combat === undefined ? makeCombat() : options.combat,
      open: options.open ?? true,
      busy: options.busy ?? false,
      error: options.error ?? null,
      onBegin: noop,
      onMove: noop,
      onAttack: noop,
      onNextTurn: noop,
      onEnd: noop,
      onClose: noop
    })
  )
}

describe('CombatHost mount', () => {
  it('renders exactly one combat window for a setup combat', () => {
    const html = renderHost({})

    expect(html).toContain('Засада гоблинов')
    expect(html).toContain('Расстановка')
    expect(html).toContain('Начать бой')
    expect((html.match(/class="cw"/g) ?? [])).toHaveLength(1)
  })

  it('renders nothing without combat or when closed', () => {
    expect(renderHost({ combat: null })).toBe('')
    expect(renderHost({ open: false })).toBe('')
  })

  it('shows a host error banner while keeping the window open', () => {
    const html = renderHost({ error: 'Цель вне досягаемости.' })

    expect(html).toContain('Цель вне досягаемости.')
    expect(html).toContain('role="alert"')
    expect((html.match(/class="cw"/g) ?? [])).toHaveLength(1)
  })

  it('replaces the ended placeholder with the result card and its return button', () => {
    const combat = makeCombat({
      status: 'ended',
      result: makeCombatResult('victory')
    })
    const html = renderHost({ combat })

    expect(html).toContain('data-outcome="victory"')
    expect(html).toContain('Победа')
    expect(html).toContain('Вернуться в игру')
    expect(html).toContain('Партия до и после')
    expect(html).not.toContain('Начать бой')
    expect(html).not.toContain('Вернуться к истории')
  })

  it('keeps a live combat mounted instead of showing an ended result', () => {
    const combat = makeCombat({
      status: 'active',
      result: makeCombatResult('victory')
    })
    const html = renderHost({ combat })

    expect(html).toContain('Идёт бой')
    expect(html).not.toContain('data-outcome=')
  })

  it('mounts CombatHost in App and no longer renders the legacy CombatPanel', () => {
    const appSource = readFileSync(
      resolve(process.cwd(), 'src/renderer/App.tsx'),
      'utf8'
    )

    expect(appSource).toContain("from './components/CombatHost'")
    expect(appSource).toContain('<CombatHost')
    expect(appSource).not.toContain("from './components/CombatPanel'")
    expect(appSource).not.toContain('<CombatPanel')
    expect(appSource).toContain('setCombatOpen(false)')
  })
})
