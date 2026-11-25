import type { CharacterSheet, GameSnapshot, JournalEntry } from '../shared/contracts'
import {
  createLegacyCampaignState,
  createLegacyWorldConfig
} from '../shared/world'
import { bardSwordsFighter } from './bardSwordsFighter'
import { companions } from './companions'
import { npcs } from './npcs'

const INITIAL_SESSION_ID = 'session-phase-0'
const INITIAL_TIMESTAMP = '2026-11-20T18:00:00.000Z'

const EMPTY_CHARACTER: CharacterSheet = {
  id: 'pc-empty',
  name: 'Новый герой',
  ruleset: '5e-2014',
  species: 'Human',
  background: 'Folk Hero',
  classes: [{ classId: 'fighter', level: 1 }],
  experience: 0,
  abilities: {
    str: 10,
    dex: 10,
    con: 10,
    int: 10,
    wis: 10,
    cha: 10
  },
  proficiencyBonus: 2,
  hp: { current: 10, max: 10, temp: 0 },
  ac: 10,
  speed: 30,
  initiativeBonus: 0,
  savingThrowProficiencies: ['str', 'con'],
  skillProficiencies: {
    acrobatics: 'none',
    'animal-handling': 'none',
    arcana: 'none',
    athletics: 'proficient',
    deception: 'none',
    history: 'none',
    insight: 'none',
    intimidation: 'none',
    investigation: 'none',
    medicine: 'none',
    nature: 'none',
    perception: 'proficient',
    performance: 'none',
    persuasion: 'none',
    religion: 'none',
    'sleight-of-hand': 'none',
    stealth: 'none',
    survival: 'none'
  },
  features: [],
  spells: [],
  spellSlots: {},
  resources: {},
  inventory: [],
  currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  conditions: [],
  notes: ''
}

function initialJournal(): JournalEntry[] {
  return [
    {
      id: 'journal-prologue',
      title: 'Пролог: письмо из Ольхового Брода',
      body:
        'Партия прибыла в Ольховый Брод по письму жрицы Миры Таллен. Храм Утренней Зари потерял Солнечный диск — реликвию, которая освящает деревню. Мира просит вернуть её до конца недели, пока страх не расколол общину. След ведёт к речному складу и человеку по имени Селвин Кроу.',
      important: true,
      tags: ['пролог', 'основная-линия', 'ольховый-брод'],
      sessionId: INITIAL_SESSION_ID,
      createdAt: INITIAL_TIMESTAMP
    },
    {
      id: 'journal-party',
      title: 'Кто идёт с вами',
      body:
        'Лиэль Ветрокрылая — бард-фехтовальщица, душа отряда и его клинок. Дорна Камневер — дварфийская жрица Жизни, лечит и держит слово. Кай Воробей — вор с золотыми руками и слишком длинным языком. Вместе они согласились помочь храму, но у каждого своя причина.',
      important: false,
      tags: ['группа', 'знакомство'],
      sessionId: INITIAL_SESSION_ID,
      createdAt: INITIAL_TIMESTAMP
    }
  ]
}

/**
 * Fresh Phase 0 session: the Bard/Fighter, both companions, two journal
 * entries (one important), two NPC cards, no active combat, no dice history.
 * Every call returns independent copies, so callers cannot mutate the seed.
 */
export function createInitialSnapshot(): GameSnapshot {
  return {
    schemaVersion: 2,
    sessionId: INITIAL_SESSION_ID,
    revision: 0,
    world: createLegacyWorldConfig(),
    campaign: createLegacyCampaignState(INITIAL_SESSION_ID),
    character: structuredClone(bardSwordsFighter),
    companions: structuredClone(companions),
    combat: null,
    trade: null,
    journal: initialJournal(),
    npcs: structuredClone(npcs),
    diceHistory: []
  }
}

/**
 * Minimal schema-valid fallback used while a real session is being created
 * or when persistence returns nothing. It has no companions and no journal.
 */
export function createEmptySnapshot(): GameSnapshot {
  return {
    schemaVersion: 2,
    sessionId: 'session-empty',
    revision: 0,
    world: createLegacyWorldConfig(),
    campaign: createLegacyCampaignState('session-empty'),
    character: structuredClone(EMPTY_CHARACTER),
    companions: [],
    combat: null,
    trade: null,
    journal: [],
    npcs: [],
    diceHistory: []
  }
}
