import { useCallback, useEffect, useState } from 'react'
import type { ReactElement } from 'react'

import { LocalizationProvider } from '../i18n'
import { readStoredLocale, writeStoredLocale } from '../i18n/locale'
import type { Locale } from '../i18n'
import App from './App'

/**
 * Owns the app-level locale so the provider stays controlled.
 *
 * The choice is persisted in `localStorage`; changing it re-renders the whole
 * tree immediately, with no reload. `document.lang` follows for assistive
 * technology and typography.
 */
export function Root(): ReactElement {
  const [locale, setLocaleState] = useState<Locale>(() => readStoredLocale())

  const handleLocaleChange = useCallback((next: Locale): void => {
    setLocaleState(next)
    writeStoredLocale(next)
  }, [])

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  return (
    <LocalizationProvider locale={locale} onLocaleChange={handleLocaleChange}>
      <App />
    </LocalizationProvider>
  )
}

export default Root
