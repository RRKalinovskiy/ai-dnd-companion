import { describe, expect, it } from 'vitest'

import type { Combatant, CombatantKind, CombatState } from '@shared/contracts'
import { CombatStateSchema } from '@shared/contracts'
import { CombatResultSchema } from '@shared/phase6'
import { attackCombatant, beginCombat, startCombat } from '@core/combat/machine'
import type { CombatantSeed } from '@core/combat/types'
import {
  COMBAT_OUTCOMES,
  COMBAT_OUTCOME_CAMPAIGN_EFFECT,
  CONTRACT_ONLY_OUTCOMES,
  CombatResultError,
  V0_PLAYABLE_OUTCOMES,
  buildCombatResult,
  campaignEndingCauseForOutcome,
  computeCombatResultDigest,
  isV0PlayableOutcome,
  resolveCombatOutcome,
  type BuildCombatResultInput,
  type CombatResultBody
} from '@core/combatResult'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

interface CombatantOptions {
  name?: string
  hp?: { current: number; max: number; temp: number }
  ac?: number
  conditions?: string[]
}

function makeCombatant(
  id: string,
  kind: CombatantKind,
  options: CombatantOptions = {}
): Combatant {
  return {
    id,
    name: options.name ?? id,
    kind,
    hp: options.hp ?? { current: 20, max: 20, temp: 0 },
    ac: options.ac ?? 13,
    initiative: 0,
    conditions: [...(options.conditions ?? [])],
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

interface CombatOptions {
  status?: CombatState['status']
  round?: number
  objective?: string
  log?: string[]
  phase?: CombatState['phase']
}

function makeCombat(combatants: Combatant[], options: CombatOptions = {}): CombatState {
  const setup =
    options.objective === undefined
      ? { mapId: 'forest-road', width: 20, height: 12 }
      : { mapId: 'forest-road', width: 20, height: 12, objective: options.objective }

  return {
    id: 'combat-goblin-ambush',
    encounterId: 'goblin-ambush',
    round: options.round ?? 3,
    turnIndex: 0,
    status: options.status ?? 'ended',
    combatants,
    log:
      options.log ??
      [
        'Бой начался. Раунд 1.',
        'Атака Гоблин по Лиэль: 14 + 4 = 18 против AC 15 — попадание.',
        'Гоблин повержен.',
        'Бой завершён.'
      ],
    setup,
    tokens: [],
    phase: options.phase ?? null
  }
}

function heroAt(
  id: string,
  hp: number,
  maxHp = 24,
  name = 'Лиэль',
  conditions: string[] = []
): Combatant {
  return makeCombatant(id, 'player', {
    name,
    hp: { current: hp, max: maxHp, temp: 0 },
    conditions
  })
}

function deadHeroAt(id: string, maxHp = 24, name = 'Лиэль'): Combatant {
  return heroAt(id, 0, maxHp, name, ['dead'])
}

function enemyAt(id: string, hp: number, maxHp = 7, name = 'Гоблин'): Combatant {
  return makeCombatant(id, 'enemy', {
    name,
    hp: { current: hp, max: maxHp, temp: 0 }
  })
}

function victoryFixture(): { combat: CombatState; before: Combatant[] } {
  return {
    before: [heroAt('pc-liel', 24), heroAt('pc-oren', 18, 18, 'Орен')],
    combat: makeCombat(
      [
        heroAt('pc-liel', 11),
        heroAt('pc-oren', 18, 18, 'Орен'),
        enemyAt('goblin-1', 0),
        enemyAt('hobgoblin-1', 0, 11, 'Хобгоблин')
      ],
      { objective: 'Пробиться через засаду на лесной дороге.' }
    )
  }
}

function defeatedFixture(): { combat: CombatState; before: Combatant[] } {
  return {
    before: [heroAt('pc-liel', 24)],
    combat: makeCombat([heroAt('pc-liel', 6), enemyAt('goblin-1', 3)])
  }
}

function characterDeathFixture(): { combat: CombatState; before: Combatant[] } {
  return {
    before: [
      heroAt('pc-liel', 24),
      heroAt('pc-oren', 18, 18, 'Орен')
    ],
    combat: makeCombat([
      deadHeroAt('pc-liel'),
      heroAt('pc-oren', 12, 18, 'Орен'),
      enemyAt('goblin-1', 3)
    ])
  }
}

function tpkFixture(): { combat: CombatState; before: Combatant[] } {
  return {
    before: [
      heroAt('pc-liel', 24),
      heroAt('pc-oren', 18, 18, 'Орен')
    ],
    combat: makeCombat([
      deadHeroAt('pc-liel'),
      deadHeroAt('pc-oren', 18, 'Орен'),
      enemyAt('goblin-1', 3)
    ])
  }
}

function inputFor(
  fixture: { combat: CombatState; before: Combatant[] },
  overrides: Partial<BuildCombatResultInput> = {}
): BuildCombatResultInput {
  return { combat: fixture.combat, before: fixture.before, ...overrides }
}

function captureError(run: () => unknown): CombatResultError {
  try {
    run()
  } catch (error) {
    if (error instanceof CombatResultError) {
      return error
    }
    throw error
  }
  throw new Error('Expected CombatResultError')
}

describe('combat result: six contract outcomes', () => {
  it('builds all six outcomes and they pass the frozen schema', () => {
    const cases: Array<{
      outcome: string
      fixture: { combat: CombatState; before: Combatant[] }
      explicit?: BuildCombatResultInput['outcome']
      terminal?: boolean
    }> = [
      { outcome: 'victory', fixture: victoryFixture() },
      { outcome: 'defeat', fixture: defeatedFixture(), explicit: 'defeat' },
      { outcome: 'retreat', fixture: defeatedFixture(), explicit: 'retreat' },
      { outcome: 'enemies-fled', fixture: defeatedFixture(), explicit: 'enemies-fled' },
      { outcome: 'character-death', fixture: characterDeathFixture(), terminal: true },
      { outcome: 'tpk', fixture: tpkFixture(), terminal: true }
    ]

    expect(cases).toHaveLength(6)
    const built = cases.map((entry) => {
      const result = buildCombatResult(
        inputFor(entry.fixture, {
          ...(entry.explicit === undefined ? {} : { outcome: entry.explicit }),
          ...(entry.terminal === true ? { v0Only: false } : {})
        })
      )
      expect(result.outcome).toBe(entry.outcome)
      expect(CombatResultSchema.safeParse(result).success).toBe(true)
      expect(result.resultId).toMatch(UUID_V4)
      expect(result.digest).toMatch(/^sha256:[0-9a-f]{64}$/)
      return result
    })

    expect(new Set(built.map((result) => result.outcome)).size).toBe(6)
  })

  it('derives only victory from a clean enemy wipe and defeat otherwise', () => {
    expect(resolveCombatOutcome(victoryFixture().combat)).toBe('victory')
    expect(resolveCombatOutcome(defeatedFixture().combat)).toBe('defeat')
    expect(resolveCombatOutcome(defeatedFixture().combat, 'retreat')).toBe('retreat')
    expect(resolveCombatOutcome(defeatedFixture().combat, 'enemies-fled')).toBe(
      'enemies-fled'
    )
  })

  it('keeps tpk and character-death distinct', () => {
    const characterDeath = buildCombatResult(
      inputFor(characterDeathFixture(), { v0Only: false })
    )
    const tpk = buildCombatResult(inputFor(tpkFixture(), { v0Only: false }))

    expect(characterDeath.outcome).toBe('character-death')
    expect(tpk.outcome).toBe('tpk')
    expect(characterDeath.outcome).not.toBe(tpk.outcome)
    expect(characterDeath.digest).not.toBe(tpk.digest)

    expect(campaignEndingCauseForOutcome('character-death')).toBe('character-death')
    expect(campaignEndingCauseForOutcome('tpk')).toBe('tpk')
    expect(campaignEndingCauseForOutcome('victory')).toBeNull()
    expect(campaignEndingCauseForOutcome('defeat')).toBeNull()
    expect(campaignEndingCauseForOutcome('retreat')).toBeNull()
    expect(campaignEndingCauseForOutcome('enemies-fled')).toBeNull()
  })

  it('marks tpk as all PCs dead even when a companion survives', () => {
    const companion = makeCombatant('comp-bram', 'companion', {
      name: 'Брам',
      hp: { current: 8, max: 12, temp: 0 }
    })
    const combat = makeCombat([
      deadHeroAt('pc-liel'),
      companion,
      enemyAt('goblin-1', 3)
    ])
    const before = [
      heroAt('pc-liel', 24),
      makeCombatant('comp-bram', 'companion', {
        name: 'Брам',
        hp: { current: 12, max: 12, temp: 0 }
      })
    ]

    const result = buildCombatResult({ combat, before, v0Only: false })

    expect(result.outcome).toBe('tpk')
    expect(result.partyAfter).toEqual([
      expect.objectContaining({ id: 'pc-liel', alive: false }),
      expect.objectContaining({ id: 'comp-bram', alive: true })
    ])
  })

  it('does not turn a dead companion into character-death', () => {
    const combat = makeCombat([
      heroAt('pc-liel', 12),
      makeCombatant('comp-bram', 'companion', {
        name: 'Брам',
        hp: { current: 0, max: 12, temp: 0 },
        conditions: ['dead']
      }),
      enemyAt('goblin-1', 3)
    ])
    const before = [
      heroAt('pc-liel', 24),
      makeCombatant('comp-bram', 'companion', {
        name: 'Брам',
        hp: { current: 12, max: 12, temp: 0 }
      })
    ]

    expect(resolveCombatOutcome(combat)).toBe('defeat')
    expect(buildCombatResult({ combat, before }).outcome).toBe('defeat')
  })
})

describe('combat result: 0 HP is unconscious, not death', () => {
  function unconsciousPartyFixture(): {
    combat: CombatState
    before: Combatant[]
  } {
    return {
      before: [heroAt('pc-liel', 24), heroAt('pc-oren', 18, 18, 'Орен')],
      combat: makeCombat([
        heroAt('pc-liel', 0, 24, 'Лиэль', ['unconscious']),
        heroAt('pc-oren', 12, 18, 'Орен'),
        enemyAt('goblin-1', 3)
      ])
    }
  }

  it('returns defeat for a 0 HP PC instead of character-death', () => {
    const fixture = unconsciousPartyFixture()

    expect(resolveCombatOutcome(fixture.combat)).toBe('defeat')

    // The default V0 guard succeeds: no terminal outcome is produced.
    const result = buildCombatResult(fixture)
    expect(result.outcome).toBe('defeat')
    expect(result.partyAfter[0]).toEqual({
      id: 'pc-liel',
      name: 'Лиэль',
      hp: 0,
      maxHp: 24,
      conditions: ['unconscious'],
      alive: true
    })
    expect(campaignEndingCauseForOutcome(result.outcome)).toBeNull()

    expect(
      captureError(() =>
        buildCombatResult(inputFor(fixture, { outcome: 'character-death' }))
      ).code
    ).toBe('outcome-mismatch')
    expect(
      captureError(() => buildCombatResult(inputFor(fixture, { outcome: 'tpk' }))).code
    ).toBe('outcome-mismatch')
  })

  it('treats every unconscious PC as defeat, not tpk', () => {
    const combat = makeCombat([
      heroAt('pc-liel', 0, 24, 'Лиэль', ['unconscious']),
      heroAt('pc-oren', 0, 18, 'Орен', ['unconscious']),
      enemyAt('goblin-1', 3)
    ])
    const before = [heroAt('pc-liel', 24), heroAt('pc-oren', 18, 18, 'Орен')]

    expect(resolveCombatOutcome(combat)).toBe('defeat')
    const result = buildCombatResult({ combat, before })
    expect(result.outcome).toBe('defeat')
    expect(result.partyAfter.every((member) => member.alive)).toBe(true)
  })

  it('allows victory when the enemies are defeated and a PC is unconscious', () => {
    const combat = makeCombat([
      heroAt('pc-liel', 0, 24, 'Лиэль', ['unconscious']),
      heroAt('pc-oren', 12, 18, 'Орен'),
      enemyAt('goblin-1', 0)
    ])
    const before = [heroAt('pc-liel', 24), heroAt('pc-oren', 18, 18, 'Орен')]

    expect(resolveCombatOutcome(combat)).toBe('victory')
    const result = buildCombatResult({ combat, before })
    expect(result.outcome).toBe('victory')
    expect(result.partyAfter[0]).toMatchObject({ hp: 0, alive: true })
  })
})

describe('combat result: campaign mapping and V0 scope', () => {
  it('maps only terminal outcomes to CampaignEnding.cause', () => {
    expect(V0_PLAYABLE_OUTCOMES).toEqual([
      'victory',
      'defeat',
      'retreat',
      'enemies-fled'
    ])
    expect(CONTRACT_ONLY_OUTCOMES).toEqual(['character-death', 'tpk'])
    expect([...COMBAT_OUTCOMES]).toEqual([
      'victory',
      'defeat',
      'retreat',
      'enemies-fled',
      'character-death',
      'tpk'
    ])

    for (const outcome of COMBAT_OUTCOMES) {
      const effect = COMBAT_OUTCOME_CAMPAIGN_EFFECT[outcome]
      expect(effect.campaignEffect).toBe(
        outcome === 'character-death' || outcome === 'tpk' ? 'ending' : 'none'
      )
      expect(effect.v0Playable).toBe(isV0PlayableOutcome(outcome))
    }
  })

  it('rejects terminal outcomes when the caller enforces V0 runtime', () => {
    const error = captureError(() =>
      buildCombatResult(inputFor(tpkFixture(), { v0Only: true }))
    )

    expect(error.code).toBe('v0-outcome-not-allowed')
    const characterDeathError = captureError(() =>
      buildCombatResult(inputFor(characterDeathFixture(), { v0Only: true }))
    )
    expect(characterDeathError.code).toBe('v0-outcome-not-allowed')

    expect(() => buildCombatResult(inputFor(victoryFixture(), { v0Only: true }))).not.toThrow()
    expect(() =>
      buildCombatResult(inputFor(defeatedFixture(), { outcome: 'retreat', v0Only: true }))
    ).not.toThrow()
  })

  it('fails closed with the V0 guard by default and needs an explicit opt-out for terminal fixtures', () => {
    const defaultError = captureError(() => buildCombatResult(inputFor(tpkFixture())))
    expect(defaultError.code).toBe('v0-outcome-not-allowed')

    const contractFixture = buildCombatResult(inputFor(tpkFixture(), { v0Only: false }))
    expect(contractFixture.outcome).toBe('tpk')

    const playable = buildCombatResult(inputFor(defeatedFixture(), { outcome: 'defeat' }))
    expect(playable.outcome).toBe('defeat')
  })

  it('never adds campaign lifecycle fields to the result', () => {
    const result = buildCombatResult(inputFor(victoryFixture()))

    expect(result).not.toHaveProperty('campaignEnd')
    expect(result).not.toHaveProperty('campaignStatus')
    expect(result).not.toHaveProperty('delete')
    expect(result).not.toHaveProperty('ending')
    expect(
      CombatResultSchema.safeParse({ ...result, campaignEnd: { cause: 'tpk' } }).success
    ).toBe(false)
  })
})

describe('combat result: deterministic id, digest and no mutation', () => {
  it('returns the same resultId/digest on a repeated call and performs no-op', () => {
    const input = inputFor(victoryFixture(), {
      loot: [{ itemId: 'torch', quantity: 2 }],
      xp: 50,
      keyEvents: ['Гоблин-вожак пал в третьем раунде']
    })

    const first = buildCombatResult(input)
    const second = buildCombatResult(input)

    expect(second).toEqual(first)
    expect(second.resultId).toBe(first.resultId)
    expect(second.digest).toBe(first.digest)

    const clonedBefore: CombatState | readonly Combatant[] = Array.isArray(input.before)
      ? (input.before as readonly Combatant[]).map((combatant) => structuredClone(combatant))
      : (structuredClone(input.before as CombatState) as CombatState)
    const clonedInput: BuildCombatResultInput = {
      ...input,
      combat: structuredClone(input.combat),
      before: clonedBefore
    }
    const third = buildCombatResult(clonedInput)
    expect(third).toEqual(first)
  })

  it('derives different resultIds for two fights of the same encounter', () => {
    const fixture = victoryFixture()
    const firstCombat: CombatState = {
      ...fixture.combat,
      id: 'combat-goblin-ambush-11111111-1111-4111-8111-111111111111'
    }
    const secondCombat: CombatState = {
      ...fixture.combat,
      id: 'combat-goblin-ambush-22222222-2222-4222-8222-222222222222'
    }

    const first = buildCombatResult({ combat: firstCombat, before: fixture.before })
    const second = buildCombatResult({ combat: secondCombat, before: fixture.before })

    expect(first.encounterId).toBe(second.encounterId)
    expect(first.combatId).not.toBe(second.combatId)
    expect(first.resultId).not.toBe(second.resultId)
  })

  it('makes the digest sensitive to outcome, rounds and rewards', () => {
    const base = inputFor(victoryFixture())
    const first = buildCombatResult(base)
    const second = buildCombatResult({ ...base, xp: 1 })

    expect(first.digest).not.toBe(second.digest)
    expect(first.resultId).not.toBe(second.resultId)

    const longer = buildCombatResult({
      ...inputFor(victoryFixture()),
      combat: { ...victoryFixture().combat, round: 5 }
    })
    expect(longer.digest).not.toBe(first.digest)

    const retreat = buildCombatResult({
      ...inputFor(defeatedFixture()),
      outcome: 'retreat'
    })
    const defeat = buildCombatResult({
      ...inputFor(defeatedFixture()),
      outcome: 'defeat'
    })
    expect(retreat.digest).not.toBe(defeat.digest)
  })

  it('accepts an entire starting CombatState and a party list identically', () => {
    const fixture = victoryFixture()
    const startingState = makeCombat(fixture.before, {
      status: 'active',
      round: 1,
      log: [],
      objective: 'Пробиться через засаду на лесной дороге.'
    })

    const fromState = buildCombatResult({ combat: fixture.combat, before: startingState })
    const fromList = buildCombatResult({ combat: fixture.combat, before: fixture.before })

    expect(fromState).toEqual(fromList)
  })

  it('does not mutate the combat, starting snapshot, loot or key events', () => {
    const fixture = victoryFixture()
    const input = inputFor(fixture, {
      loot: [{ itemId: 'torch', quantity: 2 }],
      xp: 50,
      keyEvents: ['Событие мастера']
    })
    const combatSnapshot = structuredClone(input.combat)
    const beforeSnapshot = structuredClone(input.before)
    const lootSnapshot = structuredClone(input.loot)
    const eventsSnapshot = structuredClone(input.keyEvents)

    buildCombatResult(input)

    expect(input.combat).toEqual(combatSnapshot)
    expect(input.before).toEqual(beforeSnapshot)
    expect(input.loot).toEqual(lootSnapshot)
    expect(input.keyEvents).toEqual(eventsSnapshot)
  })

  it('does not mutate input when validation fails', () => {
    const fixture = defeatedFixture()
    const combatSnapshot = structuredClone(fixture.combat)
    const beforeSnapshot = structuredClone(fixture.before)

    captureError(() =>
      buildCombatResult(inputFor(fixture, { outcome: 'victory' }))
    )

    expect(fixture.combat).toEqual(combatSnapshot)
    expect(fixture.before).toEqual(beforeSnapshot)
  })

  it('builds the expected before/after party HP from the starting snapshot', () => {
    const result = buildCombatResult({
      combat: victoryFixture().combat,
      before: [
        heroAt('pc-liel', 24),
        heroAt('pc-oren', 18, 18, 'Орен')
      ],
      loot: [{ itemId: 'torch', quantity: 2 }],
      xp: 50
    })

    expect(result.rounds).toBe(3)
    expect(result.partyBefore).toEqual([
      {
        id: 'pc-liel',
        name: 'Лиэль',
        hp: 24,
        maxHp: 24,
        conditions: [],
        alive: true
      },
      {
        id: 'pc-oren',
        name: 'Орен',
        hp: 18,
        maxHp: 18,
        conditions: [],
        alive: true
      }
    ])
    expect(result.partyAfter[0]).toEqual({
      id: 'pc-liel',
      name: 'Лиэль',
      hp: 11,
      maxHp: 24,
      conditions: [],
      alive: true
    })
    expect(result.enemies).toEqual([
      { id: 'goblin-1', name: 'Гоблин', defeated: true },
      { id: 'hobgoblin-1', name: 'Хобгоблин', defeated: true }
    ])
    expect(result.loot).toEqual([{ itemId: 'torch', quantity: 2 }])
    expect(result.xp).toBe(50)
    expect(result.objective).toBe('complete')
  })

  it('builds a victory from a real combat-machine end state', () => {
    const hero: CombatantSeed = {
      id: 'pc-liel',
      name: 'Лиэль',
      kind: 'player',
      hp: { current: 20, max: 20, temp: 0 },
      ac: 15,
      speed: 30,
      initiativeBonus: 20,
      dexterity: 10,
      conditions: []
    }
    const goblin: CombatantSeed = {
      id: 'goblin-1',
      name: 'Гоблин',
      kind: 'enemy',
      hp: { current: 7, max: 7, temp: 0 },
      ac: 15,
      speed: 30,
      initiativeBonus: 2,
      dexterity: 14,
      conditions: []
    }
    const setup = startCombat({
      encounterId: 'goblin-ambush',
      map: { id: 'forest-road', width: 20, height: 12 },
      objective: 'Пробиться через засаду.',
      combatants: [hero, goblin],
      tokens: [
        { combatantId: 'pc-liel', cell: { x: 2, y: 2 } },
        { combatantId: 'goblin-1', cell: { x: 3, y: 2 } }
      ]
    })
    const rng = () => 0.5
    const active = beginCombat(setup, rng)
    const attack = attackCombatant({
      combat: active,
      actorId: 'pc-liel',
      targetId: 'goblin-1',
      profile: { attackBonus: 20, damageExpression: '10d10+20' },
      rng
    })

    expect(attack.combat.status).toBe('ended')
    const result = buildCombatResult({ combat: attack.combat, before: setup })
    expect(result.outcome).toBe('victory')
    expect(result.partyBefore[0]?.hp).toBe(20)
    expect(result.partyAfter[0]?.hp).toBe(20)
    expect(result.enemies).toEqual([{ id: 'goblin-1', name: 'Гоблин', defeated: true }])
    expect(result.keyEvents).toContain('Гоблин повержен.')

    // `startCombat` keeps the starting combatants so a host can rebuild the
    // exact partyBefore after initiative/damage have rewritten `combatants`.
    expect(setup.beforeCombatants).toHaveLength(2)
    expect(
      buildCombatResult({
        combat: attack.combat,
        before: attack.combat.beforeCombatants ?? []
      })
    ).toEqual(result)

    // The result is an optional part of the ended combat itself.
    const withResult = { ...attack.combat, result }
    const parsed = CombatStateSchema.safeParse(withResult)
    expect(parsed.success).toBe(true)
    expect(parsed.success ? parsed.data.result?.resultId : null).toBe(result.resultId)
  })

  it('defaults objective, loot, XP and enemies deterministically', () => {
    const result = buildCombatResult(
      inputFor({ before: [heroAt('pc-liel', 24)], combat: makeCombat([heroAt('pc-liel', 10)]) })
    )

    expect(result.outcome).toBe('victory')
    expect(result.objective).toBe('none')
    expect(result.loot).toEqual([])
    expect(result.xp).toBe(0)
    expect(result.enemies).toEqual([])
  })

  it('exposes a stable canonical digest function', () => {
    const result = buildCombatResult(inputFor(victoryFixture()))
    const { resultId, digest, ...body } = result
    const rebuilt = computeCombatResultDigest(body as CombatResultBody)

    expect(rebuilt).toBe(digest)
    expect(resultId).toMatch(UUID_V4)

    const reordered = Object.fromEntries(
      Object.entries(body as CombatResultBody).reverse()
    ) as unknown as CombatResultBody
    expect(computeCombatResultDigest(reordered)).toBe(digest)
  })
})

describe('combat result: objective and key events', () => {
  it('uses outcome-based objective defaults', () => {
    const complete = buildCombatResult(inputFor(victoryFixture()))
    const partial = buildCombatResult(
      inputFor(defeatedFixture(), {
        combat: makeCombat(defeatedFixture().combat.combatants, {
          objective: 'Прогнать гоблинов.'
        }),
        outcome: 'enemies-fled'
      })
    )
    const failed = buildCombatResult({
      ...inputFor(defeatedFixture()),
      combat: makeCombat(defeatedFixture().combat.combatants, {
        objective: 'Удержать мост.'
      }),
      outcome: 'retreat'
    })

    expect(complete.objective).toBe('complete')
    expect(partial.objective).toBe('partial')
    expect(failed.objective).toBe('failed')
  })

  it('lets the engine override the objective', () => {
    const result = buildCombatResult(
      inputFor(victoryFixture(), { objective: 'partial' })
    )
    expect(result.objective).toBe('partial')
  })

  it('collects death, boss-phase, start/end and telegraph events, not attack math', () => {
    const fixture = victoryFixture()
    const combat: CombatState = {
      ...fixture.combat,
      log: [
        'Бой начался. Раунд 1.',
        'Атака Лиэль по Гоблин: 14 + 5 = 19 против AC 15 — попадание.',
        'Урон: 8 (1d8+3). Гоблин: 0/7 HP.',
        'Гоблин повержен.',
        'Фаза 2: Ярость короны.',
        'Бой завершён.'
      ],
      phase: {
        combatantId: 'goblin-1',
        index: 2,
        name: 'Страж короны',
        phase2Name: 'Ярость короны',
        atHpPercent: 50,
        changedAtRound: 2,
        telegraph: {
          abilityId: 'crown-strike',
          name: 'Коронационный удар',
          announcement: 'Страж поднимает клинок — удар обрушится в следующем раунде.',
          announcedAtRound: 2,
          readyAtRound: 3
        }
      }
    }

    const result = buildCombatResult({
      combat,
      before: fixture.before,
      keyEvents: ['Событие мастера', 'Гоблин повержен.']
    })

    expect(result.keyEvents[0]).toBe('Событие мастера')
    expect(result.keyEvents).toContain('Гоблин повержен.')
    expect(result.keyEvents).toContain('Фаза 2: Ярость короны.')
    expect(result.keyEvents).toContain('Бой начался. Раунд 1.')
    expect(result.keyEvents).toContain('Бой завершён.')
    expect(result.keyEvents).toContain(
      'Страж поднимает клинок — удар обрушится в следующем раунде.'
    )
    expect(result.keyEvents).not.toContain(
      'Атака Лиэль по Гоблин: 14 + 5 = 19 против AC 15 — попадание.'
    )
    expect(result.keyEvents).not.toContain('Урон: 8 (1d8+3). Гоблин: 0/7 HP.')
    expect(result.keyEvents.filter((event) => event === 'Гоблин повержен.')).toHaveLength(1)
    expect(result.keyEvents.length).toBeLessThanOrEqual(50)
  })
})

describe('combat result: outcome consistency', () => {
  it('rejects combat that has not ended', () => {
    const fixture = defeatedFixture()
    const active = makeCombat(fixture.combat.combatants, { status: 'active' })

    const error = captureError(() => buildCombatResult({ combat: active, before: fixture.before }))
    expect(error.code).toBe('combat-not-ended')
    expect(captureError(() => resolveCombatOutcome(active)).code).toBe('combat-not-ended')
  })

  it('rejects a combat without player characters', () => {
    const combat = makeCombat([enemyAt('goblin-1', 0)])

    const error = captureError(() =>
      buildCombatResult({ combat, before: [heroAt('pc-liel', 24)] })
    )
    expect(error.code).toBe('no-party')
  })

  it('rejects an empty starting party', () => {
    const error = captureError(() =>
      buildCombatResult({ combat: victoryFixture().combat, before: [] })
    )
    expect(error.code).toBe('no-party')
  })

  it('rejects inconsistent explicit outcomes', () => {
    const livingHero = defeatedFixture()
    expect(
      captureError(() =>
        buildCombatResult(inputFor(livingHero, { outcome: 'tpk' }))
      ).code
    ).toBe('outcome-mismatch')
    expect(
      captureError(() =>
        buildCombatResult(inputFor(livingHero, { outcome: 'character-death' }))
      ).code
    ).toBe('outcome-mismatch')
    expect(
      captureError(() =>
        buildCombatResult(inputFor(livingHero, { outcome: 'victory' }))
      ).code
    ).toBe('outcome-mismatch')

    const noEnemiesLeft = victoryFixture()
    expect(
      captureError(() =>
        buildCombatResult(inputFor(noEnemiesLeft, { outcome: 'retreat' }))
      ).code
    ).toBe('outcome-mismatch')
    expect(
      captureError(() =>
        buildCombatResult(inputFor(noEnemiesLeft, { outcome: 'defeat' }))
      ).code
    ).toBe('outcome-mismatch')
    expect(
      captureError(() =>
        buildCombatResult(inputFor(noEnemiesLeft, { outcome: 'enemies-fled' }))
      ).code
    ).toBe('outcome-mismatch')

    expect(
      captureError(() =>
        buildCombatResult(inputFor(tpkFixture(), { outcome: 'character-death' }))
      ).code
    ).toBe('outcome-mismatch')
    expect(
      captureError(() =>
        buildCombatResult(inputFor(characterDeathFixture(), { outcome: 'tpk' }))
      ).code
    ).toBe('outcome-mismatch')
  })

  it('rejects a victory that hides a dead PC', () => {
    const combat = makeCombat([
      deadHeroAt('pc-liel'),
      heroAt('pc-oren', 12, 18, 'Орен'),
      enemyAt('goblin-1', 0)
    ])
    const before = [
      heroAt('pc-liel', 24),
      heroAt('pc-oren', 18, 18, 'Орен')
    ]

    expect(resolveCombatOutcome(combat)).toBe('character-death')
    expect(
      captureError(() =>
        buildCombatResult({ combat, before, outcome: 'victory' })
      ).code
    ).toBe('outcome-mismatch')
  })
})
