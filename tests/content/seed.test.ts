import { describe, expect, it } from 'vitest'
import type { Companion, GameSnapshot } from '@shared/contracts'
import { GameSnapshotSchema } from '@shared/contracts'
import { getClassLevel, skillBonusFromSheet, totalLevel, validateCharacter } from '@core/character'
import { createEmptySnapshot, createInitialSnapshot } from '@content/seed'
import { spells } from '@content/spells'

function companionByClass(snapshot: GameSnapshot, classId: string): Companion {
  const found = snapshot.companions.find((companion) =>
    companion.sheet.classes.some((entry) => entry.classId === classId)
  )
  if (found === undefined) {
    throw new Error(`Missing companion with class: ${classId}`)
  }
  return found
}

describe('createInitialSnapshot', () => {
  it('produces a snapshot accepted by the shared schema', () => {
    const snapshot = createInitialSnapshot()

    expect(() => GameSnapshotSchema.parse(snapshot)).not.toThrow()
    const parsed = GameSnapshotSchema.parse(snapshot)
    expect(parsed.sessionId).toBe(snapshot.sessionId)
    expect(parsed.character.id).toBe('pc-liyel')
  })

  it('contains the level 9 Bard 6 / Fighter 3 build', () => {
    const character = createInitialSnapshot().character

    expect(totalLevel(character)).toBe(9)
    expect(getClassLevel(character, 'bard')).toBe(6)
    expect(getClassLevel(character, 'fighter')).toBe(3)
    expect(character.proficiencyBonus).toBe(4)
    expect(character.abilities.dex).toBe(16)
    expect(character.abilities.cha).toBe(16)
    expect(character.abilities.con).toBe(14)
    expect(character.hp).toEqual({ current: 73, max: 73, temp: 0 })
    expect(character.ac).toBe(16)
    expect(character.speed).toBe(35)
    expect(character.classes.map((entry) => entry.subclassId)).toEqual([
      'college-of-swords',
      'battle-master'
    ])
  })

  it('has the expected spell slots and bard spells', () => {
    const character = createInitialSnapshot().character

    expect(character.spellSlots['1']?.max).toBe(4)
    expect(character.spellSlots['2']?.max).toBe(3)
    expect(character.spellSlots['3']?.max).toBe(3)
    expect(character.spells.map((spell) => spell.name)).toEqual(
      expect.arrayContaining([
        'Vicious Mockery',
        'Healing Word',
        'Faerie Fire',
        'Heat Metal',
        'Hypnotic Pattern',
        'Shatter'
      ])
    )
  })

  it('has the required feats, resources, and equipment', () => {
    const character = createInitialSnapshot().character
    const featureIds = new Set(character.features.map((feature) => feature.id))

    for (const featureId of [
      'bardic-inspiration',
      'blade-flourish',
      'extra-attack',
      'two-weapon-fighting',
      'action-surge',
      'second-wind',
      'maneuver-riposte',
      'maneuver-precision-attack',
      'maneuver-trip-attack'
    ]) {
      expect(featureIds.has(featureId)).toBe(true)
    }

    expect(character.resources['bardic-inspiration']?.max).toBe(3)
    expect(character.resources['superiority-dice']?.max).toBe(3)
    expect(character.resources['action-surge']?.max).toBe(1)
    expect(character.resources['second-wind']?.max).toBe(1)

    const inventory = new Map(character.inventory.map((item) => [item.id, item]))
    expect(inventory.get('scimitar-main')?.equipped).toBe(true)
    expect(inventory.get('scimitar-off')?.equipped).toBe(true)
    expect(inventory.get('studded-leather')?.equipped).toBe(true)
    expect(inventory.has('explorers-pack')).toBe(true)
    expect(inventory.has('lute')).toBe(true)
    expect(inventory.has('dagger')).toBe(true)
    expect(character.currency.gp).toBe(25)
  })

  it('contains two level 9 companions with AI profiles', () => {
    const snapshot = createInitialSnapshot()
    const cleric = companionByClass(snapshot, 'cleric')
    const rogue = companionByClass(snapshot, 'rogue')

    expect(totalLevel(cleric.sheet)).toBe(9)
    expect(cleric.sheet.abilities.wis).toBe(16)
    expect(cleric.sheet.abilities.con).toBe(14)
    expect(cleric.sheet.hp).toEqual({ current: 75, max: 75, temp: 0 })
    expect(cleric.sheet.ac).toBe(18)
    expect(cleric.sheet.proficiencyBonus).toBe(4)
    expect(cleric.sheet.spells.map((spell) => spell.id)).toEqual(
      expect.arrayContaining(['healing-word', 'spiritual-weapon', 'revivify'])
    )
    expect(cleric.sheet.features.map((feature) => feature.id)).toEqual(
      expect.arrayContaining(['channel-divinity', 'disciple-of-life'])
    )
    expect(cleric.profile.loyalty).toBe(2)
    expect(cleric.profile.controlMode).toBe('ai')
    expect(cleric.profile.tactics).toBe('support')

    expect(totalLevel(rogue.sheet)).toBe(9)
    expect(rogue.sheet.abilities.dex).toBe(18)
    expect(rogue.sheet.abilities.con).toBe(14)
    expect(rogue.sheet.hp).toEqual({ current: 66, max: 66, temp: 0 })
    expect(rogue.sheet.ac).toBe(16)
    expect(rogue.sheet.proficiencyBonus).toBe(4)
    expect(rogue.sheet.features.map((feature) => feature.id)).toEqual(
      expect.arrayContaining(['sneak-attack', 'cunning-action', 'uncanny-dodge', 'evasion'])
    )
    expect(rogue.sheet.features.find((feature) => feature.id === 'sneak-attack')?.name).toContain(
      '5d6'
    )
    expect(rogue.profile.loyalty).toBe(2)
    expect(rogue.profile.controlMode).toBe('ai')
    expect(rogue.profile.tactics).toBe('aggressive')

    // Rogue expertise: DEX 4 + 2 x 4 = 12.
    expect(skillBonusFromSheet(rogue.sheet, 'stealth')).toBe(12)
  })

  it('starts without combat, with two journal entries and two NPC cards', () => {
    const snapshot = createInitialSnapshot()

    expect(snapshot.combat).toBeNull()
    expect(snapshot.diceHistory).toEqual([])
    expect(snapshot.journal).toHaveLength(2)
    expect(snapshot.journal.filter((entry) => entry.important)).toHaveLength(1)
    expect(snapshot.npcs).toHaveLength(2)
    expect(snapshot.npcs.some((npc) => npc.attitude > 0)).toBe(true)
    expect(snapshot.npcs.some((npc) => npc.attitude < 0)).toBe(true)
    for (const npc of snapshot.npcs) {
      expect(npc.goals.length).toBeGreaterThan(0)
      expect(npc.fears.length).toBeGreaterThan(0)
      // Secrets are GM-only and must never enter the shared snapshot contract.
      expect('secrets' in npc).toBe(false)
    }
  })

  it('passes character validation for the player and both companions', () => {
    const snapshot = createInitialSnapshot()

    expect(validateCharacter(snapshot.character)).toEqual([])
    for (const companion of snapshot.companions) {
      expect(validateCharacter(companion.sheet)).toEqual([])
    }
  })

  it('returns independent copies on every call', () => {
    const first = createInitialSnapshot()
    first.character.hp.current = 1
    first.companions[0]!.sheet.hp.current = 1
    first.npcs[0]!.attitude = -5

    const second = createInitialSnapshot()

    expect(second.character.hp.current).toBe(73)
    expect(second.companions[0]?.sheet.hp.current).toBe(75)
    expect(second.npcs[0]?.attitude).toBe(3)
  })
})

