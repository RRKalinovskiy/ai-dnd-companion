import type {
  CharacterSheet as CharacterSheetData,
  Combatant,
  CombatState,
  GameSnapshot,
  Spell
} from '@shared/contracts'
import { EMPTY_COMBAT_ECONOMY } from '@shared/contracts'

import { filterCombatSpells } from './combatSpellFilter'
import { spellAreaFor } from './spellArea'
import type { SpellArea } from './spellArea'
import {
  availableSlots,
  castBlockReason,
  castCost,
  livingTargets,
  sortSpells,
  targetModeFor
} from './spellRules'
import type { CastCost, SlotOption, TargetMode, Translate } from './spellRules'

/**
 * Model for the in-combat spell bar.
 *
 * The bar only renders spells that pass the same `castBlockReason` check as the
 * full `SpellPanel`. Everything in this file is pure so the filtering, order,
 * lock and hover placement rules can be tested without a DOM.
 */

export interface CombatSpellEntry {
  spell: Spell
  cost: CastCost
  targetMode: TargetMode
  slots: SlotOption[]
  /** First available slot, matching the full panel's default. */
  slotLevel: number | undefined
  targetCandidates: Combatant[]
  /** `null` means the spell can be cast right now. */
  blockReason: string | null
  area: SpellArea | null
}

export interface CombatSpellBarInput {
  snapshot: GameSnapshot | null
  /** The combat slice rendered by the combat window. */
  combat: CombatState
  loading: boolean
  sheet: CharacterSheetData | null
  actor: Combatant | null
  active: Combatant | null
  spells: readonly Spell[]
  isCasting?: boolean
  t: Translate
}

function preparedSpellSet(
  sheet: CharacterSheetData | null
): ReadonlySet<string> | null {
  const ids = sheet?.preparedSpellIds
  return ids === undefined ? null : new Set(ids)
}

export function evaluateCombatSpell(
  spell: Spell,
  input: CombatSpellBarInput,
  preparedSet: ReadonlySet<string> | null = preparedSpellSet(input.sheet)
): CombatSpellEntry {
  const prepared = preparedSet === null || preparedSet.has(spell.id)
  const cost = castCost(spell.castingTime)
  const slots = input.sheet === null ? [] : availableSlots(input.sheet, spell)
  const slotLevel = spell.level === 0 ? undefined : slots[0]?.level
  const targetMode = targetModeFor(spell.effect, spell.id)
  const combatants = input.combat.combatants
  const targetCandidates = livingTargets(combatants, targetMode)
  const selectedTarget = targetCandidates[0] ?? null
  const enemyCount = combatants.filter(
    (combatant) => combatant.kind === 'enemy' && combatant.hp.current > 0
  ).length
  const economy = input.actor?.economy ?? EMPTY_COMBAT_ECONOMY

  const blockReason = castBlockReason({
    snapshot: input.snapshot,
    combat: input.combat,
    loading: input.loading,
    sheet: input.sheet,
    actor: input.actor,
    active: input.active,
    economy,
    spell,
    prepared,
    cost,
    slotOptions: slots,
    selectedSlotLevel: slotLevel,
    targetMode,
    targetCandidates,
    selectedTarget,
    enemyCount,
    isCasting: input.isCasting ?? false,
    t: input.t
  })

  return {
    spell,
    cost,
    targetMode,
    slots,
    slotLevel,
    targetCandidates,
    blockReason,
    area: spellAreaFor(spell)
  }
}

/**
 * Evaluates every known spell and returns only the ones available this turn.
 * Hidden spells keep their place in the saved order for the next turn.
 */
export function availableCombatSpells(input: CombatSpellBarInput): CombatSpellEntry[] {
  const preparedSet = preparedSpellSet(input.sheet)
  return sortSpells(filterCombatSpells(input.spells))
    .map((spell) => evaluateCombatSpell(spell, input, preparedSet))
    .filter((entry) => entry.blockReason === null)
}

