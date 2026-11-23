import { describe, expect, it } from 'vitest'
import type { Item } from '../../src/shared/contracts'
import {
  equipStartingKit,
  equippedWeaponSlots,
  hasShieldWeaponConflict,
  isBodyArmor,
  isEquippable,
  isShield,
  isTwoHandedWeapon,
  toggleEquippedItem
} from '../../src/core/inventory'

function item(
  id: string,
  type: Item['type'],
  properties: Item['properties'] = {},
  equipped = false
): Item {
  return {
    id,
    name: id,
    type,
    quantity: 1,
    equipped,
    description: '',
    properties
  }
}

function weapon(id: string, extra: Item['properties'] = {}, equipped = false): Item {
  return item(id, 'weapon', { damage: '1d6', ...extra }, equipped)
}

function armor(id: string, extra: Item['properties'] = {}, equipped = false): Item {
  return item(id, 'armor', { armorType: 'light', baseAc: 12, ...extra }, equipped)
}

function equippedIds(inventory: readonly Item[]): string[] {
  return inventory.filter((entry) => entry.equipped).map((entry) => entry.id)
}

describe('inventory slot rules', () => {
  it('identifies body armour, shields, two-handed weapons and references', () => {
    expect(isBodyArmor(armor('leather'))).toBe(true)
    expect(isShield(armor('shield', { armorType: 'shield' }))).toBe(true)
    expect(isShield(item('shield-gear', 'shield'))).toBe(true)
    expect(isTwoHandedWeapon(weapon('longbow', { twoHanded: true }))).toBe(true)
    expect(isTwoHandedWeapon(weapon('dagger'))).toBe(false)
    expect(isEquippable(armor('mage-armor', { equippable: false }))).toBe(false)
    expect(isEquippable(weapon('dagger'))).toBe(true)
  })

  it('resolves explicit and implicit weapon hands', () => {
    const main = weapon('main', { slot: 'main-hand' }, true)
    const off = weapon('off', { slot: 'off-hand' }, true)
    expect(equippedWeaponSlots([main, off])).toEqual({ main: [main], off: [off] })

    const first = weapon('first', {}, true)
    const second = weapon('second', {}, true)
    expect(equippedWeaponSlots([first, second])).toEqual({
      main: [first],
      off: [second]
    })

    // An explicit off-hand weapon does not steal the free main hand.
    const implicitMain = weapon('implicit', {}, true)
    expect(equippedWeaponSlots([implicitMain, off])).toEqual({
      main: [implicitMain],
      off: [off]
    })
  })

  it('puts a two-handed weapon in both hands and leaves no off-hand', () => {
    const bow = weapon('longbow', { twoHanded: true }, true)
    expect(equippedWeaponSlots([bow])).toEqual({ main: [bow], off: [] })
  })

  it('shows every weapon from an illegal legacy save', () => {
    const first = weapon('first', {}, true)
    const second = weapon('second', {}, true)
    const third = weapon('third', {}, true)

    expect(equippedWeaponSlots([first, second, third])).toEqual({
      main: [first],
      off: [second, third]
    })
  })

  it('does not hide legacy weapons that conflict with a two-handed weapon', () => {
    const bow = weapon('longbow', { twoHanded: true }, true)
    const dagger = weapon('dagger', {}, true)

    expect(equippedWeaponSlots([bow, dagger])).toEqual({
      main: [bow],
      off: [dagger]
    })
  })

  it('keeps duplicate catalog ids as separate weapons in the slots', () => {
    const first = weapon('dagger', {}, true)
    const second = weapon('dagger', {}, true)

    expect(equippedWeaponSlots([first, second])).toEqual({
      main: [first],
      off: [second]
    })
  })

  it('flags a legacy loadout where a shield shares two weapons', () => {
    const main = weapon('main', {}, true)
    const off = weapon('off', {}, true)
    const shield = item('shield', 'shield', {}, true)

    expect(hasShieldWeaponConflict([main, off, shield])).toBe(true)
    expect(hasShieldWeaponConflict([main, off])).toBe(false)
    expect(hasShieldWeaponConflict([main, shield])).toBe(false)
    expect(hasShieldWeaponConflict([main, off, item('shield', 'shield')])).toBe(false)
    // A two-handed weapon plus a shield has its own warning.
    expect(
      hasShieldWeaponConflict([weapon('bow', { twoHanded: true }, true), shield])
    ).toBe(false)
  })
})

