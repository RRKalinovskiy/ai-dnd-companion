import type {
  CharacterSheet,
  Combatant,
  CombatState,
  GameIntent,
  GameSnapshot,
  Spell,
  SpellEffect
} from '../shared/contracts'
import { GameIntentSchema } from '../shared/contracts'
import { localizedName } from '../i18n/contentRu'
import { endCombat, isAlive } from './combat'
import {
  controlSpellAsSpell,
  controlSpellOverride,
  controlSpellSaveDc,
  isHostileTo,
  resolveControlSpell
} from './combatControl'
import { hasIncapacitatingCondition, removeConditionsBySource } from './conditions'
import { spendAction, spendBonusAction } from './economy'
import type { Rng } from './rng'
import { resolveSpellEffect } from './spellEffects'

/**
 * Spellcasting entry point for the D&D 5e 2014 vertical slice.
 *
 * `applySpellCast` owns everything that happens before and after the spell
 * effect itself: intent validation, action economy, spell slots, concentration
 * and syncing the resulting combat state back to the character sheets. The
 * actual attack/save/heal/condition math lives in `./spellEffects`.
 *
 * The function is pure: neither the snapshot nor the intent is mutated.
 */

type SpellCastIntent = Extract<GameIntent, { type: 'spell.cast' }>

/** Sheets used by saving throws; enemies without a sheet are left undefined. */
type TargetSheets = Record<string, CharacterSheet | undefined>

/** Russian display name for logs and errors; untranslated homebrew falls back to its id. */
function spellLabel(spell: Spell): string {
  const fallback = /[А-Яа-яЁё]/.test(spell.name) ? spell.name : spell.id
  return localizedName('spell', spell.id, fallback)
}

