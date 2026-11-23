import { describe, expect, it } from 'vitest'
import type { CombatState, Combatant } from '@shared/contracts'

import {
  buildTokenMap,
  canMoveToCell,
  combatantSide,
  conditionLabel,
  formatRound,
  hpPercent,
  initiativeValueLabel,
  sortForInitiative,
  tokenAtCell
} from '../../src/renderer/components/combatWindowModel'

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
    hp: { current: 20, max: 20, temp: 0 },
    ac: 16,
    speed: 30,
    initiative: 12,
    isActive: true
  })
  const goblin = makeCombatant({
    id: 'goblin',
    name: 'Гоблин',
    kind: 'enemy',
    initiative: 15,
    ac: 15
  })

  return {
    id: 'combat-test',
    encounterId: 'test-arena',
    round: 1,
    turnIndex: 0,
    status: 'active',
    combatants: [hero, goblin],
    log: [],
    setup: { mapId: 'test-map', width: 20, height: 12 },
    tokens: [
      { combatantId: 'hero', cell: { x: 0, y: 0 }, size: 1 },
      { combatantId: 'goblin', cell: { x: 5, y: 0 }, size: 1 }
    ],
    phase: null,
    ...overrides
  }
}

describe('combatWindowModel', () => {
  it('formats rounds and hit points for display', () => {
    expect(formatRound(1)).toBe('01')
    expect(formatRound(12)).toBe('12')
    expect(hpPercent({ current: 5, max: 20, temp: 0 })).toBe(25)
    expect(hpPercent({ current: 0, max: 0, temp: 0 })).toBe(0)
  })

  it('localizes conditions and classifies sides', () => {
    expect(conditionLabel('poisoned')).toBe('Отравлен')
    expect(conditionLabel('custom-effect')).toBe('Custom Effect')
    expect(combatantSide(makeCombatant({ id: 'a', name: 'A', kind: 'player' }))).toBe(
      'party'
    )
    expect(combatantSide(makeCombatant({ id: 'b', name: 'B', kind: 'enemy' }))).toBe(
      'enemy'
    )
    expect(combatantSide(makeCombatant({ id: 'c', name: 'C', kind: 'npc' }))).toBe(
      'neutral'
    )
  })

  it('keeps setup placement order and sorts active combat by initiative', () => {
    const combat = makeCombat()
    expect(sortForInitiative(combat).map((combatant) => combatant.id)).toEqual([
      'goblin',
      'hero'
    ])

    const setup = makeCombat({ status: 'setup' })
    expect(sortForInitiative(setup).map((combatant) => combatant.id)).toEqual([
      'hero',
      'goblin'
    ])
    expect(initiativeValueLabel(setup.combatants[0]!, 'setup')).toBe('—')
    expect(initiativeValueLabel(combat.combatants[0]!, 'active')).toBe('12')
  })

  it('maps every footprint cell to its token and marks the anchor', () => {
    const combat = makeCombat({
      tokens: [{ combatantId: 'hero', cell: { x: 1, y: 1 }, size: 2 }]
    })
    const tokens = buildTokenMap(combat)

    expect(tokens.size).toBe(4)
    expect(tokens.get('1,1')?.isAnchor).toBe(true)
    expect(tokens.get('2,2')?.isAnchor).toBe(false)
    expect(tokenAtCell(tokens, { x: 2, y: 2 })?.combatant.id).toBe('hero')
  })

  it('gates movement by owner, occupancy, and remaining speed', () => {
    const combat = makeCombat()
    const hero = combat.combatants[0]!
    const tokens = buildTokenMap(combat)

    expect(canMoveToCell(combat, hero, { x: 2, y: 0 }, tokens).allowed).toBe(true)
    expect(canMoveToCell(combat, hero, { x: 0, y: 0 }, tokens).allowed).toBe(false)
    expect(canMoveToCell(combat, hero, { x: 5, y: 0 }, tokens).allowed).toBe(false)
    expect(canMoveToCell(combat, hero, { x: 7, y: 0 }, tokens).allowed).toBe(false)
  })
})
