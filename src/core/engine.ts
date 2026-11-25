import type {
  Ability,
  CharacterSheet,
  CombatEconomy,
  Combatant,
  GameIntent,
  GameSnapshot,
  JournalEntry,
  NpcCard
} from '../shared/contracts'
import type { ServerIntent } from '../shared/director'
import { startEncounterCombat } from '../content/encounters'
import { getEnemyArchetype, enemyArchetypes } from '../content/enemies'
import { abilityModifier } from './abilities'
import { attackBonus as characterAttackBonus, savingThrowBonusFromSheet } from './character'
import { buildCharacter } from './characterBuilder'
import { isAlive, resolveAttack } from './combat'
import { executeEnemyTurn } from './combat/ai'
import {
  attackCombatant,
  beginCombat,
  endCombat as coreEndCombat,
  moveCombatant,
  nextTurn as coreNextTurn
} from './combat/machine'
import { chebyshevDistance } from './combat/geometry'
import { combatantSeedFromSheet } from './combat/seeds'
import type { AttackProfile as CoreAttackProfile } from './combat/types'
import { chooseCompanionSpell } from './companionAi'
import { hasIncapacitatingCondition } from './conditions'
import { isDyingCombatant, normalizeDeathSaves, rollDeathSave } from './deathSaves'
import { rollDice } from './dice'
import { emptyEconomy, maxAttacksPerAction, spendAttack } from './economy'
import { computeArmorClass } from './equipment'
import { toggleEquippedItem } from './inventory'
import type { Rng } from './rng'
import { applySpellCast } from './spellcasting'

/**
 * The central pure reducer: one intent in, a new snapshot out.
 *
 * Public renderer actions are `GameIntent`; `combat.start` is the one internal
 * `ServerIntent` and is only reachable from the main-process director or the
 * internal test harness. The function never mutates the incoming snapshot or
 * the intent. Production callers use `Math.random`; tests and replays pass a
 * seeded RNG from `./rng`. Expected failures are thrown as `Error` with a
 * human-readable Russian message; the Electron main process converts them into
 * `{ ok: false }`.
 */

/** Fallback used only when a combatant has no sheet or weapon data. */
export const DEFAULT_ATTACK_BONUS = 5

/** Fallback used only when a combatant has no sheet or weapon data. */
export const DEFAULT_DAMAGE_EXPRESSION = '1d8+3'

type AttackProfile = CoreAttackProfile

const ENEMY_ATTACK_PROFILES: Record<string, AttackProfile> = {
  'goblin-1': { attackBonus: 4, damageExpression: '1d6+2' },
  'goblin-2': { attackBonus: 4, damageExpression: '1d6+2' },
  'hobgoblin-1': { attackBonus: 3, damageExpression: '1d8+1' }
}

/** Authored encounter id used by fixtures and the AI director tests. */
export const GOBLIN_AMBUSH_ENCOUNTER_ID = 'goblin-ambush'

/** Safety valve for the deterministic non-player turn loop. */
const MAX_AUTO_TURNS = 200

