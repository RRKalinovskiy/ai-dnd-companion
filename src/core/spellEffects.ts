import type {
  Ability,
  CharacterSheet,
  Combatant,
  CombatState,
  DiceMode,
  Spell,
  SpellEffect
} from '../shared/contracts'
import { abilityModifier, formatModifier } from './abilities'
import {
  hasFeatureId,
  savingThrowBonusFromSheet,
  spellAttackBonus,
  spellSaveDc
} from './character'
import { checkConcentration } from './concentration'
import { applyCondition, removeCondition, removeConditionsBySource } from './conditions'
import { clearDeathSaves } from './deathSaves'
import {
  isNatural1,
  isNatural20,
  keptD20Value,
  parseDiceExpression,
  rollD20,
  rollDice
} from './dice'
import type { Rng } from './rng'

/**
 * Mechanical resolution for spells with `automation: 'full'`.
 *
 * This module owns the dice and HP math only. Action economy, spell slots,
 * concentration, target validation, and syncing sheets are handled by
 * `./spellcasting`. New log lines are returned separately in `logs`; the caller
 * merges them into `combat.log` (see `applySpellCast`), so the input combat is
 * never mutated and no line is written twice.
 */

export interface SpellEffectResolution {
  combat: CombatState
  logs: string[]
}

export interface ResolveSpellEffectInput {
  combat: CombatState
  caster: Combatant
  casterSheet: CharacterSheet | undefined
  spell: Spell
  effect: SpellEffect
  targetIds: string[]
  /** Level of the spent slot. Used for upcast dice scaling. */
  slotLevel: number
  /** Advantage/disadvantage for spell attack rolls. */
  mode?: DiceMode
  targetSheets?: Readonly<Record<string, CharacterSheet | undefined>>
  rng?: Rng
}

/** Spellcasting ability by class (5e 2014). */
const SPELLCASTING_ABILITY_BY_CLASS: Readonly<Record<string, Ability>> = {
  artificer: 'int',
  bard: 'cha',
  cleric: 'wis',
  druid: 'wis',
  paladin: 'cha',
  ranger: 'wis',
  sorcerer: 'cha',
  warlock: 'cha',
  wizard: 'int'
}

/**
 * The ability a sheet uses for spell attacks and save DCs. The highest-level
 * spellcasting class wins for multiclass characters; a sheet without a known
 * caster class falls back to the stronger of Charisma and Wisdom.
 */
function spellcastingAbilityForSheet(sheet: CharacterSheet): Ability {
  let best: { ability: Ability; level: number } | undefined

  for (const entry of sheet.classes) {
    const ability = SPELLCASTING_ABILITY_BY_CLASS[entry.classId]
    if (ability === undefined) {
      continue
    }
    if (best === undefined || entry.level > best.level) {
      best = { ability, level: entry.level }
    }
  }

  if (best !== undefined) {
    return best.ability
  }
  return abilityModifier(sheet.abilities.cha) >= abilityModifier(sheet.abilities.wis) ? 'cha' : 'wis'
}

/**
 * Applies one spell effect to a copy of the combat state.
 *
 * - `attack`: d20 + spell attack bonus against AC, natural 20 doubles the dice.
 * - `save`: d20 + the target's save bonus (or +0 for sheet-less enemies)
 *   against the caster's spell save DC; success halves damage when
 *   `halfOnSave`, otherwise negates it. A failed save also applies `condition`.
 * - `heal`: restores `effect.heal` hit points, capped at the maximum.
 * - `condition`: applies `condition`, with a save when `saveAbility` is set.
 * - `utility`: writes a log line and changes nothing.
 *
 * Damage is absorbed by temporary HP first, current HP never drops below 0, and
 * a combatant at 0 HP becomes `dead` (enemies) or `unconscious` (everyone
 * else). Conditions are never duplicated; `conditionDuration` becomes a round
 * timer and the spell id is stored as the condition source. Damage taken by a
 * concentrating target triggers a CON save, and a failed save removes that
 * spell's conditions from the whole combat.
 */
