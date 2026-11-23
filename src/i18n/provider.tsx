import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'

import { en } from './en'
import { ru } from './ru'
import { setActiveLocale } from './locale'
import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  createTranslator,
  formatNumber
} from './translator'
import type { Dictionary, Locale, TranslationParams } from './types'

/** Vite exposes DEV in the renderer; guard for non-bundled test runners. */
const IS_DEV = typeof import.meta !== 'undefined' && import.meta.env?.DEV === true

/** Development-only marker that makes an untranslated key obvious in the UI. */
const devMissingKey = (key: string): string => `⟦${key}⟧`

/** Public shape of the localization context. */
export interface I18n {
  readonly locale: Locale
  /** Switches the provider's own locale; a controlled `locale` prop wins. */
  readonly setLocale: (locale: Locale) => void
  /** Translates a key; falls back to English, then to the key itself. */
  readonly t: (key: string, params?: TranslationParams) => string
  /** True when the key exists in the active or fallback dictionary. */
  readonly has: (key: string) => boolean
  /** Number formatting for the active locale. */
  readonly formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string
}

export interface LocalizationProviderProps {
  children: ReactNode
  /** Controlled locale. When omitted, the provider starts in Russian. */
  locale?: Locale
  /** Overrides the dictionary for the active locale. */
  dictionary?: Dictionary
  /** Language used when a key is missing; defaults to English. */
  fallbackLocale?: Locale
  /** Overrides the fallback dictionary. */
  fallbackDictionary?: Dictionary
  /** Called once per key missing from both dictionaries. */
  onMissingKey?: (key: string, locale: Locale) => void
  /** Notifies the owner when `setLocale` runs. Required for controlled use. */
  onLocaleChange?: (locale: Locale) => void
}

const defaultTranslator = createTranslator(ru, {
  locale: DEFAULT_LOCALE,
  fallbackDictionary: en
})

/**
 * Components can call `useI18n` even before the provider is mounted; in that
 * case Russian with the English fallback is used.
 */
const I18nContext = createContext<I18n>({
  locale: DEFAULT_LOCALE,
  setLocale: () => undefined,
  t: defaultTranslator.t,
  has: defaultTranslator.has,
  formatNumber: (value, options) => formatNumber(value, DEFAULT_LOCALE, options)
})

export function LocalizationProvider({
  children,
  locale: localeProp,
  dictionary,
  fallbackLocale = FALLBACK_LOCALE,
  fallbackDictionary,
  onMissingKey,
  onLocaleChange
}: LocalizationProviderProps): ReactElement {
  const [internalLocale, setInternalLocale] = useState<Locale>(localeProp ?? DEFAULT_LOCALE)
  const locale = localeProp ?? internalLocale
  const warnedKeys = useRef<Set<string>>(new Set())

  // Keep non-React content helpers (`localizedName`, `localizedDescription`,
  // spell metadata) on the same locale as the rendered provider. This is an
  // idempotent assignment, not React state, and runs before children render.
  setActiveLocale(locale)

  const handleMissingKey = useCallback(
    (key: string, missingLocale: Locale): void => {
      onMissingKey?.(key, missingLocale)
      if (!IS_DEV || warnedKeys.current.has(key)) return
      warnedKeys.current.add(key)
      console.warn(`[i18n] missing key "${key}" for locale "${missingLocale}"`)
    },
    [onMissingKey]
  )

  const activeDictionary = dictionary ?? (locale === 'en' ? en : ru)
  const fallback = fallbackDictionary ?? (fallbackLocale === 'ru' ? ru : en)

  const translator = useMemo(
    () =>
      createTranslator(activeDictionary, {
        locale,
        fallbackDictionary: fallback,
        onMissingKey: handleMissingKey,
        ...(IS_DEV ? { formatMissingKey: devMissingKey } : {})
      }),
    [activeDictionary, fallback, handleMissingKey, locale]
  )

  const setLocale = useCallback(
    (next: Locale): void => {
      setInternalLocale(next)
      onLocaleChange?.(next)
    },
    [onLocaleChange]
  )

  const value = useMemo<I18n>(
    () => ({
      locale,
      setLocale,
      t: translator.t,
      has: translator.has,
      formatNumber: (number, options) => formatNumber(number, locale, options)
    }),
    [locale, setLocale, translator]
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

/** Returns the current translator and locale helpers. */
export function useI18n(): I18n {
  return useContext(I18nContext)
}
