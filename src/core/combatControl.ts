import type {
  CharacterSheet,
  Combatant,
  CombatState,
  Spell
} from '../shared/contracts'
import { localizedName } from '../i18n/contentRu'
import { formatModifier } from './abilities'
import {
  savingThrowBonusFromSheet,
  spellcastingAbilityForSheet,
  spellSaveDc
} from './character'
import { applyCondition, removeCondition } from './conditions'
import { keptD20Value, rollD20 } from './dice'
import type { Rng } from './rng'

/**
 * Combat-control overrides (charm/dominate/suggestion) for the SRD pack.
 *
 * The content pack keeps these spells as `automation: 'reference'` with no
 * structured effect, so the engine owns the small demo-scale rules here
 * instead of rewriting authored content. The override is applied by spell id
 * in `applySpellCast`; ordinary spells keep the existing `resolveSpellEffect`
 * path untouched.
 *
 * Demo durations: charm person lasts 10 rounds (1 minute) and does not need
 * concentration. Dominate spells last 10 rounds for beast/person and 600
 * rounds (1 hour) for monster, and require concentration. Suggestion is
 * shortened to 10 rounds for the demo and also requires concentration.
 */

export type ControlCondition = 'charmed' | 'dominated'

export interface ControlSpellOverride {
  spellId: string
  name: string
  level: number
  condition: ControlCondition
  /** Remaining rounds stored in `conditionTimers`. */
  rounds: number
  concentration: boolean
  saveAbility: 'wis'
  durationLabel: string
}

export const CONTROL_SPELL_OVERRIDES: Readonly<
  Record<string, ControlSpellOverride>
> = {
  'charm-person': {
    spellId: 'charm-person',
    name: 'Charm Person',
    level: 1,
    condition: 'charmed',
    rounds: 10,
    concentration: false,
    saveAbility: 'wis',
    durationLabel: '1 minute (demo)'
  },
  'dominate-beast': {
    spellId: 'dominate-beast',
    name: 'Dominate Beast',
    level: 4,
    condition: 'dominated',
    rounds: 10,
    concentration: true,
    saveAbility: 'wis',
    durationLabel: 'Concentration, up to 1 minute'
  },
  'dominate-person': {
    spellId: 'dominate-person',
    name: 'Dominate Person',
    level: 5,
    condition: 'dominated',
    rounds: 10,
    concentration: true,
    saveAbility: 'wis',
    durationLabel: 'Concentration, up to 1 minute'
  },
  'dominate-monster': {
    spellId: 'dominate-monster',
    name: 'Dominate Monster',
    level: 8,
    condition: 'dominated',
    rounds: 600,
    concentration: true,
    saveAbility: 'wis',
    durationLabel: 'Concentration, up to 1 hour'
  },
  suggestion: {
    spellId: 'suggestion',
    name: 'Suggestion',
    level: 2,
    condition: 'dominated',
    rounds: 10,
    concentration: true,
    saveAbility: 'wis',
    durationLabel: 'Concentration, up to 10 rounds (demo)'
  }
}

export function controlSpellOverride(
  spellId: string
): ControlSpellOverride | undefined {
  return CONTROL_SPELL_OVERRIDES[spellId]
}

/**
 * Minimal `Spell` shape for an enemy caster that has no character sheet.
 * Party casters always use the real spell entry from their sheet.
 */
export function controlSpellAsSpell(override: ControlSpellOverride): Spell {
  return {
    id: override.spellId,
    name: override.name,
    level: override.level,
    school: 'Enchantment',
    castingTime: '1 action',
    range: '60 feet',
    components: ['V', 'S'],
    duration: override.durationLabel,
    concentration: override.concentration,
    description: '',
    automation: 'reference',
    classes: []
  }
}

/** Side of the fight a combatant currently occupies. */
export type EffectiveSide = 'party' | 'enemy' | 'neutral'

/**
 * `dominated` flips the combatant's effective side without mutating `kind`:
 * a dominated enemy fights its former allies, a dominated party member fights
 * the party. Charmed does not flip the side; it only protects the charmer.
 * The raw `kind` stays intact, so the party can still select a dominated enemy
 * as a target (demo rule), while the enemy AI treats it as a traitor.
 */
export function effectiveHostility(combatant: Combatant): EffectiveSide {
  const base: EffectiveSide =
    combatant.kind === 'enemy'
      ? 'enemy'
      : combatant.kind === 'npc'
        ? 'neutral'
        : 'party'

  if (!combatant.conditions.includes('dominated')) {
    return base
  }
  if (base === 'enemy') return 'party'
  if (base === 'party') return 'enemy'
  return 'neutral'
}

/** True when two living combatants currently consider each other enemies. */
export function isHostileTo(caster: Combatant, target: Combatant): boolean {
  if (caster.id === target.id) return false
  const casterSide = effectiveHostility(caster)
  const targetSide = effectiveHostility(target)
  if (casterSide === 'neutral' || targetSide === 'neutral') return false
  return casterSide !== targetSide
}

