/** Supported UI locales. Russian is the primary language, English is the fallback. */
export type Locale = 'ru' | 'en'

/** Values substituted into `{placeholder}` slots of a translation. */
export type TranslationParams = Record<string, string | number>

/** Flat `key -> text` map. Keys use dot notation, for example `nav.character`. */
export type Dictionary = Record<string, string>

/** Minimal translator contract shared by the provider and unit tests. */
export interface Translator {
  readonly locale: Locale
  /** Translates a key, falls back to English and then to the key itself. */
  readonly t: (key: string, params?: TranslationParams) => string
  /** True when the key exists in the primary or fallback dictionary. */
  readonly has: (key: string) => boolean
}
