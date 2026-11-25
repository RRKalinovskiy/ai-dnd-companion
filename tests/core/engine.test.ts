import { describe, expect, it } from 'vitest'
import type {
  CharacterBuildInput,
  CharacterSheet,
  Combatant,
  CombatEconomy,
  CombatState,
  Companion,
  GameIntent,
  GameSnapshot,
  Item,
  NpcCardInput,
  Spell
} from '@shared/contracts'
import { GameSnapshotSchema } from '@shared/contracts'
import type { ServerIntent } from '@shared/director'
import {
  DEFAULT_ATTACK_BONUS,
  DEFAULT_DAMAGE_EXPRESSION,
  GOBLIN_AMBUSH_ENCOUNTER_ID,
  reduceGameIntent
} from '@core/engine'
import type { Rng } from '@core/rng'

function sequenceRng(...values: number[]): Rng {
  let index = 0
  return () => {
    const value = values[index]
    index += 1
    if (value === undefined) {
      throw new Error('RNG sequence exhausted')
    }
    return value
  }
}

function d20Face(face: number): number {
  return (face - 1) / 20
}

function dFace(face: number, sides: number): number {
  return (face - 1) / sides
}

function makeCharacter(): CharacterSheet {
  return {
    id: 'hero',
    name: 'Элара',
    ruleset: '5e-2014',
    species: 'Wood Elf',
    background: 'Entertainer',
    classes: [
      { classId: 'bard', subclassId: 'college-of-swords', level: 6 },
      { classId: 'fighter', subclassId: 'battle-master', level: 3 }
    ],
    experience: 48_000,
    abilities: { str: 8, dex: 18, con: 14, int: 10, wis: 12, cha: 16 },
    proficiencyBonus: 4,
    hp: { current: 52, max: 52, temp: 0 },
    ac: 17,
    speed: 35,
    initiativeBonus: 4,
    savingThrowProficiencies: ['dex', 'cha'],
    skillProficiencies: { acrobatics: 'proficient', performance: 'expertise' },
    features: [],
    spells: [],
    spellSlots: {},
    resources: {},
    inventory: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    conditions: [],
    notes: ''
  }
}

function makeCompanion(): Companion {
  const sheet: CharacterSheet = {
    ...makeCharacter(),
    id: 'cleric',
    name: 'Сестра Мира',
    species: 'Human',
    background: 'Acolyte',
    classes: [{ classId: 'cleric', level: 9 }],
    abilities: { str: 10, dex: 14, con: 16, int: 10, wis: 18, cha: 12 },
    hp: { current: 60, max: 60, temp: 0 },
    ac: 18,
    initiativeBonus: 2
  }

  return {
    sheet,
    profile: {
      characterId: 'cleric',
      personality: 'Спокойная и внимательная.',
      goals: ['Защитить спутников'],
      loyalty: 3,
      controlMode: 'ai',
      tactics: 'support'
    }
  }
}

function economy(overrides: Partial<CombatEconomy> = {}): CombatEconomy {
  return {
    actionUsed: false,
    bonusActionUsed: false,
    reactionUsed: false,
    attacksRemaining: 0,
    movementUsed: 0,
    bonusActionSpellCast: false,
    leveledSpellCast: false,
    ...overrides
  }
}

function makeSnapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return GameSnapshotSchema.parse({
    sessionId: 'session-1',
    character: makeCharacter(),
    companions: [makeCompanion()],
    combat: null,
    journal: [],
    npcs: [],
    diceHistory: [],
    ...overrides
  })
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested)
    }
    Object.freeze(value)
  }
  return value
}

const npcInput: NpcCardInput = {
  name: 'Староста Морн',
  role: 'Староста деревни',
  faction: 'Деревня Тихий Брод',
  location: 'Ратуша',
  goals: ['Найти пропавших рыбаков'],
  fears: ['Гоблины'],
  lastSeen: 'Ратуша',
  notes: ''
}

describe('reduceGameIntent: dice.roll', () => {
  it('appends a DiceRollResult to diceHistory without mutating the snapshot', () => {
    const snapshot = makeSnapshot()
    const before = structuredClone(snapshot)
    const intent: GameIntent = {
      type: 'dice.roll',
      request: {
        expression: '1d20+5',
        mode: 'normal',
        actorId: 'hero',
        reason: 'Проверка Ловкости'
      }
    }

    const next = reduceGameIntent(snapshot, intent, sequenceRng(0.5))

    expect(next).not.toBe(snapshot)
    expect(next.diceHistory).toHaveLength(1)
    expect(snapshot.diceHistory).toHaveLength(0)
    expect(snapshot).toEqual(before)

    const roll = next.diceHistory[0]
    expect(roll).toBeDefined()
    expect(roll?.expression).toBe('1d20+5')
    expect(roll?.mode).toBe('normal')
    expect(roll?.kept).toEqual([11])
    expect(roll?.modifier).toBe(5)
    expect(roll?.total).toBe(16)
    expect(roll?.actorId).toBe('hero')
    expect(roll?.reason).toBe('Проверка Ловкости')
    expect(roll?.id.length).toBeGreaterThan(0)
    expect(Number.isNaN(Date.parse(roll?.timestamp ?? ''))).toBe(false)
  })

  it('keeps history in chronological order', () => {
    const first = reduceGameIntent(
      makeSnapshot(),
      { type: 'dice.roll', request: { expression: '1d6', mode: 'normal' } },
      sequenceRng(0)
    )
    const second = reduceGameIntent(
      first,
      { type: 'dice.roll', request: { expression: '1d8', mode: 'normal' } },
      sequenceRng(0)
    )

    expect(second.diceHistory.map((roll) => roll.expression)).toEqual(['1d6', '1d8'])
  })

  it('wraps malformed expressions in a Russian error', () => {
    expect(() =>
      reduceGameIntent(
        makeSnapshot(),
        { type: 'dice.roll', request: { expression: 'not-a-die', mode: 'normal' } },
        sequenceRng(0.5)
      )
    ).toThrow(/Не удалось выполнить бросок/)
  })
})

