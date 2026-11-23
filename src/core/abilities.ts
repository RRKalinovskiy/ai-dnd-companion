import type { Ability, ProficiencyLevel, Skill } from '../shared/contracts'

/** D&D 5e 2014 ability modifier: floor((score - 10) / 2). */
export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2)
}

/** D&D 5e 2014 proficiency bonus by character level. */
export function proficiencyBonus(level: number): number {
  return 2 + Math.floor((level - 1) / 4)
}

/** The ability each of the 18 skills is based on (5e 2014). */
export const skillAbility: Record<Skill, Ability> = {
  acrobatics: 'dex',
  'animal-handling': 'wis',
  arcana: 'int',
  athletics: 'str',
  deception: 'cha',
  history: 'int',
  insight: 'wis',
  intimidation: 'cha',
  investigation: 'int',
  medicine: 'wis',
  nature: 'int',
  perception: 'wis',
  performance: 'cha',
  persuasion: 'cha',
  religion: 'int',
  'sleight-of-hand': 'dex',
  stealth: 'dex',
  survival: 'wis'
}

/**
 * `ProficiencyLevel` from the shared contract, or a simple boolean.
 * `true` means proficient, `false` means not proficient.
 */
export type SkillProficiency = ProficiencyLevel | boolean

export interface SkillBonusInput {
  abilityScore: number
  proficiency: SkillProficiency
  level: number
  /** Expertise doubles the proficiency bonus and implies proficiency. */
  expertise?: boolean
}

export interface SavingThrowBonusInput {
  abilityScore: number
  proficient: boolean
  level: number
}

function proficiencyMultiplier(proficiency: SkillProficiency, expertise: boolean): number {
  if (expertise || proficiency === 'expertise') {
    return 2
  }
  if (proficiency === true || proficiency === 'proficient') {
    return 1
  }
  return 0
}

/** Total skill check bonus: ability modifier + proficiency (or expertise). */
export function skillBonus(input: SkillBonusInput): number {
  const multiplier = proficiencyMultiplier(input.proficiency, input.expertise === true)
  return abilityModifier(input.abilityScore) + proficiencyBonus(input.level) * multiplier
}

/** Total saving throw bonus: ability modifier + proficiency when proficient. */
export function savingThrowBonus(input: SavingThrowBonusInput): number {
  const proficiency = input.proficient ? proficiencyBonus(input.level) : 0
  return abilityModifier(input.abilityScore) + proficiency
}

/** Passive score (passive Perception, Investigation, and so on): 10 + bonus. */
export function passiveScore(bonus: number): number {
  return 10 + bonus
}

/** Formats a modifier for display: `+3`, `-1`, `+0`. */
export function formatModifier(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`
}