export function reduceGameIntent(
  snapshot: GameSnapshot,
  intent: GameIntent | ServerIntent,
  rng: Rng = Math.random
): GameSnapshot {
  switch (intent.type) {
    case 'dice.roll': {
      const result = rollDiceSafely(intent.request.expression, intent.request, rng)
      return {
        ...snapshot,
        diceHistory: [...snapshot.diceHistory, result]
      }
    }

    case 'journal.add': {
      const entry: JournalEntry = {
        id: createId('journal'),
        title: intent.entry.title,
        body: intent.entry.body,
        important: intent.entry.important,
        tags: [...intent.entry.tags],
        sessionId: intent.entry.sessionId ?? snapshot.sessionId,
        createdAt: new Date().toISOString()
      }
      return {
        ...snapshot,
        journal: [...snapshot.journal, entry]
      }
    }

    case 'journal.toggle-important': {
      const index = snapshot.journal.findIndex((entry) => entry.id === intent.id)
      if (index === -1) {
        throw new Error(`Запись журнала не найдена: ${intent.id}.`)
      }
      const journal = snapshot.journal.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, important: !entry.important } : entry
      )
      return { ...snapshot, journal }
    }

    case 'journal.delete': {
      const index = snapshot.journal.findIndex((entry) => entry.id === intent.id)
      if (index === -1) {
        throw new Error(`Запись журнала не найдена: ${intent.id}.`)
      }
      return {
        ...snapshot,
        journal: snapshot.journal.filter((entry) => entry.id !== intent.id)
      }
    }

    case 'npc.upsert': {
      const name = normalizeNpcNameDisplay(intent.npc.name)
      if (name === '') {
        throw new Error('Имя NPC не может быть пустым.')
      }

      const explicitId = intent.npc.id
      const byId =
        explicitId === undefined
          ? -1
          : snapshot.npcs.findIndex((npc) => npc.id === explicitId)
      const normalizedName = normalizeNpcName(name)
      const byName = snapshot.npcs.findIndex(
        (npc) => normalizeNpcName(npc.name) === normalizedName
      )
      const index = byId >= 0 ? byId : byName
      const existing = index >= 0 ? snapshot.npcs[index] : undefined

      const card: NpcCard = {
        id: existing?.id ?? explicitId ?? createId('npc'),
        name,
        role: intent.npc.role,
        faction: intent.npc.faction,
        location: intent.npc.location,
        attitude: existing?.attitude ?? 0,
        goals: [...intent.npc.goals],
        fears: [...intent.npc.fears],
        notes: intent.npc.notes
      }
      const lastSeen = intent.npc.lastSeen ?? existing?.lastSeen
      if (lastSeen !== undefined) {
        card.lastSeen = lastSeen
      }

      const npcs = existing === undefined
        ? [...snapshot.npcs, card]
        : snapshot.npcs.map((npc, npcIndex) => (npcIndex === index ? card : npc))

      return { ...snapshot, npcs }
    }

    case 'combat.start': {
      if (snapshot.combat !== null && snapshot.combat.status !== 'ended') {
        throw new Error('Бой уже идёт. Сначала завершите текущий бой.')
      }
      // Internal-only AI/test path: authored content builds a `setup` combat,
      // and the player confirms it with `combat.begin`. The public renderer
      // has no `combat.start` intent.
      return syncCombatToSheets(
        snapshot,
        startEncounterCombat(intent.encounterId, partyCombatantSeeds(snapshot))
      )
    }

    case 'combat.begin': {
      const combat = requireCombat(snapshot)
      const begun = beginCombat(combat, rng)
      // Initiative can put an enemy or companion first. Resolve scripted turns
      // immediately so the window never opens on a non-player turn.
      return runNonPlayerTurns(syncCombatToSheets(snapshot, begun), rng)
    }

    case 'combat.move': {
      const combat = requireCombat(snapshot)
      const moved = moveCombatant({
        combat,
        combatantId: intent.combatantId,
        to: { ...intent.to },
        ...(intent.path === undefined ? {} : { path: intent.path.map((cell) => ({ ...cell })) })
      })
      return syncCombatToSheets(snapshot, moved)
    }

    case 'combat.attack': {
      const combat = requireCombat(snapshot)
      const actor = findCombatant(combat, intent.actorId)
      const target = findCombatant(combat, intent.targetId)
      const mode =
        intent.mode ??
        (target.conditions.includes('faerie-fired') ? 'advantage' : undefined)
      const profile = attackProfileFor(
        snapshot,
        combat,
        actor.id,
        intent.weaponId
      )
      // `attackCombatant` owns the attack budget (including Extra Attack),
      // range check, d20/AC math, HP, concentration and boss phase.
      const resolution = attackCombatant({
        combat,
        actorId: actor.id,
        targetId: target.id,
        profile,
        maxAttacks: maxAttacksPerAction(findSheetForCombatant(snapshot, actor)),
        targetConcentrationSaveBonus: concentrationSaveBonusFor(snapshot, target),
        ...(mode === undefined ? {} : { mode }),
        rng
      })
      return syncCombatToSheets(snapshot, resolution.combat)
    }

    case 'combat.next-turn': {
      const combat = requireCombat(snapshot)
      if (combat.status !== 'active') {
        // Reuse the core error for ended/setup states.
        coreNextTurn(combat)
        return snapshot
      }

      const active = combat.combatants.find((combatant) => combatant.isActive)
      let advanced = combat
      if (active === undefined || (active.kind === 'player' && isAlive(active))) {
        // Timed conditions tick inside nextTurn on the round boundary. A dying
        // player is left active so `runNonPlayerTurns` resolves the death save
        // at the start of that turn.
        advanced = coreNextTurn(combat)
      }
      return runNonPlayerTurns(syncCombatToSheets(snapshot, advanced), rng)
    }

    case 'spell.cast': {
      // Spell slots, concentration, targeting, and effects live in Group 2's
      // spellcasting module; the reducer only forwards the intent.
      return applySpellCast(snapshot, intent, rng)
    }

    case 'combat.end': {
      const combat = requireCombat(snapshot)
      // Explicit close only. It never deletes a combat or ends a campaign.
      return syncCombatToSheets(snapshot, coreEndCombat(combat))
    }

    case 'character.create': {
      if (snapshot.combat !== null && snapshot.combat.status === 'active') {
        throw new Error('Завершите текущий бой перед созданием нового персонажа.')
      }
      // The builder owns validation and sheet assembly (single class, HP, AC,
      // features, slots); the reducer only swaps the player's character sheet.
      return { ...snapshot, character: buildCharacter(intent.build) }
    }

    case 'inventory.toggle-equip': {
      const inventory = toggleEquippedItem(snapshot.character.inventory, intent.itemId)
      const character: CharacterSheet = { ...snapshot.character, inventory }

      // Armor, shields and class formulas all flow through one canonical
      // calculation, so the stored AC never drifts after equipping.
      return {
        ...snapshot,
        character: {
          ...character,
          ac: computeArmorClass(character, inventory)
        }
      }
    }

    // Trade is a host service, not a pure rules reducer: it owns the merchant
    // runtime, wallet/inventory mutation, quotes and the ledger. GameService
    // intercepts these intents before calling this function.
    case 'trade.open':
    case 'trade.quote':
    case 'trade.commit':
    case 'trade.close':
      throw new Error('Торговые операции выполняются торговым сервисом хоста.')

    default:
      return assertNever(intent)
  }
}

