import type {
  ClassDefinition,
  ClassFeature,
  Skill,
  SpellcastingProgression
} from '../shared/contracts'
import { proficiencyBonus } from './abilities'

/**
 * Pure progression math shared by the character builder and the sheet UI.
 *
 * All functions are pure: they never mutate their arguments. Levels outside
 * 1..20 are clamped for table lookups (0 or less yields no slots/features,
 * 21 or more uses the level-20 row); `proficiencyBonusForLevel` follows the
 * exact 5e formula and is not clamped.
 */

const MAX_LEVEL = 20

/** A spell slot bucket: `used` starts at 0. Pact Magic recharges on a short rest. */
export interface SpellSlotState {
  max: number
  used: number
  recharge: 'long' | 'short'
}

/** Spell slots keyed by slot level (`"1"` .. `"9"`), ready for `CharacterSheet.spellSlots`. */
export type SpellSlotTable = Record<string, SpellSlotState>

/** Cantrip and prepared/known limits shown by the builder and sheet UI. */
export interface SpellLimits {
  cantrips: number
  prepared: number
}

/** D&D 5e 2014 proficiency bonus: +2 at level 1, +6 at levels 17-20. */
export function proficiencyBonusForLevel(level: number): number {
  return proficiencyBonus(level)
}

/**
 * Total hit points for a single-class character.
 *
 * Level 1 uses the full hit die; every later level uses the fixed average
 * (`floor(hitDie / 2) + 1`). CON is added to every level and each individual
 * level grants at least 1 HP, so a low-CON character cannot lose HP by
 * leveling up.
 */
export function hitPointsForLevel(hitDie: number, conModifier: number, level: number): number {
  const levels = clampLevel(level)
  if (levels === 0) {
    return 0
  }

  const die = Number.isFinite(hitDie) ? Math.max(1, Math.floor(hitDie)) : 1
  const con = Number.isFinite(conModifier) ? Math.trunc(conModifier) : 0

  const firstLevel = Math.max(1, die + con)
  const perLevel = Math.max(1, Math.floor(die / 2) + 1 + con)
  return firstLevel + (levels - 1) * perLevel
}

/**
 * Spell slots for the 5e 2014 full, half and pact progressions.
 *
 * - `full` — bard, cleric, druid, sorcerer, wizard.
 * - `half` — paladin, ranger; no slots at level 1, slots start at level 2.
 * - `pact` — warlock; a single slot level (1..5) with a shared count.
 * - `none` — no spellcasting.
 *
 * Keys are slot levels as strings, matching `CharacterSheet.spellSlots`.
 * Warlock Mystic Arcanum spells are class features, not slots, so pact tables
 * intentionally stop at slot level 5.
 */
export function spellSlotsFor(
  progression: SpellcastingProgression,
  level: number
): SpellSlotTable {
  const clamped = clampLevel(level)
  if (clamped === 0 || progression === 'none') {
    return {}
  }

  if (progression === 'pact') {
    const row = PACT_SLOTS[clamped - 1]
    if (row === undefined) {
      return {}
    }
    const [slotLevel, count] = row
    return { [String(slotLevel)]: slotState(count, 'short') }
  }

  const table = progression === 'half' ? HALF_CASTER_SLOTS : FULL_CASTER_SLOTS
  const row = table[clamped - 1]
  if (row === undefined) {
    return {}
  }

  const slots: SpellSlotTable = {}
  row.forEach((count, index) => {
    if (count > 0) {
      slots[String(index + 1)] = slotState(count)
    }
  })
  return slots
}

/**
 * Cantrips known by spellcasting progression.
 *
 * The shared contract stores only `full | half | pact | none`, while the SRD
 * classes differ slightly (for example a bard knows 2 cantrips at level 1 and
 * a sorcerer knows 4). This helper therefore returns the common full-caster
 * curve (3 / 4 / 5 at levels 1 / 4 / 10); callers that know the class id should
 * use `spellLimitsFor` for exact per-class counts.
 */
export function cantripsKnownFor(progression: SpellcastingProgression, level: number): number {
  const clamped = clampLevel(level)
  if (clamped === 0) {
    return 0
  }

  if (progression === 'full') {
    return tableValue(FULL_CANTRIPS, clamped)
  }
  if (progression === 'pact') {
    return tableValue(PACT_CANTRIPS, clamped)
  }
  return 0
}

/**
 * Cantrip and prepared/known spell limits for a single-class character.
 *
 * Cantrips follow the SRD 5.1 per-class table (all cantrip-granting classes
 * share the level 1 / 4 / 10 breakpoints). Paladins, rangers and non-casters
 * get no cantrips.
 *
 * Prepared/known counts are deliberately approximate for the MVP:
 * - cleric, druid: `max(1, level + abilityModifier)` prepared spells.
 * - wizard: `max(1, level + abilityModifier)` prepared from the spellbook.
 * - paladin: `max(1, floor(level / 2) + abilityModifier)` from level 2, else 0.
 * - bard: `min(20, 4 + level)` known spells (ability modifier irrelevant).
 * - sorcerer: `min(15, 2 + level)` known spells.
 * - warlock: `min(15, 2 + floor(level * 0.75))` known spells.
 * - ranger: `min(11, 2 + level)` known spells from level 2, else 0.
 * - every other class: 0.
 *
 * These are limits for the UI, not exact rules text: bards, sorcerers,
 * warlocks and rangers use their known-spell counts, so `abilityModifier` only
 * affects clerics, druids, wizards and paladins. Levels are clamped to 0..20
 * (0 or less means no spellcasting yet) and a non-finite modifier counts as 0.
 */