describe('equipStartingKit', () => {
  it('keeps one body armour and skips a conflicting two-handed weapon', () => {
    const kit = equipStartingKit([
      armor('leather', {}, true),
      weapon('shortsword', {}, true),
      weapon('longbow', { twoHanded: true }, true)
    ])

    expect(kit.map((entry) => [entry.id, entry.equipped])).toEqual([
      ['leather', true],
      ['shortsword', true],
      ['longbow', false]
    ])
  })

  it('equips the ranger shortsword and leaves the longbow in the backpack', () => {
    const kit = equipStartingKit([
      armor('leather', {}, true),
      weapon('shortsword', {}, true),
      weapon('longbow', { twoHanded: true }, true)
    ])

    expect(equippedIds(kit)).toEqual(['leather', 'shortsword'])
  })

  it('keeps a shield in the off hand with a one-handed main weapon', () => {
    const kit = equipStartingKit([
      armor('chain-mail', { armorType: 'heavy', baseAc: 16 }, true),
      item('shield', 'shield', {}, true),
      weapon('longsword', {}, true)
    ])
    expect(kit.every((entry) => entry.equipped)).toBe(true)
  })

  it('never equips a shield together with a two-handed weapon, in either order', () => {
    const shieldThenBow = equipStartingKit([
      item('shield', 'shield'),
      weapon('longbow', { twoHanded: true })
    ])
    expect(equippedIds(shieldThenBow)).toEqual(['shield'])

    const bowThenShield = equipStartingKit([
      weapon('longbow', { twoHanded: true }),
      item('shield', 'shield')
    ])
    expect(equippedIds(bowThenShield)).toEqual(['longbow'])
  })

  it('does not equip two body armours or three one-handed weapons', () => {
    const kit = equipStartingKit([
      armor('leather', {}, true),
      armor('chain-mail', {}, true),
      weapon('first', {}, true),
      weapon('second', {}, true),
      weapon('third', {}, true)
    ])

    expect(equippedIds(kit)).toEqual(['leather', 'first', 'second'])
  })

  it('never mutates the input inventory', () => {
    const inventory = [
      armor('leather', {}, true),
      weapon('shortsword', {}, true),
      weapon('longbow', { twoHanded: true }, true)
    ]
    const before = structuredClone(inventory)

    equipStartingKit(inventory)

    expect(inventory).toEqual(before)
  })
})

