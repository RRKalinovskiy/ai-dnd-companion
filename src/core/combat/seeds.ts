import type { CharacterSheet } from '../../shared/contracts'
import type { CombatantSeed } from './types'

/**
 * Project a player or companion sheet into a combat seed. The combat core owns
 * initiative rolls and fresh action economy; the sheet owns current HP,
 * conditions, speed, and the initiative modifier.
 */
export function combatantSeedFromSheet(
  sheet: CharacterSheet,
  kind: 'player' | 'companion' = 'player'
): CombatantSeed {
  return {
    id: sheet.id,
    name: sheet.name,
    kind,
    characterId: sheet.id,
    hp: { current: sheet.hp.current, max: sheet.hp.max, temp: sheet.hp.temp },
    ac: sheet.ac,
    speed: sheet.speed,
    initiativeBonus: sheet.initiativeBonus,
    dexterity: sheet.abilities.dex,
    conditions: [...sheet.conditions]
  }
}
