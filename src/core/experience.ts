import type { CharacterSheet, SpellcastingProgression } from '../shared/contracts'
import { abilityModifier } from './abilities'
import { totalLevel } from './character'
import {
  hitPointsForLevel,
  proficiencyBonusForLevel,
  spellSlotsFor,
  type SpellSlotTable
} from './characterProgression'

/**
 * Experience and automatic level-up rules (D&D 5e 2014).
 *
 * The pure helpers below are shared by the host service and the hero card:
 * `levelForExperience` maps total XP to a character level, `xpToNextLevel`
 * reports the remaining XP, and `progressPercent` drives the UI bar. The
 * level-up function mutates nothing and returns a new sheet.
 *
 * Scope limits (deliberate for this pass):
 * - multiclass characters gain every new level in their highest class
 *   (ties go to the first entry), as the product rule asks;
 * - class features, ASIs, feats and subclass choices are NOT granted by a
 *   level-up: they remain content the builder/UI must add later;
 * - multiclass spell slots are not recomputed (the combined-caster table is
 *   out of scope), while single-class slots use `spellSlotsFor`.
 */

export const MAX_LEVEL = 20

/** Minimum total XP for each level, index 0 is level 1. PHB 2014 table. */
const XP_THRESHOLDS: readonly number[] = [
  0,
  300,
  900,
  2_700,
  6_500,
  14_000,
  23_000,
  34_000,
  48_000,
  64_000,
  85_000,
  100_000,
  120_000,
  140_000,
  165_000,
  195_000,
  225_000,
  265_000,
  305_000,
  355_000
]

/** Hit die and spellcasting progression of one class, as level-up needs them. */
export interface ClassProgressionInfo {
  hitDie: number
  progression: SpellcastingProgression
}

export type ClassProgressionLookup = (classId: string) => ClassProgressionInfo | undefined

export interface ExperienceAward {
  /** The updated sheet (a new object); the input is never mutated. */
  sheet: CharacterSheet
  /** Normalized XP added by this award. */
  xpGained: number
  fromLevel: number
  toLevel: number
  levelsGained: number
  /** Classes that received at least one level, in gain order. */
  leveledClassIds: string[]
}

function normalizeExperience(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(0, Math.floor(value))
}

/** Minimum total XP required for `level`; levels are clamped to 1..20. */
export function xpThresholdForLevel(level: number): number {
  const clamped = Math.min(MAX_LEVEL, Math.max(1, Math.floor(level)))
  return XP_THRESHOLDS[clamped - 1] ?? 0
}

/** Character level for a total XP amount. Negative/invalid XP counts as level 1. */
export function levelForExperience(experience: number): number {
  const xp = normalizeExperience(experience)
  for (let level = MAX_LEVEL; level >= 1; level -= 1) {
    if (xp >= xpThresholdForLevel(level)) {
      return level
    }
  }
  return 1
}

/** XP still required for the next level; 0 at level 20. */
export function xpToNextLevel(experience: number): number {
  const xp = normalizeExperience(experience)
  const level = levelForExperience(xp)
  if (level >= MAX_LEVEL) {
    return 0
  }
  return Math.max(0, xpThresholdForLevel(level + 1) - xp)
}

/**
 * Progress through the current level band as an integer 0..100. The value
 * never reports 100 before the next threshold is reached; level 20 is 100.
 */
export function progressPercent(experience: number): number {
  const xp = normalizeExperience(experience)
  const level = levelForExperience(xp)
  if (level >= MAX_LEVEL) {
    return 100
  }

  const floor = xpThresholdForLevel(level)
  const ceiling = xpThresholdForLevel(level + 1)
  const span = ceiling - floor
  if (span <= 0) {
    return 100
  }

  const ratio = (xp - floor) / span
  return Math.max(0, Math.min(99, Math.floor(ratio * 100)))
}

