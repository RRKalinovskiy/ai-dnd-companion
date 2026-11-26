import type {
  Ability,
  CharacterSheet as CharacterSheetData,
  Combatant,
  CombatEconomy,
  CombatState,
  GameSnapshot,
  Spell,
  SpellEffect
} from '@shared/contracts'

import { controlSpellOverride } from '../../core/combatControl'
import type { TranslationParams } from '../../i18n'
import { localizedName } from '../../i18n/contentRu'
import { localizeCastingTime } from '../../i18n/spellMetaRu'

/**
 * Pure spellcasting rules shared by the full `SpellPanel` and the compact
 * combat spell bar. Keeping the rules here means the bar hides exactly the
 * spells the full panel would refuse to cast, for the same reasons.
 */

export type CastCost = 'action' | 'bonus' | 'reaction' | 'free' | 'other'
export type TargetMode = 'none' | 'enemy' | 'ally' | 'any'
export type Translate = (key: string, params?: TranslationParams) => string

export interface SlotOption {
  level: number
  remaining: number
  max: number
}

const ABILITY_KEYS: Record<Ability, string> = {
  str: 'stats.str',
  dex: 'stats.dex',
  con: 'stats.con',
  int: 'stats.int',
  wis: 'stats.wis',
  cha: 'stats.cha'
}

const COST_KEYS: Record<CastCost, string> = {
  action: 'spells.cost.action',
  bonus: 'spells.cost.bonus',
  reaction: 'spells.cost.reaction',
  free: 'spells.cost.free',
  other: 'spells.cost.other'
}

const EFFECT_KIND_KEYS: Record<SpellEffect['kind'], string> = {
  attack: 'spells.effectKind.attack',
  save: 'spells.effectKind.save',
  heal: 'spells.effectKind.heal',
  condition: 'spells.effectKind.condition',
  utility: 'spells.effectKind.utility'
}

const TARGET_KEYS: Record<SpellEffect['target'], string> = {
  self: 'spells.effectTarget.self',
  one: 'spells.effectTarget.one',
  'all-enemies': 'spells.effectTarget.allEnemies'
}

const DAMAGE_TYPE_KEYS: Record<string, string> = {
  acid: 'sheet.damage.acid',
  bludgeoning: 'sheet.damage.bludgeoning',
  cold: 'sheet.damage.cold',
  fire: 'sheet.damage.fire',
  force: 'sheet.damage.force',
  lightning: 'sheet.damage.lightning',
  necrotic: 'sheet.damage.necrotic',
  piercing: 'sheet.damage.piercing',
  poison: 'sheet.damage.poison',
  psychic: 'sheet.damage.psychic',
  radiant: 'sheet.damage.radiant',
  slashing: 'sheet.damage.slashing',
  thunder: 'sheet.damage.thunder'
}

const CONDITION_LABELS_KIND = 'condition' as const

export function castCostKey(cost: CastCost): string {
  return COST_KEYS[cost]
}

export function levelLabel(level: number, t: Translate): string {
  return level === 0 ? t('spells.cantrip') : t('spells.level', { level })
}

export function spellName(spell: Spell): string {
  return localizedName('spell', spell.id, spell.name)
}

export function automationOf(spell: Spell): Spell['automation'] {
  return spell.effect?.automation ?? spell.automation
}