export function resolveSpellEffect(input: ResolveSpellEffectInput): SpellEffectResolution {
  const rng = input.rng ?? Math.random
  const { combat, spell, effect } = input
  const caster = findCombatant(combat.combatants, input.caster.id)
  const targetSheets = input.targetSheets ?? {}
  const logs: string[] = []
  let combatants = [...combat.combatants]

  const replace = (next: Combatant): void => {
    combatants = combatants.map((candidate) => (candidate.id === next.id ? next : candidate))
  }

  switch (effect.kind) {
    case 'attack': {
      const casterSheet = requireCasterSheet(input.casterSheet, spell)
      const ability = spellcastingAbilityForSheet(casterSheet)
      const attackBonus = spellAttackBonus(casterSheet, ability)
      const damageExpression = effect.damage

      if (damageExpression === undefined) {
        throw new Error(`У заклинания «${spell.name}» не указан урон.`)
      }

      const targets = selectTargets(
        combatants,
        caster,
        effect.target,
        input.targetIds,
        spell.name
      )

      for (const target of targets) {
        if (!isAlive(target)) {
          logs.push(`Заклинание «${spell.name}»: ${target.name} уже повержен.`)
          continue
        }

        const mode =
          input.mode ??
          (target.conditions.includes('faerie-fired') ? 'advantage' : undefined)
        const attackRoll = rollD20(attackBonus, mode ?? 'normal', rng)
        const natural = keptD20Value(attackRoll) ?? 0
        const critical = isNatural20(attackRoll)
        const automaticMiss = isNatural1(attackRoll)
        const hit = critical || (!automaticMiss && attackRoll.total >= target.ac)

        const attackLine =
          `Заклинание «${spell.name}»: ${caster.name} по ${target.name}: ` +
          `${natural} ${formatModifier(attackBonus)} = ${attackRoll.total} против AC ${target.ac}`

        if (critical) {
          logs.push(`${attackLine} — критическое попадание!`)
        } else if (hit) {
          logs.push(`${attackLine} — попадание.`)
        } else if (automaticMiss) {
          logs.push(`${attackLine} — промах (натуральная 1).`)
        } else {
          logs.push(`${attackLine} — промах.`)
        }

        if (!hit) {
          continue
        }

        const scaled = scaleDiceExpression(
          damageExpression,
          effect.upcastDice,
          spell.level,
          input.slotLevel
        )
        const expression = critical ? doubleDiceExpression(scaled) : scaled
        const damage = Math.max(0, rollExpression(expression, rng))
        const concentration = applyDamageAndCheckConcentration(
          combat,
          combatants,
          applyDamage(target, damage),
          damage,
          targetSheets,
          rng
        )
        combatants = concentration.combatants
        const next = findCombatant(combatants, target.id)

        const damageType = effect.damageType === undefined ? '' : `, ${effect.damageType}`
        logs.push(
          `Урон: ${damage} (${expression}${damageType}). ` +
            `${next.name}: ${next.hp.current}/${next.hp.max} HP.`
        )
        logs.push(...concentration.logs)
        if (next.hp.current === 0) {
          logs.push(`${next.name} повержен.`)
        }
      }
      break
    }

    case 'save': {
      const casterSheet = requireCasterSheet(input.casterSheet, spell)
      const ability = spellcastingAbilityForSheet(casterSheet)
      const saveAbility = effect.saveAbility

      if (saveAbility === undefined) {
        throw new Error(
          `У заклинания «${spell.name}» не указана характеристика спасброска.`
        )
      }

      const dc = spellSaveDc(casterSheet, ability)
      const targets = selectTargets(
        combatants,
        caster,
        effect.target,
        input.targetIds,
        spell.name
      )

      for (const target of targets) {
        if (!isAlive(target)) {
          logs.push(`Заклинание «${spell.name}»: ${target.name} уже повержен.`)
          continue
        }

        const sheet = targetSheetFor(target, targetSheets)
        const bonus = sheet === undefined ? 0 : savingThrowBonusFromSheet(sheet, saveAbility)
        const saveRoll = rollD20(bonus, 'normal', rng)
        const natural = keptD20Value(saveRoll) ?? 0
        const success = saveRoll.total >= dc

        const scaledDamage =
          effect.damage === undefined
            ? undefined
            : scaleDiceExpression(
                effect.damage,
                effect.upcastDice,
                spell.level,
                input.slotLevel
              )

        let next = target
        let appliedDamage: number | null = null
        if (!success && scaledDamage !== undefined) {
          appliedDamage = Math.max(0, rollExpression(scaledDamage, rng))
        } else if (success && effect.halfOnSave && scaledDamage !== undefined) {
          appliedDamage = Math.floor(Math.max(0, rollExpression(scaledDamage, rng)) / 2)
        }

        let concentrationLogs: string[] = []
        if (appliedDamage !== null) {
          const concentration = applyDamageAndCheckConcentration(
            combat,
            combatants,
            applyDamage(next, appliedDamage),
            appliedDamage,
            targetSheets,
            rng
          )
          combatants = concentration.combatants
          next = findCombatant(combatants, target.id)
          concentrationLogs = concentration.logs
        }

        let conditionNote = ''
        if (!success && effect.condition !== undefined && effect.condition.trim() !== '') {
          const condition = effect.condition.trim()
          const alreadyPresent = next.conditions.includes(condition)
          next = applyCondition(next, condition, spellConditionOptions(spell, effect))
          combatants = replaceCombatant(combatants, next)
          conditionNote = alreadyPresent
            ? `, состояние «${condition}» уже действует`
            : `, состояние «${condition}»`
        }

        let line =
          `Заклинание «${spell.name}»: ${target.name} — ` +
          `спасбросок ${saveAbility.toUpperCase()}: ` +
          `${natural} ${formatModifier(bonus)} = ${saveRoll.total} против DC ${dc} — ` +
          `${success ? 'успех' : 'провал'}`

        if (appliedDamage !== null) {
          line += appliedDamage > 0
            ? `, ${success ? 'половина урона' : 'урон'} ${appliedDamage}`
            : ', урона нет'
        } else if (success) {
          line += ', урона нет'
        }
        line += `${conditionNote}.`
        logs.push(line)
        logs.push(...concentrationLogs)

        if (next.hp.current === 0) {
          logs.push(`${next.name} повержен.`)
        }
      }
      break
    }

    case 'condition': {
      const condition = effect.condition?.trim()
      if (condition === undefined || condition === '') {
        throw new Error(`У заклинания «${spell.name}» не указано состояние.`)
      }

      const targets = selectTargets(
        combatants,
        caster,
        effect.target,
        input.targetIds,
        spell.name
      )
      const saveAbility = effect.saveAbility

      if (saveAbility === undefined) {
        for (const target of targets) {
          if (!isAlive(target)) {
            logs.push(`Заклинание «${spell.name}»: ${target.name} уже повержен.`)
            continue
          }

          const alreadyPresent = target.conditions.includes(condition)
          const conditioned = applyCondition(
            target,
            condition,
            spellConditionOptions(spell, effect)
          )
          if (conditioned !== target) {
            replace(conditioned)
          }
          logs.push(
            `Заклинание «${spell.name}»: ${target.name} — ` +
              (alreadyPresent
                ? `состояние «${condition}» уже действует.`
                : `состояние «${condition}».`)
          )
        }
        break
      }

      const casterSheet = requireCasterSheet(input.casterSheet, spell)
      const dc = spellSaveDc(casterSheet, spellcastingAbilityForSheet(casterSheet))

      for (const target of targets) {
        if (!isAlive(target)) {
          logs.push(`Заклинание «${spell.name}»: ${target.name} уже повержен.`)
          continue
        }

        const sheet = targetSheetFor(target, targetSheets)
        const bonus = sheet === undefined ? 0 : savingThrowBonusFromSheet(sheet, saveAbility)
        const saveRoll = rollD20(bonus, 'normal', rng)
        const natural = keptD20Value(saveRoll) ?? 0
        const success = saveRoll.total >= dc

        let next = target
        let outcome: string
        if (success) {
          outcome = 'состояние не наложено'
        } else {
          const alreadyPresent = next.conditions.includes(condition)
          next = applyCondition(next, condition, spellConditionOptions(spell, effect))
          outcome = alreadyPresent
            ? `состояние «${condition}» уже действует`
            : `состояние «${condition}»`
        }
        if (next !== target) {
          replace(next)
        }

        logs.push(
          `Заклинание «${spell.name}»: ${target.name} — ` +
            `спасбросок ${saveAbility.toUpperCase()}: ` +
            `${natural} ${formatModifier(bonus)} = ${saveRoll.total} против DC ${dc} — ` +
            `${success ? 'успех' : 'провал'}, ${outcome}.`
        )
      }
      break
    }

    case 'heal': {
      const healExpression = effect.heal
      if (healExpression === undefined) {
        throw new Error(`У заклинания «${spell.name}» не указано лечение.`)
      }

      const targets = selectTargets(
        combatants,
        caster,
        effect.target,
        input.targetIds,
        spell.name
      )
      const scaledHeal = scaleDiceExpression(
        healExpression,
        effect.upcastDice,
        spell.level,
        input.slotLevel
      )
      const discipleOfLife =
        input.casterSheet !== undefined && hasFeatureId(input.casterSheet, 'disciple-of-life')
          ? 2 + input.slotLevel
          : 0
      const amount = Math.max(0, rollExpression(scaledHeal, rng) + discipleOfLife)

      for (const target of targets) {
        if (target.conditions.includes('dead')) {
          logs.push(`Заклинание «${spell.name}»: ${target.name} мёртв, лечение не действует.`)
          continue
        }

        const healed = applyHealing(target, amount)
        replace(healed.combatant)
        logs.push(
          `Заклинание «${spell.name}»: ${target.name} ` +
            `восстанавливает ${healed.healed} HP ` +
            `(${healed.combatant.hp.current}/${healed.combatant.hp.max}).`
        )
      }
      break
    }

    case 'utility': {
      logs.push(`Заклинание «${spell.name}»: механический эффект не автоматизирован.`)
      break
    }
  }

  return {
    combat: {
      ...combat,
      combatants
    },
    logs
  }
}

