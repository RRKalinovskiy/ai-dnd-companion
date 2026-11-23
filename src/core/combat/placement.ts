import type { Cell, CombatToken } from '../../shared/contracts'
import {
  cellKey,
  isFootprintWithinMap,
  tokenFootprint
} from './geometry'
import type {
  CombatantSeed,
  CombatMap,
  CombatTokenPlacement,
  SpawnZone
} from './types'

export interface PlaceCombatTokensInput {
  map: CombatMap
  combatants: readonly CombatantSeed[]
  tokens?: readonly CombatTokenPlacement[]
  spawns?: {
    party: SpawnZone
    enemies: SpawnZone
  }
}

/**
 * Deterministic auto-placement for V0. Explicit placements are validated
 * first; every remaining combatant is placed row-by-row in its side's spawn
 * zone. The result follows the input combatant order, so equal inputs always
 * produce byte-identical tokens.
 */
export function placeCombatTokens(input: PlaceCombatTokensInput): CombatToken[] {
  validateMap(input.map)
  const byId = new Map(input.combatants.map((combatant) => [combatant.id, combatant]))
  const tokens = new Map<string, CombatToken>()
  const occupied = new Set<string>()

  const reserve = (token: CombatToken): void => {
    if (tokens.has(token.combatantId)) {
      throw new Error(`Для участника «${token.combatantId}» уже есть токен.`)
    }
    if (!byId.has(token.combatantId)) {
      throw new Error(`Неизвестный участник боя для токена: ${token.combatantId}.`)
    }
    if (!isFootprintWithinMap(token.cell, token.size, input.map)) {
      throw new Error(
        `Токен ${token.combatantId} выходит за границы карты ${input.map.id}.`
      )
    }
    assertFree(token, occupied)
    tokens.set(token.combatantId, token)
    for (const cell of tokenFootprint(token)) {
      occupied.add(cellKey(cell))
    }
  }

  for (const placement of input.tokens ?? []) {
    reserve({
      combatantId: placement.combatantId,
      cell: { ...placement.cell },
      size: placement.size ?? 1
    })
  }

  for (const combatant of input.combatants) {
    if (tokens.has(combatant.id)) {
      continue
    }
    const zone = zoneFor(combatant, input)
    const cell = findFreeCell(zone, occupied, input.map, 1)
    if (cell === null) {
      throw new Error(
        `Не удалось автоматически разместить «${combatant.name}»: в зоне спавна нет места.`
      )
    }
    const token: CombatToken = { combatantId: combatant.id, cell, size: 1 }
    tokens.set(combatant.id, token)
    occupied.add(cellKey(cell))
  }

  return input.combatants.map((combatant) => {
    const token = tokens.get(combatant.id)
    if (token === undefined) {
      throw new Error(`Токен для «${combatant.name}» не создан.`)
    }
    return token
  })
}

function zoneFor(
  combatant: CombatantSeed,
  input: PlaceCombatTokensInput
): SpawnZone {
  if (combatant.kind === 'enemy') {
    return (
      input.spawns?.enemies ?? {
        x: Math.floor(input.map.width / 2),
        y: 0,
        width: Math.ceil(input.map.width / 2),
        height: input.map.height
      }
    )
  }
  return (
    input.spawns?.party ?? {
      x: 0,
      y: 0,
      width: Math.ceil(input.map.width / 2),
      height: input.map.height
    }
  )
}

function findFreeCell(
  zone: SpawnZone,
  occupied: ReadonlySet<string>,
  map: CombatMap,
  size: number
): Cell | null {
  for (let y = zone.y; y < zone.y + zone.height; y += 1) {
    for (let x = zone.x; x < zone.x + zone.width; x += 1) {
      const cell = { x, y }
      if (!isFootprintWithinMap(cell, size, map)) {
        continue
      }
      const blocked = tokenFootprint({ cell, size }).some((candidate) =>
        occupied.has(cellKey(candidate))
      )
      if (!blocked) {
        return cell
      }
    }
  }
  return null
}

function assertFree(token: CombatToken, occupied: ReadonlySet<string>): void {
  for (const cell of tokenFootprint(token)) {
    if (occupied.has(cellKey(cell))) {
      throw new Error(
        `Токен ${token.combatantId} пересекается с другим токеном в клетке ${cell.x},${cell.y}.`
      )
    }
  }
}

function validateMap(map: CombatMap): void {
  if (map.id.trim() === '') {
    throw new Error('У карты боя должен быть идентификатор.')
  }
  if (!Number.isInteger(map.width) || map.width < 1) {
    throw new Error('Ширина карты боя должна быть целым числом не меньше 1.')
  }
  if (!Number.isInteger(map.height) || map.height < 1) {
    throw new Error('Высота карты боя должна быть целым числом не меньше 1.')
  }
}
