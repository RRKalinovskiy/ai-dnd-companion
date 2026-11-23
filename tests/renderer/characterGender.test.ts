import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CharacterSheet } from '@shared/contracts'
import CharacterSheetView from '../../src/renderer/components/CharacterSheet'
import { CharacterBuilder } from '../../src/renderer/components/CharacterBuilder'
import { HeroSummary } from '../../src/renderer/components/HeroSummary'
import { createInitialSnapshot } from '@content/seed'

const noop = (): void => undefined

function sheetWithGender(gender: CharacterSheet['gender']): CharacterSheet {
  const sheet = createInitialSnapshot().character
  return gender === undefined ? sheet : { ...sheet, gender }
}

function legacySheet(): CharacterSheet {
  const { gender: _gender, ...legacy } = createInitialSnapshot().character
  return legacy
}

function renderSheet(sheet: CharacterSheet): string {
  return renderToStaticMarkup(createElement(CharacterSheetView, { sheet }))
}

function renderHero(sheet: CharacterSheet): string {
  return renderToStaticMarkup(
    createElement(HeroSummary, {
      sheet,
      onOpenNotes: noop,
      onOpenSpells: noop,
      onOpenEquipment: noop,
      onOpenSheet: noop,
      onHide: noop
    })
  )
}

describe('character gender display', () => {
  it('shows the gender in the character sheet', () => {
    expect(renderSheet(sheetWithGender('male'))).toContain('Пол: Мужской')
    expect(renderSheet(sheetWithGender('female'))).toContain('Пол: Женский')
    expect(renderSheet(legacySheet())).toContain('Пол: не указан')
  })

  it('shows the gender in the hero summary', () => {
    expect(renderHero(sheetWithGender('male'))).toContain('Пол: Мужской')
    expect(renderHero(sheetWithGender('female'))).toContain('Пол: Женский')
    expect(renderHero(legacySheet())).toContain('Пол: не указан')
  })

  it('offers two required gender radios in the builder', () => {
    const html = renderToStaticMarkup(createElement(CharacterBuilder))

    expect(html).toContain('Мужской')
    expect(html).toContain('Женский')
    expect(html).toContain('Выберите пол персонажа.')
    expect(html).toContain('role="radiogroup"')
    expect(html).toContain('aria-required="true"')
    expect(html.match(/type="radio"/g)).toHaveLength(2)
    expect(html).toContain('value="male"')
    expect(html).toContain('value="female"')
    expect(html.match(/required=""/g)).toHaveLength(2)
  })
})
