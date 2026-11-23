import type { Locale } from './types'

/** localStorage key used by the renderer to persist the language choice. */
export const LOCALE_STORAGE_KEY = 'ai-dnd.locale'

/** Minimal storage surface, so tests can pass an in-memory object. */
export interface LocaleStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

/** Type guard for values restored from storage or IPC. */
export function isLocale(value: unknown): value is Locale {
  return value === 'ru' || value === 'en'
}

function browserStorage(): LocaleStorage | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    // Privacy modes can throw on access; fall back to the in-memory default.
    return null
  }
}

/**
 * Reads the persisted UI locale. Invalid, missing or unreadable values fall
 * back to Russian, which is the product's primary language.
 */
export function readStoredLocale(storage: LocaleStorage | null = browserStorage()): Locale {
  if (storage === null) return 'ru'
  try {
    const value = storage.getItem(LOCALE_STORAGE_KEY)
    return isLocale(value) ? value : 'ru'
  } catch {
    return 'ru'
  }
}

/** Persists the UI locale; storage failures are non-fatal. */
export function writeStoredLocale(
  locale: Locale,
  storage: LocaleStorage | null = browserStorage()
): void {
  if (storage === null) return
  try {
    storage.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // A full or unavailable storage must not break the language switch.
  }
}

/**
 * Module-level locale read by non-React content helpers.
 *
 * `LocalizationProvider` keeps this in sync with its rendered locale, so
 * `localizedName` / `localizedDescription` and the spell metadata helpers do
 * not need a hook at every call site. React components that own state still
 * read `useI18n()`; this bridge only covers pure formatting helpers.
 */
let activeLocale: Locale = 'ru'

export function setActiveLocale(locale: Locale): void {
  activeLocale = locale
}

export function getActiveLocale(): Locale {
  return activeLocale
}
