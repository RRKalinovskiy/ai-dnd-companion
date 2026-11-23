import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { srd2014Pack } from '@content/srd'
import { fullEquipmentCatalog } from '@content/equipment'
import { travelingMerchant } from '@content/tradeGoods'
import { npcs } from '@content/npcs'
import { worldNotes } from '@content/worldNotes'
import {
  CONTENT_BATCHES,
  FEATURE_BATCHES,
  SINGLE_CONTENT_FILES,
  SINGLE_NAME_FILES,
  SPELL_BATCHES
} from '../../src/i18n/content/batches'
import {
  contentTextTables,
  duplicateBatchIds,
  hasLocalizedDescription,
  isProperName,
  localizedDescription,
  mergeBatchModules,
  PROPER_NAMES,
  resolveLocalizedDescription
} from '../../src/i18n/content'
import type { ContentTextTable, ContentTextTables } from '../../src/i18n/content'
import { contentEn, contentRu, localizedName } from '../../src/i18n/contentRu'

const CONTENT_DIR = resolve(process.cwd(), 'src/i18n/content')
const CYRILLIC = /[\u0400-\u04FF]/

function readTable(file: string): ContentTextTable {
  return JSON.parse(readFileSync(resolve(CONTENT_DIR, file), 'utf8')) as ContentTextTable
}

const spellIds = srd2014Pack.spells.map((spell) => spell.id)
const featureIds = srd2014Pack.classes
  .flatMap((classDef) => [
    ...classDef.features.map((feature) => feature.id),
    ...classDef.subclasses.flatMap((subclass) =>
      subclass.features.map((feature) => feature.id)
    )
  ])
  .sort()

function expectContiguous(
  batches: readonly { from: number; to: number; count: number; file: string }[],
  total: number
): void {
  let next = 1
  for (const batch of batches) {
    expect(batch.from, batch.file).toBe(next)
    expect(batch.count, batch.file).toBe(batch.to - batch.from + 1)
    expect(existsSync(resolve(CONTENT_DIR, batch.file)), batch.file).toBe(true)
    next = batch.to + 1
  }
  expect(next - 1).toBe(total)
}

describe('content batch manifest', () => {
  it('covers all 319 spells in eight contiguous 40-id batches', () => {
    expect(SPELL_BATCHES).toHaveLength(8)
    expectContiguous(SPELL_BATCHES, spellIds.length)
    expect(spellIds).toHaveLength(319)
    expect(SPELL_BATCHES.at(-1)?.count).toBe(39)
  })

  it('covers all 269 features in six contiguous 45-id batches', () => {
    expect(FEATURE_BATCHES).toHaveLength(6)
    expectContiguous(FEATURE_BATCHES, featureIds.length)
    expect(featureIds).toHaveLength(269)
    expect(FEATURE_BATCHES.at(-1)?.count).toBe(44)
  })

  it('exposes the combined batch list and single-table files', () => {
    expect(CONTENT_BATCHES).toHaveLength(14)
    for (const file of Object.values(SINGLE_CONTENT_FILES)) {
      expect(existsSync(resolve(CONTENT_DIR, file)), file).toBe(true)
    }
  })

  it('keeps every batch key inside its declared id range', () => {
    for (const batch of SPELL_BATCHES) {
      const allowed = new Set(spellIds.slice(batch.from - 1, batch.to))
      for (const [id, text] of Object.entries(readTable(batch.file))) {
        expect(allowed.has(id), `${batch.file}:${id} outside batch range`).toBe(true)
        expect(text.trim(), `${batch.file}:${id} is empty`).not.toBe('')
        expect(text, `${batch.file}:${id} is not Russian`).toMatch(CYRILLIC)
      }
    }

    for (const batch of FEATURE_BATCHES) {
      const allowed = new Set(featureIds.slice(batch.from - 1, batch.to))
      for (const [id, text] of Object.entries(readTable(batch.file))) {
        expect(allowed.has(id), `${batch.file}:${id} outside batch range`).toBe(true)
        expect(text.trim(), `${batch.file}:${id} is empty`).not.toBe('')
        expect(text, `${batch.file}:${id} is not Russian`).toMatch(CYRILLIC)
      }
    }
  })

  it('has no duplicate ids across batch files', () => {
    const modules: Record<string, ContentTextTable> = {}
    for (const batch of CONTENT_BATCHES) modules[batch.file] = readTable(batch.file)
    expect(duplicateBatchIds(modules)).toEqual([])
  })

  it('keeps the English homebrew table Latin and the Russian tables Cyrillic', () => {
    for (const [id, text] of Object.entries(readTable(SINGLE_CONTENT_FILES.enHomebrew))) {
      expect(text.trim(), `en-homebrew:${id} is empty`).not.toBe('')
      expect(text, `en-homebrew:${id} is not English`).toMatch(/[A-Za-z]/)
    }
    for (const file of [
      SINGLE_CONTENT_FILES.ruItems,
      SINGLE_CONTENT_FILES.ruNpcs,
      SINGLE_CONTENT_FILES.ruWorld
    ]) {
      for (const [id, text] of Object.entries(readTable(file))) {
        expect(text.trim(), `${file}:${id} is empty`).not.toBe('')
        expect(text, `${file}:${id} is not Russian`).toMatch(CYRILLIC)
      }
    }
  })

  it('merges modules in deterministic file order', () => {
    const merged = mergeBatchModules({
      './ru-spells-02.json': { b: 'second' },
      './ru-spells-01.json': { a: 'first' }
    })
    expect(merged).toEqual({ a: 'first', b: 'second' })
    expect(duplicateBatchIds({ 'a.json': { x: '1' }, 'b.json': { x: '2' } })).toEqual(['x'])
  })
})

