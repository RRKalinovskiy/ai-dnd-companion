import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import { startEncounterCombat } from '@content/encounters'
import { beginCombat } from '@core/combat/machine'
import { combatantSeedFromSheet } from '@core/combat/seeds'
import {
  GameSnapshotSchema,
  type CombatState,
  type GameSnapshot
} from '../../src/shared/contracts'
import type { CombatOutcome } from '../../src/shared/phase6'
import type { HeroId, WorldId } from '../../src/shared/world'
import {
  TestSessionService,
  createChatService,
  createDeathService,
  createGameService,
  createSuccessorService,
  type DeathContext,
  type DefeatOutcome
} from '../../src/main/services'
import { TEST_SCENARIOS } from '../../src/main/services/testSessionService'
import {
  WORLD_A,
  createCampaignServicesFixture,
  type CampaignServicesFixture
} from './campaignServicesFixture'

/**
 * W8.1 terminal-outcome wiring. The combat result is built by the host from an
 * ended fight; only `character-death`/`tpk` may reach `DeathService`. The
 * sandbox builds the same card but has no storage or death port.
 */

const CREATED_AT = '2026-11-23T10:00:00.000Z'
const OTHER_PLAYER_ID = 'pc-other'

interface SnapshotOptions {
  hp?: number
  dead?: boolean
  combat?: CombatState | null
}

function makeSnapshot(
  fixture: CampaignServicesFixture,
  worldId: WorldId,
  heroId: string,
  options: SnapshotOptions = {}
): GameSnapshot {
  const world = fixture.storage.worlds.require(worldId)
  const hero = fixture.storage.heroes.get(worldId, heroId)
  if (hero === null) {
    throw new Error(`fixture hero ${heroId} is missing`)
  }
  const company = fixture.storage.companies.get({ worldId, heroId })
  const base = createInitialSnapshot()
  const sessionId = `session-death-trigger-${heroId}`
  const hp = options.hp ?? 20
  const dead = options.dead ?? hp <= 0

  return GameSnapshotSchema.parse({
    schemaVersion: 3,
    sessionId,
    revision: 3,
    world: world.config,
    worldId,
    heroId,
    heroProfile: hero.profile,
    companyId: company?.id ?? `company-${heroId}`,
    campaign: {
      ...base.campaign,
      status: 'active',
      ending: null,
      lastSessionId: sessionId
    },
    character: {
      ...base.character,
      id: heroId,
      name: hero.profile.name,
      gender: hero.gender ?? 'female',
      hp: { ...base.character.hp, current: hp, temp: 0 },
      conditions: dead ? ['dead'] : [],
      inventory: structuredClone(base.character.inventory),
      currency: structuredClone(base.character.currency)
    },
    companions: [],
    combat: options.combat ?? null,
    trade: null,
    journal: [],
    npcs: [],
    diceHistory: []
  })
}

/** An active fight where the only player is dying with `failures` failures. */
function dyingCombat(snapshot: GameSnapshot, failures = 2): CombatState {
  const setup = startEncounterCombat('goblin-ambush', [
    combatantSeedFromSheet(snapshot.character, 'player')
  ])
  const active = beginCombat(setup, () => 0.5)
  const firstEnemy = active.combatants.find((combatant) => combatant.kind === 'enemy')
  if (firstEnemy === undefined) {
    throw new Error('missing enemy for death-save fixture')
  }
  const enemyIndex = active.combatants.findIndex(
    (combatant) => combatant.id === firstEnemy.id
  )

  return {
    ...active,
    turnIndex: enemyIndex,
    combatants: active.combatants.map((combatant) =>
      combatant.kind === 'player'
        ? {
            ...combatant,
            hp: { ...combatant.hp, current: 0 },
            conditions: ['unconscious'],
            isActive: false,
            deathSaves: { successes: 0, failures, stable: false }
          }
        : { ...combatant, isActive: combatant.id === firstEnemy.id }
    )
  }
}

interface DeathPort {
  calls: number
  sources: CombatOutcome[]
  port: {
    handleDefeat(
      worldId: WorldId,
      heroId: HeroId | null,
      source: CombatOutcome,
      context?: DeathContext
    ): Promise<DefeatOutcome>
  }
}

function deathPort(fixture: CampaignServicesFixture): DeathPort {
  const chat = createChatService({ storage: fixture.storage })
  const successors = createSuccessorService({ storage: fixture.storage })
  const death = createDeathService({
    storage: fixture.storage,
    campaigns: fixture.campaigns,
    chat,
    successors,
    now: () => new Date(CREATED_AT)
  })
  const state: DeathPort = {
    calls: 0,
    sources: [],
    port: {
      async handleDefeat(worldId, heroId, source, context) {
        state.calls += 1
        state.sources.push(source)
        return death.handleDefeat(worldId, heroId, source, context)
      }
    }
  }
  return state
}