describe('reduceGameIntent: journal', () => {
  it('adds an entry with a generated id and timestamp', () => {
    const snapshot = makeSnapshot()
    const intent: GameIntent = {
      type: 'journal.add',
      entry: {
        title: 'Засада на дороге',
        body: 'Гоблины атаковали караван.',
        important: false,
        tags: ['бой', 'гоблины'],
        sessionId: 'session-1'
      }
    }

    const next = reduceGameIntent(snapshot, intent)
    const entry = next.journal[0]

    expect(next.journal).toHaveLength(1)
    expect(snapshot.journal).toHaveLength(0)
    expect(entry?.id).toMatch(/^journal-/)
    expect(entry?.title).toBe('Засада на дороге')
    expect(entry?.tags).toEqual(['бой', 'гоблины'])
    expect(entry?.sessionId).toBe('session-1')
    expect(Number.isNaN(Date.parse(entry?.createdAt ?? ''))).toBe(false)
  })

  it('toggles the important flag and preserves other entries', () => {
    const added = reduceGameIntent(makeSnapshot(), {
      type: 'journal.add',
      entry: {
        title: 'Важное',
        body: 'Тело записи',
        important: false,
        tags: []
      }
    })
    const other = reduceGameIntent(added, {
      type: 'journal.add',
      entry: {
        title: 'Обычное',
        body: 'Тело записи',
        important: false,
        tags: []
      }
    })
    const target = other.journal[0]
    expect(target).toBeDefined()

    const toggled = reduceGameIntent(other, {
      type: 'journal.toggle-important',
      id: target?.id ?? ''
    })

    expect(toggled.journal[0]?.important).toBe(true)
    expect(toggled.journal[1]?.important).toBe(false)
    expect(other.journal[0]?.important).toBe(false)
    expect(toggled.journal).toHaveLength(2)

    expect(() =>
      reduceGameIntent(toggled, { type: 'journal.toggle-important', id: 'missing' })
    ).toThrow(/не найдена/i)
  })
})

describe('reduceGameIntent: npc.upsert', () => {
  it('creates an NPC card on first upsert', () => {
    const snapshot = makeSnapshot()
    const next = reduceGameIntent(snapshot, { type: 'npc.upsert', npc: npcInput })
    const npc = next.npcs[0]

    expect(next.npcs).toHaveLength(1)
    expect(snapshot.npcs).toHaveLength(0)
    expect(npc?.id).toMatch(/^npc-/)
    expect(npc?.name).toBe('Староста Морн')
    expect(npc?.attitude).toBe(0)
    expect(npc?.goals).toEqual(['Найти пропавших рыбаков'])
    expect(npc?.lastSeen).toBe('Ратуша')
  })

  it('updates an existing NPC by name and keeps its id', () => {
    const created = reduceGameIntent(makeSnapshot(), { type: 'npc.upsert', npc: npcInput })
    const existing = created.npcs[0]
    expect(existing).toBeDefined()

    const updated = reduceGameIntent(created, {
      type: 'npc.upsert',
      npc: {
        ...npcInput,
        name: '  староста морн ',
        role: 'Мэр',
        lastSeen: undefined
      }
    })

    expect(updated.npcs).toHaveLength(1)
    expect(updated.npcs[0]?.id).toBe(existing?.id)
    expect(updated.npcs[0]?.role).toBe('Мэр')
    expect(updated.npcs[0]?.attitude).toBe(0)
    expect(updated.npcs[0]?.name).toBe('староста морн')
    // lastSeen falls back to the existing card when the input omits it.
    expect(updated.npcs[0]?.lastSeen).toBe('Ратуша')
    expect(created.npcs[0]?.role).toBe('Староста деревни')
  })

  it('rejects an empty name', () => {
    expect(() =>
      reduceGameIntent(makeSnapshot(), {
        type: 'npc.upsert',
        npc: { ...npcInput, name: '   ' }
      })
    ).toThrow(/Имя NPC/i)
  })
})

describe('reduceGameIntent: character.create', () => {
  const build: CharacterBuildInput = {
    name: 'Мира Дальняя',
    species: 'Human',
    background: 'Soldier',
    gender: 'female',
    classes: [{ classId: 'fighter', subclassId: 'champion', level: 3 }],
    abilities: { str: 16, dex: 14, con: 15, int: 10, wis: 12, cha: 8 },
    skillChoices: ['athletics', 'perception']
  }

  function populatedSnapshot(): GameSnapshot {
    return makeSnapshot({
      journal: [
        {
          id: 'journal-1',
          title: 'Старая запись',
          body: 'Не должна исчезнуть.',
          important: true,
          tags: ['тест'],
          sessionId: 'session-1',
          createdAt: '2026-01-01T00:00:00.000Z'
        }
      ],
      npcs: [
        {
          id: 'npc-1',
          name: 'Староста',
          role: 'Староста',
          faction: 'Деревня',
          location: 'Ратуша',
          attitude: 1,
          goals: [],
          fears: [],
          notes: ''
        }
      ],
      diceHistory: [
        {
          id: 'dice-1',
          expression: '1d20',
          mode: 'normal',
          rolls: [{ sides: 20, value: 12 }],
          kept: [12],
          modifier: 0,
          total: 12,
          timestamp: '2026-01-01T00:00:00.000Z'
        }
      ]
    })
  }

  it('replaces the character sheet and keeps the rest of the snapshot intact', () => {
    const started = populatedSnapshot()
    const before = structuredClone(started)

    const next = reduceGameIntent(started, { type: 'character.create', build })

    expect(next).not.toBe(started)
    expect(next.character).not.toBe(started.character)
    expect(next.character.id).toMatch(/^pc-/)
    expect(next.character.name).toBe(build.name)
    expect(next.character.species).toBe(build.species)
    expect(next.character.background).toBe(build.background)
    expect(next.character.classes).toHaveLength(1)
    expect(next.character.classes[0]?.classId).toBe('fighter')
    expect(next.character.classes[0]?.level).toBe(3)
    expect(next.character.abilities).toEqual(build.abilities)
    expect(next.character.hp.max).toBeGreaterThan(0)
    expect(next.character.hp.current).toBe(next.character.hp.max)
    expect(next.character.proficiencyBonus).toBe(2)
    expect(next.character.savingThrowProficiencies).toEqual(
      expect.arrayContaining(['str', 'con'])
    )
    expect(next.character.skillProficiencies.athletics).toBe('proficient')
    expect(next.character.skillProficiencies.perception).toBe('proficient')

    // Only the player sheet changes; party and campaign data survive.
    expect(next.companions).toBe(started.companions)
    expect(next.combat).toBe(started.combat)
    expect(next.journal).toBe(started.journal)
    expect(next.npcs).toBe(started.npcs)
    expect(next.diceHistory).toBe(started.diceHistory)
    expect(started).toEqual(before)

    expect(() => GameSnapshotSchema.parse(next)).not.toThrow()
  })

  it('refuses to create a character during an active combat', () => {
    const setup = reduceGameIntent(populatedSnapshot(), {
      type: 'combat.start',
      encounterId: GOBLIN_AMBUSH_ENCOUNTER_ID,
      sourceDirectiveId: 'turn-test-engine:0'
    })
    const started = reduceGameIntent(
      setup,
      { type: 'combat.begin' },
      sequenceRng(0.5, 0.5, 0.5, 0.5, 0.5, 0.5)
    )

    expect(() =>
      reduceGameIntent(started, { type: 'character.create', build })
    ).toThrow(/Завершите текущий бой/)
  })
})