describe('localizedDescription priority', () => {
  const tables: ContentTextTables = {
    ru: {
      spell: { fireball: 'Огненный шар: русское описание.' },
      feature: {},
      item: {},
      npc: {},
      world: {}
    },
    en: {
      spells: { fireball: 'Fireball: clean English override.' },
      homebrew: { 'npc-mira-tallen': 'Mira Tallen, priestess of the Morning Lord.' }
    }
  }

  it('prefers the Russian table for Russian SRD content', () => {
    expect(localizedDescription('spell', 'fireball', 'English source', 'ru', tables)).toBe(
      'Огненный шар: русское описание.'
    )
    expect(resolveLocalizedDescription('spell', 'fireball', 'English source', 'ru', tables)).toEqual({
      text: 'Огненный шар: русское описание.',
      translated: true,
      locale: 'ru'
    })
  })

  it('keeps the English source for SRD content without an override', () => {
    expect(localizedDescription('spell', 'wish', 'Wish source', 'en', tables)).toBe(
      'Wish source'
    )
    expect(hasLocalizedDescription('spell', 'wish', 'en', tables)).toBe(false)
  })

  it('prefers a clean English override over the SRD source', () => {
    expect(localizedDescription('spell', 'fireball', 'English source', 'en', tables)).toBe(
      'Fireball: clean English override.'
    )
    expect(hasLocalizedDescription('spell', 'fireball', 'en', tables)).toBe(true)
  })

  it('prefers en-homebrew for homebrew content in English', () => {
    expect(
      localizedDescription('npc', 'npc-mira-tallen', 'Мира Таллен — жрица.', 'en', tables)
    ).toBe('Mira Tallen, priestess of the Morning Lord.')
  })

  it('falls back to the homebrew source when English is missing', () => {
    const result = resolveLocalizedDescription(
      'npc',
      'npc-selvin-crow',
      'Селвин Кроу — контрабандист.',
      'en',
      tables
    )
    expect(result.text).toBe('Селвин Кроу — контрабандист.')
    expect(result.translated).toBe(false)
  })

  it('falls back to the id when even the source is empty', () => {
    expect(localizedDescription('world', 'world-empty', '   ', 'ru', tables)).toBe('world-empty')
  })

  it('exposes empty-but-valid aggregated tables before the translation pass', () => {
    expect(contentTextTables.ru.spell).toEqual(expect.any(Object))
    expect(contentTextTables.en.homebrew).toEqual(expect.any(Object))
    expect(hasLocalizedDescription('spell', 'not-a-real-spell', 'ru')).toBe(false)
  })
})