export function spellLimitsFor(
  classId: string,
  level: number,
  abilityModifier: number
): SpellLimits {
  const clamped = clampLevel(level)
  if (clamped === 0) {
    return { cantrips: 0, prepared: 0 }
  }

  const modifier = Number.isFinite(abilityModifier) ? Math.trunc(abilityModifier) : 0
  return {
    cantrips: cantripsForClass(classId, clamped),
    prepared: preparedForClass(classId, clamped, modifier)
  }
}

function cantripsForClass(classId: string, level: number): number {
  const curve = CLASS_CANTRIPS[classId]
  if (curve === undefined) {
    return 0
  }
  // Every cantrip-granting class uses the same 1 / 4 / 10 breakpoints.
  if (level >= 10) {
    return curve[2]
  }
  if (level >= 4) {
    return curve[1]
  }
  return curve[0]
}

function preparedForClass(classId: string, level: number, modifier: number): number {
  switch (classId) {
    case 'cleric':
    case 'druid':
    case 'wizard':
      return Math.max(1, level + modifier)
    case 'paladin':
      return level >= 2 ? Math.max(1, Math.floor(level / 2) + modifier) : 0
    case 'bard':
      return Math.min(20, 4 + level)
    case 'sorcerer':
      return Math.min(15, 2 + level)
    case 'warlock':
      return Math.min(15, 2 + Math.floor(level * 0.75))
    case 'ranger':
      return level >= 2 ? Math.min(11, 2 + level) : 0
    default:
      return 0
  }
}

/**
 * Class features and subclass features available at `level`.
 *
 * Base class features up to the level are always included. When `subclassId`
 * matches a subclass of this class, its features up to the level are added
 * too. The result is sorted by level (base features first at a tie) and
 * de-duplicated by feature id. A subclass feature that appears in both
 * `classDef.features` and `subclasses[].features` is returned only once.
 */
export function featuresForLevel(
  classDef: ClassDefinition,
  level: number,
  subclassId?: string
): ClassFeature[] {
  const maxLevel = clampLevel(level)
  if (maxLevel === 0) {
    return []
  }

  const subclass =
    subclassId === undefined
      ? undefined
      : classDef.subclasses.find((candidate) => candidate.id === subclassId)

  const features: ClassFeature[] = []
  const seen = new Set<string>()

  const add = (feature: ClassFeature): void => {
    if (feature.level > maxLevel || seen.has(feature.id)) {
      return
    }
    // A class-level entry tagged for another subclass is not part of this build.
    if (feature.subclassId !== undefined && feature.subclassId !== subclassId) {
      return
    }
    seen.add(feature.id)
    features.push(feature)
  }

  for (const feature of classDef.features) {
    add(feature)
  }
  if (subclass !== undefined) {
    for (const feature of subclass.features) {
      add(feature)
    }
  }

  // Stable sort keeps declaration order for features of the same level.
  return features.sort((left, right) => left.level - right.level)
}

/** The skill options offered by a class (`skillChoices.options`), as a copy. */
export function classSkillOptions(classDef: ClassDefinition): Skill[] {
  return [...classDef.skillChoices.options]
}

function clampLevel(level: number): number {
  if (!Number.isFinite(level)) {
    return 0
  }
  return Math.min(MAX_LEVEL, Math.max(0, Math.floor(level)))
}

function slotState(
  max: number,
  recharge: SpellSlotState['recharge'] = 'long'
): SpellSlotState {
  return { max, used: 0, recharge }
}

function tableValue(table: readonly number[], level: number): number {
  return table[level - 1] ?? 0
}

type SlotRow = readonly number[]
type PactRow = readonly [slotLevel: number, count: number]

/** Full-caster slots, PHB 2014 table. Index 0 is class level 1. */
const FULL_CASTER_SLOTS: readonly SlotRow[] = [
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1]
]

/** Half-caster (paladin/ranger) slots, PHB 2014 table. Level 1 has none. */
const HALF_CASTER_SLOTS: readonly SlotRow[] = [
  [],
  [2],
  [3],
  [3],
  [4, 2],
  [4, 2],
  [4, 3],
  [4, 3],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2]
]

/** Pact Magic slots, PHB 2014 table: one slot level and a shared count. */
const PACT_SLOTS: readonly PactRow[] = [
  [1, 1],
  [1, 2],
  [2, 2],
  [2, 2],
  [3, 2],
  [3, 2],
  [4, 2],
  [4, 2],
  [5, 2],
  [5, 2],
  [5, 3],
  [5, 3],
  [5, 3],
  [5, 3],
  [5, 3],
  [5, 3],
  [5, 4],
  [5, 4],
  [5, 4],
  [5, 4]
]

/** Full-caster cantrip curve used when only the progression is known. */
const FULL_CANTRIPS: readonly number[] = [
  3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5
]

/** Warlock cantrips known, PHB 2014 table. */
const PACT_CANTRIPS: readonly number[] = [
  2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4
]

/**
 * Cantrips known at levels 1 / 4 / 10 per class, PHB 2014 table. Classes that
 * grant no cantrips are absent; the same breakpoints apply to every entry.
 */
const CLASS_CANTRIPS: Readonly<Record<string, readonly [number, number, number]>> = {
  bard: [2, 3, 4],
  cleric: [3, 4, 5],
  druid: [2, 3, 4],
  sorcerer: [4, 5, 6],
  warlock: [2, 3, 4],
  wizard: [3, 4, 5]
}