/**
 * Deterministic host loop for scripted turns.
 *
 * The player always sees a player turn: after `combat.begin`/`combat.next-turn`
 * every active enemy or companion is resolved through the same public core
 * functions a manual action would use, then the turn passes. The loop stops on
 * the next player turn or when the combat ends, so `CombatWindow` can never
 * stick on an enemy turn. Randomness comes only from the injected seeded `Rng`.
 */
function runNonPlayerTurns(snapshot: GameSnapshot, rng: Rng): GameSnapshot {
  let current = snapshot

  for (let guard = 0; guard < MAX_AUTO_TURNS; guard += 1) {
    const combat = current.combat
    if (combat === null || combat.status !== 'active') {
      return current
    }
    if (!hasLivingSide(combat, 'enemy') || !hasLivingOrDyingParty(combat)) {
      // A restored or manually edited state can miss one side. Close it instead
      // of looping scripted turns forever.
      return syncCombatToSheets(current, coreEndCombat(combat))
    }

    const active = combat.combatants.find((combatant) => combatant.isActive)
    if (active === undefined) {
      return current
    }
    if (active.kind === 'player' && isAlive(active)) {
      return current
    }

    // A dying hero still takes a turn: roll the death save automatically, then
    // pass the turn unless a natural 20 brought the hero back.
    if (
      active.kind === 'player' &&
      combat.deathSavesEnabled &&
      isDyingCombatant(active)
    ) {
      const save = rollDeathSave(combat, active.id, rng)
      current = syncCombatToSheets(current, save.combat)
      if (save.combat.status !== 'active' || save.revived) {
        return current
      }
      current = syncCombatToSheets(current, coreNextTurn(save.combat))
      continue
    }

    if (!isAlive(active)) {
      current = syncCombatToSheets(current, coreNextTurn(combat))
      continue
    }

    if (hasIncapacitatingCondition(active.conditions)) {
      current = syncCombatToSheets(current, {
        ...combat,
        log: [...combat.log, `${active.name} недееспособен и пропускает ход.`]
      })
    } else if (active.kind === 'enemy') {
      current = resolveEnemyTurn(current, active, rng)
    } else {
      current = resolveCompanionTurn(current, active, rng)
    }

    const afterAction = current.combat
    if (afterAction === null || afterAction.status !== 'active') {
      return current
    }
    current = syncCombatToSheets(current, coreNextTurn(afterAction))
  }

  throw new Error('Автоматические ходы не завершились: проверьте состояние боя.')
}

/**
 * Enemies with an authored archetype use the deterministic core planner. The
 * legacy profile fallback keeps old snapshots playable after the Phase 6 core
 * switch without inventing a second AI.
 */
