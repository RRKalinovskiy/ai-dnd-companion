import type { CharacterSheet, Item } from '@shared/contracts'
import type { LoadoutTier } from '@shared/loadouts'
import { createInventory } from '@content/equipment'
import { computeArmorClass } from '@core/equipment'
import {
  armorClassForInventory,
  inventoryWeightLb,
  resolveStartingLoadout,
  type ResolvedStartingLoadout
} from '@core/startingLoadout'

export interface EquipmentPreview {
  inventory: Item[]
  ac: number
}

export interface StartingLoadoutPreview extends ResolvedStartingLoadout {
  ac: number
}

/**
 * AC preview for the character builder.
 *
 * The preview must use the same legal starting kit as the created sheet:
 * `createInventory` applies `equipStartingKit`, so a shield or a second weapon
 * can stay in the backpack when a two-handed weapon wins (and vice versa).
 * Marking every selected item as equipped would over-count AC.
 */
export function previewEquipment(
  sheet: Omit<CharacterSheet, 'ac' | 'inventory'>,
  equipmentIds: readonly string[]
): EquipmentPreview {
  const inventory = createInventory(equipmentIds)
  return {
    inventory,
    ac: computeArmorClass({ ...sheet, ac: 0, inventory })
  }
}

/**
 * Tier preview. It calls the same resolver as `buildCharacter` and computes AC
 * from the resulting inventory with the same sheet features/abilities, so
 * `preview.ac === final.ac` is structural rather than a duplicated formula.
 */
export function previewStartingLoadout(
  sheet: Omit<CharacterSheet, 'ac' | 'inventory'>,
  options: {
    classId: string
    tier: LoadoutTier
    background?: string
  }
): StartingLoadoutPreview {
  const resolved = resolveStartingLoadout({
    classId: options.classId,
    tier: options.tier,
    background: options.background,
    abilities: sheet.abilities
  })

  return {
    ...resolved,
    ac: armorClassForInventory(sheet, resolved.items)
  }
}

/** Weight of a manual selection, using the same SRD item stats as tiers. */
export function previewEquipmentWeight(equipmentIds: readonly string[]): number {
  return inventoryWeightLb(createInventory(equipmentIds))
}