/** Combatant that applied a condition, when the source recorded one. */
export function conditionCasterId(
  combatant: Combatant,
  condition: string
): string | undefined {
  return combatant.conditionCasterIds?.[condition]
}

/** Charmed creatures may not attack the creature that charmed them. */
export function isCharmedBy(combatant: Combatant, casterId: string): boolean {
  return (
    combatant.conditions.includes('charmed') &&
    conditionCasterId(combatant, 'charmed') === casterId
  )
}

/**
 * DC for a control spell: `8 + proficiency + casting ability` from a sheet.
 * Sheet-less enemies use their profile DC when provided, otherwise the demo
 * fallback of 13.
 */
export const DEFAULT_CONTROL_SAVE_DC = 13

export function controlSpellSaveDc(
  casterSheet: CharacterSheet | undefined,
  profileDc?: number
): number {
  if (profileDc !== undefined && Number.isInteger(profileDc)) {
    return profileDc
  }
  if (casterSheet === undefined) {
    return DEFAULT_CONTROL_SAVE_DC
  }
  return spellSaveDc(casterSheet, spellcastingAbilityForSheet(casterSheet))
}

export interface ResolveControlSpellInput {
  combat: CombatState
  caster: Combatant
  override: ControlSpellOverride
  targetId: string
  dc: number
  targetSheets?: Readonly<Record<string, CharacterSheet | undefined>>
  rng?: Rng
}

export interface ControlSpellResolution {
  combat: CombatState
  logs: string[]
  /** True when the target failed its save and the condition was applied. */
  applied: boolean
}

/**
 * Resolves one charm/dominate/suggestion cast.
 *
 * Validation is deliberately shared by every control spell: the target must
 * exist, be alive, and be hostile to the caster's current effective side. The
 * save is a d20 + WIS save bonus against the caster's spell save DC. A failed
 * save applies the condition with a round timer, the spell id as its source
 * (for concentration cleanup) and the caster id (for charm protection).
 */
export function resolveControlSpell(
  input: ResolveControlSpellInput
): ControlSpellResolution {
  const { combat, caster, override, targetId } = input
  const target = combat.combatants.find((combatant) => combatant.id === targetId)
  if (target === undefined) {
    throw new Error(`Цель не найдена: ${targetId}.`)
  }
  if (target.hp.current <= 0 || target.conditions.includes('dead')) {
    throw new Error(`${target.name} уже повержен — цель контроля должна быть живой.`)
  }
  if (!isHostileTo(caster, target)) {
    throw new Error(
      `«${spellLabel(override)}»: целью должен быть живой враг заклинателя.`
    )
  }

  const targetSheet = targetSheetFor(target, input.targetSheets)
  const bonus =
    targetSheet === undefined
      ? 0
      : savingThrowBonusFromSheet(targetSheet, override.saveAbility)
  const save = rollD20(bonus, 'normal', input.rng ?? Math.random)
  const natural = keptD20Value(save) ?? 0
  const success = save.total >= input.dc

  const saveLine =
    `Заклинание «${spellLabel(override)}»: ${target.name} — ` +
    `спасбросок ${override.saveAbility.toUpperCase()}: ` +
    `${natural} ${formatModifier(bonus)} = ${save.total} против DC ${input.dc}`

  if (success) {
    return {
      combat,
      logs: [`${saveLine} — успех, контроль не наложен.`],
      applied: false
    }
  }

  let conditioned = target
  // Domination supersedes an older charm: keep one control condition so the
  // AI and the condition dictionaries cannot disagree about the side.
  if (override.condition === 'dominated' && conditioned.conditions.includes('charmed')) {
    conditioned = removeCondition(conditioned, 'charmed')
  }
  conditioned = applyCondition(conditioned, override.condition, {
    rounds: override.rounds,
    sourceSpellId: override.spellId,
    casterId: caster.id
  })

  const conditionLabel = localizedName(
    'condition',
    override.condition,
    override.condition
  )
  return {
    combat: {
      ...combat,
      combatants: combat.combatants.map((combatant) =>
        combatant.id === conditioned.id ? conditioned : combatant
      )
    },
    logs: [
      `${saveLine} — провал, состояние «${conditionLabel}» ` +
        `(${override.rounds} р., источник: ${caster.name}).`
    ],
    applied: true
  }
}

function targetSheetFor(
  target: Combatant,
  sheets: Readonly<Record<string, CharacterSheet | undefined>> | undefined
): CharacterSheet | undefined {
  if (sheets === undefined) return undefined
  const direct = sheets[target.id]
  if (direct !== undefined) return direct
  return target.characterId === undefined ? undefined : sheets[target.characterId]
}

function spellLabel(override: ControlSpellOverride): string {
  return localizedName('spell', override.spellId, override.name)
}