describe('toggleEquippedItem', () => {
  it('rejects a third one-handed weapon instead of stacking it in one hand', () => {
    const inventory = [weapon('first', {}, true), weapon('second', {}, true), weapon('third')]

    expect(() => toggleEquippedItem(inventory, 'third')).toThrow(/Обе руки заняты/)

    const withoutSecond = toggleEquippedItem(inventory, 'second')
    expect(withoutSecond.find((entry) => entry.id === 'second')?.equipped).toBe(false)
  })

  it('rejects a second one-handed weapon while a shield occupies the off hand', () => {
    const inventory = [
      weapon('main', { slot: 'main-hand' }, true),
      item('shield', 'shield', {}, true),
      weapon('second')
    ]

    expect(() => toggleEquippedItem(inventory, 'second')).toThrow(/Обе руки заняты/)
  })

  it('fills the free main hand even when only a shield is equipped', () => {
    const inventory = [item('shield', 'shield', {}, true), weapon('sword')]
    const next = toggleEquippedItem(inventory, 'sword')

    expect(equippedIds(next)).toEqual(['shield', 'sword'])
  })

  it('replaces the main-hand occupant when explicit content asks for it', () => {
    const inventory = [
      weapon('old-main', { slot: 'main-hand' }, true),
      weapon('off', { slot: 'off-hand' }, true),
      weapon('new-main', { slot: 'main-hand' })
    ]
    const next = toggleEquippedItem(inventory, 'new-main')

    expect(equippedIds(next)).toEqual(['off', 'new-main'])
  })

  it('replaces the off-hand occupant with an explicit off-hand weapon', () => {
    const inventory = [
      weapon('main', { slot: 'main-hand' }, true),
      weapon('old-off', { slot: 'off-hand' }, true),
      weapon('new-off', { slot: 'off-hand' })
    ]
    const next = toggleEquippedItem(inventory, 'new-off')

    expect(equippedIds(next)).toEqual(['main', 'new-off'])
  })

  it('lets an explicit off-hand weapon replace a shield', () => {
    const inventory = [
      weapon('main', { slot: 'main-hand' }, true),
      item('shield', 'shield', {}, true),
      weapon('off', { slot: 'off-hand' })
    ]
    const next = toggleEquippedItem(inventory, 'off')

    expect(equippedIds(next)).toEqual(['main', 'off'])
  })

  it('replaces an off-hand weapon when a shield is equipped', () => {
    const inventory = [
      weapon('main', { slot: 'main-hand' }, true),
      weapon('off', { slot: 'off-hand' }, true),
      item('shield', 'shield', {}),
      armor('leather', {}, true)
    ]
    const next = toggleEquippedItem(inventory, 'shield')
    expect(next.find((entry) => entry.id === 'main')?.equipped).toBe(true)
    expect(next.find((entry) => entry.id === 'off')?.equipped).toBe(false)
    expect(next.find((entry) => entry.id === 'shield')?.equipped).toBe(true)
  })

  it('removes shield and off-hand weapon when a two-handed weapon is equipped', () => {
    const inventory = [
      weapon('main', { slot: 'main-hand' }, true),
      weapon('off', { slot: 'off-hand' }, true),
      item('shield', 'shield', {}, true),
      weapon('bow', { twoHanded: true })
    ]
    const next = toggleEquippedItem(inventory, 'bow')
    expect(next.find((entry) => entry.id === 'bow')?.equipped).toBe(true)
    expect(next.filter((entry) => entry.type === 'weapon' && entry.equipped)).toHaveLength(1)
    expect(next.find((entry) => entry.id === 'shield')?.equipped).toBe(false)
  })

  it('removes a two-handed weapon when a shield is equipped', () => {
    const inventory = [weapon('bow', { twoHanded: true }, true), item('shield', 'shield')]
    const next = toggleEquippedItem(inventory, 'shield')

    expect(equippedIds(next)).toEqual(['shield'])
  })

  it('heals a legacy three-weapon save when a shield is equipped', () => {
    const inventory = [
      weapon('main', {}, true),
      weapon('off', {}, true),
      weapon('extra', {}, true),
      item('shield', 'shield')
    ]
    const next = toggleEquippedItem(inventory, 'shield')

    expect(next.filter((entry) => entry.type === 'weapon' && entry.equipped)).toHaveLength(1)
    expect(equippedIds(next)).toEqual(['main', 'shield'])
  })

  it('moves the surviving one-handed weapon to the main hand when a shield replaces a legacy two-handed loadout', () => {
    const inventory = [
      weapon('bow', { twoHanded: true }, true),
      weapon('sword', {}, true),
      item('shield', 'shield')
    ]
    const next = toggleEquippedItem(inventory, 'shield')

    expect(equippedIds(next)).toEqual(['sword', 'shield'])
  })

  it('heals a legacy three-weapon save when an explicit main weapon replaces one', () => {
    const inventory = [
      weapon('main', { slot: 'main-hand' }, true),
      weapon('off', { slot: 'off-hand' }, true),
      weapon('extra', { slot: 'off-hand' }, true),
      weapon('replacement', { slot: 'main-hand' })
    ]
    const next = toggleEquippedItem(inventory, 'replacement')

    expect(equippedIds(next)).toEqual(['off', 'replacement'])
  })

  it('replaces the previous body armour', () => {
    const inventory = [armor('leather', {}, true), armor('chain-mail')]
    const next = toggleEquippedItem(inventory, 'chain-mail')
    expect(next.find((entry) => entry.id === 'leather')?.equipped).toBe(false)
    expect(next.find((entry) => entry.id === 'chain-mail')?.equipped).toBe(true)
  })

  it('refuses to equip a rules reference such as Mage Armor', () => {
    const inventory = [armor('mage-armor', { equippable: false })]

    expect(() => toggleEquippedItem(inventory, 'mage-armor')).toThrow(/нельзя экипировать/)
  })

  it('still lets a legacy equipped reference be removed', () => {
    const inventory = [armor('mage-armor', { equippable: false }, true)]

    expect(toggleEquippedItem(inventory, 'mage-armor')[0]?.equipped).toBe(false)
  })

  it('unequips an item on a second toggle', () => {
    const inventory = [weapon('main', { slot: 'main-hand' }, true)]
    const next = toggleEquippedItem(inventory, 'main')
    expect(next[0]?.equipped).toBe(false)
  })

  it('never mutates the input inventory', () => {
    const inventory = [
      weapon('main', { slot: 'main-hand' }, true),
      weapon('off', { slot: 'off-hand' }),
      item('shield', 'shield')
    ]
    const before = structuredClone(inventory)

    toggleEquippedItem(inventory, 'off')
    toggleEquippedItem(inventory, 'shield')

    expect(inventory).toEqual(before)
  })
})
