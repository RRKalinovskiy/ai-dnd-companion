import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { createInitialSnapshot } from '@content/seed'
import type { CharacterSheet } from '@shared/contracts'

import { HeroSummary } from '../../src/renderer/components/HeroSummary'

const noop = (): void => undefined

function sheet(experience: number, level: number): CharacterSheet {
  const base = createInitialSnapshot().character
  return {
    ...base,
    classes: [{ classId: 'fighter', level }],
    experience,
    hp: { current: 10, max: 10, temp: 0 }
  }
}

function render(value: CharacterSheet): string {
  return renderToStaticMarkup(
    createElement(HeroSummary, {
      sheet: value,
      onOpenNotes: noop,
      onOpenSpells: noop,
      onOpenEquipment: noop,
      onOpenSheet: noop,
      onHide: noop
    })
  )
}

describe('hero summary XP bar', () => {
  it('shows current XP, the next threshold and the percentage', () => {
    const html = render(sheet(150, 1))

    expect(html).toContain('Опыт')
    expect(html).toContain('>150</strong>')
    expect(html).toContain(' / 300')
    expect(html).toContain('50%')
    expect(html).toContain('до 2 ур.: 150 опыта')
    expect(html).toContain('aria-valuenow="50"')
  })

  it('shows MAX at level 20', () => {
    const html = render(sheet(355_000, 20))

    expect(html).toContain('МАКС')
    expect(html).toContain('20 уровень — предел')
    expect(html).toContain('aria-valuenow="100"')
  })

  it('treats a legacy sheet without experience as zero', () => {
    const legacy = sheet(0, 1)
    delete (legacy as { experience?: number }).experience

    expect(render(legacy)).toContain(' / 300')
  })
})