function requireCasterSheet(
  sheet: CharacterSheet | undefined,
  spell: Spell
): CharacterSheet {
  if (sheet === undefined) {
    throw new Error(`Для заклинания «${spell.name}» нужен лист персонажа заклинателя.`)
  }
  return sheet
}

function selectTargets(
  combatants: readonly Combatant[],
  caster: Combatant,
  target: SpellEffect['target'],
  requestedIds: readonly string[],
  spellName: string
): Combatant[] {
  let ids: string[]

  if (target === 'self') {
    ids = [caster.id]
  } else if (target === 'all-enemies') {
    ids = combatants
      .filter((candidate) => isAlive(candidate) && isEnemyOf(caster, candidate))
      .map((candidate) => candidate.id)
  } else {
    ids = [...new Set(requestedIds)]
  }

  if (ids.length === 0) {
    throw new Error(`Нет целей для заклинания «${spellName}».`)
  }

  return ids.map((id) => findCombatant(combatants, id))
}

function isEnemyOf(caster: Combatant, candidate: Combatant): boolean {
  if (candidate.id === caster.id) {
    return false
  }
  return caster.kind === 'enemy' ? candidate.kind !== 'enemy' : candidate.kind === 'enemy'
}

function findCombatant(combatants: readonly Combatant[], id: string): Combatant {
  const combatant = combatants.find((candidate) => candidate.id === id)
  if (combatant === undefined) {
    throw new Error(`Участник боя не найден: ${id}.`)
  }
  return combatant
}