export interface SpellSelection {
  spellId: string
  targetId: string
  slotLevel: number | undefined
}

/** Initial footer values when an icon is clicked. */
export function defaultSpellSelection(entry: CombatSpellEntry): SpellSelection {
  return {
    spellId: entry.spell.id,
    targetId: entry.targetCandidates[0]?.id ?? '',
    slotLevel: entry.slotLevel
  }
}

export function isSpellSelected(
  entry: CombatSpellEntry,
  selectedId: string
): boolean {
  return entry.spell.id === selectedId
}

/* Order and lock ------------------------------------------------------- */

export const SPELL_ORDER_STORAGE_PREFIX = 'combatSpellOrder:'
export const SPELL_LOCK_STORAGE_PREFIX = 'combatSpellLock:'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function heroStorageId(
  combatant: Pick<Combatant, 'id' | 'characterId'> | null | undefined
): string {
  if (combatant === null || combatant === undefined) return 'player'
  const characterId = combatant.characterId?.trim() ?? ''
  return characterId.length > 0 ? characterId : combatant.id
}

export function spellOrderStorageKey(heroId: string): string {
  return `${SPELL_ORDER_STORAGE_PREFIX}${heroId}`
}

export function spellLockStorageKey(heroId: string): string {
  return `${SPELL_LOCK_STORAGE_PREFIX}${heroId}`
}

/**
 * Keeps the saved order for known spells and appends every new spell id in its
 * natural (level/name) order. Unknown ids from older content are dropped.
 */
export function mergeSpellOrder(
  saved: readonly string[] | null | undefined,
  allIds: readonly string[]
): string[] {
  const known = new Set(allIds)
  const seen = new Set<string>()
  const result: string[] = []

  for (const id of saved ?? []) {
    if (!known.has(id) || seen.has(id)) continue
    seen.add(id)
    result.push(id)
  }
  for (const id of allIds) {
    if (seen.has(id)) continue
    seen.add(id)
    result.push(id)
  }
  return result
}

/** Returns spells in saved order; ids missing from the order are appended. */
export function orderSpellsById<T extends { id: string }>(
  spells: readonly T[],
  order: readonly string[]
): T[] {
  const byId = new Map(spells.map((spell) => [spell.id, spell]))
  const seen = new Set<string>()
  const result: T[] = []

  for (const id of order) {
    const spell = byId.get(id)
    if (spell === undefined || seen.has(id)) continue
    seen.add(id)
    result.push(spell)
  }
  for (const spell of spells) {
    if (seen.has(spell.id)) continue
    seen.add(spell.id)
    result.push(spell)
  }
  return result
}

/** Same ordering rule for the bar's wrapped entries (`entry.spell.id`). */
export function orderCombatSpellEntries(
  entries: readonly CombatSpellEntry[],
  order: readonly string[]
): CombatSpellEntry[] {
  const byId = new Map(entries.map((entry) => [entry.spell.id, entry]))
  const seen = new Set<string>()
  const result: CombatSpellEntry[] = []

  for (const id of order) {
    const entry = byId.get(id)
    if (entry === undefined || seen.has(id)) continue
    seen.add(id)
    result.push(entry)
  }
  for (const entry of entries) {
    if (seen.has(entry.spell.id)) continue
    seen.add(entry.spell.id)
    result.push(entry)
  }
  return result
}

export type SpellDropPosition = 'before' | 'after'

/**
 * Moves `sourceId` next to `targetId`. A missing target (for example a spell
 * that just became unavailable) appends the source at the end instead of
 * silently losing it.
 */
export function moveSpellInOrder(
  order: readonly string[],
  sourceId: string,
  targetId: string,
  position: SpellDropPosition = 'before'
): string[] {
  if (sourceId === targetId) return [...order]
  const withoutSource = order.filter((id) => id !== sourceId)
  const targetIndex = withoutSource.indexOf(targetId)
  if (targetIndex < 0) return [...withoutSource, sourceId]

  const insertAt = position === 'before' ? targetIndex : targetIndex + 1
  return [
    ...withoutSource.slice(0, insertAt),
    sourceId,
    ...withoutSource.slice(insertAt)
  ]
}