function resolveEnemyTurn(
  snapshot: GameSnapshot,
  active: Combatant,
  rng: Rng
): GameSnapshot {
  const combat = requireCombat(snapshot)
  const archetype =
    active.archetypeId === undefined ? undefined : enemyArchetypes[active.archetypeId]
  if (archetype === undefined) {
    return autoResolveAttackTurn(snapshot, combat, active, rng)
  }

  return syncCombatToSheets(
    snapshot,
    executeEnemyTurn({
      combat,
      archetypes: enemyArchetypes,
      rng,
      targetConcentrationSaveBonus: (targetId) => {
        const target = combat.combatants.find((candidate) => candidate.id === targetId)
        return target === undefined ? 0 : concentrationSaveBonusFor(snapshot, target)
      }
    })
  )
}

/**
 * Companions ask their AI for a spell first (for example, the cleric healing a
 * wounded ally) and fall back to a weapon attack when no spell is useful.
 * The new core owns attack range/economy; a companion out of reach simply lets
 * the turn pass instead of throwing and stalling the loop.
 */
function resolveCompanionTurn(
  snapshot: GameSnapshot,
  companion: Combatant,
  rng: Rng
): GameSnapshot {
  const choice = chooseCompanionSpell(snapshot, companion.id)
  if (choice !== null) {
    const castSnapshot = applySpellCast(
      snapshot,
      {
        type: 'spell.cast',
        actorId: companion.id,
        spellId: choice.spellId,
        targetIds: [...choice.targetIds],
        slotLevel: choice.slotLevel
      },
      rng
    )
    const castCombat = castSnapshot.combat
    return castCombat === null ? castSnapshot : syncCombatToSheets(castSnapshot, castCombat)
  }

  return autoResolveCompanionAttack(snapshot, companion, rng)
}

function autoResolveCompanionAttack(
  snapshot: GameSnapshot,
  companion: Combatant,
  rng: Rng
): GameSnapshot {
  const combat = requireCombat(snapshot)
  const target = [...combat.combatants]
    .filter((combatant) => combatant.kind === 'enemy' && isAlive(combatant))
    .sort(
      (left, right) => left.hp.current - right.hp.current || left.id.localeCompare(right.id)
    )[0]
  if (target === undefined) {
    return snapshot
  }

  const profile = attackProfileFor(snapshot, combat, companion.id)
  if (!targetWithinReach(combat, companion.id, target.id, profile.reachFeet ?? 5)) {
    return snapshot
  }

  const mode = target.conditions.includes('faerie-fired') ? 'advantage' : undefined
  const resolution = attackCombatant({
    combat,
    actorId: companion.id,
    targetId: target.id,
    profile,
    maxAttacks: maxAttacksPerAction(findSheetForCombatant(snapshot, companion)),
    targetConcentrationSaveBonus: concentrationSaveBonusFor(snapshot, target),
    ...(mode === undefined ? {} : { mode }),
    rng
  })
  return syncCombatToSheets(snapshot, resolution.combat)
}

function hasLivingSide(
  combat: NonNullable<GameSnapshot['combat']>,
  side: 'party' | 'enemy'
): boolean {
  return combat.combatants.some(
    (combatant) =>
      isAlive(combatant) &&
      (side === 'enemy' ? combatant.kind === 'enemy' : combatant.kind !== 'enemy')
  )
}

/**
 * The party is still in the fight while someone is alive or while a hero can
 * still die/stabilize from death saves. Stable and dead heroes do not keep the
 * combat loop alive on their own.
 */
function hasLivingOrDyingParty(combat: NonNullable<GameSnapshot['combat']>): boolean {
  return combat.combatants.some(
    (combatant) =>
      (combatant.kind !== 'enemy' && isAlive(combatant)) ||
      (combat.deathSavesEnabled && isDyingCombatant(combatant))
  )
}

/** Grid reach check used by scripted companion attacks. Legacy states skip it. */
function targetWithinReach(
  combat: NonNullable<GameSnapshot['combat']>,
  actorId: string,
  targetId: string,
  reachFeet: number
): boolean {
  const actorToken = combat.tokens?.find((token) => token.combatantId === actorId)
  const targetToken = combat.tokens?.find((token) => token.combatantId === targetId)
  if (actorToken === undefined || targetToken === undefined) {
    return true
  }
  return chebyshevDistance(actorToken.cell, targetToken.cell) * 5 <= reachFeet
}