export function applySpellCast(
  snapshot: GameSnapshot,
  intent: SpellCastIntent,
  rng: Rng = Math.random
): GameSnapshot {
  const cast = parseSpellCastIntent(intent)
  const combat = requireActiveCombat(snapshot)

  const actor = findCombatant(combat, cast.actorId)
  if (!isAlive(actor)) {
    throw new Error(`${actor.name} не может действовать: у него 0 HP.`)
  }
  if (hasIncapacitatingCondition(actor.conditions)) {
    throw new Error(`${actor.name} недееспособен и не может кастовать.`)
  }
  if (!actor.isActive) {
    throw new Error(`Сейчас не ход ${actor.name}.`)
  }

  const control = controlSpellOverride(cast.spellId)
  const casterSheet = findSheetForCombatant(snapshot, actor)
  if (casterSheet === undefined && (actor.kind !== 'enemy' || control === undefined)) {
    throw new Error(
      `У ${actor.name} нет листа персонажа — заклинания доступны только игроку и компаньонам.`
    )
  }

  // Enemy casters have no sheet. Control overrides carry enough metadata to
  // resolve their charm/dominate cast with the demo fallback DC of 13.
  const spell =
    casterSheet === undefined
      ? control === undefined
        ? undefined
        : controlSpellAsSpell(control)
      : casterSheet.spells.find((candidate) => candidate.id === cast.spellId)
  if (spell === undefined) {
    throw new Error(
      `Заклинание не найдено в листе ${casterSheet?.name ?? actor.name}: ${cast.spellId}.`
    )
  }
  if (casterSheet !== undefined) {
    assertSpellPrepared(casterSheet, spell, actor.name)
  }

  const spentEconomy = spendCastingCost(actor, spell)
  const slotSpend =
    casterSheet === undefined
      ? { sheet: undefined, slotLevel: 0 }
      : spendSpellSlot(casterSheet, spell, cast.slotLevel)
  const casterSheetAfterSlot = slotSpend.sheet
  const slotLevel = slotSpend.slotLevel

  const previousConcentration = actor.concentrationSpellId
  const concentrationRequired =
    control === undefined ? spell.concentration : control.concentration
  const concentration = applyConcentration(actor, casterSheet, {
    ...spell,
    concentration: concentrationRequired
  })
  // A non-concentration spell must not clear the effects of an existing
  // concentration. Only a new concentration spell replaces the old effects.
  const workingCombat =
    concentrationRequired && previousConcentration !== undefined
      ? clearConcentrationConditions(cloneCombat(combat), previousConcentration)
      : cloneCombat(combat)
  const updatedActor: Combatant = {
    ...findCombatant(workingCombat, actor.id),
    economy: spentEconomy
  }
  if (concentration.spellId !== undefined) {
    updatedActor.concentrationSpellId = concentration.spellId
  }

  const combatWithActor: CombatState = {
    ...workingCombat,
    combatants: workingCombat.combatants.map((combatant) =>
      combatant.id === updatedActor.id ? updatedActor : combatant
    )
  }

  const log = [
    casterSheet === undefined
      ? `${actor.name} применяет «${spellLabel(spell)}» (врождённая магия).`
      : castLogLine(actor, spell, slotLevel),
    ...concentration.logs
  ]

  const targetIds = resolveTargetIds(combatWithActor, actor, spell, cast.targetIds)
  const targetSheets = buildTargetSheets(
    snapshot,
    combatWithActor,
    actor.id,
    casterSheetAfterSlot
  )

  let resolvedCombat = combatWithActor
  const effect = spell.effect
  if (control !== undefined) {
    if (targetIds.length !== 1) {
      throw new Error(`Заклинание «${spellLabel(spell)}» требует ровно одну цель.`)
    }
    const targetId = targetIds[0]
    if (targetId === undefined) {
      throw new Error(`Заклинание «${spellLabel(spell)}» требует ровно одну цель.`)
    }
    const resolution = resolveControlSpell({
      combat: combatWithActor,
      caster: updatedActor,
      override: control,
      targetId,
      dc: controlSpellSaveDc(casterSheet, updatedActor.spellSaveDc),
      targetSheets,
      rng
    })
    resolvedCombat = resolution.combat
    log.push(...resolution.logs)
    if (!resolution.applied && control.concentration) {
      // The target resisted; there is nothing to concentrate on.
      resolvedCombat = clearCasterConcentration(
        resolvedCombat,
        updatedActor.id,
        control.spellId
      )
      log.push(
        `Концентрация на «${spellLabel(spell)}» не требуется: цель успешно сопротивлялась.`
      )
    }
  } else if (effect === undefined) {
    log.push(
      `«${spellLabel(spell)}»: эффект не автоматизирован — слот и действие потрачены, механику разрешите вручную.`
    )
  } else if (effect.automation !== 'full') {
    log.push(
      `«${spellLabel(spell)}»: автоматизация «${effect.automation}» — слот и действие потрачены, эффект ведётся вручную.`
    )
  } else {
    const resolution = resolveSpellEffect({
      combat: combatWithActor,
      caster: updatedActor,
      casterSheet: casterSheetAfterSlot,
      spell,
      effect,
      targetIds,
      slotLevel,
      mode: cast.mode,
      rng,
      targetSheets
    })
    resolvedCombat = resolution.combat
    log.push(...resolution.logs)
  }

  const finalCombat = settleCombat({
    ...resolvedCombat,
    log: [...resolvedCombat.log, ...log]
  })

  return syncSnapshot(
    snapshot,
    finalCombat,
    actor,
    casterSheetAfterSlot ?? snapshot.character
  )
}