describe('reduceGameIntent: inventory.toggle-equip', () => {
  const chainMail: Item = {
    id: 'chain-mail',
    name: 'Кольчуга',
    type: 'armor',
    quantity: 1,
    equipped: false,
    description: 'Тяжёлая броня. КД 16.',
    properties: { armorType: 'heavy', baseAc: 16, strength: 13 }
  }

  const shield: Item = {
    id: 'shield',
    name: 'Щит',
    type: 'armor',
    quantity: 1,
    equipped: false,
    description: 'Щит. +2 КД.',
    properties: { armorType: 'shield', acBonus: 2 }
  }

  function snapshotWithEquipment(): GameSnapshot {
    return makeSnapshot({
      character: {
        ...makeCharacter(),
        // DEX 18 (+4): unarmored 14, heavy armor 16, shield +2.
        inventory: [{ ...chainMail }, { ...shield }]
      }
    })
  }

  it('equips armor and a shield, recalculating AC on every step', () => {
    const snapshot = deepFreeze(snapshotWithEquipment())
    const before = structuredClone(snapshot)

    const withArmor = reduceGameIntent(snapshot, {
      type: 'inventory.toggle-equip',
      itemId: chainMail.id
    })

    expect(withArmor.character.ac).toBe(16)
    expect(withArmor.character.inventory[0]?.equipped).toBe(true)
    expect(withArmor.character.inventory[1]?.equipped).toBe(false)
    expect(withArmor).not.toBe(snapshot)
    expect(withArmor.character).not.toBe(snapshot.character)
    expect(withArmor.character.inventory).not.toBe(snapshot.character.inventory)

    const withShield = reduceGameIntent(withArmor, {
      type: 'inventory.toggle-equip',
      itemId: shield.id
    })

    expect(withShield.character.ac).toBe(18)
    expect(withShield.character.inventory.map((item) => item.equipped)).toEqual([
      true,
      true
    ])

    // The input snapshot and its items stay untouched.
    expect(snapshot).toEqual(before)
    expect(snapshot.character.ac).toBe(17)
    expect(snapshot.character.inventory[0]?.equipped).toBe(false)
    expect(withArmor.character.inventory[0]?.equipped).toBe(true)
    expect(() => GameSnapshotSchema.parse(withShield)).not.toThrow()
  })

  it('unequips armor and a shield, returning to the unarmored formula', () => {
    const equipped = reduceGameIntent(
      reduceGameIntent(
        reduceGameIntent(snapshotWithEquipment(), {
          type: 'inventory.toggle-equip',
          itemId: chainMail.id
        }),
        { type: 'inventory.toggle-equip', itemId: shield.id }
      ),
      { type: 'inventory.toggle-equip', itemId: chainMail.id }
    )
    expect(equipped.character.ac).toBe(16)

    const unarmored = reduceGameIntent(equipped, {
      type: 'inventory.toggle-equip',
      itemId: shield.id
    })

    expect(unarmored.character.ac).toBe(14)
    expect(unarmored.character.inventory.every((item) => !item.equipped)).toBe(true)
    expect(equipped.character.inventory.map((item) => item.equipped)).toEqual([
      false,
      true
    ])
  })

  it('enforces two free hands and recalculates AC for two-handed weapons', () => {
    const longsword: Item = {
      id: 'longsword',
      name: 'Длинный меч',
      type: 'weapon',
      quantity: 1,
      equipped: false,
      description: '',
      properties: { damage: '1d8', twoHanded: false }
    }
    const dagger: Item = {
      id: 'dagger',
      name: 'Кинжал',
      type: 'weapon',
      quantity: 1,
      equipped: false,
      description: '',
      properties: { damage: '1d4', twoHanded: false }
    }
    const handaxe: Item = {
      id: 'handaxe',
      name: 'Ручной топор',
      type: 'weapon',
      quantity: 1,
      equipped: false,
      description: '',
      properties: { damage: '1d6', twoHanded: false }
    }
    const longbow: Item = {
      id: 'longbow',
      name: 'Длинный лук',
      type: 'weapon',
      quantity: 1,
      equipped: false,
      description: '',
      properties: { damage: '1d8', twoHanded: true }
    }

    const snapshot = deepFreeze(
      makeSnapshot({
        character: {
          ...makeCharacter(),
          // DEX 18 (+4): unarmored 14, shield +2, heavy armor 16.
          inventory: [
            { ...shield },
            { ...longsword },
            { ...dagger },
            { ...handaxe },
            { ...longbow }
          ]
        }
      })
    )

    const withShield = reduceGameIntent(snapshot, {
      type: 'inventory.toggle-equip',
      itemId: shield.id
    })
    expect(withShield.character.ac).toBe(16)

    const withMain = reduceGameIntent(withShield, {
      type: 'inventory.toggle-equip',
      itemId: longsword.id
    })
    expect(withMain.character.ac).toBe(16)

    // A shield already owns the off hand.
    expect(() =>
      reduceGameIntent(withMain, {
        type: 'inventory.toggle-equip',
        itemId: dagger.id
      })
    ).toThrow(/Обе руки заняты/)

    const withoutShield = reduceGameIntent(withMain, {
      type: 'inventory.toggle-equip',
      itemId: shield.id
    })
    expect(withoutShield.character.ac).toBe(14)

    const withOff = reduceGameIntent(withoutShield, {
      type: 'inventory.toggle-equip',
      itemId: dagger.id
    })
    expect(
      withOff.character.inventory
        .filter((item) => item.type === 'weapon' && item.equipped)
        .map((item) => item.id)
    ).toEqual(['longsword', 'dagger'])
    expect(() =>
      reduceGameIntent(withOff, {
        type: 'inventory.toggle-equip',
        itemId: handaxe.id
      })
    ).toThrow(/Обе руки заняты/)

    const withBow = reduceGameIntent(withOff, {
      type: 'inventory.toggle-equip',
      itemId: longbow.id
    })

    expect(withBow.character.ac).toBe(14)
    expect(
      withBow.character.inventory
        .filter((item) => item.type === 'weapon' && item.equipped)
        .map((item) => item.id)
    ).toEqual(['longbow'])
    expect(withBow.character.inventory.find((item) => item.id === 'shield')?.equipped).toBe(
      false
    )
    expect(() => GameSnapshotSchema.parse(withBow)).not.toThrow()
    expect(snapshot.character.inventory.every((item) => !item.equipped)).toBe(true)
  })

  it('rejects an item that is not in the inventory', () => {
    expect(() =>
      reduceGameIntent(snapshotWithEquipment(), {
        type: 'inventory.toggle-equip',
        itemId: 'missing-item'
      })
    ).toThrow(/не найден/i)
  })
})

