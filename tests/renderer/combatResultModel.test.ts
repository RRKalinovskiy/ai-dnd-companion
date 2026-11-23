import { describe, expect, it } from 'vitest'

import type { CombatOutcome } from '@shared/phase6'

import {
  combatResultCopy,
  defeatedEnemyCount,
  isTerminalOutcome,
  objectiveLabel,
  outcomeLabel,
  partyResultRows,
  partyStatusLabel,
  partyStatusTone,
  showsEndingCard,
  showsLoot,
  terminalCauseLabel
} from '../../src/renderer/components/combatResultModel'
import { makeCombatResult } from './combatResultFixtures'

const OUTCOMES: CombatOutcome[] = [
  'victory',
  'defeat',
  'retreat',
  'enemies-fled',
  'character-death',
  'tpk'
]

describe('combatResultModel outcomes', () => {
  it('labels exactly the six frozen outcomes in Russian', () => {
    expect(OUTCOMES.map((outcome) => outcomeLabel(outcome))).toEqual([
      'Победа',
      'Поражение',
      'Отступление',
      'Враги бегут',
      'Гибель героя',
      'Отряд погиб'
    ])
  })

  it('marks only character-death and tpk as terminal fixtures', () => {
    for (const outcome of OUTCOMES) {
      const terminal = outcome === 'character-death' || outcome === 'tpk'
      expect(isTerminalOutcome(outcome)).toBe(terminal)
      expect(showsEndingCard(outcome)).toBe(terminal)
      expect(terminalCauseLabel(outcome)).toBe(
        outcome === 'character-death'
          ? 'гибель героя'
          : outcome === 'tpk'
            ? 'отряд погиб'
            : null
      )
    }
  })

  it('gives every outcome a title, description and badge tone', () => {
    for (const outcome of OUTCOMES) {
      const copy = combatResultCopy(outcome)
      expect(copy.title.length).toBeGreaterThan(0)
      expect(copy.description.length).toBeGreaterThan(0)
      expect(copy.badgeClass).toContain('badge')
    }
  })

  it('keeps loot off the retreat card only', () => {
    expect(showsLoot('retreat')).toBe(false)
    expect(OUTCOMES.filter(showsLoot)).toEqual([
      'victory',
      'defeat',
      'enemies-fled',
      'character-death',
      'tpk'
    ])
  })
})

describe('combatResultModel presentation rows', () => {
  it('maps party before/after HP and status in contract order', () => {
    const victory = makeCombatResult('victory')
    expect(partyResultRows(victory)).toEqual([
      expect.objectContaining({
        id: 'pc-liel',
        name: 'Лиэль',
        beforeHp: 24,
        maxHp: 24,
        afterHp: 11,
        status: 'Ранен',
        statusTone: 'wounded'
      }),
      expect.objectContaining({
        id: 'pc-oren',
        beforeHp: 18,
        afterHp: 12,
        status: 'Ранен'
      })
    ])
    expect(defeatedEnemyCount(victory)).toBe(2)
  })

  it('distinguishes death, unconsciousness, wounds and a full-health hero', () => {
    expect(
      partyStatusLabel({
        id: 'dead',
        name: 'Пал',
        hp: 0,
        maxHp: 10,
        conditions: ['dead'],
        alive: false
      })
    ).toBe('Погиб')
    expect(partyStatusTone({
      id: 'dead',
      name: 'Пал',
      hp: 0,
      maxHp: 10,
      conditions: ['dead'],
      alive: false
    })).toBe('dead')

    expect(
      partyStatusLabel({
        id: 'down',
        name: 'Без сознания',
        hp: 0,
        maxHp: 10,
        conditions: ['unconscious'],
        alive: true
      })
    ).toBe('Без сознания')
    expect(partyStatusTone({
      id: 'down',
      name: 'Без сознания',
      hp: 0,
      maxHp: 10,
      conditions: ['unconscious'],
      alive: true
    })).toBe('down')

    expect(
      partyStatusLabel({
        id: 'hurt',
        name: 'Ранен',
        hp: 4,
        maxHp: 10,
        conditions: [],
        alive: true
      })
    ).toBe('Ранен')
    expect(
      partyStatusLabel({
        id: 'ok',
        name: 'В строю',
        hp: 10,
        maxHp: 10,
        conditions: [],
        alive: true
      })
    ).toBe('В строю')
  })

  it('labels objectives for every result value', () => {
    expect(objectiveLabel('complete')).toBe('Выполнена')
    expect(objectiveLabel('partial')).toBe('Частично выполнена')
    expect(objectiveLabel('failed')).toBe('Провалена')
    expect(objectiveLabel('none')).toBe('Не задана')
  })
})
