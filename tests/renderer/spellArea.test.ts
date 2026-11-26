import { describe, expect, it } from 'vitest'

import type { Spell } from '@shared/contracts'
import pack from '../../src/content/srd/pack-2014.json'
import {
  spellAreaCells,
  spellAreaFor,
  spellAreaFromText,
  spellAreaShapeKey
} from '../../src/renderer/components/spellArea'
import type { SpellArea } from '../../src/renderer/components/spellArea'

function keys(cells: Array<{ x: number; y: number }>): string[] {
  return cells.map((cell) => `${cell.x},${cell.y}`).sort()
}

function area(partial: Partial<SpellArea> = {}): SpellArea {
  return {
    shape: 'sphere',
    sizeFeet: 20,
    anchor: 'cursor',
    source: 'description',
    ...partial
  }
}

function spell(partial: Partial<Spell>): Spell {
  return {
    id: 'test-spell',
    name: 'Test Spell',
    level: 1,
    school: 'Evocation',
    castingTime: '1 action',
    range: '60 feet',
    components: ['V', 'S'],
    duration: 'Instantaneous',
    concentration: false,
    description: '',
    automation: 'reference',
    classes: [],
    ...partial
  }
}

describe('spellArea text parser', () => {
  it('reads a cone from the structured range', () => {
    expect(spellAreaFromText('Self (15-foot cone)', '')).toEqual({
      shape: 'cone',
      sizeFeet: 15,
      anchor: 'self',
      source: 'range'
    })
  })

  it('reads a line from the structured range', () => {
    expect(spellAreaFromText('Self (100-foot line)', '')).toEqual({
      shape: 'line',
      sizeFeet: 100,
      anchor: 'self',
      source: 'range'
    })
  })

  it('reads ranged radius and cube templates from the description', () => {
    expect(
      spellAreaFromText(
        '150 feet',
        'Each creature in a 20-foot radius must make a dexterity saving throw.'
      )
    ).toEqual({
      shape: 'sphere',
      sizeFeet: 20,
      anchor: 'cursor',
      source: 'description'
    })

    expect(
      spellAreaFromText(
        'Self',
        'Each creature in a 15-foot cube originating from you must save.'
      )
    ).toEqual({
      shape: 'cube',
      sizeFeet: 15,
      anchor: 'self',
      source: 'description'
    })
  })

  it('prefers the range field over a prose mention', () => {
    expect(
      spellAreaFromText('Self (15-foot cone)', 'The light fills a 30-foot radius.')
    ).toMatchObject({ shape: 'cone', sizeFeet: 15, source: 'range' })
  })

  it('handles hyphenated line length and width without picking the width', () => {
    expect(
      spellAreaFromText(
        'Self',
        'A beam flashes out in a 5-foot-wide, 60-foot-long line.'
      )
    ).toMatchObject({ shape: 'line', sizeFeet: 60, source: 'description' })

    expect(
      spellAreaFromText(
        'Self',
        'A stroke of lightning forming a line 100 feet long and 5 feet wide blasts out.'
      )
    ).toMatchObject({ shape: 'line', sizeFeet: 100 })
  })

  it('understands square, radius-of and spaced sizes', () => {
    expect(spellAreaFromText('60 feet', 'A 30 feet square of grease.')).toMatchObject({
      shape: 'cube',
      sizeFeet: 30
    })
    expect(spellAreaFromText('60 feet', 'A sphere with a radius of 20 feet.')).toMatchObject({
      shape: 'sphere',
      sizeFeet: 20
    })
    expect(spellAreaFromText('Self', 'A 10 foot radius glows.')).toMatchObject({
      shape: 'sphere',
      sizeFeet: 10
    })
  })

  it('does not invent an area for plain range or line-of-sight prose', () => {
    expect(spellAreaFromText('60 feet', 'Choose one creature within range.')).toBeNull()
    expect(spellAreaFromText('Touch', 'The target is healed.')).toBeNull()
    expect(spellAreaFromText('Self', 'You gain advantage on the next attack.')).toBeNull()
    expect(
      spellAreaFromText('120 feet', 'The spell does not need line of sight to the target.')
    ).toBeNull()
    expect(
      spellAreaFromText('120 feet', 'The wall is up to 20 feet high and 5 feet thick.')
    ).toBeNull()
  })

  it('wraps a spell and exposes the shape translation key', () => {
    expect(
      spellAreaFor(spell({ range: 'Self', description: 'Each creature in a 30-foot cone.' }))
    ).toMatchObject({ shape: 'cone', sizeFeet: 30 })
    expect(spellAreaFor(null)).toBeNull()
    expect(spellAreaFromText('', '')).toBeNull()
    expect(spellAreaShapeKey('cube')).toBe('combat.spellArea.cube')
  })
})

