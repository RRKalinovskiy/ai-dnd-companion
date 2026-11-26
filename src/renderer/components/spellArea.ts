import type { Cell, Spell } from '@shared/contracts'

/**
 * Area-of-effect preview derived from spell text.
 *
 * The SRD stores area information in two different places:
 * - the `range` field, e.g. `Self (15-foot cone)` or `Self (100-foot line)`;
 * - the description, e.g. `20-foot radius`, `15-foot cube`, `60-foot cone`,
 *   `5-foot-wide, 60-foot-long line`.
 *
 * This module only recognises explicit shape words. A spell that merely has a
 * range (`60 feet`, `Touch`, `Self`) gets no area, so the combat map never
 * invents a template for a spell that has none.
 */

export type SpellAreaShape = 'sphere' | 'cone' | 'line' | 'cube'

/**
 * `self` areas start at the caster (radius around self, cubes/cones/lines that
 * originate from the caster). `cursor` areas are placed where the pointer is,
 * which is how fireball, moonbeam and similar ranged areas behave.
 */
export type SpellAreaAnchor = 'self' | 'cursor'

export interface SpellArea {
  shape: SpellAreaShape
  sizeFeet: number
  anchor: SpellAreaAnchor
  /** Where the template was found; useful for diagnostics and tests. */
  source: 'range' | 'description'
}

export const DEFAULT_CELL_SIZE_FEET = 5
const EPSILON = 1e-9
const MIN_AREA_FEET = 5
const MAX_AREA_FEET = 500

// `10-foot`, `10 foot`, `10 feet`, `10ft`, `10 ft`.
const SIZE = String.raw`(\d{1,3})[\s-]*(?:foot|feet|ft)`

interface ShapeMatch {
  shape: SpellAreaShape
  sizeFeet: number
}

const SHAPE_PATTERNS: ReadonlyArray<{
  shape: SpellAreaShape
  patterns: readonly RegExp[]
}> = [
  {
    shape: 'cone',
    patterns: [
      new RegExp(String.raw`${SIZE}[\s-]*cone`, 'i'),
      new RegExp(String.raw`\bcone\b[^.]{0,24}?${SIZE}`, 'i')
    ]
  },
  {
    shape: 'line',
    patterns: [
      // `5-foot-wide, 60-foot-long line`, `60-foot-long line`
      new RegExp(String.raw`${SIZE}[\s-]*long[\s-]*line`, 'i'),
      // `line 100 feet long`, `line of wind 60 feet long`
      new RegExp(String.raw`\bline\b[^.]{0,80}?${SIZE}[\s-]*long`, 'i'),
      // `Self (100-foot line)`
      new RegExp(String.raw`${SIZE}[\s-]*line`, 'i')
    ]
  },
  {
    shape: 'cube',
    patterns: [
      // `15-foot cube`, `50 feet square`, `20-foot-square`
      new RegExp(String.raw`${SIZE}[\s-]*(?:cube|square|rectangle)`, 'i')
    ]
  },
  {
    shape: 'sphere',
    patterns: [
      // `20-foot radius`, `10-foot-radius sphere`, `20-foot cylinder`
      new RegExp(String.raw`${SIZE}[\s-]*(?:radius|sphere|cylinder)`, 'i'),
      // `radius of 20 feet`
      new RegExp(String.raw`\bradius\s+of\s+${SIZE}`, 'i')
    ]
  }
]

function parseShape(text: string): ShapeMatch | null {
  let best: { match: ShapeMatch; index: number } | null = null

  for (const candidate of SHAPE_PATTERNS) {
    for (const pattern of candidate.patterns) {
      const match = pattern.exec(text)
      if (match === null) continue
      const sizeFeet = Number(match[1])
      if (!Number.isFinite(sizeFeet)) continue
      if (sizeFeet < MIN_AREA_FEET || sizeFeet > MAX_AREA_FEET) continue
      const index = match.index
      // Several spells mention more than one template in their prose (for
      // example freezing sphere: a 60-foot sphere, then a 30-foot square of
      // frozen water). The first explicit template is the spell's area.
      if (best !== null && best.index <= index) continue
      best = { match: { shape: candidate.shape, sizeFeet }, index }
    }
  }

  return best?.match ?? null
}

function isSelfRange(range: string): boolean {
  return /^\s*self\b/i.test(range)
}

function anchorFor(
  shape: SpellAreaShape,
  range: string,
  description: string
): SpellAreaAnchor {
  // A cone or line always starts at the caster, even when the range is written
  // as `Self (30-foot cone)` or as plain `Self`.
  if (shape === 'cone' || shape === 'line') return 'self'
  if (isSelfRange(range)) return 'self'
  if (/\boriginating\s+from\s+you\b/i.test(description)) return 'self'
  return 'cursor'
}

/**
 * Parses a range + description pair. Range wins because it is the structured
 * field; the description is used for the many SRD spells that keep `Self` or
 * `150 feet` in `range` and describe the template only in prose.
 */
