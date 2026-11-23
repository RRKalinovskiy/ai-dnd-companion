import { describe, expect, it } from 'vitest'
import { srd2014Pack } from '@content/srd'
import { spells as phaseZeroSpells } from '../../src/content/spells'
import {
  localizeCastingTime,
  localizeComponents,
  localizeDuration,
  localizeRange,
  localizeSpellSchool
} from '../../src/i18n/spellMetaRu'

describe('short spell metadata', () => {
  it('translates schools', () => {
    expect(localizeSpellSchool('Abjuration')).toBe('Ограждение')
    expect(localizeSpellSchool('Conjuration')).toBe('Вызов')
    expect(localizeSpellSchool('Divination')).toBe('Прорицание')
    expect(localizeSpellSchool('Enchantment')).toBe('Очарование')
    expect(localizeSpellSchool('Evocation')).toBe('Воплощение')
    expect(localizeSpellSchool('Illusion')).toBe('Иллюзия')
    expect(localizeSpellSchool('Necromancy')).toBe('Некромантия')
    expect(localizeSpellSchool('Transmutation')).toBe('Преобразование')
  })

  it('translates casting times', () => {
    expect(localizeCastingTime('1 action')).toBe('1 действие')
    expect(localizeCastingTime('1 bonus action')).toBe('1 бонусное действие')
    expect(localizeCastingTime('1 reaction')).toBe('1 реакция')
    expect(localizeCastingTime('1 minute')).toBe('1 минута')
    expect(localizeCastingTime('10 minutes')).toBe('10 минут')
    expect(localizeCastingTime('1 hour')).toBe('1 час')
    expect(localizeCastingTime('8 hours')).toBe('8 часов')
    expect(localizeCastingTime('12 hours')).toBe('12 часов')
    expect(localizeCastingTime('24 hours')).toBe('24 часа')
  })

  it('translates ranges with Russian plurals', () => {
    expect(localizeRange('Self')).toBe('На себя')
    expect(localizeRange('Touch')).toBe('Касание')
    expect(localizeRange('Sight')).toBe('В пределах видимости')
    expect(localizeRange('Unlimited')).toBe('Без ограничений')
    expect(localizeRange('10 feet')).toBe('10 футов')
    expect(localizeRange('30 feet')).toBe('30 футов')
    expect(localizeRange('60 feet')).toBe('60 футов')
    expect(localizeRange('5 feet')).toBe('5 футов')
    expect(localizeRange('1 mile')).toBe('1 миля')
    expect(localizeRange('500 miles')).toBe('500 миль')
  })

  it('translates every SRD duration', () => {
    expect(localizeDuration('Instantaneous')).toBe('Мгновенно')
    expect(localizeDuration('1 round')).toBe('1 раунд')
    expect(localizeDuration('1 minute')).toBe('1 минута')
    expect(localizeDuration('10 minutes')).toBe('10 минут')
    expect(localizeDuration('1 hour')).toBe('1 час')
    expect(localizeDuration('8 hours')).toBe('8 часов')
    expect(localizeDuration('24 hours')).toBe('24 часа')
    expect(localizeDuration('7 days')).toBe('7 дней')
    expect(localizeDuration('10 days')).toBe('10 дней')
    expect(localizeDuration('30 days')).toBe('30 дней')
    expect(localizeDuration('Until dispelled')).toBe('До рассеивания')
    expect(localizeDuration('Until dispelled or triggered')).toBe(
      'До рассеивания или срабатывания'
    )
    expect(localizeDuration('Special')).toBe('Особое')
  })

  it('translates up-to durations including up-to forms', () => {
    expect(localizeDuration('Up to 1 round')).toBe('До 1 раунда')
    expect(localizeDuration('Up to 1 minute')).toBe('До 1 минуты')
    expect(localizeDuration('Up to 10 minutes')).toBe('До 10 минут')
    expect(localizeDuration('Up to 1 hour')).toBe('До 1 часа')
    expect(localizeDuration('Up to 2 hours')).toBe('До 2 часов')
    expect(localizeDuration('Up to 8 hours')).toBe('До 8 часов')
    expect(localizeDuration('Up to 24 hours')).toBe('До 24 часов')
    expect(localizeDuration('  up to 1 hour ')).toBe('До 1 часа')
  })

  it('translates concentrated durations into one Russian phrase', () => {
    expect(localizeDuration('Concentration, up to 1 minute')).toBe(
      'Концентрация, до 1 минуты'
    )
    expect(localizeDuration('Concentration, up to 10 minutes')).toBe(
      'Концентрация, до 10 минут'
    )
    expect(localizeDuration('Concentration, up to 1 hour')).toBe(
      'Концентрация, до 1 часа'
    )
  })

  it('translates components and keeps unknown values intact', () => {
    expect(localizeComponents(['V', 'S', 'M'])).toBe('В, С, М')
    expect(localizeComponents(['v', 's'])).toBe('В, С')
    expect(localizeComponents(['V', 'S', 'M', 'homebrew'])).toBe('В, С, М, homebrew')
    expect(localizeSpellSchool('Homebrew')).toBe('Homebrew')
    expect(localizeCastingTime('Special')).toBe('Special')
    expect(localizeRange('Special')).toBe('Особое')
    expect(localizeDuration('Special')).toBe('Особое')
  })

  it('leaves no Latin text in metadata used by the bundled spell packs', () => {
    const latin = /[A-Za-z]/

    for (const spell of [...srd2014Pack.spells, ...phaseZeroSpells]) {
      const fields = {
        school: localizeSpellSchool(spell.school),
        castingTime: localizeCastingTime(spell.castingTime),
        range: localizeRange(spell.range),
        duration: localizeDuration(spell.duration),
        components: localizeComponents(spell.components)
      }

      for (const [field, localized] of Object.entries(fields)) {
        expect(localized, `${spell.id} ${field}: ${localized}`).not.toMatch(latin)
      }
    }
  })
})