describe('spellArea on the real 2014 pack', () => {
  const spells = (pack as { spells: Spell[] }).spells
  const byId = (id: string): Spell => {
    const match = spells.find((candidate) => candidate.id === id)
    if (match === undefined) throw new Error(`missing spell ${id}`)
    return match
  }
  const parsed = (id: string): ReturnType<typeof spellAreaFor> =>
    spellAreaFor(byId(id))

  it('reads the iconic SRD templates', () => {
    expect(parsed('fireball')).toMatchObject({
      shape: 'sphere',
      sizeFeet: 20,
      anchor: 'cursor',
      source: 'description'
    })
    expect(parsed('lightning-bolt')).toMatchObject({
      shape: 'line',
      sizeFeet: 100,
      anchor: 'self'
    })
    expect(parsed('sunbeam')).toMatchObject({ shape: 'line', sizeFeet: 60 })
    expect(parsed('gust-of-wind')).toMatchObject({ shape: 'line', sizeFeet: 60 })
    expect(parsed('cone-of-cold')).toMatchObject({
      shape: 'cone',
      sizeFeet: 60,
      anchor: 'self'
    })
    expect(parsed('fear')).toMatchObject({ shape: 'cone', sizeFeet: 30 })
    expect(parsed('thunderwave')).toMatchObject({
      shape: 'cube',
      sizeFeet: 15,
      anchor: 'self'
    })
    expect(parsed('slow')).toMatchObject({ shape: 'cube', sizeFeet: 40 })
    expect(parsed('freezing-sphere')).toMatchObject({
      shape: 'sphere',
      sizeFeet: 60
    })
  })

  it('does not invent templates for targeted or wall spells', () => {
    for (const id of [
      'magic-missile',
      'shield',
      'cure-wounds',
      'wall-of-force',
      'wall-of-fire',
      'wall-of-ice',
      'wall-of-stone',
      'counterspell'
    ]) {
      expect(parsed(id), id).toBeNull()
    }
  })
})

