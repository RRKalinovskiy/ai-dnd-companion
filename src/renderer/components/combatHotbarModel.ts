import type {
  CharacterSheet as CharacterSheetData,
  Combatant,
  Item
} from '@shared/contracts'

import {
  equippedWeaponSlots,
  hasShieldWeaponConflict,
  isTwoHandedWeapon
} from '@core/inventory'
import type { CombatSpellEntry } from './combatSpellBarModel'
import { combatantSpeed, movementRemaining } from './combatWindowModel'

/**
 * Pure view model for the BG3-style combat hotbar. It only reads existing
 * contract fields: no new combat mechanics are invented here. Actions the
 * engine cannot resolve are surfaced with a disabled reason by the component.
 */

export type HotbarTab = 'general' | 'class' | 'items' | 'passives' | 'special'

export const HOTBAR_TABS: readonly HotbarTab[] = [
  'general',
  'class',
  'items',
  'passives',
  'special'
]

export const SPELL_CIRCLES = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const

export const SPELL_CIRCLE_ROMAN: Readonly<Record<number, string>> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V',
  6: 'VI',
  7: 'VII',
  8: 'VIII',
  9: 'IX'
}

export interface HotbarWeaponSlots {
  main: Item | null
  off: Item | null
  twoHanded: boolean
  /** Legacy save with a shield and more than one weapon equipped. */
  conflict: boolean
}

export function hotbarWeaponSlots(
  sheet: CharacterSheetData | null
): HotbarWeaponSlots {
  if (sheet === null) {
    return { main: null, off: null, twoHanded: false, conflict: false }
  }

  const slots = equippedWeaponSlots(sheet.inventory)
  const main = slots.main[0] ?? null
  return {
    main,
    off: slots.off[0] ?? null,
    twoHanded: main !== null && isTwoHandedWeapon(main),
    conflict: hasShieldWeaponConflict(sheet.inventory)
  }
}

export interface SpellSlotCounter {
  level: number
  roman: string
  remaining: number
  max: number
  hasSlots: boolean
}

/** All nine circles, including empty ones, so the right rail keeps its shape. */
export function spellSlotCounters(
  sheet: CharacterSheetData | null
): SpellSlotCounter[] {
  return SPELL_CIRCLES.map((level) => {
    const resource = sheet?.spellSlots[String(level)]
    const max = resource?.max ?? 0
    const used = resource?.used ?? 0
    return {
      level,
      roman: SPELL_CIRCLE_ROMAN[level] ?? String(level),
      remaining: Math.max(0, max - used),
      max,
      hasSlots: max > 0
    }
  })
}

export interface HotbarEconomyView {
  actionUsed: boolean
  bonusActionUsed: boolean
  reactionUsed: boolean
  attacksRemaining: number
  movementRemaining: number
  speed: number
}

export function hotbarEconomy(active: Combatant): HotbarEconomyView {
  return {
    actionUsed: active.economy.actionUsed,
    bonusActionUsed: active.economy.bonusActionUsed,
    reactionUsed: active.economy.reactionUsed,
    attacksRemaining: active.economy.attacksRemaining,
    movementRemaining: movementRemaining(active),
    speed: combatantSpeed(active)
  }
}

export interface HotbarConditionView {
  id: string
  rounds: number | undefined
  sourceSpellId: string | undefined
  /** Duplicate entries in the condition array are shown as ×N, not invented stacks. */
  count: number
}

export function hotbarConditions(active: Combatant): HotbarConditionView[] {
  const seen = new Map<string, HotbarConditionView>()
  const timers = active.conditionTimers ?? {}
  const sources = active.conditionSources ?? {}

  for (const condition of active.conditions) {
    const existing = seen.get(condition)
    if (existing !== undefined) {
      existing.count += 1
      continue
    }
    seen.set(condition, {
      id: condition,
      rounds: timers[condition],
      sourceSpellId: sources[condition],
      count: 1
    })
  }

  return [...seen.values()]
}

export interface SpellTierGroup {
  level: number
  entries: CombatSpellEntry[]
}

/** Groups already-filtered available spells by spell level (cantrip = 0). */
export function groupSpellsByLevel(
  entries: readonly CombatSpellEntry[]
): SpellTierGroup[] {
  const groups = new Map<number, CombatSpellEntry[]>()
  for (const entry of entries) {
    const group = groups.get(entry.spell.level)
    if (group === undefined) {
      groups.set(entry.spell.level, [entry])
    } else {
      group.push(entry)
    }
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .map(([level, group]) => ({ level, entries: group }))
}

export interface HotbarResourceView {
  id: string
  remaining: number
  max: number
  recharge: string
}

export function hotbarResources(sheet: CharacterSheetData | null): HotbarResourceView[] {
  if (sheet === null) return []
  return Object.entries(sheet.resources)
    .map(([id, resource]) => ({
      id,
      remaining: Math.max(0, resource.max - resource.used),
      max: resource.max,
      recharge: resource.recharge
    }))
    .filter((resource) => resource.max > 0)
    .sort((left, right) => left.id.localeCompare(right.id))
}

/** Inventory rows that are not already represented by the weapon slots. */
export function hotbarItems(sheet: CharacterSheetData | null): Item[] {
  if (sheet === null) return []
  return sheet.inventory.filter(
    (item) => item.type !== 'weapon' && item.quantity > 0
  )
}
