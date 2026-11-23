import type { CharacterSheet, Combatant, Companion, GameSnapshot } from '../shared/contracts'

/**
 * Small tactics layer for AI-controlled companions.
 *
 * Only the Life cleric has a scripted spell plan in Phase 1: heal a living
 * ally below half hit points with Healing Word when a slot is available.
 * Allies at 0 HP (unconscious) are picked before any other wounded ally, and
 * dead allies are never healed. An incapacitated cleric cannot act at all.
 * Every other companion returns `null` and the engine falls back to a weapon
 * attack. The snapshot is read-only; the function never mutates it.
 */

export interface CompanionSpellChoice {
  spellId: string
  targetIds: string[]
  slotLevel?: number
}

const HEALING_WORD_SPELL_ID = 'healing-word'
const LIFE_DOMAIN_SUBCLASS_ID = 'life-domain'
const HALF_HEALTH_THRESHOLD = 2

/**
 * Conditions that prevent the companion from taking an action. `unconscious`
 * also covers the 0 HP case through the HP check, but keeping it here makes a
 * stale or manually set condition fail safe. Several 5e conditions include
 * incapacitation by rule even when only the specific condition is recorded.
 */
const INCAPACITATING_CONDITIONS: readonly string[] = [
  'incapacitated',
  'paralyzed',
  'petrified',
  'stunned',
  'unconscious',
  'dead'
]

/**
 * Picks a spell for `actorId`, or `null` when the companion should attack.
 *
 * Current combat HP wins over sheet HP because it is the authoritative value
 * during a fight; sheets are used when the companion is not in combat.
 */
export function chooseCompanionSpell(
  snapshot: GameSnapshot,
  actorId: string
): CompanionSpellChoice | null {
  const companion = findCompanion(snapshot, actorId)
  if (companion === undefined) {
    return null
  }
  if (!isLifeCleric(companion.sheet)) {
    return null
  }
  if (!companion.sheet.spells.some((spell) => spell.id === HEALING_WORD_SPELL_ID)) {
    return null
  }
  if (!isAlive(snapshot, companion.sheet)) {
    return null
  }
  if (isIncapacitated(snapshot, companion.sheet)) {
    return null
  }

  const slotLevel = lowestAvailableSlotLevel(companion.sheet)
  if (slotLevel === undefined) {
    return null
  }

  const target = findWoundedAlly(snapshot, companion)
  if (target === undefined) {
    return null
  }

  return {
    spellId: HEALING_WORD_SPELL_ID,
    targetIds: [target],
    slotLevel
  }
}

function findCompanion(snapshot: GameSnapshot, actorId: string): Companion | undefined {
  const actor = snapshot.combat?.combatants.find((combatant) => combatant.id === actorId)

  return snapshot.companions.find(
    (companion) =>
      companion.sheet.id === actorId ||
      companion.profile.characterId === actorId ||
      (actor?.characterId !== undefined &&
        (companion.sheet.id === actor.characterId ||
          companion.profile.characterId === actor.characterId))
  )
}

function isLifeCleric(sheet: CharacterSheet): boolean {
  return sheet.classes.some(
    (entry) =>
      entry.classId === 'cleric' &&
      (entry.subclassId === undefined || entry.subclassId === LIFE_DOMAIN_SUBCLASS_ID)
  )
}

function isAlive(snapshot: GameSnapshot, sheet: CharacterSheet): boolean {
  const combatant = findCombatantForSheet(snapshot, sheet)
  const hp = combatant?.hp ?? sheet.hp
  return hp.current > 0
}

/**
 * A companion that cannot take actions must return `null` instead of picking a
 * heal. Both combat and sheet conditions are checked because sheets can carry
 * persistent conditions while combat conditions are the live source of truth.
 */
function isIncapacitated(snapshot: GameSnapshot, sheet: CharacterSheet): boolean {
  const combatant = findCombatantForSheet(snapshot, sheet)
  const conditions = new Set([...(combatant?.conditions ?? []), ...sheet.conditions])

  return INCAPACITATING_CONDITIONS.some((condition) => conditions.has(condition))
}

/**
 * Lowest free spell slot of 1st level or higher. Healing Word is a 1st-level
 * spell and can be cast from any higher slot, so the AI simply picks the
 * cheapest available one.
 */
function lowestAvailableSlotLevel(sheet: CharacterSheet): number | undefined {
  let lowest: number | undefined

  for (const [key, slot] of Object.entries(sheet.spellSlots)) {
    const level = Number.parseInt(key, 10)
    if (!Number.isInteger(level) || level < 1 || level > 9) {
      continue
    }
    if (slot.used >= slot.max) {
      continue
    }
    if (lowest === undefined || level < lowest) {
      lowest = level
    }
  }

  return lowest
}

/**
 * Living player or companion below half hit points, excluding the healer.
 * An ally at 0 HP (unconscious) always wins: bringing a downed ally back is
 * more urgent than topping up someone who is still standing. After that the
 * most wounded ally (lowest current/max ratio) wins, then the lowest current
 * HP, then the lexicographically smallest id for deterministic tests.
 */
function findWoundedAlly(
  snapshot: GameSnapshot,
  healer: Companion
): string | undefined {
  const sheets: CharacterSheet[] = [
    snapshot.character,
    ...snapshot.companions.map((companion) => companion.sheet)
  ]
  const candidates: { id: string; current: number; max: number }[] = []

  for (const sheet of sheets) {
    if (isHealerSheet(healer, sheet)) {
      continue
    }

    const combatant = findCombatantForSheet(snapshot, sheet)
    if (snapshot.combat !== null && combatant === undefined) {
      continue
    }

    const hp = combatant?.hp ?? sheet.hp
    const dead =
      combatant?.conditions.includes('dead') === true || sheet.conditions.includes('dead')
    if (hp.max <= 0 || dead) {
      continue
    }
    if (hp.current * HALF_HEALTH_THRESHOLD >= hp.max) {
      continue
    }

    candidates.push({
      id: combatant?.id ?? sheet.id,
      current: hp.current,
      max: hp.max
    })
  }

  candidates.sort(compareWounded)
  return candidates[0]?.id
}

function isHealerSheet(healer: Companion, sheet: CharacterSheet): boolean {
  return sheet.id === healer.sheet.id || sheet.id === healer.profile.characterId
}

function findCombatantForSheet(
  snapshot: GameSnapshot,
  sheet: CharacterSheet
): Combatant | undefined {
  const combat = snapshot.combat
  if (combat === null) {
    return undefined
  }

  return combat.combatants.find(
    (combatant) => combatant.id === sheet.id || combatant.characterId === sheet.id
  )
}

function compareWounded(
  left: { id: string; current: number; max: number },
  right: { id: string; current: number; max: number }
): number {
  const leftDown = left.current <= 0
  const rightDown = right.current <= 0
  if (leftDown !== rightDown) {
    return leftDown ? -1 : 1
  }
  const ratio = left.current * right.max - right.current * left.max
  if (ratio !== 0) {
    return ratio
  }
  if (left.current !== right.current) {
    return left.current - right.current
  }
  return left.id.localeCompare(right.id)
}
