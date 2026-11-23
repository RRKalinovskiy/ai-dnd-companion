import { createElement } from 'react'
import type { ReactElement } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'

import { LocalizationProvider, useI18n } from '../../src/i18n'
import { createTranslator } from '../../src/i18n/translator'
import SettingsPanel from '../../src/renderer/components/SettingsPanel'
import NpcCard from '../../src/renderer/components/NpcCard'
import { npcs } from '@content/npcs'
import {
  isLocale,
  readStoredLocale,
  setActiveLocale,
  writeStoredLocale
} from '../../src/i18n/locale'
import type { LocaleStorage } from '../../src/i18n/locale'
import { localizedName } from '../../src/i18n/contentRu'
import {
  localizeCastingTime,
  localizeComponents,
  localizeSpellSchool
} from '../../src/i18n/spellMetaRu'

function memoryStorage(initial: Record<string, string> = {}): LocaleStorage & {
  data: Map<string, string>
} {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    }
  }
}

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

function Probe(): ReactElement {
  const { t, locale } = useI18n()
  return createElement(
    'span',
    { 'data-locale': locale },
    `${t('nav.character')}|${t('settings.language')}`
  )
}

describe('persisted locale', () => {
  it('defaults to Russian when storage is missing or invalid', () => {
    expect(readStoredLocale(null)).toBe('ru')
    expect(readStoredLocale(memoryStorage())).toBe('ru')
    expect(readStoredLocale(memoryStorage({ 'ai-dnd.locale': 'de' }))).toBe('ru')
  })

  it('round-trips a supported locale', () => {
    const storage = memoryStorage()
    writeStoredLocale('en', storage)
    expect(storage.data.get('ai-dnd.locale')).toBe('en')
    expect(readStoredLocale(storage)).toBe('en')
    writeStoredLocale('ru', storage)
    expect(readStoredLocale(storage)).toBe('ru')
  })

  it('survives a storage that throws', () => {
    const throwing: LocaleStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      }
    }
    expect(readStoredLocale(throwing)).toBe('ru')
    expect(() => writeStoredLocale('en', throwing)).not.toThrow()
  })

  it('validates locale values', () => {
    expect(isLocale('ru')).toBe(true)
    expect(isLocale('en')).toBe(true)
    expect(isLocale('de')).toBe(false)
    expect(isLocale(null)).toBe(false)
  })
})

describe('provider locale switching', () => {
  it('renders English without a reload when controlled with locale="en"', () => {
    const html = renderToStaticMarkup(
      createElement(LocalizationProvider, {
        locale: 'en',
        children: createElement(Probe)
      })
    )
    expect(html).toContain('data-locale="en"')
    expect(html).toContain('Character|Interface language')
  })

  it('renders Russian for locale="ru"', () => {
    const html = renderToStaticMarkup(
      createElement(LocalizationProvider, {
        locale: 'ru',
        children: createElement(Probe)
      })
    )
    expect(html).toContain('data-locale="ru"')
    expect(html).toContain('Персонаж|Язык интерфейса')
  })

  it('keeps the key in production and marks it only when asked', () => {
    const production = createTranslator({})
    const development = createTranslator(
      {},
      { formatMissingKey: (key) => `⟦${key}⟧` }
    )
    expect(production.t('missing.key')).toBe('missing.key')
    expect(development.t('missing.key')).toBe('⟦missing.key⟧')
  })

  it('renders the language switch in Settings for both locales', () => {
    const renderSettings = (locale: 'ru' | 'en'): string =>
      renderToStaticMarkup(
        createElement(LocalizationProvider, {
          locale,
          children: createElement(SettingsPanel, { onClose: () => undefined })
        })
      )

    const ru = renderSettings('ru')
    expect(ru).toContain('Язык интерфейса')
    expect(ru).toContain('Применяется сразу, без перезагрузки.')
    expect(ru).toContain('aria-pressed="true"')

    const en = renderSettings('en')
    expect(en).toContain('Interface language')
    expect(en).toContain('Applies immediately, without a reload.')
    expect(en).toContain('Russian')
    expect(en).toContain('English')
  })

  it('switches NPC names through the active-locale bridge', () => {
    const npc = npcs[0]
    expect(npc).toBeDefined()
    if (npc === undefined) return

    const renderNpc = (locale: 'ru' | 'en'): string =>
      renderToStaticMarkup(
        createElement(LocalizationProvider, {
          locale,
          children: createElement(NpcCard, { npc })
        })
      )

    expect(renderNpc('ru')).toContain('Мира Таллен')
    expect(renderNpc('en')).toContain('Mira Tallen')
  })

  it('wires the app root as a controlled, persisted provider', () => {
    const main = source('src/renderer/main.tsx')
    const root = source('src/renderer/Root.tsx')
    const settings = source('src/renderer/components/SettingsPanel.tsx')

    expect(main).not.toContain('locale="ru"')
    expect(main).toContain("from './Root'")
    expect(main).toContain('<Root />')

    expect(root).toContain('readStoredLocale')
    expect(root).toContain('writeStoredLocale')
    expect(root).toContain('onLocaleChange')
    expect(root).toContain('document.documentElement.lang')

    expect(settings).toContain('useI18n')
    expect(settings).toContain("setLocale('ru')")
    expect(settings).toContain("setLocale('en')")
    expect(settings).toContain("aria-pressed={locale === 'ru'}")
    expect(settings).toContain("t('settings.languageHint')")

    expect(source('src/renderer/components/SpellPanel.tsx')).toContain(
      "localizedDescription('spell'"
    )
    expect(source('src/renderer/components/CharacterSheet.tsx')).toContain(
      "localizedDescription('spell'"
    )
  })
})

describe('content helpers follow the active locale', () => {
  afterEach(() => {
    setActiveLocale('ru')
  })

  it('switches SRD names between the Russian table and the English source', () => {
    setActiveLocale('ru')
    expect(localizedName('spell', 'fireball', 'Fireball')).toBe('Огненный шар')
    setActiveLocale('en')
    expect(localizedName('spell', 'fireball', 'Fireball')).toBe('Fireball')
    expect(localizedName('class', 'wizard', 'Wizard')).toBe('Wizard')
  })

  it('lets an explicit locale override the active locale', () => {
    setActiveLocale('en')
    expect(localizedName('spell', 'wish', 'Wish', 'ru')).toBe('Желание')
  })

  it('localizes spell school, casting time and components per locale', () => {
    expect(localizeSpellSchool('Evocation', 'ru')).toBe('Воплощение')
    expect(localizeSpellSchool('Evocation', 'en')).toBe('Evocation')
    expect(localizeCastingTime('1 action', 'ru')).toBe('1 действие')
    expect(localizeCastingTime('1 action', 'en')).toBe('1 action')
    expect(localizeComponents(['V', 'S'], 'ru')).toBe('В, С')
    expect(localizeComponents(['V', 'S'], 'en')).toBe('V, S')
  })
})