function targetSheetFor(
  target: Combatant,
  sheets: Readonly<Record<string, CharacterSheet | undefined>>
): CharacterSheet | undefined {
  const direct = sheets[target.id]
  if (direct !== undefined) {
    return direct
  }
  return target.characterId === undefined ? undefined : sheets[target.characterId]
}

function isAlive(combatant: Combatant): boolean {
  return combatant.hp.current > 0
}

/** Temporary HP absorbs damage first; current HP never drops below zero. */
function applyDamage(target: Combatant, amount: number): Combatant {
  const damage = Math.max(0, Math.floor(amount))
  if (damage === 0) {
    return target
  }

  const absorbed = Math.min(target.hp.temp, damage)
  const current = Math.max(0, target.hp.current - (damage - absorbed))
  const conditions = [...target.conditions]

  if (current === 0) {
    const defeated = target.kind === 'enemy' ? 'dead' : 'unconscious'
    if (!conditions.includes(defeated)) {
      conditions.push(defeated)
    }
  }

  return {
    ...target,
    hp: {
      current,
      max: target.hp.max,
      temp: target.hp.temp - absorbed
    },
    conditions,
    isActive: current > 0 ? target.isActive : false
  }
}

/**
 * Restores hit points up to the maximum, leaves temporary HP untouched, and
 * removes `unconscious` once the target is back above 0 HP. `dead` is never
 * removed by healing.
 */
function applyHealing(
  target: Combatant,
  amount: number
): { combatant: Combatant; healed: number } {
  const requested = Math.max(0, Math.floor(amount))
  const current = Math.min(target.hp.max, target.hp.current + requested)
  const healed = Math.max(0, current - target.hp.current)
  const conditions =
    current > 0
      ? target.conditions.filter((condition) => condition !== 'unconscious')
      : [...target.conditions]

  return {
    combatant: current > 0
      ? {
          ...clearDeathSaves(target),
          hp: {
            ...target.hp,
            current
          },
          conditions
        }
      : {
          ...target,
          hp: {
            ...target.hp,
            current
          },
          conditions
        },
    healed
  }
}

interface DamageConcentrationResolution {
  combatants: Combatant[]
  logs: string[]
}