describe('reduceGameIntent: combat', () => {
  const encounterIntent: ServerIntent = {
    type: 'combat.start',
    encounterId: GOBLIN_AMBUSH_ENCOUNTER_ID,
    sourceDirectiveId: 'turn-test-engine:1'
  }

  // The test party has two members; goblin-ambush authors four enemies.
  const initiative = (): Rng => sequenceRng(...Array(6).fill(0.5))

  const startAmbush = (snapshot: GameSnapshot): GameSnapshot =>
    reduceGameIntent(snapshot, encounterIntent)

  const beginAmbush = (snapshot: GameSnapshot): GameSnapshot =>
    reduceGameIntent(startAmbush(snapshot), { type: 'combat.begin' }, initiative())

  function withAdjacentGoblin(snapshot: GameSnapshot): GameSnapshot {
    const combat = snapshot.combat
    if (combat === null) throw new Error('missing combat')
    const hero = combat.combatants.find((c) => c.isActive)
    if (hero === undefined) throw new Error('missing active hero')
    const heroToken = combat.tokens?.find((token) => token.combatantId === hero.id)
    if (heroToken === undefined) throw new Error('missing hero token')

    return {
      ...snapshot,
      combat: {
        ...combat,
        tokens: combat.tokens?.map((token) =>
          token.combatantId === 'goblin-1'
            ? { ...token, cell: { x: heroToken.cell.x - 1, y: heroToken.cell.y } }
            : token
        )
      }
    }
  }

  it('starts the goblin ambush in setup with four enemies and no initiative', () => {
    const snapshot = makeSnapshot()
    const next = startAmbush(snapshot)
    const combat = next.combat

    expect(snapshot.combat).toBeNull()
    expect(combat).not.toBeNull()
    expect(combat?.id.startsWith('combat-goblin-ambush-')).toBe(true)
    expect(combat?.encounterId).toBe('goblin-ambush')
    expect(combat?.status).toBe('setup')
    expect(combat?.round).toBe(1)
    expect(combat?.combatants).toHaveLength(6)
    expect(combat?.combatants.filter((c) => c.kind === 'player')).toHaveLength(1)
    expect(combat?.combatants.filter((c) => c.kind === 'companion')).toHaveLength(1)
    expect(combat?.combatants.filter((c) => c.kind === 'enemy')).toHaveLength(4)
    expect(combat?.combatants.filter((c) => c.isActive)).toHaveLength(0)
    expect(combat?.combatants.every((c) => c.initiative === 0)).toBe(true)
    expect(combat?.tokens).toHaveLength(6)
    expect(combat?.combatants.some((c) => c.name.includes('Хобгоблин'))).toBe(true)
  })

  it('routes combat.begin through the new core', () => {
    const setup = startAmbush(makeSnapshot())
    const begun = reduceGameIntent(setup, { type: 'combat.begin' }, initiative())
    const active = begun.combat?.combatants.filter((c) => c.isActive)

    expect(begun.combat?.status).toBe('active')
    expect(active).toHaveLength(1)
    expect(active?.[0]?.id).toBe('hero')
    expect(begun.combat?.combatants.every((c) => c.initiative > 0)).toBe(true)
  })

  it('rejects an unknown encounter', () => {
    expect(() =>
      reduceGameIntent(makeSnapshot(), {
        type: 'combat.start',
        encounterId: 'dragon-lair',
        sourceDirectiveId: 'turn-test-engine:2'
      })
    ).toThrow(/Неизвестное столкновение/)
  })

  it('resolves a player attack with the default profile', () => {
    const begun = beginAmbush(makeSnapshot())
    const setup = withAdjacentGoblin(begun)

    const attacked = reduceGameIntent(
      setup,
      { type: 'combat.attack', actorId: 'hero', targetId: 'goblin-1' },
      // d20 = 10 + 5 = 15 vs AC 15; damage 1d8+3 with a 5 on the die.
      sequenceRng(d20Face(10), dFace(5, 8))
    )

    const goblin = attacked.combat?.combatants.find((c) => c.id === 'goblin-1')
    expect(DEFAULT_ATTACK_BONUS).toBe(5)
    expect(DEFAULT_DAMAGE_EXPRESSION).toBe('1d8+3')
    expect(goblin?.hp.current).toBe(0)
    expect(goblin?.conditions).toContain('dead')
    expect(setup.combat?.combatants.find((c) => c.id === 'goblin-1')?.hp.current).toBe(7)
    expect(attacked.combat?.log.some((line) => line.includes('попадание'))).toBe(true)
  })

  it('requires an active combat for attack, next-turn, and end', () => {
    const setup = startAmbush(makeSnapshot())

    expect(() =>
      reduceGameIntent(setup, {
        type: 'combat.attack',
        actorId: 'hero',
        targetId: 'goblin-1'
      })
    ).toThrow(/не начался/i)

    expect(() => reduceGameIntent(makeSnapshot(), { type: 'combat.next-turn' })).toThrow(
      /Бой не начат/
    )

    expect(() => reduceGameIntent(makeSnapshot(), { type: 'combat.end' })).toThrow(/Бой не начат/)
  })

  it('advances the turn through scripted non-player turns and can end the combat', () => {
    const started = beginAmbush(makeSnapshot())

    const advanced = reduceGameIntent(
      started,
      { type: 'combat.next-turn' },
      sequenceRng(...Array(20).fill(0.5))
    )

    expect(advanced.combat?.status).toBe('active')
    expect(advanced.combat?.round).toBeGreaterThanOrEqual(1)
    expect(advanced.combat?.combatants.filter((c) => c.isActive)).toHaveLength(1)
    expect(advanced.combat?.combatants.find((c) => c.isActive)?.kind).toBe('player')
    expect(started.combat?.combatants.find((c) => c.isActive)?.kind).toBe('player')

    const ended = reduceGameIntent(advanced, { type: 'combat.end' })

    expect(ended.combat?.status).toBe('ended')
    expect(ended.combat?.combatants.every((c) => !c.isActive)).toBe(true)
    expect(advanced.combat?.status).toBe('active')
  })

  it('does not mutate the snapshot during a full combat sequence', () => {
    const snapshot = deepFreeze(makeSnapshot())
    const before = structuredClone(snapshot)

    const started = startAmbush(snapshot)
    const begun = reduceGameIntent(started, { type: 'combat.begin' }, initiative())
    const attacked = reduceGameIntent(
      withAdjacentGoblin(begun),
      { type: 'combat.attack', actorId: 'hero', targetId: 'goblin-1' },
      sequenceRng(d20Face(10), dFace(5, 8))
    )
    const advanced = reduceGameIntent(
      attacked,
      { type: 'combat.next-turn' },
      sequenceRng(...Array(20).fill(0.5))
    )
    const ended = reduceGameIntent(advanced, { type: 'combat.end' })

    expect(snapshot).toEqual(before)
    expect(started).not.toBe(snapshot)
    expect(ended.combat?.status).toBe('ended')
  })
})

