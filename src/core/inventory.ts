import type { Item } from '../shared/contracts'

export type WeaponHand = 'main' | 'off'

export interface WeaponSlots {
  main: Item[]
  off: Item[]
}

function armorType(item: Item): string | null {
  const value = item.properties.armorType
  return typeof value === 'string' ? value.trim().toLowerCase() : null
}

/** Rules helpers such as Mage Armor are references, not wearable items. */
export function isEquippable(item: Item): boolean {
  return item.properties.equippable !== false
}

export function isBodyArmor(item: Item): boolean {
  return item.type === 'armor' && armorType(item) !== 'shield'
}

export function isShield(item: Item): boolean {
  return item.type === 'shield' || armorType(item) === 'shield'
}

export function isWeapon(item: Item): boolean {
  return item.type === 'weapon'
}

export function isTwoHandedWeapon(item: Item): boolean {
  return isWeapon(item) && item.properties.twoHanded === true
}

/** Optional explicit hand declared by seed/homebrew content. */
export function explicitWeaponHand(item: Item): WeaponHand | null {
  const value = item.properties.slot
  if (value === 'main-hand' || value === 'main') return 'main'
  if (value === 'off-hand' || value === 'off') return 'off'
  return null
}

/**
 * A shield owns the off hand, so it cannot share a loadout with two or more
 * weapons. Old saves may still contain that illegal combination; the UI uses
 * this to show a warning instead of silently hiding a weapon.
 */
export function hasShieldWeaponConflict(inventory: readonly Item[]): boolean {
  let shields = 0
  let weapons = 0

  for (const item of inventory) {
    if (!item.equipped) continue
    if (isShield(item)) shields += 1
    if (isWeapon(item)) weapons += 1
  }

  return shields > 0 && weapons > 1
}

function equippedWeapons(inventory: readonly Item[], excludeId?: string): Item[] {
  return inventory.filter(
    (item) => item.equipped && isWeapon(item) && item.id !== excludeId
  )
}

function firstOneHanded(weapons: readonly Item[]): Item | null {
  return weapons.find((weapon) => !isTwoHandedWeapon(weapon)) ?? null
}

/**
 * Resolves which equipped weapons occupy the main and off hands.
 *
 * Explicit `properties.slot` values win. Otherwise the first one-handed weapon
 * is the main hand and the second is the off hand; a two-handed weapon occupies
 * both hands and leaves the off hand empty.
 *
 * Old saves may contain illegal combinations (three weapons, a two-handed
 * weapon plus an off-hand weapon). Those extra weapons are still returned in
 * the off-hand bucket so the UI can show them alongside a warning instead of
 * silently hiding them.
 */
export function equippedWeaponSlots(
  inventory: readonly Item[],
  excludeId?: string
): WeaponSlots {
  const weapons = equippedWeapons(inventory, excludeId)
  const main: Item[] = []
  const off: Item[] = []

  const twoHanded = weapons.find(isTwoHandedWeapon)
  if (twoHanded !== undefined) {
    main.push(twoHanded)
    return { main, off: weapons.filter((item) => item !== twoHanded) }
  }

  const explicitMain = weapons.find((item) => explicitWeaponHand(item) === 'main')

  const mainWeapon =
    explicitMain ??
    weapons.find((item) => explicitWeaponHand(item) === null) ??
    null
  if (mainWeapon !== null) main.push(mainWeapon)

  for (const weapon of weapons) {
    if (weapon === mainWeapon) continue
    off.push(weapon)
  }

  return { main, off }
}

function unequipOther(
  inventory: Item[],
  target: Item,
  predicate: (item: Item) => boolean
): void {
  for (const item of inventory) {
    if (item !== target && item.equipped && predicate(item)) {
      item.equipped = false
    }
  }
}

/**
 * Frees the off hand down to `keep` (or clears it when `keep` is null).
 * A two-handed weapon in the legacy overflow bucket is always removed: it can
 * never share the off hand with another weapon.
 */
function trimOffHand(offHand: readonly Item[], keep: Item | null): void {
  for (const weapon of offHand) {
    if (weapon !== keep) weapon.equipped = false
  }
}

/**
 * Toggles one inventory row while keeping hands legal.
 *
 * - one body armour and one shield at a time;
 * - a two-handed weapon occupies both hands and removes shields/off-hand gear;
 * - at most two one-handed weapons; a third one is rejected rather than silently
 *   landing in the same hand;
 * - explicit main/off-hand content replaces the occupant of that hand;
 * - shields replace an off-hand weapon, and equipping a two-handed weapon
 *   removes shields and off-hand weapons.
 *
 * Illegal combinations left by an old save are healed as far as the requested
 * toggle allows: extras are removed instead of being copied into the new state.
 * The input list and its items are never mutated.
 */