describe('C-00 clean English spell overrides', () => {
  const overrides = readTable(SINGLE_CONTENT_FILES.enSpellOverrides)
  const labelled = srd2014Pack.spells.filter((spell) =>
    /[\u0400-\u04FF]/.test(spell.description)
  )

  it('covers exactly the 233 spells with Russian labels in the source pack', () => {
    expect(labelled).toHaveLength(233)
    expect(Object.keys(overrides).sort()).toEqual(labelled.map((spell) => spell.id).sort())
  })

  it('contains no Cyrillic and preserves every rule value', () => {
    for (const spell of labelled) {
      const text = overrides[spell.id] ?? ''
      expect(text.trim(), spell.id).not.toBe('')
      expect(text, spell.id).not.toMatch(/[\u0400-\u04FF]/)
      const expected = spell.description
        .replaceAll('На больших уровнях:', 'At Higher Levels:')
        .replaceAll('Материальный компонент:', 'Material Component:')
        .replaceAll('Триггер:', 'Trigger:')
      expect(text, spell.id).toBe(expected)
    }
  })

  it('uses the standard English section labels', () => {
    expect(overrides.fireball).toContain('At Higher Levels:')
    expect(overrides['dancing-lights']).toContain('Material Component:')
    expect(overrides.shield).toContain('Trigger:')
  })

  it('is preferred by the English resolver', () => {
    const source = srd2014Pack.spells.find((spell) => spell.id === 'fireball')
    expect(source).toBeDefined()
    const result = resolveLocalizedDescription(
      'spell',
      'fireball',
      source?.description ?? '',
      'en'
    )
    expect(result.translated).toBe(true)
    expect(result.text).toBe(overrides.fireball)
    expect(result.text).not.toMatch(/[\u0400-\u04FF]/)
  })
})

describe('names policy', () => {
  const itemIds = [
    ...new Set([
      ...fullEquipmentCatalog.map((item) => item.id),
      ...travelingMerchant.goods.map((good) => good.id)
    ])
  ].sort()
  const tradeGoodIds = travelingMerchant.goods.map((good) => good.id).sort()
  const npcIds = [...npcs.map((npc) => npc.id), travelingMerchant.id].sort()
  const worldIds = worldNotes.map((note) => note.id).sort()

  it('covers every catalog item id with one Russian name and no duplicates', () => {
    expect(itemIds).toHaveLength(92)
    expect(Object.keys(contentRu.items).sort()).toEqual(itemIds)
    const names = Object.values(contentRu.items)
    expect(names.every((name) => name.trim() !== '')).toBe(true)
    expect(names.every((name) => /[А-Яа-яЁё]/.test(name))).toBe(true)
    expect(new Set(names).size).toBe(names.length)
  })

  it('provides English names only for Russian-origin trade goods', () => {
    expect(Object.keys(contentEn.items ?? {}).sort()).toEqual(tradeGoodIds)
    const names = Object.values(contentEn.items ?? {})
    expect(names.every((name) => /[A-Za-z]/.test(name))).toBe(true)
    expect(new Set(names).size).toBe(names.length)
  })

  it('resolves item names per locale', () => {
    expect(localizedName('item', 'longsword', 'Longsword', 'ru')).toBe('Длинный меч')
    expect(localizedName('item', 'longsword', 'Longsword', 'en')).toBe('Longsword')
    expect(localizedName('item', 'potion-of-healing', 'Зелье лечения', 'ru')).toBe(
      'Зелье лечения'
    )
    expect(localizedName('item', 'potion-of-healing', 'Зелье лечения', 'en')).toBe(
      'Potion of Healing'
    )
  })

  it('covers NPC and world names in the English tables', () => {
    expect(Object.keys(contentEn.npcs ?? {}).sort()).toEqual(npcIds)
    expect(Object.keys(contentEn.world ?? {}).sort()).toEqual(worldIds)
    const englishNames = [
      ...Object.values(contentEn.npcs ?? {}),
      ...Object.values(contentEn.world ?? {})
    ]
    expect(new Set(englishNames).size).toBe(englishNames.length)

    for (const npc of npcs) {
      const english = localizedName('npc', npc.id, npc.name, 'en')
      expect(english).toMatch(/[A-Za-z]/)
      expect(english).not.toBe(npc.name)
      expect(localizedName('npc', npc.id, npc.name, 'ru')).toBe(npc.name)
    }

    for (const note of worldNotes) {
      const english = localizedName('world', note.id, note.title, 'en')
      expect(english).toMatch(/[A-Za-z]/)
      expect(english).not.toBe(note.title)
      expect(localizedName('world', note.id, note.title, 'ru')).toBe(note.title)
    }
  })

  it('keeps brand names out of translation and in a separate whitelist', () => {
    for (const file of Object.values(SINGLE_NAME_FILES)) {
      expect(existsSync(resolve(CONTENT_DIR, file)), file).toBe(true)
    }
    expect(PROPER_NAMES).toContain('D&D')
    expect(PROPER_NAMES).toContain('SRD 5.1')
    expect(new Set(PROPER_NAMES).size).toBe(PROPER_NAMES.length)
    expect(isProperName('  d&d ')).toBe(true)
    expect(isProperName('Dungeons & Dragons')).toBe(true)
    expect(isProperName('Mira Tallen')).toBe(false)
    expect(localizedName('item', 'not-an-item', 'D&D', 'ru')).toBe('D&D')
  })
})