describe('reduceGameIntent: attack profiles and HP sync', () => {
  const encounterIntent: ServerIntent = {
    type: 'combat.start',
    encounterId: GOBLIN_AMBUSH_ENCOUNTER_ID,
    sourceDirectiveId: 'turn-test-engine:3'
  }
  const partyAndEnemies = (): number[] => [0.5, 0.5, 0.5, 0.5, 0.5]

  const weapon = {
    id: 'scimitar',
    name: 'Скимитар',
    type: 'weapon',
    quantity: 1,
    equipped: true,
    description: '',
    properties: { damage: '1d6', attackAbility: 'dex' }
  }

  function snapshotWithCombat(active: 'player' | 'enemy'): GameSnapshot {
    const character: CharacterSheet = { ...makeCharacter(), inventory: [weapon] }
    const combat: CombatState = {
      id: 'combat-test',
      encounterId: 'test',
      round: 1,
      turnIndex: active === 'player' ? 0 : 1,
      status: 'active',
      combatants: [
        {
          id: 'hero',
          name: 'Элара',
          kind: 'player',
          characterId: 'hero',
          hp: { current: 52, max: 52, temp: 0 },
          ac: 17,
          initiative: 20,
          conditions: [],
          isActive: active === 'player',
          economy: economy()
        },
        {
          id: 'goblin-1',
          name: 'Гоблин',
          kind: 'enemy',
          hp: { current: 20, max: 20, temp: 0 },
          ac: 16,
          initiative: 10,
          conditions: [],
          isActive: active === 'enemy',
          economy: economy()
        }
      ],
      log: []
    }
    return makeSnapshot({ character, combat })
  }

  it('uses the equipped weapon and ability modifier instead of a fixed profile', () => {
    const snapshot = snapshotWithCombat('player')
    const attacked = reduceGameIntent(
      snapshot,
      { type: 'combat.attack', actorId: 'hero', targetId: 'goblin-1' },
      // d20 10 + DEX/proficiency 7 = 17 vs AC 16; damage 5 + 4 = 9.
      sequenceRng(d20Face(10), dFace(5, 6))
    )

    const goblin = attacked.combat?.combatants.find((combatant) => combatant.id === 'goblin-1')
    expect(goblin?.hp.current).toBe(11)
  })

  it('synchronizes damage back into the character sheet', () => {
    const snapshot = snapshotWithCombat('enemy')
    const attacked = reduceGameIntent(
      snapshot,
      { type: 'combat.attack', actorId: 'goblin-1', targetId: 'hero' },
      // d20 15 + 4 = 19 vs AC 17; damage 4 + 2 = 6.
      sequenceRng(d20Face(15), dFace(4, 6))
    )

    expect(attacked.character.hp.current).toBe(46)
    expect(attacked.combat?.combatants.find((combatant) => combatant.id === 'hero')?.hp.current).toBe(
      46
    )
  })

  it('rejects an attack outside the active combatant turn', () => {
    const snapshot = snapshotWithCombat('enemy')

    expect(() =>
      reduceGameIntent(
        snapshot,
        { type: 'combat.attack', actorId: 'hero', targetId: 'goblin-1' },
        sequenceRng(d20Face(10))
      )
    ).toThrow(/Сейчас не ход/)
  })

  it('gives an automatic enemy attack advantage against faerie-fired targets', () => {
    const snapshot = snapshotWithCombat('enemy')
    const combat = snapshot.combat
    if (combat === null) throw new Error('missing combat')
    const withFaerie: GameSnapshot = {
      ...snapshot,
      combat: {
        ...combat,
        combatants: combat.combatants.map((combatant) =>
          combatant.id === 'hero'
            ? { ...combatant, conditions: [...combatant.conditions, 'faerie-fired'] }
            : combatant
        )
      }
    }

    const after = reduceGameIntent(
      withFaerie,
      { type: 'combat.next-turn' },
      // Advantage rolls 1 and 20; the kept 20 crits, then 2d6+2 damage.
      sequenceRng(d20Face(1), d20Face(20), dFace(4, 6), dFace(4, 6))
    )

    expect(after.combat?.log.some((line) => line.includes('критическое'))).toBe(true)
  })

  it('skips an auto-turn whose action was already spent', () => {
    const snapshot = snapshotWithCombat('enemy')
    const combat = snapshot.combat
    if (combat === null) throw new Error('missing combat')
    const spent: GameSnapshot = {
      ...snapshot,
      combat: {
        ...combat,
        combatants: combat.combatants.map((combatant) =>
          combatant.id === 'goblin-1'
            ? {
                ...combatant,
                economy: { ...combatant.economy, actionUsed: true, attacksRemaining: 0 }
              }
            : combatant
        )
      }
    }

    const after = reduceGameIntent(spent, { type: 'combat.next-turn' }, sequenceRng())

    expect(after.combat?.combatants.find((combatant) => combatant.isActive)?.id).toBe('hero')
    expect(after.combat?.log.some((line) => line.includes('Атака'))).toBe(false)
  })

  it('resolves an enemy turn before passing the turn', () => {
    const snapshot = snapshotWithCombat('enemy')
    const after = reduceGameIntent(
      snapshot,
      { type: 'combat.next-turn' },
      sequenceRng(d20Face(15), dFace(4, 6))
    )

    expect(after.character.hp.current).toBe(46)
    expect(after.combat?.log.some((line) => line.includes('Атака'))).toBe(true)
    expect(after.combat?.combatants.find((combatant) => combatant.isActive)?.id).toBe('hero')
  })

  it('refuses to replace an active combat', () => {
    const started = reduceGameIntent(
      makeSnapshot(),
      encounterIntent,
      sequenceRng(...partyAndEnemies())
    )

    expect(() =>
      reduceGameIntent(started, encounterIntent, sequenceRng(...partyAndEnemies()))
    ).toThrow(/Бой уже идёт/)
  })
})