export function spellAreaFromText(range: string, description: string): SpellArea | null {
  const fromRange = parseShape(range)
  if (fromRange !== null) {
    return {
      ...fromRange,
      anchor: anchorFor(fromRange.shape, range, description),
      source: 'range'
    }
  }

  const fromDescription = parseShape(description)
  if (fromDescription === null) return null
  // Wall spells describe their panels as `10-foot-square` pieces. That is a
  // construction detail, not a cube template the combat map should show.
  if (
    fromDescription.shape === 'cube' &&
    /\bwall\b/i.test(description) &&
    /\bpanel/i.test(description)
  ) {
    return null
  }
  return {
    ...fromDescription,
    anchor: anchorFor(fromDescription.shape, range, description),
    source: 'description'
  }
}

export function spellAreaFor(
  spell: Pick<Spell, 'range' | 'description'> | null | undefined
): SpellArea | null {
  if (spell === null || spell === undefined) return null
  return spellAreaFromText(spell.range, spell.description)
}

export interface SpellAreaGridInput {
  area: SpellArea
  /** Cell of the active caster; used as the origin for self and cone/line. */
  source: Cell
  /** Cell under the pointer (or keyboard focus). */
  cursor: Cell | null
  width: number
  height: number
  /** Grid cell size in feet. The combat grid uses 5. */
  cellSizeFeet?: number
}

export function spellAreaShapeKey(shape: SpellAreaShape): string {
  return `combat.spellArea.${shape}`
}

function inside(cell: Cell, width: number, height: number): boolean {
  return cell.x >= 0 && cell.y >= 0 && cell.x < width && cell.y < height
}

/**
 * Rasterises an area onto a square grid.
 *
 * - sphere: cells whose centre is within the radius of the anchor;
 * - cube: a square footprint of `sizeFeet` centred on the anchor;
 * - cone: 5e cone (width equals length, half-angle ≈ 26.57°) from the caster
 *   towards the cursor, full spell length;
 * - line: 5e 5-foot-wide line from the caster towards the cursor, full length.
 *
 * The function is pure: it never touches combat state and only returns cells
 * clipped to the map.
 */
export function spellAreaCells(input: SpellAreaGridInput): Cell[] {
  const { area, source, cursor, width, height } = input
  if (width <= 0 || height <= 0) return []

  const cellSize = input.cellSizeFeet ?? DEFAULT_CELL_SIZE_FEET
  if (!Number.isFinite(cellSize) || cellSize <= 0) return []

  const wantsCursor = area.shape === 'cone' || area.shape === 'line'
  if (wantsCursor && cursor === null) return []
  if (area.anchor === 'cursor' && cursor === null) return []

  const anchor = area.anchor === 'self' ? source : cursor
  if (anchor === null) return []

  if (area.shape === 'cone' || area.shape === 'line') {
    if (cursor === null) return []
    const offsetX = cursor.x - source.x
    const offsetY = cursor.y - source.y
    const directionLength = Math.hypot(offsetX, offsetY)
    if (directionLength < EPSILON) return []
    const axisX = offsetX / directionLength
    const axisY = offsetY / directionLength
    const cells: Cell[] = []

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (x === source.x && y === source.y) continue
        const dx = (x - source.x) * cellSize
        const dy = (y - source.y) * cellSize
        const along = dx * axisX + dy * axisY
        if (along <= 0 || along > area.sizeFeet + EPSILON) continue
        const perpendicular = Math.abs(dx * axisY - dy * axisX)

        if (area.shape === 'cone') {
          // 5e cone: width at distance `along` is exactly `along`.
          if (perpendicular <= along / 2 + EPSILON) cells.push({ x, y })
        } else if (perpendicular <= cellSize / 2 + EPSILON) {
          // 5-foot-wide line: one cell on either side of the ideal centre line.
          cells.push({ x, y })
        }
      }
    }

    return cells
  }

  const cells: Cell[] = []

  if (area.shape === 'sphere') {
    const radiusCells = area.sizeFeet
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const dx = (x - anchor.x) * cellSize
        const dy = (y - anchor.y) * cellSize
        if (Math.hypot(dx, dy) <= radiusCells + EPSILON) cells.push({ x, y })
      }
    }
    return cells
  }

  // Cube / square footprint. For odd side lengths the anchor is the centre;
  // for even lengths the anchor is the top-left of the two central cells.
  const side = Math.max(1, Math.round(area.sizeFeet / cellSize))
  const startX = anchor.x - Math.floor((side - 1) / 2)
  const startY = anchor.y - Math.floor((side - 1) / 2)
  for (let y = startY; y < startY + side; y += 1) {
    for (let x = startX; x < startX + side; x += 1) {
      const cell = { x, y }
      if (inside(cell, width, height)) cells.push(cell)
    }
  }
  return cells
}