/**
 * Legacy fallback for enemies without an authored archetype (old snapshots).
 * Resolves one weapon attack against the living opposite-side member with the
 * fewest HP.
 */
function autoResolveAttackTurn(
  snapshot: GameSnapshot,
  combat: NonNullable<GameSnapshot['combat']>,
  active: Combatant,
  rng: Rng
): GameSnapshot {
  const targets = combat.combatants.filter(
    (combatant) =>
      isAlive(combatant) &&
      (active.kind === 'enemy' ? combatant.kind !== 'enemy' : combatant.kind === 'enemy')
  )
  if (targets.length === 0) {
    return snapshot
  }

  // A pre-spent action (for example from a direct intent) must skip the turn,
  // not throw and block combat.next-turn.
  if (active.economy.actionUsed && active.economy.attacksRemaining === 0) {
    return snapshot
  }

  const target = [...targets].sort(
    (left, right) => left.hp.current - right.hp.current || left.id.localeCompare(right.id)
  )[0]
  if (target === undefined) {
    return snapshot
  }

  const sheet = findSheetForCombatant(snapshot, active)
  const economy = spendAttack(
    active.economy ?? emptyEconomy(),
    maxAttacksPerAction(sheet)
  )
  const combatWithEconomy = withCombatantEconomy(combat, active.id, economy)
  const mode = target.conditions.includes('faerie-fired') ? 'advantage' : undefined
  const profile = attackProfileFor(snapshot, combatWithEconomy, active.id)
  const resolution = resolveAttack({
    combat: combatWithEconomy,
    actorId: active.id,
    targetId: target.id,
    attackBonus: profile.attackBonus,
    damageExpression: profile.damageExpression,
    targetConcentrationSaveBonus: concentrationSaveBonusFor(snapshot, target),
    ...(mode === undefined ? {} : { mode }),
    rng
  })
  return syncCombatToSheets(snapshot, resolution.combat)
}

