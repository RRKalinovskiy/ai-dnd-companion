/**
 * Short SRD spell metadata used in the compact UI.
 *
 * Russian tables translate school, casting time, range, duration and
 * components. English returns the source SRD strings unchanged. The optional
 * `locale` is for pure callers; UI call sites rely on the provider-synced
 * active locale.
 */

import { getActiveLocale } from './locale'
import type { Locale } from './types'

const SCHOOLS: Record<string, string> = {
  abjuration: 'Ограждение',
  conjuration: 'Вызов',
  divination: 'Прорицание',
  enchantment: 'Очарование',
  evocation: 'Воплощение',
  illusion: 'Иллюзия',
  necromancy: 'Некромантия',
  transmutation: 'Преобразование'
}

const COMPONENTS: Record<string, string> = {
  v: 'В',
  s: 'С',
  m: 'М'
}

function pluralRu(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

export function localizeSpellSchool(
  value: string,
  locale: Locale = getActiveLocale()
): string {
  if (locale === 'en') return value
  return SCHOOLS[value.trim().toLowerCase()] ?? value
}

const CASTING_TIME_UNITS: Record<string, readonly [string, string, string]> = {
  action: ['действие', 'действия', 'действий'],
  'bonus action': ['бонусное действие', 'бонусных действия', 'бонусных действий'],
  reaction: ['реакция', 'реакции', 'реакций'],
  round: ['раунд', 'раунда', 'раундов'],
  minute: ['минута', 'минуты', 'минут'],
  hour: ['час', 'часа', 'часов'],
  day: ['день', 'дня', 'дней']
}

/** Genitive forms used after "До": до 1 часа, до 2 часов. */
const UP_TO_UNITS: Record<string, readonly [string, string]> = {
  round: ['раунда', 'раундов'],
  minute: ['минуты', 'минут'],
  hour: ['часа', 'часов'],
  day: ['дня', 'дней']
}

/** SRD units are singular in "1 action" but plural in "10 minutes". */
function singularUnit(value: string): string {
  return value.endsWith('s') ? value.slice(0, -1) : value
}

function localizedUnitDuration(count: number, unit: string): string | null {
  const forms = CASTING_TIME_UNITS[singularUnit(unit)]
  return forms === undefined ? null : `${count} ${pluralRu(count, ...forms)}`
}

export function localizeCastingTime(
  value: string,
  locale: Locale = getActiveLocale()
): string {
  if (locale === 'en') return value
  const normalized = value.trim().toLowerCase()
  const match = /^(\d+)\s+(.+)$/.exec(normalized)
  if (match === null) return value
  const localized = localizedUnitDuration(Number(match[1]), match[2] ?? '')
  return localized ?? value
}

const RANGE_LABELS: Record<string, string> = {
  self: 'На себя',
  touch: 'Касание',
  sight: 'В пределах видимости',
  special: 'Особое',
  unlimited: 'Без ограничений'
}

export function localizeRange(
  value: string,
  locale: Locale = getActiveLocale()
): string {
  if (locale === 'en') return value
  const normalized = value.trim().toLowerCase()
  const label = RANGE_LABELS[normalized]
  if (label !== undefined) return label

  const feet = /^(\d+)\s+feet$/.exec(normalized)
  if (feet !== null) {
    const count = Number(feet[1])
    return `${count} ${pluralRu(count, 'фут', 'фута', 'футов')}`
  }

  const miles = /^(\d+)\s+miles?$/.exec(normalized)
  if (miles !== null) {
    const count = Number(miles[1])
    return `${count} ${pluralRu(count, 'миля', 'мили', 'миль')}`
  }

  return value
}

export function localizeDuration(
  value: string,
  locale: Locale = getActiveLocale()
): string {
  if (locale === 'en') return value
  const normalized = value.trim().toLowerCase()

  if (normalized === 'instantaneous') return 'Мгновенно'
  if (normalized === 'special') return 'Особое'
  if (normalized === 'until dispelled') return 'До рассеивания'
  if (normalized === 'until dispelled or triggered') return 'До рассеивания или срабатывания'

  // Several Phase 0 spells spell concentration out in the duration string.
  const concentrated = /^concentration,\s*(.+)$/.exec(normalized)
  if (concentrated !== null) {
    const inner = localizeDuration(concentrated[1] ?? '', locale)
    return `Концентрация, ${inner.charAt(0).toLowerCase()}${inner.slice(1)}`
  }

  const upTo = /^up to\s+(.+)$/.exec(normalized)
  if (upTo !== null) {
    const inner = /^(\d+)\s+(round|minute|hour|day)s?$/.exec(upTo[1] ?? '')
    if (inner !== null) {
      const count = Number(inner[1])
      const forms = UP_TO_UNITS[inner[2] ?? '']
      if (forms !== undefined) {
        return `До ${count} ${count === 1 ? forms[0] : forms[1]}`
      }
    }
    return `До ${localizeDuration(upTo[1] ?? '', locale)}`
  }

  const match = /^(\d+)\s+(round|minute|hour|day)s?$/.exec(normalized)
  if (match === null) return value
  const localized = localizedUnitDuration(Number(match[1]), match[2] ?? '')
  return localized ?? value
}

export function localizeComponents(
  components: readonly string[],
  locale: Locale = getActiveLocale()
): string {
  if (locale === 'en') {
    return components.map((component) => component.trim()).join(', ')
  }
  return components
    .map((component) => COMPONENTS[component.trim().toLowerCase()] ?? component)
    .join(', ')
}