function parseSpellCastIntent(intent: SpellCastIntent): SpellCastIntent {
  const parsed = GameIntentSchema.safeParse(intent)
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'intent'}: ${issue.message}`)
      .join('; ')
    throw new Error(`Некорректный интент spell.cast: ${details}.`)
  }
  if (parsed.data.type !== 'spell.cast') {
    throw new Error('Ожидался интент spell.cast.')
  }
  return parsed.data
}

function requireActiveCombat(snapshot: GameSnapshot): CombatState {
  if (snapshot.combat === null) {
    throw new Error('Бой не начат.')
  }
  if (snapshot.combat.status === 'ended') {
    throw new Error('Бой уже завершён.')
  }
  if (snapshot.combat.status !== 'active') {
    throw new Error('Бой ещё не начался.')
  }
  return snapshot.combat
}

function findCombatant(combat: CombatState, id: string): Combatant {
  const combatant = combat.combatants.find((candidate) => candidate.id === id)
  if (combatant === undefined) {
    throw new Error(`Участник боя не найден: ${id}.`)
  }
  return combatant
}

/**
 * Enforces the prepared/known spell list before any resource is spent.
 *
 * - Legacy sheets created before `preparedSpellIds` existed have the field
 *   absent and keep the old allow-all behaviour.
 * - New sheets always carry the field (the builder fills it), including the
 *   selected cantrips: cantrips are known spells and must be listed too, even
 *   though casting them costs no slot.
 */
function assertSpellPrepared(sheet: CharacterSheet, spell: Spell, casterName: string): void {
  const preparedSpellIds = sheet.preparedSpellIds
  if (preparedSpellIds === undefined) {
    return
  }
  if (!preparedSpellIds.includes(spell.id)) {
    throw new Error(`Заклинание «${spellLabel(spell)}» не подготовлено или неизвестно ${casterName}.`)
  }
}

function isBonusActionSpell(spell: Spell): boolean {
  return /\bbonus\s+action\b/i.test(spell.castingTime)
}

function spendCastingCost(actor: Combatant, spell: Spell): Combatant['economy'] {
  const economy = actor.economy
  const castsLeveledSpell = spell.level > 0

  if (isBonusActionSpell(spell)) {
    if (economy.bonusActionUsed) {
      throw new Error(`${actor.name} уже использовал бонусное действие в этом ходу.`)
    }
    if (economy.leveledSpellCast) {
      throw new Error(
        `${actor.name} уже кастовал заклинание 1-го уровня или выше в этом ходу — после него нельзя кастовать бонусное заклинание.`
      )
    }
    return {
      ...spendBonusAction(economy),
      bonusActionSpellCast: true,
      leveledSpellCast: economy.leveledSpellCast || castsLeveledSpell
    }
  }

  if (economy.actionUsed) {
    throw new Error(`${actor.name} уже использовал действие в этом ходу.`)
  }
  if (economy.bonusActionSpellCast && castsLeveledSpell) {
    throw new Error(
      `${actor.name}: после бонусного заклинания можно кастовать только заговор с временем каста «1 действие».`
    )
  }
  return {
    ...spendAction(economy),
    leveledSpellCast: economy.leveledSpellCast || castsLeveledSpell
  }
}

interface SlotSpend {
  sheet: CharacterSheet
  slotLevel: number
}

function spendSpellSlot(
  sheet: CharacterSheet,
  spell: Spell,
  requestedSlotLevel: number | undefined
): SlotSpend {
  if (spell.level === 0) {
    // Cantrips are cast at their own level and never consume a slot.
    return { sheet, slotLevel: 0 }
  }

  const slotLevel = requestedSlotLevel ?? spell.level
  if (!Number.isInteger(slotLevel) || slotLevel < 1 || slotLevel > 9) {
    throw new Error(`Недопустимый уровень ячейки заклинания: ${slotLevel}.`)
  }
  if (slotLevel < spell.level) {
    throw new Error(
      `Ячейка ${slotLevel}-го уровня ниже уровня заклинания «${spellLabel(spell)}» (${spell.level}).`
    )
  }

  const key = String(slotLevel)
  const slot = sheet.spellSlots[key]
  if (slot === undefined) {
    throw new Error(`У ${sheet.name} нет ячеек ${slotLevel}-го уровня.`)
  }
  if (slot.used >= slot.max) {
    throw new Error(`У ${sheet.name} нет свободной ячейки ${slotLevel}-го уровня.`)
  }

  return {
    sheet: {
      ...sheet,
      spellSlots: {
        ...sheet.spellSlots,
        [key]: { ...slot, used: slot.used + 1 }
      }
    },
    slotLevel
  }
}

interface ConcentrationResult {
  /** The spell the caster concentrates on after this cast, if any. */
  spellId: string | undefined
  logs: string[]
}

function applyConcentration(
  actor: Combatant,
  sheet: CharacterSheet | undefined,
  spell: Spell
): ConcentrationResult {
  if (!spell.concentration) {
    // A non-concentration spell never breaks an existing concentration.
    return { spellId: actor.concentrationSpellId, logs: [] }
  }

  const logs: string[] = []
  const previousId = actor.concentrationSpellId
  if (previousId !== undefined && previousId !== spell.id) {
    const previousSpell = sheet?.spells.find((candidate) => candidate.id === previousId)
    const previousName =
      previousSpell === undefined
        ? localizedName('spell', previousId, previousId)
        : spellLabel(previousSpell)
    logs.push(`${actor.name} прерывает концентрацию на «${previousName}».`)
  }
  logs.push(`${actor.name} концентрируется на «${spellLabel(spell)}».`)

  return { spellId: spell.id, logs }
}

/**
 * Removes conditions whose source is the concentration spell being replaced.
 *
 * Uses the effect-source model from `./conditions`; the caster simply has
 * nothing to clean up when no previous concentration is recorded.
 */
function clearConcentrationConditions(
  combat: CombatState,
  previousSpellId: string | undefined
): CombatState {
  if (previousSpellId === undefined) {
    return combat
  }
  return removeConditionsBySource(combat, previousSpellId)
}

/** Drops a concentration marker only when it still points at this spell. */
function clearCasterConcentration(
  combat: CombatState,
  casterId: string,
  spellId: string
): CombatState {
  return {
    ...combat,
    combatants: combat.combatants.map((combatant) => {
      if (combatant.id !== casterId || combatant.concentrationSpellId !== spellId) {
        return combatant
      }
      const rest: Combatant = { ...combatant }
      delete rest.concentrationSpellId
      return rest
    })
  }
}

function castLogLine(actor: Combatant, spell: Spell, slotLevel: number): string {
  const cost = spell.level === 0 ? 'заговор' : `ячейка ${slotLevel}-го уровня`
  return `${actor.name} применяет «${spellLabel(spell)}» (${cost}).`
}

function resolveTargetIds(
  combat: CombatState,
  actor: Combatant,
  spell: Spell,
  requestedIds: string[]
): string[] {
  const effect = spell.effect
  let targetIds: string[]

  if (effect === undefined) {
    // Guided/reference spells without structured effects accept the caller's
    // targets as long as they exist in the combat.
    targetIds = uniqueIds(requestedIds)
  } else if (effect.target === 'self') {
    targetIds = [actor.id]
  } else if (effect.target === 'all-enemies') {
    targetIds = combat.combatants
      .filter((combatant) => isAlive(combatant) && isHostileTo(actor, combatant))
      .map((combatant) => combatant.id)
    if (targetIds.length === 0) {
      throw new Error(`Нет живых врагов для заклинания «${spellLabel(spell)}».`)
    }
  } else {
    if (requestedIds.length !== 1) {
      throw new Error(`Заклинание «${spellLabel(spell)}» требует ровно одну цель.`)
    }
    const onlyTarget = requestedIds[0]
    targetIds = onlyTarget === undefined ? [] : [onlyTarget]
  }

  if (effect !== undefined && effect.kind === 'heal' && effect.target === 'all-enemies') {
    throw new Error(`Заклинание «${spellLabel(spell)}» не может лечить всех врагов.`)
  }

  for (const targetId of targetIds) {
    findCombatant(combat, targetId)
  }

  if (effect !== undefined && effect.automation === 'full') {
    validateEffectTargets(combat, effect, targetIds, spell)
  }

  return targetIds
}

function validateEffectTargets(
  combat: CombatState,
  effect: SpellEffect,
  targetIds: string[],
  spell: Spell
): void {
  for (const targetId of targetIds) {
    const target = findCombatant(combat, targetId)

    if (effect.kind === 'heal') {
      if (target.kind === 'enemy') {
        throw new Error(`Заклинание «${spellLabel(spell)}» лечит союзников, а не врагов.`)
      }
      // 5e 2014: Healing Word/Cure Wounds can bring an unconscious ally back
      // from 0 HP. Only a dead creature is a valid refusal.
      if (target.conditions.includes('dead')) {
        throw new Error(`${target.name} уже мёртв — лечение не сработает.`)
      }
      continue
    }

    if (effect.kind === 'attack' || effect.kind === 'save' || effect.kind === 'condition') {
      if (target.kind !== 'enemy') {
        throw new Error(`Заклинание «${spellLabel(spell)}» должно выбирать целью врага.`)
      }
      if (!isAlive(target)) {
        throw new Error(`${target.name} уже повержен.`)
      }
    }
  }
}

function uniqueIds(ids: string[]): string[] {
  const seen = new Set<string>()
  const unique: string[] = []
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id)
      unique.push(id)
    }
  }
  return unique
}

/**
 * Builds the sheet lookup used by saving throws. Only the party has sheets;
 * enemies are explicitly mapped to `undefined` so the resolver uses a +0 save
 * bonus instead of treating them as unknown targets.
 */
function buildTargetSheets(
  snapshot: GameSnapshot,
  combat: CombatState,
  casterId: string,
  casterSheet: CharacterSheet | undefined
): TargetSheets {
  const sheets: TargetSheets = {}

  for (const combatant of combat.combatants) {
    if (combatant.kind === 'enemy') {
      // Enemies have no sheet; saving throws for them use a +0 bonus.
      sheets[combatant.id] = undefined
      continue
    }

    const sheet =
      combatant.id === casterId
        ? casterSheet
        : findSheetForCombatant(snapshot, combatant)

    sheets[combatant.id] = sheet
    if (combatant.characterId !== undefined) {
      sheets[combatant.characterId] = sheet
    }
  }

  return sheets
}

function cloneCombat(combat: CombatState): CombatState {
  return {
    ...combat,
    combatants: combat.combatants.map((combatant) => ({
      ...combatant,
      hp: { ...combatant.hp },
      conditions: [...combatant.conditions],
      economy: { ...combatant.economy },
      ...(combatant.conditionTimers === undefined
        ? {}
        : { conditionTimers: { ...combatant.conditionTimers } }),
      ...(combatant.conditionSources === undefined
        ? {}
        : { conditionSources: { ...combatant.conditionSources } }),
      ...(combatant.conditionCasterIds === undefined
        ? {}
        : { conditionCasterIds: { ...combatant.conditionCasterIds } })
    })),
    log: [...combat.log]
  }
}

function settleCombat(combat: CombatState): CombatState {
  if (combat.status !== 'active') {
    return combat
  }

  const livingEnemies = combat.combatants.filter(
    (combatant) => combatant.kind === 'enemy' && isAlive(combatant)
  ).length
  const livingParty = combat.combatants.filter(
    (combatant) => combatant.kind !== 'enemy' && isAlive(combatant)
  ).length

  if (livingEnemies > 0 && livingParty > 0) {
    return combat
  }
  return endCombat(combat)
}

function syncSnapshot(
  snapshot: GameSnapshot,
  combat: CombatState,
  actor: Combatant,
  casterSheet: CharacterSheet
): GameSnapshot {
  const isActorPlayer = actor.kind === 'player'

  return {
    ...snapshot,
    character: syncSheet(
      isActorPlayer ? casterSheet : snapshot.character,
      findBySheet(combat, snapshot.character.id)
    ),
    companions: snapshot.companions.map((companion) => {
      const isActorCompanion =
        actor.kind === 'companion' &&
        (companion.sheet.id === actor.id ||
          companion.sheet.id === actor.characterId ||
          companion.profile.characterId === actor.id ||
          companion.profile.characterId === actor.characterId)

      return {
        ...companion,
        sheet: syncSheet(
          isActorCompanion ? casterSheet : companion.sheet,
          findBySheet(combat, companion.sheet.id) ??
            findCombatantOrUndefined(combat, companion.profile.characterId)
        )
      }
    }),
    combat
  }
}

function findBySheet(combat: CombatState, sheetId: string): Combatant | undefined {
  return combat.combatants.find(
    (combatant) => combatant.id === sheetId || combatant.characterId === sheetId
  )
}

function findCombatantOrUndefined(
  combat: CombatState,
  id: string | undefined
): Combatant | undefined {
  if (id === undefined) {
    return undefined
  }
  return combat.combatants.find((combatant) => combatant.id === id)
}

function syncSheet(sheet: CharacterSheet, combatant: Combatant | undefined): CharacterSheet {
  if (combatant === undefined) {
    return sheet
  }

  return {
    ...sheet,
    hp: {
      current: combatant.hp.current,
      max: combatant.hp.max,
      temp: combatant.hp.temp
    },
    conditions: [...combatant.conditions]
  }
}

function findSheetForCombatant(
  snapshot: GameSnapshot,
  combatant: Combatant
): CharacterSheet | undefined {
  if (combatant.kind === 'player') {
    return sheetMatchesCombatant(snapshot.character, combatant)
      ? snapshot.character
      : undefined
  }

  if (combatant.kind === 'companion') {
    const companion = snapshot.companions.find(
      (candidate) =>
        sheetMatchesCombatant(candidate.sheet, combatant) ||
        candidate.profile.characterId === combatant.id ||
        candidate.profile.characterId === combatant.characterId
    )
    return companion?.sheet
  }

  return undefined
}

function sheetMatchesCombatant(sheet: CharacterSheet, combatant: Combatant): boolean {
  return sheet.id === combatant.id || sheet.id === combatant.characterId
}