function normalizeNpcNameDisplay(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

function normalizeNpcName(value: string): string {
  return normalizeNpcNameDisplay(value).toLocaleLowerCase('ru')
}

function attackProfileFor(
  snapshot: GameSnapshot,
  combat: NonNullable<GameSnapshot['combat']>,
  actorId: string,
  weaponId?: string
): AttackProfile {
  const actor = findCombatant(combat, actorId)

  if (actor.kind === 'enemy') {
    const archetype =
      actor.archetypeId === undefined ? undefined : getEnemyArchetype(actor.archetypeId)
    if (archetype !== undefined) {
      return {
        name: archetype.attack.name,
        attackBonus: archetype.attack.attackBonus,
        damageExpression: archetype.attack.damageExpression,
        reachFeet: archetype.attack.reachFeet
      }
    }
    return (
      ENEMY_ATTACK_PROFILES[actor.id] ?? {
        attackBonus: DEFAULT_ATTACK_BONUS,
        damageExpression: DEFAULT_DAMAGE_EXPRESSION
      }
    )
  }

  const sheet = findSheetForCombatant(snapshot, actor)
  if (sheet === undefined) {
    return {
      attackBonus: DEFAULT_ATTACK_BONUS,
      damageExpression: DEFAULT_DAMAGE_EXPRESSION
    }
  }

  const weapon = selectWeapon(sheet, weaponId)
  const ability = weaponAbility(weapon) ?? bestAttackAbility(sheet)
  const damageDice =
    weapon !== undefined && typeof weapon.properties.damage === 'string'
      ? weapon.properties.damage
      : '1d6'
  const modifier = abilityModifier(sheet.abilities[ability])

  return {
    attackBonus: characterAttackBonus(sheet, ability),
    damageExpression: formatDamageExpression(damageDice, modifier)
  }
}

function findSheetForCombatant(
  snapshot: GameSnapshot,
  combatant: Combatant
): CharacterSheet | undefined {
  if (combatant.kind === 'player') {
    const matches =
      snapshot.character.id === combatant.id ||
      snapshot.character.id === combatant.characterId
    return matches ? snapshot.character : undefined
  }

  const companion = snapshot.companions.find(
    (candidate) =>
      candidate.sheet.id === combatant.id ||
      candidate.sheet.id === combatant.characterId ||
      candidate.profile.characterId === combatant.id
  )
  return companion?.sheet
}

/**
 * CON save bonus used by the concentration check after damage. Enemies have no
 * sheet, so their check uses a +0 bonus; the party uses the sheet's CON save.
 */
function concentrationSaveBonusFor(snapshot: GameSnapshot, combatant: Combatant): number {
  const sheet = findSheetForCombatant(snapshot, combatant)
  return sheet === undefined ? 0 : savingThrowBonusFromSheet(sheet, 'con')
}

function selectWeapon(
  sheet: CharacterSheet,
  weaponId?: string
): CharacterSheet['inventory'][number] | undefined {
  if (weaponId !== undefined) {
    const weapon = sheet.inventory.find((item) => item.id === weaponId)
    if (weapon === undefined) {
      throw new Error(`Оружие не найдено в листе ${sheet.name}: ${weaponId}.`)
    }
    return weapon
  }

  return sheet.inventory.find((item) => item.type === 'weapon' && item.equipped)
}

function weaponAbility(
  weapon: CharacterSheet['inventory'][number] | undefined
): Ability | undefined {
  const value = weapon?.properties.attackAbility
  return isAbility(value) ? value : undefined
}

function isAbility(value: unknown): value is Ability {
  return (
    value === 'str' ||
    value === 'dex' ||
    value === 'con' ||
    value === 'int' ||
    value === 'wis' ||
    value === 'cha'
  )
}

function bestAttackAbility(sheet: CharacterSheet): Ability {
  return sheet.abilities.dex >= sheet.abilities.str ? 'dex' : 'str'
}

function formatDamageExpression(dice: string, modifier: number): string {
  if (modifier === 0) {
    return dice
  }
  return `${dice}${modifier > 0 ? '+' : ''}${modifier}`
}

function syncCombatToSheets(
  snapshot: GameSnapshot,
  combat: NonNullable<GameSnapshot['combat']>
): GameSnapshot {
  const normalized = normalizeDeathSaves(combat)
  const byId = new Map(normalized.combatants.map((combatant) => [combatant.id, combatant]))

  return {
    ...snapshot,
    character: syncSheet(snapshot.character, byId.get(snapshot.character.id)),
    companions: snapshot.companions.map((companion) => ({
      ...companion,
      sheet: syncSheet(
        companion.sheet,
        byId.get(companion.sheet.id) ?? byId.get(companion.profile.characterId)
      )
    })),
    combat: normalized
  }
}

function syncSheet(
  sheet: CharacterSheet,
  combatant: Combatant | undefined
): CharacterSheet {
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

/** Projects the live party sheets into deterministic combat seeds. */
function partyCombatantSeeds(snapshot: GameSnapshot) {
  return [
    combatantSeedFromSheet(snapshot.character, 'player'),
    ...snapshot.companions.map((companion) =>
      combatantSeedFromSheet(companion.sheet, 'companion')
    )
  ]
}

function requireCombat(snapshot: GameSnapshot): NonNullable<GameSnapshot['combat']> {
  if (snapshot.combat === null) {
    throw new Error('Бой не начат.')
  }
  return snapshot.combat
}

function findCombatant(
  combat: NonNullable<GameSnapshot['combat']>,
  id: string
): Combatant {
  const combatant = combat.combatants.find((candidate) => candidate.id === id)
  if (combatant === undefined) {
    throw new Error(`Участник боя не найден: ${id}.`)
  }
  return combatant
}

function withCombatantEconomy(
  combat: NonNullable<GameSnapshot['combat']>,
  combatantId: string,
  economy: CombatEconomy
): NonNullable<GameSnapshot['combat']> {
  return {
    ...combat,
    combatants: combat.combatants.map((combatant) =>
      combatant.id === combatantId ? { ...combatant, economy } : combatant
    )
  }
}

function rollDiceSafely(
  expression: string,
  request: Parameters<typeof rollDice>[0],
  rng: Rng
): ReturnType<typeof rollDice> {
  try {
    return rollDice(request, rng)
  } catch (error) {
    const details = error instanceof Error ? error.message : String(error)
    throw new Error(`Не удалось выполнить бросок «${expression}»: ${details}`)
  }
}

interface CryptoLike {
  randomUUID?: () => string
}

let fallbackIdCounter = 0

function createId(prefix: string): string {
  const cryptoApi = (globalThis as unknown as { crypto?: CryptoLike }).crypto
  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === 'function') {
    return `${prefix}-${cryptoApi.randomUUID()}`
  }

  fallbackIdCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}`
}

function assertNever(value: never): never {
  throw new Error(`Неподдерживаемый интент: ${JSON.stringify(value)}.`)
}
