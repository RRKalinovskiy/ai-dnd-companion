import { describe, expect, it } from 'vitest'

import { en } from '../../src/i18n/en'
import { ru } from '../../src/i18n/ru'
import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  createTranslator,
  formatNumber,
  interpolate,
  pluralRu
} from '../../src/i18n/translator'

const REQUIRED_KEYS = [
  'nav.character',
  'nav.combat',
  'nav.journal',
  'nav.companions',
  'nav.settings',
  'action.newCharacter',
  'action.dice',
  'action.notes',
  'action.equipment',
  'action.spells',
  'action.fullSheet',
  'action.create',
  'action.cancel',
  'action.close',
  'action.search',
  'common.hp',
  'common.ac',
  'common.level',
  'common.levels',
  'settings.title',
  'settings.language',
  'settings.languageHint',
  'sheet.title',
  'builder.title',
  'errors.generic'
] as const satisfies ReadonlyArray<keyof typeof ru>

describe('createTranslator', () => {
  it('translates Russian keys', () => {
    const t = createTranslator(ru)

    expect(t.locale).toBe('ru')
    expect(t.t('nav.character')).toBe('Персонаж')
    expect(t.t('action.dice')).toBe('Кубики')
    expect(t.t('common.ac')).toBe('КД')
    expect(t.t('errors.generic')).toBe('Что-то пошло не так. Попробуйте ещё раз.')
  })

  it('substitutes string and number params', () => {
    const t = createTranslator({
      greeting: 'Привет, {name}!',
      session: 'Сессия {number}',
      pair: '{left} из {right}'
    })

    expect(t.t('greeting', { name: 'Талия' })).toBe('Привет, Талия!')
    expect(t.t('session', { number: 3 })).toBe('Сессия 3')
    expect(t.t('pair', { left: 2, right: 5 })).toBe('2 из 5')
  })

  it('leaves unknown or omitted placeholders untouched', () => {
    const t = createTranslator({ greeting: 'Привет, {name}!' })

    expect(t.t('greeting')).toBe('Привет, {name}!')
    expect(t.t('greeting', { other: 'x' })).toBe('Привет, {name}!')
  })

  it('falls back to English when the primary dictionary misses a key', () => {
    const t = createTranslator({ greeting: 'Привет' })

    expect(t.t('greeting')).toBe('Привет')
    expect(t.t('nav.character')).toBe('Character')
    expect(t.t('app.session', { number: 3 })).toBe('Session 3')
  })

  it('prefers the primary dictionary over the fallback', () => {
    const t = createTranslator({ 'nav.character': 'Герой' })

    expect(t.t('nav.character')).toBe('Герой')
    expect(en['nav.character']).toBe('Character')
  })

  it('returns the key itself when both dictionaries miss it', () => {
    const t = createTranslator({})

    expect(t.t('missing.key')).toBe('missing.key')
  })

  it('formats missing keys for development without changing translation', () => {
    const t = createTranslator(
      {},
      { formatMissingKey: (key) => `⟦${key}⟧` }
    )

    expect(t.t('missing.key')).toBe('⟦missing.key⟧')
    expect(t.t('nav.character')).toBe('Character')
  })

  it('reports missing keys through onMissingKey only when both miss', () => {
    const missing: Array<{ key: string; locale: string }> = []
    const t = createTranslator(
      { greeting: 'Привет' },
      {
        locale: 'ru',
        onMissingKey: (key, locale) => {
          missing.push({ key, locale })
        }
      }
    )

    expect(t.t('greeting')).toBe('Привет')
    expect(t.t('nav.character')).toBe('Character')
    expect(t.t('missing.key')).toBe('missing.key')
    expect(missing).toEqual([{ key: 'missing.key', locale: 'ru' }])
  })

  it('supports a custom fallback dictionary', () => {
    const t = createTranslator(
      {},
      {
        locale: 'ru',
        fallbackDictionary: { 'nav.character': 'Герой' }
      }
    )

    expect(t.t('nav.character')).toBe('Герой')
    expect(t.t('nav.combat')).toBe('nav.combat')
  })

  it('exposes has() across both dictionaries', () => {
    const t = createTranslator({ greeting: 'Привет' })

    expect(t.has('greeting')).toBe(true)
    expect(t.has('nav.character')).toBe(true)
    expect(t.has('missing.key')).toBe(false)
  })

  it('creates an English translator for the fallback locale', () => {
    const t = createTranslator(en, { locale: 'en' })

    expect(t.locale).toBe('en')
    expect(t.t('nav.character')).toBe('Character')
    expect(t.t('common.hp')).toBe('Hit points')
  })

  it('uses the documented default locales', () => {
    expect(DEFAULT_LOCALE).toBe('ru')
    expect(FALLBACK_LOCALE).toBe('en')
  })
})