describe('reduceGameIntent: action economy and delegated turns', () => {
  const healingWordSpell: Spell = {
    id: 'healing-word',
    name: 'Healing Word',
    level: 1,
    school: 'Evocation',
    castingTime: '1 bonus action',
    range: '60 feet',
    components: ['V'],
    duration: 'Instantaneous',
    concentration: false,
    description: 'Восстанавливает 1d4+3 хитов.',
    automation: 'guided',
    classes: ['bard', 'cleric'],
    effect: {
      kind: 'heal',
      target: 'one',
      halfOnSave: false,
      heal: '1d4+3',
      automation: 'full'
    }
  }

  interface CombatFixtureOptions {
    active: 'hero' | 'cleric' | 'goblin-1'
    heroHp?: number
    heroEconomy?: CombatEconomy
    heroSpells?: Spell[]
    heroSpellSlots?: CharacterSheet['spellSlots']
    companionSpells?: Spell[]
    companionSpellSlots?: CharacterSheet['spellSlots']
    enemyHp?: number
  }

  function makeCombatSnapshot(options: CombatFixtureOptions): GameSnapshot {
    const heroHp = options.heroHp ?? 52
    const enemyHp = options.enemyHp ?? 40
    const character: CharacterSheet = {
      ...makeCharacter(),
      hp: { current: heroHp, max: 52, temp: 0 },
      spells: options.heroSpells ?? [],
      spellSlots: options.heroSpellSlots ?? {}
    }
    const companion = makeCompanion()
    const companionSheet: CharacterSheet = {
      ...companion.sheet,
      spells: options.companionSpells ?? companion.sheet.spells,
      spellSlots: options.companionSpellSlots ?? companion.sheet.spellSlots
    }

    const combatants: CombatState['combatants'] = [
      {
        id: 'hero',
        name: 'Элара',
        kind: 'player',
        characterId: 'hero',
        hp: { current: heroHp, max: 52, temp: 0 },
        ac: 17,
        initiative: 20,
        conditions: [],
        isActive: options.active === 'hero',
        economy: options.heroEconomy ?? economy()
      },
      {
        id: 'cleric',
        name: 'Сестра Мира',
        kind: 'companion',
        characterId: 'cleric',
        hp: { current: 60, max: 60, temp: 0 },
        ac: 18,
        initiative: 15,
        conditions: [],
        isActive: options.active === 'cleric',
        economy: economy()
      },
      {
        id: 'goblin-1',
        name: 'Гоблин',
        kind: 'enemy',
        hp: { current: enemyHp, max: enemyHp, temp: 0 },
        ac: 15,
        initiative: 10,
        conditions: [],
        isActive: options.active === 'goblin-1',
        economy: economy()
      }
    ]

    return makeSnapshot({
      character,
      companions: [{ ...companion, sheet: companionSheet }],
      combat: {
        id: 'combat-economy',
        encounterId: 'test',
        round: 1,
        turnIndex: combatants.findIndex((combatant) => combatant.isActive),
        status: 'active',
        combatants,
        log: []
      }
    })
  }

  it('spends one action for Extra Attack and rejects a third attack', () => {
    const snapshot = makeCombatSnapshot({ active: 'hero' })
    const attack: GameIntent = {
      type: 'combat.attack',
      actorId: 'hero',
      targetId: 'goblin-1'
    }

    const first = reduceGameIntent(
      snapshot,
      attack,
      // d20 10 + DEX/proficiency 8 = 18 vs AC 15; damage 1d6+4 with a 5.
      sequenceRng(d20Face(10), dFace(5, 6))
    )
    const heroAfterFirst = first.combat?.combatants.find((combatant) => combatant.id === 'hero')
    expect(heroAfterFirst?.economy.actionUsed).toBe(true)
    expect(heroAfterFirst?.economy.attacksRemaining).toBe(1)
    expect(first.combat?.combatants.find((combatant) => combatant.id === 'goblin-1')?.hp.current).toBe(
      31
    )

    const second = reduceGameIntent(
      first,
      attack,
      // The second attack only consumes the remaining Extra Attack budget.
      sequenceRng(d20Face(10), dFace(4, 6))
    )
    const heroAfterSecond = second.combat?.combatants.find((combatant) => combatant.id === 'hero')
    expect(heroAfterSecond?.economy.actionUsed).toBe(true)
    expect(heroAfterSecond?.economy.attacksRemaining).toBe(0)
    expect(
      second.combat?.combatants.find((combatant) => combatant.id === 'goblin-1')?.hp.current
    ).toBe(23)

    expect(() => reduceGameIntent(second, attack, sequenceRng())).toThrow(/атак|действ/i)
  })

  it('rejects an attack outside the active combatant turn', () => {
    const snapshot = makeCombatSnapshot({ active: 'goblin-1' })

    expect(() =>
      reduceGameIntent(
        snapshot,
        { type: 'combat.attack', actorId: 'hero', targetId: 'goblin-1' },
        sequenceRng(d20Face(10))
      )
    ).toThrow(/Сейчас не ход/)
  })

  it('resets the economy of the combatant who receives the turn', () => {
    const snapshot = makeCombatSnapshot({
      active: 'goblin-1',
      heroEconomy: economy({
        actionUsed: true,
        bonusActionUsed: true,
        reactionUsed: true,
        attacksRemaining: 1,
        movementUsed: 15
      })
    })

    const after = reduceGameIntent(
      snapshot,
      { type: 'combat.next-turn' },
      // The goblin misses: d20 2 + 4 = 6 vs AC 17.
      sequenceRng(d20Face(2))
    )

    const hero = after.combat?.combatants.find((combatant) => combatant.id === 'hero')
    expect(hero?.isActive).toBe(true)
    expect(hero?.economy).toEqual(economy())
    expect(after.character.hp.current).toBe(52)
  })

  it('resolves a companion weapon attack when the AI has no spell to cast', () => {
    const snapshot = makeCombatSnapshot({ active: 'cleric' })

    const after = reduceGameIntent(
      snapshot,
      { type: 'combat.next-turn' },
      // Companion d20 10 + 6 = 16 vs AC 15, damage 1d6+2 with a 3.
      // The goblin then misses the hero with a 2.
      sequenceRng(d20Face(10), dFace(3, 6), d20Face(2))
    )

    expect(
      after.combat?.combatants.find((combatant) => combatant.id === 'goblin-1')?.hp.current
    ).toBe(35)
    expect(after.combat?.log.some((line) => line.includes('Сестра Мира'))).toBe(true)
    expect(after.combat?.combatants.find((combatant) => combatant.isActive)?.id).toBe('hero')
  })

  it('lets the companion AI cast a healing spell before the turn passes', () => {
    const snapshot = makeCombatSnapshot({
      active: 'cleric',
      heroHp: 10,
      companionSpells: [healingWordSpell],
      companionSpellSlots: { '1': { max: 2, used: 0, recharge: 'long' } }
    })

    const after = reduceGameIntent(
      snapshot,
      { type: 'combat.next-turn' },
      // 1d4 healing with a 4 on the die: 4 + 3 = 7 HP; the goblin then misses.
      sequenceRng(dFace(4, 4), d20Face(2))
    )

    expect(after.character.hp.current).toBeGreaterThan(10)
    expect(
      after.combat?.combatants.find((combatant) => combatant.id === 'hero')?.hp.current
    ).toBe(after.character.hp.current)
    expect(after.companions[0]?.sheet.spellSlots['1']?.used).toBe(1)
    expect(after.combat?.combatants.find((combatant) => combatant.isActive)?.id).toBe('hero')
  })

  it('delegates spell.cast to the spellcasting module', () => {
    const snapshot = makeCombatSnapshot({
      active: 'hero',
      heroHp: 20,
      heroSpells: [healingWordSpell],
      heroSpellSlots: { '1': { max: 2, used: 0, recharge: 'long' } }
    })

    const cast = reduceGameIntent(
      snapshot,
      {
        type: 'spell.cast',
        actorId: 'hero',
        spellId: 'healing-word',
        targetIds: ['hero'],
        slotLevel: 1
      },
      sequenceRng(dFace(4, 4))
    )

    expect(cast).not.toBe(snapshot)
    expect(cast.character.hp.current).toBeGreaterThan(20)
    expect(cast.character.spellSlots['1']?.used).toBe(1)
    expect(cast.combat?.combatants.find((combatant) => combatant.id === 'hero')?.hp.current).toBe(
      cast.character.hp.current
    )
  })
})