describe('spellArea grid rasterisation', () => {
  it('draws a 20-foot sphere centred on the cursor', () => {
    const cells = spellAreaCells({
      area: area({ shape: 'sphere', sizeFeet: 20, anchor: 'cursor' }),
      source: { x: 0, y: 0 },
      cursor: { x: 5, y: 5 },
      width: 12,
      height: 12
    })

    expect(cells).toHaveLength(49)
    expect(keys(cells)).toContain('5,5')
    expect(keys(cells)).toContain('9,5')
    expect(keys(cells)).not.toContain('9,9')
  })

  it('anchors a self radius on the caster even when the cursor is elsewhere', () => {
    const self = spellAreaCells({
      area: area({ shape: 'sphere', sizeFeet: 10, anchor: 'self' }),
      source: { x: 2, y: 2 },
      cursor: { x: 9, y: 9 },
      width: 12,
      height: 12
    })
    const cursor = spellAreaCells({
      area: area({ shape: 'sphere', sizeFeet: 10, anchor: 'cursor' }),
      source: { x: 2, y: 2 },
      cursor: { x: 9, y: 9 },
      width: 12,
      height: 12
    })

    expect(keys(self)).toContain('2,2')
    expect(keys(self)).not.toContain('9,9')
    expect(keys(cursor)).toContain('9,9')
  })

  it('draws a 15-foot cube and clips it to the map', () => {
    const centered = spellAreaCells({
      area: area({ shape: 'cube', sizeFeet: 15, anchor: 'self' }),
      source: { x: 5, y: 5 },
      cursor: null,
      width: 12,
      height: 12
    })
    expect(keys(centered)).toEqual(
      keys([
        { x: 4, y: 4 }, { x: 5, y: 4 }, { x: 6, y: 4 },
        { x: 4, y: 5 }, { x: 5, y: 5 }, { x: 6, y: 5 },
        { x: 4, y: 6 }, { x: 5, y: 6 }, { x: 6, y: 6 }
      ])
    )

    const clipped = spellAreaCells({
      area: area({ shape: 'cube', sizeFeet: 15, anchor: 'self' }),
      source: { x: 0, y: 0 },
      cursor: null,
      width: 12,
      height: 12
    })
    expect(keys(clipped)).toEqual(keys([
      { x: 0, y: 0 }, { x: 1, y: 0 },
      { x: 0, y: 1 }, { x: 1, y: 1 }
    ]))
  })

  it('draws a 15-foot cone from the caster toward the cursor', () => {
    const cells = spellAreaCells({
      area: area({ shape: 'cone', sizeFeet: 15, anchor: 'self' }),
      source: { x: 2, y: 2 },
      cursor: { x: 2, y: 8 },
      width: 10,
      height: 10
    })

    expect(keys(cells)).toEqual(keys([
      { x: 2, y: 3 },
      { x: 1, y: 4 }, { x: 2, y: 4 }, { x: 3, y: 4 },
      { x: 1, y: 5 }, { x: 2, y: 5 }, { x: 3, y: 5 }
    ]))
    expect(keys(cells)).not.toContain('2,2')
  })

  it('uses the spell length rather than the cursor distance for cones', () => {
    const cells = spellAreaCells({
      area: area({ shape: 'cone', sizeFeet: 15, anchor: 'self' }),
      source: { x: 0, y: 5 },
      cursor: { x: 1, y: 5 },
      width: 10,
      height: 10
    })

    expect(keys(cells)).toEqual(keys([
      { x: 1, y: 5 },
      { x: 2, y: 4 }, { x: 2, y: 5 }, { x: 2, y: 6 },
      { x: 3, y: 4 }, { x: 3, y: 5 }, { x: 3, y: 6 }
    ]))
  })

  it('draws a 5-foot-wide line with the full spell length', () => {
    const cardinal = spellAreaCells({
      area: area({ shape: 'line', sizeFeet: 20, anchor: 'self' }),
      source: { x: 0, y: 5 },
      cursor: { x: 9, y: 5 },
      width: 10,
      height: 10
    })
    expect(keys(cardinal)).toEqual(keys([
      { x: 1, y: 5 }, { x: 2, y: 5 }, { x: 3, y: 5 }, { x: 4, y: 5 }
    ]))

    const diagonal = spellAreaCells({
      area: area({ shape: 'line', sizeFeet: 30, anchor: 'self' }),
      source: { x: 0, y: 0 },
      cursor: { x: 8, y: 8 },
      width: 10,
      height: 10
    })
    expect(keys(diagonal)).toEqual(keys([
      { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }, { x: 4, y: 4 }
    ]))
  })

  it('returns no cells when a ranged area has no cursor yet', () => {
    expect(
      spellAreaCells({
        area: area({ shape: 'sphere', sizeFeet: 20, anchor: 'cursor' }),
        source: { x: 2, y: 2 },
        cursor: null,
        width: 10,
        height: 10
      })
    ).toEqual([])
    expect(
      spellAreaCells({
        area: area({ shape: 'cube', sizeFeet: 15, anchor: 'cursor' }),
        source: { x: 2, y: 2 },
        cursor: null,
        width: 10,
        height: 10
      })
    ).toEqual([])
  })

  it('returns no cells when cone/line has no direction', () => {
    expect(
      spellAreaCells({
        area: area({ shape: 'cone', sizeFeet: 15 }),
        source: { x: 2, y: 2 },
        cursor: { x: 2, y: 2 },
        width: 10,
        height: 10
      })
    ).toEqual([])
    expect(
      spellAreaCells({
        area: area({ shape: 'line', sizeFeet: 30 }),
        source: { x: 2, y: 2 },
        cursor: null,
        width: 10,
        height: 10
      })
    ).toEqual([])
  })

  it('never returns cells outside the map', () => {
    const cells = spellAreaCells({
      area: area({ shape: 'sphere', sizeFeet: 50, anchor: 'cursor' }),
      source: { x: 0, y: 0 },
      cursor: { x: 0, y: 0 },
      width: 3,
      height: 2
    })
    expect(cells).toHaveLength(6)
    for (const cell of cells) {
      expect(cell.x).toBeGreaterThanOrEqual(0)
      expect(cell.x).toBeLessThan(3)
      expect(cell.y).toBeGreaterThanOrEqual(0)
      expect(cell.y).toBeLessThan(2)
    }
  })

  it('handles an empty or invalid grid without throwing', () => {
    expect(
      spellAreaCells({
        area: area(),
        source: { x: 0, y: 0 },
        cursor: { x: 0, y: 0 },
        width: 0,
        height: 10
      })
    ).toEqual([])
    expect(
      spellAreaCells({
        area: area(),
        source: { x: 0, y: 0 },
        cursor: { x: 0, y: 0 },
        width: 10,
        height: 10,
        cellSizeFeet: 0
      })
    ).toEqual([])
  })
})