function titleCaseId(value: string): string {
  return value
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function conditionLabel(value: string): string {
  return localizedName(CONDITION_LABELS_KIND, value, titleCaseId(value))
}

export function abilityLabel(value: Ability, t: Translate): string {
  return t(ABILITY_KEYS[value])
}

export function damageTypeLabel(value: string, t: Translate): string {
  const key = DAMAGE_TYPE_KEYS[value.toLowerCase()]
  return key === undefined ? value : t(key)
}

export function describeEffect(effect: SpellEffect, t: Translate): string {
  const parts: string[] = [t(EFFECT_KIND_KEYS[effect.kind]), t(TARGET_KEYS[effect.target])]

  if (effect.saveAbility !== undefined) {
    parts.push(t('spells.effectSave', { ability: abilityLabel(effect.saveAbility, t) }))
  }
  if (effect.damage !== undefined) {
    parts.push(
      effect.damageType !== undefined
        ? t('spells.effectDamageTyped', {
            damage: effect.damage,
            type: damageTypeLabel(effect.damageType, t)
          })
        : t('spells.effectDamage', { damage: effect.damage })
    )
  }
  if (effect.heal !== undefined) {
    parts.push(t('spells.effectHeal', { heal: effect.heal }))
  }
  if (effect.condition !== undefined) {
    parts.push(t('spells.effectCondition', { condition: conditionLabel(effect.condition) }))
  }
  if (effect.halfOnSave) {
    parts.push(t('spells.effectHalfOnSave'))
  }

  return parts.join(' · ')
}

/**
 * Casting-time stems in Russian (written as code points) and English. Spells
 * store English SRD text, but older saves may carry localized values.
 */
const BONUS_CAST = /(?:\u0431\u043e\u043d\u0443\u0441|bonus)/u
const REACTION_CAST = /(?:\u0440\u0435\u0430\u043a\u0446|reaction)/u
const FREE_CAST = /(?:\u0441\u0432\u043e\u0431\u043e\u0434|free)/u
const ACTION_CAST = /(?:\u0434\u0435\u0439\u0441\u0442\u0432|action)/u

export function castCost(castingTime: string): CastCost {
  const value = castingTime.toLocaleLowerCase('ru')
  if (BONUS_CAST.test(value)) return 'bonus'
  if (REACTION_CAST.test(value)) return 'reaction'
  if (FREE_CAST.test(value)) return 'free'
  if (ACTION_CAST.test(value)) return 'action'
  return 'other'
}

export function targetModeFor(
  effect: SpellEffect | undefined,
  spellId?: string
): TargetMode {
  // Charm/dominate/suggestion overrides live in the engine, not in the pack,
  // so their reference spells still need one enemy target in both spell UIs.
  if (spellId !== undefined && controlSpellOverride(spellId) !== undefined) {
    return 'enemy'
  }
  if (effect === undefined || effect.target !== 'one') return 'none'
  if (effect.kind === 'heal') return 'ally'
  if (effect.kind === 'attack' || effect.kind === 'save' || effect.kind === 'condition') {
    return 'enemy'
  }
  if (effect.damage !== undefined || effect.condition !== undefined) return 'enemy'
  return 'any'
}

export function livingTargets(
  combatants: readonly Combatant[],
  mode: TargetMode
): Combatant[] {
  if (mode === 'none') return []
  return combatants.filter((combatant) => {
    const dead = combatant.conditions.includes('dead')
    if (mode === 'ally') return combatant.kind !== 'enemy' && !dead
    if (mode === 'enemy') return combatant.kind === 'enemy' && combatant.hp.current > 0
    return !dead
  })
}

export function availableSlots(
  sheet: CharacterSheetData,
  spell: Spell
): SlotOption[] {
  if (spell.level === 0) return []

  const options: SlotOption[] = []
  for (let level = spell.level; level <= 9; level += 1) {
    const resource = sheet.spellSlots[String(level)]
    if (resource === undefined) continue
    const remaining = Math.max(0, resource.max - resource.used)
    if (remaining > 0) {
      options.push({ level, remaining, max: resource.max })
    }
  }
  return options
}

const INCAPACITATING_CONDITIONS = new Set([
  'incapacitated',
  'stunned',
  'paralyzed',
  'petrified',
  'unconscious'
])

export function isIncapacitating(conditions: readonly string[]): boolean {
  return conditions.some((condition) => INCAPACITATING_CONDITIONS.has(condition))
}

export function sortSpells(spells: readonly Spell[]): Spell[] {
  return [...spells].sort((left, right) => {
    if (left.level !== right.level) return left.level - right.level
    return spellName(left).localeCompare(spellName(right), 'ru')
  })
}

export interface CastCheckInput {
  snapshot: GameSnapshot | null
  /** The combat surface the player is looking at (the host's live slice). */
  combat: CombatState | null
  loading: boolean
  sheet: CharacterSheetData | null
  actor: Combatant | null
  active: Combatant | null
  economy: CombatEconomy
  spell: Spell | null
  prepared: boolean
  cost: CastCost
  slotOptions: readonly SlotOption[]
  selectedSlotLevel: number | undefined
  targetMode: TargetMode
  targetCandidates: readonly Combatant[]
  selectedTarget: Combatant | null
  enemyCount: number
  isCasting: boolean
  t: Translate
}

/**
 * Returns `null` when the spell can be cast right now, otherwise a localized
 * reason. This is the single source of truth for both spell surfaces.
 */
export function castBlockReason(input: CastCheckInput): string | null {
  const { t } = input
  if (input.isCasting) return t('spells.castingInProgress')
  if (input.loading) {
    return input.snapshot === null ? t('spells.loading') : t('spells.stateUpdating')
  }
  if (input.snapshot === null) return t('spells.notLoaded')
  if (input.sheet === null) return t('spells.sheetMissing')
  if (input.spell === null) return t('spells.empty')
  if (!input.prepared) {
    return t('spells.notPreparedHint', { name: spellName(input.spell) })
  }

  const combat = input.combat
  if (combat === null) return `${t('combat.notStarted')} — ${t('spells.combatOnly')}`
  if (combat.status === 'ended') return t('combat.ended')
  if (combat.status !== 'active') return t('spells.combatPending')

  if (input.actor === null) return t('spells.actorNotInCombat')
  if (input.actor.hp.current <= 0) return t('spells.actorDown')
  if (isIncapacitating(input.actor.conditions)) {
    return t('spells.actorIncapacitated')
  }
  if (input.active === null) return t('spells.activeTurnMissing')
  if (input.active.id !== input.actor.id) {
    return t('spells.notYourTurn', { name: input.active.name })
  }

  if (input.cost === 'other') {
    return t('spells.castTimeUnfit', {
      time: localizeCastingTime(input.spell.castingTime)
    })
  }

  if (input.cost === 'action') {
    if (input.economy.actionUsed) {
      return t('spells.actionUsed')
    }
    if (input.economy.bonusActionSpellCast && input.spell.level > 0) {
      return t('spells.bonusSpellRestriction')
    }
  }
  if (input.cost === 'bonus') {
    if (input.economy.bonusActionUsed) {
      return t('spells.bonusActionUsed')
    }
    if (input.economy.leveledSpellCast) {
      return t('spells.leveledSpellRestriction')
    }
  }
  if (input.cost === 'reaction' && input.economy.reactionUsed) {
    return t('spells.reactionUsed')
  }

  if (input.spell.level > 0 && input.slotOptions.length === 0) {
    return t('spells.noSlots', { level: input.spell.level })
  }
  if (input.spell.level > 0 && input.selectedSlotLevel === undefined) {
    return t('spells.selectSlot')
  }

  if (input.targetMode !== 'none' && input.targetCandidates.length === 0) {
    if (input.targetMode === 'ally') return t('spells.noAllies')
    if (input.targetMode === 'enemy') return t('spells.noLivingEnemies')
    return t('spells.noLivingTargets')
  }
  if (input.targetMode !== 'none' && input.selectedTarget === null) {
    return t('spells.selectTarget')
  }
  if (input.spell.effect?.target === 'all-enemies' && input.enemyCount === 0) {
    return t('spells.noLivingEnemies')
  }

  return null
}