describe('reduceGameIntent: concentration and condition lifecycle', () => {
  interface LifecycleOptions {
    active: 'hero' | 'goblin-1'
    heroHp?: number
    enemyHp?: number
    heroConditions?: string[]
    heroConditionTimers?: Record<string, number>
    heroConditionSources?: Record<string, string>
    heroConcentration?: string
    enemyConditions?: string[]
    enemyConditionTimers?: Record<string, number>
    enemyConditionSources?: Record<string, string>
    enemyConcentration?: string
  }

  /**
   * Two combatants are enough for the lifecycle checks: the player attacks
   * with the default profile (+5, 1d8+3) and the goblin uses its authored
   * profile (+4, 1d6+2). The hero's CON save is +2 (CON 14, no proficiency).
   */
  function makeLifecycleSnapshot(options: LifecycleOptions): GameSnapshot {
    const heroHp = options.heroHp ?? 52
    const enemyHp = options.enemyHp ?? 40
    const hero: Combatant = {
      id: 'hero',
      name: 'Элара',
      kind: 'player',
      characterId: 'hero',
      hp: { current: heroHp, max: 52, temp: 0 },
      ac: 17,
      initiative: 20,
      conditions: options.heroConditions ?? [],
      isActive: options.active === 'hero',
      economy: economy()
    }
    if (options.heroConditionTimers !== undefined) {
      hero.conditionTimers = options.heroConditionTimers
    }
    if (options.heroConditionSources !== undefined) {
      hero.conditionSources = options.heroConditionSources
    }
    if (options.heroConcentration !== undefined) {
      hero.concentrationSpellId = options.heroConcentration
    }

    const enemy: Combatant = {
      id: 'goblin-1',
      name: 'Гоблин',
      kind: 'enemy',
      hp: { current: enemyHp, max: enemyHp, temp: 0 },
      ac: 15,
      initiative: 10,
      conditions: options.enemyConditions ?? [],
      isActive: options.active === 'goblin-1',
      economy: economy()
    }
    if (options.enemyConditionTimers !== undefined) {
      enemy.conditionTimers = options.enemyConditionTimers
    }
    if (options.enemyConditionSources !== undefined) {
      enemy.conditionSources = options.enemyConditionSources
    }
    if (options.enemyConcentration !== undefined) {
      enemy.concentrationSpellId = options.enemyConcentration
    }

    const character: CharacterSheet = {
      ...makeCharacter(),
      hp: { current: heroHp, max: 52, temp: 0 }
    }

    return makeSnapshot({
      character,
      companions: [],
      combat: {
        id: 'combat-lifecycle',
        encounterId: 'test',
        round: 1,
        turnIndex: hero.isActive ? 0 : 1,
        status: 'active',
        combatants: [hero, enemy],
        log: []
      }
    })
  }

  it('rolls a concentration save when the player damages a concentrating enemy', () => {
    const snapshot = makeLifecycleSnapshot({
      active: 'hero',
      enemyConcentration: 'faerie-fire',
      enemyConditions: ['faerie-fired'],
      enemyConditionSources: { 'faerie-fired': 'faerie-fire' }
    })

    const after = reduceGameIntent(
      snapshot,
      { type: 'combat.attack', actorId: 'hero', targetId: 'goblin-1' },
      // d20 10 + 5 = 15 vs AC 15; damage 1d8+3 with 5 = 8, so DC 10;
      // the concentration save rolls 1 and fails. Faerie-fired grants
      // advantage, so the attack consumes two d20 values.
      sequenceRng(d20Face(1), d20Face(10), dFace(5, 8), d20Face(1))
    )

    const goblin = after.combat?.combatants.find((combatant) => combatant.id === 'goblin-1')
    expect(goblin?.hp.current).toBe(32)
    expect(goblin?.concentrationSpellId).toBeUndefined()
    expect(goblin?.conditions).not.toContain('faerie-fired')
    expect(goblin?.conditionSources?.['faerie-fired']).toBeUndefined()
  })

  it('uses the target sheet CON save bonus for the concentration check', () => {
    const snapshot = makeLifecycleSnapshot({
      active: 'goblin-1',
      heroConcentration: 'bless'
    })

    const after = reduceGameIntent(
      snapshot,
      { type: 'combat.next-turn' },
      // d20 15 + 4 = 19 vs AC 17; damage 1d6+2 with 6 = 8, so DC 10.
      // The save shows 8: without the sheet's +2 it would fail, with it the
      // total is exactly 10 and concentration is kept.
      sequenceRng(d20Face(15), dFace(6, 6), d20Face(8))
    )

    const hero = after.combat?.combatants.find((combatant) => combatant.id === 'hero')
    expect(hero?.hp.current).toBe(44)
    expect(hero?.concentrationSpellId).toBe('bless')
  })

  it('breaks player concentration and removes conditions from that spell', () => {
    const snapshot = makeLifecycleSnapshot({
      active: 'goblin-1',
      heroConcentration: 'hypnotic-pattern',
      heroConditions: ['incapacitated'],
      heroConditionTimers: { incapacitated: 10 },
      heroConditionSources: { incapacitated: 'hypnotic-pattern' }
    })

    const after = reduceGameIntent(
      snapshot,
      { type: 'combat.next-turn' },
      // d20 15 + 4 = 19 vs AC 17; damage 1d6+2 with 1 = 3, so DC 10;
      // the CON save rolls 1 (+2 = 3) and fails.
      sequenceRng(d20Face(15), dFace(1, 6), d20Face(1))
    )

    const hero = after.combat?.combatants.find((combatant) => combatant.id === 'hero')
    expect(hero?.hp.current).toBe(49)
    expect(hero?.concentrationSpellId).toBeUndefined()
    expect(hero?.conditions).not.toContain('incapacitated')
    expect(hero?.conditionTimers?.incapacitated).toBeUndefined()
    // Conditions are synchronized back to the character sheet.
    expect(after.character.conditions).not.toContain('incapacitated')
  })

  it('ticks condition timers only when the round changes', () => {
    const snapshot = makeLifecycleSnapshot({
      active: 'hero',
      // A skipping goblin consumes no randomness and still lets the round wrap.
      enemyConditions: ['incapacitated'],
      heroConditions: ['blessed'],
      heroConditionTimers: { blessed: 2 },
      heroConditionSources: { blessed: 'bless' }
    })

    const heroTimer = (state: GameSnapshot): number | undefined =>
      state.combat?.combatants.find((combatant) => combatant.id === 'hero')
        ?.conditionTimers?.blessed

    // The player ends the turn; the incapacitated goblin is skipped by the
    // host loop and the round wraps back to the player: one tick.
    const first = reduceGameIntent(snapshot, { type: 'combat.next-turn' }, sequenceRng())
    expect(first.combat?.round).toBe(2)
    expect(heroTimer(first)).toBe(1)
    expect(
      first.combat?.combatants.find((combatant) => combatant.id === 'hero')?.conditions
    ).toContain('blessed')
    expect(first.combat?.combatants.find((combatant) => combatant.isActive)?.id).toBe('hero')

    // The second player turn wraps again and the last round expires it.
    const second = reduceGameIntent(first, { type: 'combat.next-turn' }, sequenceRng())
    expect(second.combat?.round).toBe(3)
    expect(heroTimer(second)).toBeUndefined()

    const hero = second.combat?.combatants.find((combatant) => combatant.id === 'hero')
    expect(hero?.conditions).not.toContain('blessed')
    expect(hero?.conditionSources?.blessed).toBeUndefined()
    expect(second.character.conditions).not.toContain('blessed')
    // The input snapshot is never mutated by ticking.
    expect(heroTimer(snapshot)).toBe(2)
  })

  it('still skips an incapacitated auto-turn without attacking', () => {
    const snapshot = makeLifecycleSnapshot({
      active: 'goblin-1',
      heroConditions: [],
      enemyConditions: ['incapacitated']
    })

    const after = reduceGameIntent(snapshot, { type: 'combat.next-turn' }, sequenceRng())

    expect(after.character.hp.current).toBe(52)
    expect(after.combat?.log.some((line) => line.includes('недееспособен'))).toBe(true)
    expect(after.combat?.log.some((line) => line.includes('Атака'))).toBe(false)
    expect(after.combat?.combatants.find((combatant) => combatant.isActive)?.id).toBe('hero')
  })
})

describe('reduceGameIntent: immutability across intents', () => {
  it('never mutates the snapshot for dice, journal, and NPC intents', () => {
    const snapshot = deepFreeze(makeSnapshot())
    const before = structuredClone(snapshot)

    const afterDice = reduceGameIntent(
      snapshot,
      { type: 'dice.roll', request: { expression: '1d20', mode: 'normal' } },
      sequenceRng(0.25)
    )
    const afterJournal = reduceGameIntent(afterDice, {
      type: 'journal.add',
      entry: { title: 'Запись', body: 'Текст', important: false, tags: ['тест'] }
    })
    const afterNpc = reduceGameIntent(afterJournal, {
      type: 'npc.upsert',
      npc: { ...npcInput, name: 'Новый NPC' }
    })

    expect(snapshot).toEqual(before)
    expect(afterDice).not.toBe(snapshot)
    expect(afterJournal).not.toBe(afterDice)
    expect(afterNpc).not.toBe(afterJournal)
    expect(afterNpc.journal).toHaveLength(1)
    expect(afterNpc.npcs).toHaveLength(1)
    expect(afterNpc.diceHistory).toHaveLength(1)
  })
})
