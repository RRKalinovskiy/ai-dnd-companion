import type { Locale } from '../types'

/** Content families whose long text is stored in translation batches. */
export type ContentDescriptionKind = 'spell' | 'feature' | 'item' | 'npc' | 'world'

/** Flat `content id -> long text` table. Names never live here. */
export type ContentTextTable = Record<string, string>

/** Translation tables split by active locale and content family. */
export interface ContentTextTables {
  ru: Record<ContentDescriptionKind, ContentTextTable>
  en: {
    /** Clean English overrides for SRD spells (C-00), checked before source. */
    spells: ContentTextTable
    /** English text for Russian-origin homebrew (items, NPCs, world, features). */
    homebrew: ContentTextTable
  }
}

/** Result of resolving one description, useful for audit and UI badges. */
export interface LocalizedDescriptionResult {
  text: string
  translated: boolean
  locale: Locale
}

/** A deterministic translation batch over an ordered source collection. */
export interface ContentBatchDefinition {
  file: string
  kind: 'spells' | 'features'
  /** 1-based inclusive index into the source pack order. */
  from: number
  /** 1-based inclusive index into the source pack order. */
  to: number
  count: number
}

/** Singular content kinds accepted by `localizedName`. */
export type ContentNameKind =
  | 'class'
  | 'subclass'
  | 'spell'
  | 'condition'
  | 'feature'
  | 'item'
  | 'npc'
  | 'world'

/** Plural table names, accepted as an alias for read convenience. */
export type ContentNameTableKey =
  | 'classes'
  | 'subclasses'
  | 'spells'
  | 'conditions'
  | 'features'
  | 'items'
  | 'npcs'
  | 'world'

/** Singular UI kinds plus table names, so both call styles type-check. */
export type ContentNameKindInput = ContentNameKind | ContentNameTableKey

/** Full name tables. Locale-specific tables may declare only their keys. */
export interface ContentNameTables {
  classes: Record<string, string>
  subclasses: Record<string, string>
  spells: Record<string, string>
  conditions: Record<string, string>
  features: Record<string, string>
  items: Record<string, string>
  npcs: Record<string, string>
  world: Record<string, string>
}

/** Locale tables that only override some content families. */
export type PartialContentNameTables = Partial<
  Record<ContentNameTableKey, Record<string, string>>
>