describe('GameService terminal death trigger', () => {
  let fixture: CampaignServicesFixture

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
  })

  afterEach(() => {
    fixture?.storage.close()
  })

  it('builds tpk from a failed death save and calls DeathService once', async () => {
    const live = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id, { hp: 0, dead: false })
    const combat = dyingCombat(live)
    // The sheet is already down when the fight snapshot is booted; the combat
    // itself is the authoritative 0 HP state.
    const initial = GameSnapshotSchema.parse({
      ...live,
      character: {
        ...live.character,
        hp: { ...live.character.hp, current: 0, temp: 0 },
        conditions: ['unconscious']
      },
      combat
    })

    const death = deathPort(fixture)
    const game = createGameService({
      storage: fixture.storage,
      initialSnapshot: initial,
      rng: () => 0.1,
      death: death.port
    })

    // The enemy acts first, then `combat.next-turn` reaches the dying player
    // and rolls the death save at the start of that turn:
    // d20 = 3 -> third failure -> tpk.
    const ended = await game.dispatch({ type: 'combat.next-turn' })
    const result = ended.combat?.result
    expect(ended.combat?.status).toBe('ended')
    expect(result?.outcome).toBe('tpk')
    expect(death.calls).toBe(1)
    expect(death.sources).toEqual(['tpk'])
    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.status).toBe('dead')
    expect(fixture.storage.worlds.get(WORLD_A)?.status).toBe('ending')

    const repeated = await game.dispatch({ type: 'combat.end' })
    expect(repeated.combat?.result?.resultId).toBe(result?.resultId)
    expect(death.calls).toBe(1)
  })

  it('does not kill the active hero when a different party member died', async () => {
    const heroLive = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id, {
      hp: 20,
      dead: false
    })
    const otherSheet = {
      ...heroLive.character,
      id: OTHER_PLAYER_ID,
      name: 'Другой герой'
    }
    const setup = startEncounterCombat('goblin-ambush', [
      combatantSeedFromSheet(heroLive.character, 'player'),
      combatantSeedFromSheet(otherSheet, 'player')
    ])
    const active = beginCombat(setup, () => 0.5)
    const ended: CombatState = {
      ...active,
      status: 'ended',
      combatants: active.combatants.map((combatant) => {
        if (combatant.kind === 'player') {
          const isHero = combatant.id === heroLive.character.id
          return {
            ...combatant,
            hp: {
              ...combatant.hp,
              current: isHero ? 20 : 0
            },
            conditions: isHero ? [] : ['dead'],
            isActive: false
          }
        }
        return { ...combatant, isActive: false }
      })
    }

    const initial = GameSnapshotSchema.parse({
      ...heroLive,
      combat: ended
    })
    const death = deathPort(fixture)
    const game = createGameService({
      storage: fixture.storage,
      initialSnapshot: initial,
      rng: () => 0.5,
      death: death.port
    })

    // The host builds the terminal `character-death` result from the ended
    // state (the V0 guard is lifted only for terminal outcomes). The active
    // hero is not the dead PC, so DeathService must not be called.
    const restored = await game.getSnapshot()
    expect(restored.combat?.result?.outcome).toBe('character-death')

    const dispatched = await game.dispatch({ type: 'combat.end' })
    expect(dispatched.combat?.result?.outcome).toBe('character-death')
    expect(death.calls).toBe(0)
    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.status).toBe('active')
  })

  it('builds a terminal result in the sandbox without touching the real save', async () => {
    const source = makeSnapshot(fixture, WORLD_A, fixture.heroA1.id, {
      hp: 0,
      dead: true
    })
    const before = structuredClone(source)

    const sandbox = new TestSessionService(
      { getSnapshot: async () => structuredClone(source) },
      {
        enabled: true,
        rng: () => 0.5,
        now: () => new Date(CREATED_AT),
        sessionIdFactory: () => 'test-death-trigger-sandbox'
      }
    )

    const started = await sandbox.startCombat({ scenarioId: TEST_SCENARIOS[0]!.id })
    const sessionId = started.sessionId
    if (sessionId === null) throw new Error('missing sandbox session')

    // The sandbox party has no living member, so `combat.begin` closes the
    // fight and the result card receives the terminal outcome. No storage and
    // no death port exist in the sandbox, so the real hero stays active.
    const begun = await sandbox.dispatch({
      sessionId,
      intent: { type: 'combat.begin' }
    })
    expect(begun.combat?.status).toBe('ended')
    expect(begun.combat?.result?.outcome).toBe('tpk')

    expect(source).toEqual(before)
    expect(fixture.storage.heroes.get(WORLD_A, fixture.heroA1.id)?.status).toBe('active')
    expect(fixture.storage.worlds.get(WORLD_A)?.status).toBe('active')
    expect(fixture.storage.snapshots.latestByHero(WORLD_A, fixture.heroA1.id)).toBeNull()
    expect(fixture.storage.worldRecaps.list(WORLD_A)).toEqual([])
  })
})