export function toggleEquippedItem(inventory: readonly Item[], itemId: string): Item[] {
  const target = inventory.find((item) => item.id === itemId)
  if (target === undefined) {
    throw new Error(`Предмет не найден в инвентаре: ${itemId}.`)
  }

  // Work on copies so a frozen snapshot and every untouched item stay safe.
  const next = inventory.map((item) => ({ ...item }))
  const nextTarget = next.find((item) => item.id === itemId)
  if (nextTarget === undefined) {
    throw new Error(`Предмет не найден в инвентаре: ${itemId}.`)
  }

  // Removing something that is already worn always works, even for stale
  // reference entries that should never have been equipped.
  if (nextTarget.equipped) {
    nextTarget.equipped = false
    return next
  }

  if (!isEquippable(nextTarget)) {
    throw new Error(
      `«${nextTarget.name}» — справочная запись, её нельзя экипировать.`
    )
  }

  if (isBodyArmor(nextTarget)) {
    unequipOther(next, nextTarget, isBodyArmor)
    nextTarget.equipped = true
    return next
  }

  if (isShield(nextTarget)) {
    // The shield owns the off hand: drop the previous shield, any two-handed
    // weapon and every off-hand weapon (including legacy extras). Re-resolve
    // after removing two-handed weapons so a single surviving one-handed weapon
    // can move into the main hand instead of being lost with the overflow.
    unequipOther(next, nextTarget, isShield)
    unequipOther(next, nextTarget, isTwoHandedWeapon)
    const slots = equippedWeaponSlots(next)
    for (const weapon of slots.off) weapon.equipped = false
    nextTarget.equipped = true
    return next
  }

  if (!isWeapon(nextTarget)) {
    nextTarget.equipped = true
    return next
  }

  if (isTwoHandedWeapon(nextTarget)) {
    // Both hands are required: shields and every other weapon are put away.
    unequipOther(next, nextTarget, (item) => isWeapon(item) || isShield(item))
    nextTarget.equipped = true
    return next
  }

  // A one-handed weapon.
  const slots = equippedWeaponSlots(next)
  const explicit = explicitWeaponHand(nextTarget)
  const shieldEquipped = next.some(
    (item) => item !== nextTarget && item.equipped && isShield(item)
  )

  if (explicit === 'main') {
    // Replace the current main-hand occupant, including a legacy two-handed
    // weapon. A shield still owns the off hand; otherwise keep one legal
    // one-handed off-hand weapon.
    for (const weapon of slots.main) weapon.equipped = false
    trimOffHand(slots.off, shieldEquipped ? null : firstOneHanded(slots.off))
    nextTarget.equipped = true
    return next
  }

  if (explicit === 'off') {
    // Replace the whole off-hand bucket and free it if a shield was there.
    for (const weapon of slots.off) weapon.equipped = false
    unequipOther(next, nextTarget, isShield)
    for (const weapon of slots.main) {
      if (isTwoHandedWeapon(weapon)) weapon.equipped = false
    }
    nextTarget.equipped = true
    return next
  }

  const main = slots.main[0] ?? null
  if (main === null) {
    // The main hand is free (possibly only an explicit off-hand weapon is
    // equipped); keep at most one off-hand weapon and put the target in main.
    trimOffHand(slots.off, shieldEquipped ? null : firstOneHanded(slots.off))
    nextTarget.equipped = true
    return next
  }

  if (isTwoHandedWeapon(main)) {
    // Replace the two-handed weapon with this one. A shield may stay (one
    // weapon + shield is legal); at most one legacy off-hand weapon may stay.
    main.equipped = false
    trimOffHand(slots.off, shieldEquipped ? null : firstOneHanded(slots.off))
    nextTarget.equipped = true
    return next
  }

  if (slots.off.length === 0 && !shieldEquipped) {
    nextTarget.equipped = true
    return next
  }

  throw new Error('Обе руки заняты: снимите оружие или щит со второй руки.')
}

/**
 * Turns a freshly built class kit into a legal loadout:
 * one body armour, one shield, and at most two one-handed weapons or one
 * two-handed weapon. Later items that would violate those rules stay in the
 * backpack instead of being equipped automatically. The input is not mutated.
 */
export function equipStartingKit(inventory: readonly Item[]): Item[] {
  const next = inventory.map((item) => ({
    ...item,
    equipped: false
  }))

  let bodyArmor = false
  let shield = false
  let main = false
  let off = false
  let twoHanded = false

  for (const item of next) {
    if (!isEquippable(item)) continue

    if (isBodyArmor(item)) {
      if (!bodyArmor) {
        item.equipped = true
        bodyArmor = true
      }
      continue
    }

    if (isShield(item)) {
      if (!shield && !twoHanded && !off) {
        item.equipped = true
        shield = true
      }
      continue
    }

    if (!isWeapon(item)) continue

    if (isTwoHandedWeapon(item)) {
      if (!main && !off && !shield && !twoHanded) {
        item.equipped = true
        twoHanded = true
        main = true
      }
      continue
    }

    if (!twoHanded) {
      if (!main) {
        item.equipped = true
        main = true
      } else if (!off && !shield) {
        item.equipped = true
        off = true
      }
    }
  }

  return next
}