describe('createEmptySnapshot', () => {
  it('is a valid fallback snapshot', () => {
    const snapshot = createEmptySnapshot()

    expect(() => GameSnapshotSchema.parse(snapshot)).not.toThrow()
    expect(snapshot.sessionId).toBe('session-empty')
    expect(snapshot.companions).toEqual([])
    expect(snapshot.combat).toBeNull()
    expect(snapshot.journal).toEqual([])
    expect(snapshot.npcs).toEqual([])
    expect(snapshot.diceHistory).toEqual([])
    expect(validateCharacter(snapshot.character)).toEqual([])
  })
})

describe('spell pack', () => {
  it('has 8-13 unique spells with full or guided automation', () => {
    expect(spells.length).toBeGreaterThanOrEqual(8)
    expect(spells.length).toBeLessThanOrEqual(13)
    expect(new Set(spells.map((spell) => spell.id)).size).toBe(spells.length)

    for (const spell of spells) {
      expect(['full', 'guided']).toContain(spell.automation)
      expect(spell.name.length).toBeGreaterThan(0)
      expect(spell.description.length).toBeGreaterThan(0)
    }

    const names = new Set(spells.map((spell) => spell.name))
    for (const name of [
      'Vicious Mockery',
      'Healing Word',
      'Faerie Fire',
      'Heat Metal',
      'Hypnotic Pattern',
      'Misty Step',
      'Cure Wounds',
      'Bless',
      'Shield of Faith',
      'Guiding Bolt'
    ]) {
      expect(names.has(name)).toBe(true)
    }
  })
})
