import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { en, ru } from '../../src/i18n'
import Layout from '../../src/renderer/components/Layout'
import { createNewGameFlow } from '../../src/renderer/components/newGameFlow'
import { buildTopbarNewGameAction } from '../../src/renderer/components/topbarAction'

const noop = (): void => undefined

function renderTopbar(options: {
  hasCharacter: boolean
  blocked?: boolean
}): string {
  const action = buildTopbarNewGameAction(
    options.hasCharacter,
    options.blocked ?? false
  )
  return renderToStaticMarkup(
    createElement(Layout, {
      campaignName: 'Кампания',
      sessionLabel: 'Сессия',
      activeView: 'adventure',
      rightCollapsed: false,
      center: createElement('div'),
      right: createElement('div'),
      overlays: null,
      onNavigate: noop,
      onToggleRight: noop,
      onCloseRight: noop,
      onOpenSettings: noop,
      onCreateCharacter: noop,
      createCharacterDisabled: action.disabled,
      createCharacterLabel: ru[action.labelKey],
      createCharacterHint: ru[action.hintKey],
      createCharacterAriaLabel: ru[action.ariaLabelKey]
    })
  )
}

describe('topbar change-world action', () => {
  it('names the action "Change world" when a character session exists', () => {
    expect(buildTopbarNewGameAction(true)).toEqual({
      labelKey: 'app.changeWorld',
      hintKey: 'app.changeWorldHint',
      ariaLabelKey: 'app.changeWorld',
      disabled: false
    })

    const markup = renderTopbar({ hasCharacter: true })
    expect(markup).toContain('aria-label="Сменить мир"')
    expect(markup).toContain('title="Выбрать мир и героя для продолжения"')
    expect(markup).toContain('>Сменить мир<')
    expect(markup).not.toContain('Новый персонаж')
  })

  it('keeps "New character" when there is no session', () => {
    expect(buildTopbarNewGameAction(false)).toEqual({
      labelKey: 'action.newCharacter',
      hintKey: 'app.createCharacterHint',
      ariaLabelKey: 'action.newCharacter',
      disabled: false
    })

    const markup = renderTopbar({ hasCharacter: false })
    expect(markup).toContain('aria-label="Новый персонаж"')
    expect(markup).toContain('title="Создать нового персонажа"')
    expect(markup).not.toContain('Сменить мир')
  })

  it('keeps the combat guard in the hint and disabled state', () => {
    const action = buildTopbarNewGameAction(true, true)
    expect(action.hintKey).toBe('app.createCharacterBlocked')
    expect(action.disabled).toBe(true)

    const markup = renderTopbar({ hasCharacter: true, blocked: true })
    expect(markup).toContain('title="Завершите текущий бой, чтобы создать персонажа"')
    expect(markup).toContain('aria-label="Сменить мир"')
    expect(markup).toContain('disabled=""')
  })

  it('provides both translations and the same handler in either state', () => {
    expect(ru['app.changeWorld']).toBe('Сменить мир')
    expect(en['app.changeWorld']).toBe('Change world')
    expect(ru['app.changeWorldHint']).not.toBe('')
    expect(en['app.changeWorldHint']).not.toBe('')

    const app = readFileSync(resolve(process.cwd(), 'src/renderer/App.tsx'), 'utf8')
    expect(app).toContain('buildTopbarNewGameAction(')
    expect(app).toContain('onCreateCharacter={handleOpenNewGame}')
    expect(app).toContain('createCharacterLabel={t(topbarNewGame.labelKey)}')
    expect(app).toContain('<NewGameMenu')
    expect(app).toContain("newGameFlow.stage === 'choice'")
    expect(createNewGameFlow().stage).toBe('choice')
  })
})
