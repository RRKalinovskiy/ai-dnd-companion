import type { Cell, CombatToken } from '../../shared/contracts'
import type { CombatMap } from './types'

/** Grid helpers shared by movement, placement, and the enemy planner. */

export function cellKey(cell: Cell): string {
  return `${cell.x},${cell.y}`
}

export function isSameCell(left: Cell, right: Cell): boolean {
  return left.x === right.x && left.y === right.y
}

export function sign(value: number): number {
  if (value > 0) {
    return 1
  }
  if (value < 0) {
    return -1
  }
  return 0
}

/** Chebyshev distance: every grid step, including a diagonal, costs 5 ft. */
export function chebyshevDistance(left: Cell, right: Cell): number {
  return Math.max(Math.abs(left.x - right.x), Math.abs(left.y - right.y))
}

export function isCellWithinMap(cell: Cell, map: Pick<CombatMap, 'width' | 'height'>): boolean {
  return (
    Number.isInteger(cell.x) &&
    Number.isInteger(cell.y) &&
    cell.x >= 0 &&
    cell.y >= 0 &&
    cell.x < map.width &&
    cell.y < map.height
  )
}

/** Every cell covered by a square token footprint. */
export function tokenFootprint(token: Pick<CombatToken, 'cell' | 'size'>): Cell[] {
  const cells: Cell[] = []
  const size = token.size ?? 1
  for (let dy = 0; dy < size; dy += 1) {
    for (let dx = 0; dx < size; dx += 1) {
      cells.push({ x: token.cell.x + dx, y: token.cell.y + dy })
    }
  }
  return cells
}

export function isFootprintWithinMap(
  cell: Cell,
  size: number,
  map: Pick<CombatMap, 'width' | 'height'>
): boolean {
  return (
    isCellWithinMap(cell, map) &&
    cell.x + size - 1 < map.width &&
    cell.y + size - 1 < map.height
  )
}

/** Tokens of currently living combatants only; corpses do not block a cell. */
export function livingTokenFootprints(
  combatants: readonly { id: string; hp: { current: number } }[],
  tokens: readonly CombatToken[] | undefined,
  ignoreCombatantId?: string
): Map<string, string> {
  const alive = new Set(
    combatants.filter((combatant) => combatant.hp.current > 0).map((combatant) => combatant.id)
  )
  const occupied = new Map<string, string>()
  for (const token of tokens ?? []) {
    if (token.combatantId === ignoreCombatantId || !alive.has(token.combatantId)) {
      continue
    }
    for (const cell of tokenFootprint(token)) {
      occupied.set(cellKey(cell), token.combatantId)
    }
  }
  return occupied
}

export function tokenForCombatant(
  tokens: readonly CombatToken[] | undefined,
  combatantId: string
): CombatToken | undefined {
  return tokens?.find((token) => token.combatantId === combatantId)
}

/**
 * Deterministic diagonal-first path. Each step changes x and/or y by exactly
 * one. This is the V0 movement path when the caller supplies only a
 * destination; it performs no obstacle avoidance.
 */
export function directPath(from: Cell, to: Cell): Cell[] {
  const path: Cell[] = []
  let current = { ...from }
  let guard = 0
  while (!isSameCell(current, to)) {
    guard += 1
    if (guard > 10_000) {
      throw new Error('Не удалось рассчитать путь по сетке.')
    }
    current = {
      x: current.x + sign(to.x - current.x),
      y: current.y + sign(to.y - current.y)
    }
    path.push(current)
  }
  return path
}

/**
 * One greedy step toward `to` that does not enter an occupied cell. Tries the
 * diagonal step first, then the horizontal, then the vertical one. Returns
 * `null` when every candidate is blocked.
 */
export function nextStepToward(
  from: Cell,
  to: Cell,
  blocked: ReadonlySet<string>,
  map: Pick<CombatMap, 'width' | 'height'>,
  size = 1
): Cell | null {
  if (isSameCell(from, to)) {
    return null
  }
  const dx = sign(to.x - from.x)
  const dy = sign(to.y - from.y)
  const candidates: Cell[] = []
  if (dx !== 0 && dy !== 0) {
    candidates.push({ x: from.x + dx, y: from.y + dy })
  }
  if (dx !== 0) {
    candidates.push({ x: from.x + dx, y: from.y })
  }
  if (dy !== 0) {
    candidates.push({ x: from.x, y: from.y + dy })
  }

  for (const candidate of candidates) {
    if (!isFootprintWithinMap(candidate, size, map)) {
      continue
    }
    const occupied = tokenFootprint({ cell: candidate, size }).some((cell) =>
      blocked.has(cellKey(cell))
    )
    if (!occupied) {
      return candidate
    }
  }
  return null
}