describe('interpolate', () => {
  it('replaces every occurrence and keeps the original template intact', () => {
    const template = '{name} и {name}'

    expect(interpolate(template, { name: 'Талия' })).toBe('Талия и Талия')
    expect(template).toBe('{name} и {name}')
  })
})

describe('formatNumber', () => {
  it('formats plain numbers for both locales', () => {
    expect(formatNumber(42, 'ru')).toBe('42')
    expect(formatNumber(42, 'en')).toBe('42')
    expect(formatNumber(1234567, 'en')).toBe('1,234,567')
  })

  it('applies Intl options', () => {
    expect(formatNumber(12.34, 'ru', { maximumFractionDigits: 1 })).toBe('12,3')
    expect(formatNumber(12.34, 'en', { maximumFractionDigits: 1 })).toBe('12.3')
  })
})

describe('pluralRu', () => {
  it('chooses the Russian plural form', () => {
    expect(pluralRu(1, 'навык', 'навыка', 'навыков')).toBe('навык')
    expect(pluralRu(2, 'навык', 'навыка', 'навыков')).toBe('навыка')
    expect(pluralRu(4, 'навык', 'навыка', 'навыков')).toBe('навыка')
    expect(pluralRu(5, 'навык', 'навыка', 'навыков')).toBe('навыков')
    expect(pluralRu(11, 'навык', 'навыка', 'навыков')).toBe('навыков')
    expect(pluralRu(21, 'навык', 'навыка', 'навыков')).toBe('навык')
    expect(pluralRu(22, 'навык', 'навыка', 'навыков')).toBe('навыка')
    expect(pluralRu(111, 'навык', 'навыка', 'навыков')).toBe('навыков')
    expect(pluralRu(0, 'навык', 'навыка', 'навыков')).toBe('навыков')
  })
})

describe('dictionaries', () => {
  it('contain the required UI keys in both locales', () => {
    for (const key of REQUIRED_KEYS) {
      expect(ru[key].length, `ru:${key}`).toBeGreaterThan(0)
      expect(en[key].length, `en:${key}`).toBeGreaterThan(0)
    }
  })

  it('have exactly the same keys', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ru).sort())
  })

  it('have no empty translations', () => {
    for (const [key, value] of Object.entries(ru)) {
      expect(value.trim().length, `ru:${key}`).toBeGreaterThan(0)
    }
    for (const [key, value] of Object.entries(en)) {
      expect(value.trim().length, `en:${key}`).toBeGreaterThan(0)
    }
  })

  it('use dot-namespaced keys', () => {
    for (const key of Object.keys(ru)) {
      expect(key).toMatch(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/)
    }
  })

  it('keep identical placeholder sets per key', () => {
    const placeholders = (value: string): string[] =>
      [...value.matchAll(/\{([a-zA-Z0-9_.-]+)\}/g)]
        .map((match) => match[1] ?? '')
        .sort()

    for (const key of Object.keys(ru) as Array<keyof typeof ru>) {
      expect(placeholders(ru[key]), `ru:${key}`).toEqual(placeholders(en[key]))
    }
  })
})