/**
 * Writes the damaged target into the combatant list and, when it was
 * concentrating, resolves the CON save against `max(10, damage / 2)`.
 *
 * A broken concentration also removes every condition the lost spell applied
 * (tracked by `conditionSources`). The input list is never mutated.
 */
function applyDamageAndCheckConcentration(
  combat: CombatState,
  combatants: readonly Combatant[],
  target: Combatant,
  damage: number,
  targetSheets: Readonly<Record<string, CharacterSheet | undefined>>,
  rng: Rng
): DamageConcentrationResolution {
  // Hypnotic Pattern and similar effects end when the creature takes damage.
  const damagedTarget =
    damage > 0 && target.conditions.includes('incapacitated')
      ? removeCondition(target, 'incapacitated')
      : target
  let nextCombatants = replaceCombatant(combatants, damagedTarget)

  if (damage <= 0 || damagedTarget.concentrationSpellId === undefined) {
    return { combatants: nextCombatants, logs: [] }
  }

  const sheet = targetSheetFor(damagedTarget, targetSheets)
  const saveBonus = sheet === undefined ? 0 : savingThrowBonusFromSheet(sheet, 'con')
  const check = checkConcentration({
    combatant: damagedTarget,
    damage,
    saveBonus,
    rng
  })
  nextCombatants = replaceCombatant(nextCombatants, check.combatant)

  if (check.broken) {
    if (check.previousSpellId !== undefined) {
      nextCombatants = removeConditionsBySource(
        { ...combat, combatants: nextCombatants },
        check.previousSpellId
      ).combatants
    }
    return {
      combatants: nextCombatants,
      logs: [
        check.dc === 0
          ? `Концентрация прервана: ${target.name} потерял сознание.`
          : `Концентрация прервана: ${target.name} — ` +
            `спасбросок CON ${check.total} против DC ${check.dc}.`
      ]
    }
  }

  return {
    combatants: nextCombatants,
    logs: [
      `Концентрация сохранена: ${target.name} — ` +
        `спасбросок CON ${check.total} против DC ${check.dc}.`
    ]
  }
}

/** Rounds a spell's condition lasts; `undefined` means no timed expiry. */
function conditionRoundsFor(duration: SpellEffect['conditionDuration']): number | undefined {
  switch (duration) {
    case 'turn':
    case 'round':
      return 1
    case 'minute':
      return 10
    case 'until-save':
    case undefined:
      return undefined
    default:
      return undefined
  }
}

function spellConditionOptions(
  spell: Spell,
  effect: SpellEffect
): { rounds: number | undefined; sourceSpellId: string } {
  return {
    rounds: conditionRoundsFor(effect.conditionDuration),
    sourceSpellId: spell.id
  }
}

function replaceCombatant(
  combatants: readonly Combatant[],
  next: Combatant
): Combatant[] {
  return combatants.map((candidate) => (candidate.id === next.id ? next : candidate))
}

/** Adds `upcastDice` once per slot level above the spell's base level. */
function scaleDiceExpression(
  expression: string,
  upcastDice: string | undefined,
  baseLevel: number,
  slotLevel: number
): string {
  const levels = Math.max(0, slotLevel - baseLevel)
  if (levels === 0 || upcastDice === undefined) {
    return expression
  }

  try {
    const base = parseDiceExpression(expression)
    const extra = parseDiceExpression(upcastDice)
    if (base.sides !== extra.sides) {
      return expression
    }

    const count = base.count + extra.count * levels
    const modifier = base.modifier + extra.modifier * levels
    const modifierText =
      modifier === 0 ? '' : modifier > 0 ? `+${modifier}` : `${modifier}`
    return `${count}d${base.sides}${modifierText}`
  } catch (error) {
    throw diceError(expression, error)
  }
}

/** `1d8+3` becomes `2d8+3` for a critical hit; the modifier is applied once. */
function doubleDiceExpression(expression: string): string {
  try {
    const parsed = parseDiceExpression(expression)
    const modifier =
      parsed.modifier === 0
        ? ''
        : parsed.modifier > 0
          ? `+${parsed.modifier}`
          : `${parsed.modifier}`
    return `${parsed.count * 2}d${parsed.sides}${modifier}`
  } catch (error) {
    throw diceError(expression, error)
  }
}

function rollExpression(expression: string, rng: Rng): number {
  try {
    return rollDice({ expression, mode: 'normal' }, rng).total
  } catch (error) {
    throw diceError(expression, error)
  }
}

function diceError(expression: string, error: unknown): Error {
  const details = error instanceof Error ? error.message : String(error)
  return new Error(`Не удалось рассчитать «${expression}»: ${details}`)
}
