import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type { CombatOutcome } from '@shared/phase6'

import { CombatResultCard } from '../../src/renderer/components/CombatResultCard'
import { makeCombatResult } from './combatResultFixtures'

const noop = (): void => undefined

const OUTCOMES: CombatOutcome[] = [
  'victory',
  'defeat',
  'retreat',
  'enemies-fled',
  'character-death',
  'tpk'
]

function renderCard(
  outcome: CombatOutcome,
  options: { mode?: 'game' | 'test'; handoff?: boolean } = {}
): string {
  return renderToStaticMarkup(
    createElement(CombatResultCard, {
      result: makeCombatResult(outcome),
      mode: options.mode ?? 'game',
      onReturn: noop,
      ...(options.handoff === true ? { onHandoffToAi: noop } : {})
    })
  )
}

function handoffButton(html: string): string {
  const match = html.match(/<button[^>]*>Отдать мастеру<\/button>/u)
  if (match === null) throw new Error('handoff button missing')
  return match[0]
}

describe('CombatResultCard SSR', () => {
  it('renders all six outcome titles and the common result blocks', () => {
    const titles: Record<CombatOutcome, string> = {
      victory: 'Победа',
      defeat: 'Поражение',
      retreat: 'Отступление',
      'enemies-fled': 'Враги бегут',
      'character-death': 'Гибель героя',
      tpk: 'Отряд погиб'
    }

    for (const outcome of OUTCOMES) {
      const html = renderCard(outcome)
      expect(html).toContain(`data-outcome="${outcome}"`)
      expect(html).toContain(titles[outcome])
      expect(html).toContain('Раунды')
      expect(html).toContain('Партия до и после')
      expect(html).toContain('Лиэль')
      expect(html).toContain('Орен')
      expect(html).toContain('Добыча и опыт')
      expect(html).toContain('Опыт:')
      expect(html).toContain('Ключевые события')
      expect(html).toContain('Вернуться в игру')
    }
  })

  it('shows rounds, before/after HP, loot, XP and objective for victory', () => {
    const html = renderCard('victory')

    expect(html).toContain('>3<')
    expect(html).toContain('24/24')
    expect(html).toContain('11/24')
    expect(html).toContain('18/18')
    expect(html).toContain('12/18')
    expect(html).toContain('Torch')
    expect(html).toContain('×2')
    expect(html).toContain('Выполнена')
    expect(html).toContain('Гоблин-вожак пал в третьем раунде')
  })

  it('hides loot for retreat even when the result carries a loot line', () => {
    const html = renderCard('retreat')

    expect(html).toContain('Добычи нет — отряд отступил.')
    expect(html).not.toContain('Torch')
  })

  it('shows a V1 ending card and cause only for terminal outcomes', () => {
    const heroDeath = renderCard('character-death')
    expect(heroDeath).toContain('Финал кампании · V1')
    expect(heroDeath).toContain('гибель героя')
    expect(heroDeath).toContain('кампания')
    expect(heroDeath).toContain('не завершается')

    const tpk = renderCard('tpk')
    expect(tpk).toContain('Финал кампании · V1')
    expect(tpk).toContain('отряд погиб')

    expect(renderCard('victory')).not.toContain('Финал кампании · V1')
    expect(renderCard('defeat')).toContain('Кампания продолжается')
  })

  it('has no manual start or delete action', () => {
    for (const outcome of OUTCOMES) {
      const html = renderCard(outcome)
      expect(html).not.toContain('Начать бой')
      expect(html).not.toContain('Удалить')
      expect(html).not.toContain('campaign.delete')
      expect(html).not.toContain('campaign.end')
    }
  })

  it('keeps the AI handoff as a disabled placeholder without a handler', () => {
    const button = handoffButton(renderCard('victory'))
    expect(button).toContain('disabled')
    expect(button).toContain('Передача мастеру появится в следующей версии')
  })

  it('disables the handoff in test mode and marks the sandbox', () => {
    const html = renderCard('victory', { mode: 'test', handoff: true })
    expect(html).toContain('Тестовый режим · песочница')
    expect(handoffButton(html)).toContain('disabled')
    expect(handoffButton(html)).toContain('Недоступно в тестовом бою')
  })

  it('leaves the handoff clickable when the host supplies the V1 hook', () => {
    const button = handoffButton(renderCard('victory', { handoff: true }))
    expect(button).not.toContain('disabled')
    expect(button).toContain('Передать итог мастеру')
  })
})
