import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createStorage,
  StorageCorruptionError,
  type Storage
} from '../../src/storage'
import { GameSnapshotSchema, type GameSnapshot } from '../../src/shared/contracts'

function makeSnapshot(sessionId: string, hpCurrent: number): GameSnapshot {
  return GameSnapshotSchema.parse({
    sessionId,
    character: {
      id: 'char-player',
      name: 'Тарен',
      ruleset: '5e-2014',
      species: 'Wood Elf',
      background: 'Entertainer',
      classes: [
        { classId: 'bard', subclassId: 'college-of-swords', level: 6 },
        { classId: 'fighter', subclassId: 'battle-master', level: 3 }
      ],
      abilities: { str: 10, dex: 18, con: 14, int: 10, wis: 12, cha: 16 },
      proficiencyBonus: 4,
      hp: { current: hpCurrent, max: 60, temp: 0 },
      ac: 17,
      speed: 30,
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
    },
    companions: [],
    combat: null,
    journal: [],
    npcs: [],
    diceHistory: []
  })
}

describe('snapshot repository', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createStorage(':memory:')
  })

  afterEach(() => {
    storage.close()
  })

  it('roundtrips a snapshot', () => {
    const snapshot = makeSnapshot('session-1', 60)
    storage.snapshots.save(snapshot, 1)

    const latest = storage.snapshots.latest('session-1')
    expect(latest).not.toBeNull()
    expect(latest?.seq).toBe(1)
    expect(latest?.snapshot).toEqual(snapshot)
  })

  it('strips legacy NPC secrets when reading an old snapshot', () => {
    const canary = 'CANARY_NPC_SECRET_DO_NOT_SHIP'
    const snapshot = makeSnapshot('session-1', 60)
    storage.snapshots.save(snapshot, 1)

    const legacy = {
      ...snapshot,
      npcs: [
        {
          id: 'npc-legacy',
          name: 'Старый НПС',
          role: '',
          faction: '',
          location: '',
          attitude: 0,
          goals: [],
          fears: [],
          secrets: [canary],
          notes: ''
        }
      ]
    }

    storage.db
      .prepare<[string, string]>('UPDATE snapshots SET state_json = ? WHERE session_id = ?')
      .run(JSON.stringify(legacy), 'session-1')

    const latest = storage.snapshots.latest('session-1')
    expect(latest?.snapshot.npcs[0]).not.toHaveProperty('secrets')
    expect(JSON.stringify(latest?.snapshot)).not.toContain(canary)
  })

  it('returns the highest seq for a session', () => {
    storage.snapshots.save(makeSnapshot('session-1', 60), 1)
    storage.snapshots.save(makeSnapshot('session-1', 33), 2)
    storage.snapshots.save(makeSnapshot('session-2', 50), 1)

    const latest = storage.snapshots.latest('session-1')
    expect(latest?.seq).toBe(2)
    expect(latest?.snapshot.character.hp.current).toBe(33)

    expect(storage.snapshots.latest('session-2')?.seq).toBe(1)
    expect(storage.snapshots.latest('missing')).toBeNull()
  })

  it('reports a corrupt snapshot state', () => {
    storage.snapshots.save(makeSnapshot('session-1', 60), 1)

    storage.db
      .prepare<[string, string]>('UPDATE snapshots SET state_json = ? WHERE session_id = ?')
      .run('{"sessionId":"session-1"}', 'session-1')

    expect(() => storage.snapshots.latest('session-1')).toThrow(StorageCorruptionError)
    expect(() => storage.snapshots.latest('session-1')).toThrow(/state_json/)
  })

  it('rejects a snapshot whose session does not match the stored column', () => {
    storage.snapshots.save(makeSnapshot('session-1', 60), 1)

    storage.db
      .prepare<[string, string]>('UPDATE snapshots SET session_id = ? WHERE session_id = ?')
      .run('session-2', 'session-1')

    expect(() => storage.snapshots.latest('session-2')).toThrow(/does not match column/)
  })
})
