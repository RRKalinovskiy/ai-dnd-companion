import type { Combatant, CombatantKind, CombatState } from '@shared/contracts'
import type { CombatOutcome, CombatResult } from '@shared/phase6'
import { buildCombatResult } from '@core/combatResult'

/** Deterministic combat results shared by the renderer model/SSR tests. */

function makeCombatant(
  id: string,
  name: string,
  kind: CombatantKind,
  hp: number,
  maxHp: number,
  conditions: string[] = []
): Combatant {
  return {
    id,
    name,
    kind,
    hp: { current: hp, max: maxHp, temp: 0 },
    ac: 14,
    initiative: kind === 'enemy' ? 12 : 10,
    conditions,
    isActive: false,
    economy: {
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      attacksRemaining: 0,
      movementUsed: 0,
      bonusActionSpellCast: false,
      leveledSpellCast: false
    }
  }
}

const before = [
  makeCombatant('pc-liel', 'Лиэль', 'player', 24, 24),
  makeCombatant('pc-oren', 'Орен', 'player', 18, 18)
]

function combatFor(outcome: CombatOutcome): CombatState {
  const liel =
    outcome === 'character-death' || outcome === 'tpk'
      ? makeCombatant('pc-liel', 'Лиэль', 'player', 0, 24, ['dead'])
      : makeCombatant('pc-liel', 'Лиэль', 'player', outcome === 'victory' ? 11 : 6, 24, [
          ...(outcome === 'victory' ? [] : ['wounded'])
        ])
  const oren =
    outcome === 'tpk'
      ? makeCombatant('pc-oren', 'Орен', 'player', 0, 18, ['dead'])
      : makeCombatant('pc-oren', 'Орен', 'player', 12, 18, ['wounded'])
  const enemies =
    outcome === 'victory'
      ? [
          makeCombatant('goblin-1', 'Гоблин', 'enemy', 0, 7, ['dead']),
          makeCombatant('hobgoblin-1', 'Хобгоблин', 'enemy', 0, 11, ['dead'])
        ]
      : [makeCombatant('goblin-1', 'Гоблин', 'enemy', 3, 7)]

  return {
    id: `combat-goblin-ambush-${outcome}`,
    encounterId: 'goblin-ambush',
    round: 3,
    turnIndex: 0,
    status: 'ended',
    combatants: [liel, oren, ...enemies],
    log: [
      'Бой начался. Раунд 1.',
      'Гоблин повержен.',
      'Фаза 2: Ярость короны.',
      'Бой завершён.'
    ],
    setup: {
      mapId: 'forest-road',
      width: 20,
      height: 12,
      objective: 'Пробиться через засаду на лесной дороге.'
    },
    tokens: [],
    phase: null
  }
}

export function makeCombatResult(outcome: CombatOutcome): CombatResult {
  const explicit =
    outcome === 'defeat' ||
    outcome === 'retreat' ||
    outcome === 'enemies-fled'
      ? outcome
      : undefined

  return buildCombatResult({
    combat: combatFor(outcome),
    before,
    ...(explicit === undefined ? {} : { outcome: explicit }),
    // Deliberately supply loot for retreat too: the card must hide it.
    loot: [{ itemId: 'torch', quantity: 2 }],
    xp: 50,
    keyEvents: ['Гоблин-вожак пал в третьем раунде'],
    v0Only: false
  })
}