export function readSpellOrder(
  storage: StorageLike | null | undefined,
  heroId: string
): string[] {
  if (storage === null || storage === undefined) return []
  try {
    const raw = storage.getItem(spellOrderStorageKey(heroId))
    if (raw === null) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((value): value is string => typeof value === 'string')
  } catch {
    return []
  }
}

export function writeSpellOrder(
  storage: StorageLike | null | undefined,
  heroId: string,
  order: readonly string[]
): void {
  if (storage === null || storage === undefined) return
  try {
    storage.setItem(spellOrderStorageKey(heroId), JSON.stringify(order))
  } catch {
    // Private mode / quota errors must not break combat.
  }
}

export function readSpellLock(
  storage: StorageLike | null | undefined,
  heroId: string
): boolean {
  if (storage === null || storage === undefined) return false
  try {
    return storage.getItem(spellLockStorageKey(heroId)) === '1'
  } catch {
    return false
  }
}

export function writeSpellLock(
  storage: StorageLike | null | undefined,
  heroId: string,
  locked: boolean
): void {
  if (storage === null || storage === undefined) return
  try {
    storage.setItem(spellLockStorageKey(heroId), locked ? '1' : '0')
  } catch {
    // See writeSpellOrder.
  }
}

/* Hover card ----------------------------------------------------------- */

export interface RectLike {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export interface CardSize {
  width: number
  height: number
}

export interface ViewportSize {
  width: number
  height: number
}

export interface HoverCardPlacement {
  left: number
  top: number
  side: 'top' | 'bottom'
  align: 'start' | 'end'
}

export const HOVER_CARD_GAP = 6
export const HOVER_CARD_MARGIN = 8

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), Math.max(minimum, maximum))
}

/**
 * Places the hover card above the icon when it fits, flips below when it does
 * not, and shifts horizontally so the card never leaves the viewport.
 */
export function placeHoverCard(
  anchor: RectLike,
  card: CardSize,
  viewport: ViewportSize
): HoverCardPlacement {
  const maxLeft = viewport.width - HOVER_CARD_MARGIN - card.width
  const maxTop = viewport.height - HOVER_CARD_MARGIN - card.height

  let side: 'top' | 'bottom'
  if (anchor.top - HOVER_CARD_GAP - card.height >= HOVER_CARD_MARGIN) {
    side = 'top'
  } else if (
    anchor.bottom + HOVER_CARD_GAP + card.height <=
    viewport.height - HOVER_CARD_MARGIN
  ) {
    side = 'bottom'
  } else {
    side =
      anchor.top > viewport.height - anchor.bottom ? 'top' : 'bottom'
  }

  const preferredTop =
    side === 'top'
      ? anchor.top - HOVER_CARD_GAP - card.height
      : anchor.bottom + HOVER_CARD_GAP

  let align: 'start' | 'end' = 'start'
  let left = anchor.left
  if (left + card.width > viewport.width - HOVER_CARD_MARGIN) {
    left = anchor.right - card.width
    align = 'end'
  }

  return {
    left: clamp(left, HOVER_CARD_MARGIN, maxLeft),
    top: clamp(preferredTop, HOVER_CARD_MARGIN, maxTop),
    side,
    align
  }
}

/** First paragraph of the SRD text, trimmed to a readable tooltip length. */
export function briefSpellDescription(text: string, limit = 220): string {
  const firstParagraph = text.split(/\n\s*\n/)[0] ?? ''
  const collapsed = firstParagraph.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= limit) return collapsed

  const sliced = collapsed.slice(0, limit)
  const lastSpace = sliced.lastIndexOf(' ')
  const body = (lastSpace > 0 ? sliced.slice(0, lastSpace) : sliced).trimEnd()
  return `${body}…`
}
