import { getActiveLocale } from '../locale'
import type { Locale } from '../types'
import type {
  ContentDescriptionKind,
  ContentTextTable,
  ContentTextTables,
  LocalizedDescriptionResult
} from './types'
import enSpellOverridesData from './en-spell-overrides.json'
import enHomebrewData from './en-homebrew.json'

export type {
  ContentBatchDefinition,
  ContentDescriptionKind,
  ContentNameKind,
  ContentNameKindInput,
  ContentNameTableKey,
  ContentNameTables,
  ContentTextTable,
  ContentTextTables,
  LocalizedDescriptionResult,
  PartialContentNameTables
} from './types'
export { PROPER_NAMES, isProperName } from './properNames'

/** Merges batch tables in deterministic file order; later batches win. */
export function mergeContentTables(tables: readonly ContentTextTable[]): ContentTextTable {
  const merged: ContentTextTable = {}
  for (const table of tables) {
    for (const [id, text] of Object.entries(table)) {
      merged[id] = text
    }
  }
  return merged
}

/** Merges a Vite `import.meta.glob` result, sorted by file name. */
export function mergeBatchModules(
  modules: Record<string, ContentTextTable>
): ContentTextTable {
  return mergeContentTables(
    Object.keys(modules)
      .sort()
      .map((file) => modules[file])
      .filter((table): table is ContentTextTable => table !== undefined)
  )
}

/** Duplicate ids are authoring errors; the audit test reports them. */
export function duplicateBatchIds(
  modules: Record<string, ContentTextTable>
): readonly string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const [file, table] of Object.entries(modules)) {
    if (!file.endsWith('.json')) continue
    for (const id of Object.keys(table)) {
      if (seen.has(id)) duplicates.add(id)
      seen.add(id)
    }
  }
  return [...duplicates].sort()
}

const ruSpellModules = import.meta.glob<ContentTextTable>('./ru-spells-*.json', {
  eager: true,
  import: 'default'
})
const ruFeatureModules = import.meta.glob<ContentTextTable>('./ru-features-*.json', {
  eager: true,
  import: 'default'
})
const ruItemModules = import.meta.glob<ContentTextTable>('./ru-items.json', {
  eager: true,
  import: 'default'
})
const ruNpcModules = import.meta.glob<ContentTextTable>('./ru-npcs.json', {
  eager: true,
  import: 'default'
})
const ruWorldModules = import.meta.glob<ContentTextTable>('./ru-world.json', {
  eager: true,
  import: 'default'
})

/**
 * Aggregated translation tables.
 *
 * Empty until the translation batches land. Keeping the empty tables in the
 * bundle makes the resolver stable: adding a batch is a data-only change.
 */
export const contentTextTables: ContentTextTables = {
  ru: {
    spell: mergeBatchModules(ruSpellModules),
    feature: mergeBatchModules(ruFeatureModules),
    item: mergeBatchModules(ruItemModules),
    npc: mergeBatchModules(ruNpcModules),
    world: mergeBatchModules(ruWorldModules)
  },
  en: {
    spells: enSpellOverridesData as ContentTextTable,
    homebrew: enHomebrewData as ContentTextTable
  }
}

/**
 * Resolves a long description with the documented priority:
 *
 * - active `ru`: RU batch table -> source text;
 * - active `en` spell: clean `en-spell-overrides` -> source text;
 * - active `en` other: `en-homebrew` table -> source text.
 *
 * `translated` reports whether a table actually supplied the text, so the UI
 * can distinguish "English source" from an explicit override. The raw source is
 * always preserved because no translation pass is allowed to blank content.
 */
export function resolveLocalizedDescription(
  kind: ContentDescriptionKind,
  id: string,
  source: string,
  locale: Locale = getActiveLocale(),
  tables: ContentTextTables = contentTextTables
): LocalizedDescriptionResult {
  const table =
    locale === 'ru'
      ? tables.ru[kind]
      : kind === 'spell'
        ? tables.en.spells
        : tables.en.homebrew
  const translated = table[id]
  if (translated !== undefined && translated.trim() !== '') {
    return { text: translated, translated: true, locale }
  }
  const fallback = source.trim() !== '' ? source : id
  return { text: fallback, translated: false, locale }
}

/** Convenience wrapper when the caller only needs the text. */
export function localizedDescription(
  kind: ContentDescriptionKind,
  id: string,
  source: string,
  locale: Locale = getActiveLocale(),
  tables: ContentTextTables = contentTextTables
): string {
  return resolveLocalizedDescription(kind, id, source, locale, tables).text
}

/** True when the active locale has an explicit table entry for this id. */
export function hasLocalizedDescription(
  kind: ContentDescriptionKind,
  id: string,
  locale: Locale = getActiveLocale(),
  tables: ContentTextTables = contentTextTables
): boolean {
  const table =
    locale === 'ru'
      ? tables.ru[kind]
      : kind === 'spell'
        ? tables.en.spells
        : tables.en.homebrew
  return table[id] !== undefined && table[id]?.trim() !== ''
}
