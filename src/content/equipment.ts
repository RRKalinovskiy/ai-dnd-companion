import type { Item } from '@shared/contracts'
import { ItemSchema } from '@shared/contracts'
import { equipStartingKit } from '../core/inventory'
import { adventuringGearCatalog } from './adventuringGear'
import armorData from './srd/armor.normalized.json'
import weaponsData from './srd/weapons.normalized.json'

/**
 * Phase 4 equipment catalog: the 18 SRD armor entries and 37 SRD weapons
 * normalized from Open5e by Group 1A. Both files are already shaped as
 * `Item`, so a single Zod pass guards the import boundary and fails fast if
 * the generated data drifts from the shared contract.
 *
 * Phase 6 adds mundane adventuring gear (clothes, packs, focuses, tools).
 * It is kept in a separate `adventuringGearCatalog` because the Phase 4
 * catalog tests pin `equipmentCatalog` to exactly armor + weapons. All
 * lookups go through `findEquipment`, which searches both collections, so a
 * starting loadout can reference gear without changing the old catalog.
 */
const armorCatalog: Item[] = ItemSchema.array().parse(armorData)
const weaponCatalog: Item[] = ItemSchema.array().parse(weaponsData)

export const equipmentCatalog: Item[] = [...armorCatalog, ...weaponCatalog]

/** Armor, weapons and mundane gear: everything `findEquipment` can return. */
export const fullEquipmentCatalog: Item[] = [
  ...equipmentCatalog,
  ...adventuringGearCatalog
]

const equipmentById = new Map<string, Item>(
  fullEquipmentCatalog.map((item) => [item.id, item] as const)
)

export function findEquipment(id: string): Item | undefined {
  return equipmentById.get(id)
}

/**
 * Stable default kits for the 12 SRD classes.
 *
 * The normalized armor ids follow the Open5e slugs, so the light armor is
 * `leather` rather than `leather-armor`. Consumers (builder/UI) should read
 * these ids from this map instead of hardcoding names.
 *
 * Monk is intentionally empty: the class relies on Unarmored Defense and the
 * catalog's "Unarmored Defense (Monk)" entry is a non-equippable rule helper.
 */
export const DEFAULT_EQUIPMENT_BY_CLASS: Readonly<Record<string, readonly string[]>> = {
  barbarian: ['greataxe'],
  bard: ['leather', 'rapier', 'dagger'],
  cleric: ['scale-mail', 'shield', 'mace'],
  druid: ['leather', 'scimitar'],
  fighter: ['chain-mail', 'shield', 'longsword'],
  monk: [],
  paladin: ['chain-mail', 'shield', 'longsword'],
  ranger: ['leather', 'shortsword', 'longbow'],
  rogue: ['leather', 'rapier', 'dagger'],
  sorcerer: ['dagger'],
  warlock: ['leather', 'dagger'],
  wizard: ['dagger']
}

/**
 * Returns a fresh array so callers cannot mutate the shared kit map.
 * Unknown classes fall back to an empty kit, matching the builder's
 * "no equipment selected" state.
 */
export function defaultEquipmentForClass(classId: string): string[] {
  return [...(DEFAULT_EQUIPMENT_BY_CLASS[classId] ?? [])]
}

/**
 * Builds a character inventory from catalog ids.
 *
 * Every result is a deep clone, so equipping or renaming an inventory entry
 * never mutates `equipmentCatalog`. The starting kit is equipped through
 * `equipStartingKit`: one body armour, one shield, and either two one-handed
 * weapons or one two-handed weapon. Later conflicting entries stay in the
 * backpack instead of stacking in one hand.
 *
 * Entries explicitly marked `properties.equippable: false` (Mage Armor,
 * Unarmored, the Unarmored Defense helpers and Draconic Resilience) are rules
 * references, not wearable items.
 *
 * Unknown ids are ignored: old builds and hand-edited saves should not crash
 * character creation because a catalog id disappeared.
 */
export function createInventory(ids: readonly string[]): Item[] {
  const inventory: Item[] = []

  for (const id of ids) {
    const item = findEquipment(id)
    if (item === undefined) {
      continue
    }

    inventory.push({
      ...structuredClone(item),
      equipped: false
    })
  }

  return equipStartingKit(inventory)
}
