import { en } from './en'
import { ru } from './ru'
import { createTranslator } from './translator'
import { getActiveLocale } from './locale'
import type { Dictionary, Locale, TranslationParams } from './types'

export type { Dictionary, Locale, TranslationParams, Translator } from './types'
export type { TranslationKey } from './ru'
export type { TranslatorOptions } from './translator'
export type { I18n, LocalizationProviderProps } from './provider'

export { en, ru }
export {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  createTranslator,
  formatNumber,
  interpolate,
  pluralRu
} from './translator'
export {
  LOCALE_STORAGE_KEY,
  getActiveLocale,
  isLocale,
  readStoredLocale,
  setActiveLocale,
  writeStoredLocale
} from './locale'
export type { LocaleStorage } from './locale'
export { LocalizationProvider, useI18n } from './provider'

/** All bundled dictionaries, keyed by locale. */
export const dictionaries: Record<Locale, Dictionary> = { ru, en }

/**
 * Default translator (Russian, English fallback) for module-scope strings.
 * React components should use `useI18n()` so locale changes re-render.
 */
export const t = createTranslator(ru).t

/**
 * Translator for the active locale, for non-React modules such as the game
 * store. Reads the locale on every call, so it follows the settings switch.
 */
export function translateActive(key: string, params?: TranslationParams): string {
  const locale = getActiveLocale()
  return createTranslator(dictionaries[locale], { locale }).t(key, params)
}