/**
 * Adds XP and applies as many level-ups as the total XP allows.
 *
 * Per gained level the class with the highest level is advanced (ties go to
 * the first entry). Max HP grows by the `hitPointsForLevel` delta of that
 * class and current HP grows by the same delta, so a wounded hero keeps the
 * same missing-HP gap. For a single-class character spell slots are rebuilt
 * with `spellSlotsFor` at the new class level; spent uses are kept, clamped to
 * the new maximum. A class missing from `lookup` still gains its level but
 * contributes no HP/slot change.
 */
export function applyExperience(
  sheet: CharacterSheet,
  xpGained: number,
  lookup?: ClassProgressionLookup
): ExperienceAward {
  const gained = normalizeExperience(xpGained)
  const fromLevel = totalLevel(sheet)
  const experience = normalizeExperience(sheet.experience) + gained

  if (gained === 0 || fromLevel >= MAX_LEVEL) {
    return {
      sheet: gained === 0 ? sheet : { ...sheet, experience },
      xpGained: gained,
      fromLevel,
      toLevel: fromLevel,
      levelsGained: 0,
      leveledClassIds: []
    }
  }

  const classes = sheet.classes.map((entry) => ({ ...entry }))
  const leveledClassIds: string[] = []
  let level = fromLevel
  let maxHp = sheet.hp.max
  let currentHp = sheet.hp.current

  while (level < MAX_LEVEL && experience >= xpThresholdForLevel(level + 1)) {
    const index = highestClassIndex(classes)
    const entry = classes[index]
    if (entry === undefined || entry.level >= MAX_LEVEL) {
      break
    }

    const info = lookup?.(entry.classId)
    if (info !== undefined) {
      const con = abilityModifier(sheet.abilities.con)
      const oldMax = hitPointsForLevel(info.hitDie, con, entry.level)
      const newMax = hitPointsForLevel(info.hitDie, con, entry.level + 1)
      const delta = Math.max(0, newMax - oldMax)
      maxHp += delta
      currentHp += delta
    }

    classes[index] = { ...entry, level: entry.level + 1 }
    leveledClassIds.push(entry.classId)
    level += 1
  }

  const leveled = level > fromLevel
  const spellSlots =
    leveled && classes.length === 1
      ? rebuildSpellSlots(
          sheet.spellSlots,
          lookup?.(classes[0]?.classId ?? '')?.progression,
          classes[0]?.level ?? 1
        )
      : sheet.spellSlots

  return {
    sheet: {
      ...sheet,
      classes,
      experience,
      proficiencyBonus: proficiencyBonusForLevel(level),
      hp: leveled ? { ...sheet.hp, current: currentHp, max: maxHp } : sheet.hp,
      spellSlots
    },
    xpGained: gained,
    fromLevel,
    toLevel: level,
    levelsGained: level - fromLevel,
    leveledClassIds
  }
}

function highestClassIndex(classes: readonly { level: number }[]): number {
  let best = 0
  for (let index = 1; index < classes.length; index += 1) {
    if ((classes[index]?.level ?? 0) > (classes[best]?.level ?? 0)) {
      best = index
    }
  }
  return best
}

function rebuildSpellSlots(
  current: CharacterSheet['spellSlots'],
  progression: SpellcastingProgression | undefined,
  level: number
): CharacterSheet['spellSlots'] {
  if (progression === undefined || progression === 'none') {
    return current
  }

  const table: SpellSlotTable = spellSlotsFor(progression, level)
  const next: CharacterSheet['spellSlots'] = {}
  // Pact Magic moves to a higher slot level on some levels; carry the spent
  // count across that key change instead of refunding it.
  const carriedUsed = Object.values(current).reduce((sum, slot) => sum + slot.used, 0)
  for (const [slotLevel, slot] of Object.entries(table)) {
    const previous = current[slotLevel]?.used
    const used =
      previous ?? (progression === 'pact' ? Math.min(carriedUsed, slot.max) : 0)
    next[slotLevel] = { ...slot, used }
  }
  return next
}
