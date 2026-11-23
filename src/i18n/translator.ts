import { en } from './en'
import type { Dictionary, Locale, TranslationParams, Translator } from './types'

/** Primary UI language. */
export const DEFAULT_LOCALE: Locale = 'ru'
/** Language used when the primary dictionary has no key. */
export const FALLBACK_LOCALE: Locale = 'en'

export interface TranslatorOptions {
  /** Locale reported by the translator; defaults to Russian. */
  locale?: Locale
  /** Dictionary consulted when the primary one misses a key. */
  fallbackDictionary?: Dictionary
  /** Called only when a key is absent from both dictionaries. */
  onMissingKey?: (key: string, locale: Locale) => void
  /**
   * Builds the visible text for a key missing from both dictionaries.
   * Production keeps the raw key; development can mark it for reviewers.
   */
  formatMissingKey?: (key: string) => string
}

const PLACEHOLDER_PATTERN = /\{([a-zA-Z0-9_.-]+)\}/g

function lookup(dictionary: Dictionary, key: string): string | undefined {
  return Object.hasOwn(dictionary, key) ? dictionary[key] : undefined
}

/** Replaces `{name}` slots; unknown placeholders stay untouched. */
export function interpolate(template: string, params?: TranslationParams): string {
  if (params === undefined) return template
  return template.replace(PLACEHOLDER_PATTERN, (placeholder, name: string) => {
    const value = params[name]
    return value === undefined ? placeholder : String(value)
  })
}

/**
 * Creates an independent translator. The fallback chain is:
 * primary dictionary -> fallback dictionary (English by default) -> the key.
 */
export function createTranslator(
  dictionary: Dictionary,
  options: TranslatorOptions = {}
): Translator {
  const locale = options.locale ?? DEFAULT_LOCALE
  const fallbackDictionary = options.fallbackDictionary ?? en
  const onMissingKey = options.onMissingKey
  const formatMissingKey = options.formatMissingKey

  const t = (key: string, params?: TranslationParams): string => {
    const primary = lookup(dictionary, key)
    if (primary !== undefined) return interpolate(primary, params)

    const fallback = lookup(fallbackDictionary, key)
    if (fallback !== undefined) return interpolate(fallback, params)

    onMissingKey?.(key, locale)
    return formatMissingKey === undefined ? key : formatMissingKey(key)
  }

  const has = (key: string): boolean =>
    lookup(dictionary, key) !== undefined || lookup(fallbackDictionary, key) !== undefined

  return { locale, t, has }
}

/** Locale-aware number formatting; uses the platform `Intl` data. */
export function formatNumber(
  value: number,
  locale: Locale = DEFAULT_LOCALE,
  options?: Intl.NumberFormatOptions
): string {
  return new Intl.NumberFormat(locale, options).format(value)
}

/** Russian plural form: 1 навык, 2 навыка, 5 навыков. */
export function pluralRu(
  count: number,
  one: string,
  few: string,
  many: string
): string {
  const absolute = Math.abs(count)
  const mod100 = absolute % 100
  const mod10 = absolute % 10
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}
