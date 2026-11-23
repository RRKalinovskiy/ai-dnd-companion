import { describe, expect, it } from 'vitest'

import { GameIntentSchema } from '@shared/contracts'

describe('combat renderer intents', () => {
  it('accepts begin, move, attack, next-turn, and end', () => {
    const intents = [
      { type: 'combat.begin' },
      {
        type: 'combat.move',
        combatantId: 'pc-liyel',
        to: { x: 2, y: 3 }
      },
      {
        type: 'combat.attack',
        actorId: 'pc-liyel',
        targetId: 'goblin-1'
      },
      { type: 'combat.next-turn' },
      { type: 'combat.end' }
    ]

    for (const intent of intents) {
      expect(GameIntentSchema.safeParse(intent).success).toBe(true)
    }
  })

  it('rejects the retired public renderer combat.start', () => {
    expect(
      GameIntentSchema.safeParse({
        type: 'combat.start',
        encounterId: 'goblin-ambush'
      }).success
    ).toBe(false)
  })

  it('rejects a move without a destination or with negative coordinates', () => {
    expect(
      GameIntentSchema.safeParse({
        type: 'combat.move',
        combatantId: 'pc-liyel'
      }).success
    ).toBe(false)
    expect(
      GameIntentSchema.safeParse({
        type: 'combat.move',
        combatantId: 'pc-liyel',
        to: { x: -1, y: 0 }
      }).success
    ).toBe(false)
  })
})
