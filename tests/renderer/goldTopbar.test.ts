import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import Layout from '../../src/renderer/components/Layout'

const noop = (): void => undefined

function render(gold?: number): string {
  return renderToStaticMarkup(
    createElement(Layout, {
      campaignName: 'Осколки короны',
      sessionLabel: 'Локальная игра',
      activeView: 'adventure',
      rightCollapsed: true,
      center: null,
      right: null,
      overlays: null,
      ...(gold === undefined ? {} : { gold }),
      onNavigate: noop,
      onToggleRight: noop,
      onCloseRight: noop,
      onOpenSettings: noop,
      onCreateCharacter: noop
    })
  )
}

describe('topbar gold', () => {
  it('shows the hero gold pieces with a unit and accessible label', () => {
    const html = render(42)

    expect(html).toContain('topbar__gold')
    expect(html).toContain('>42</strong>')
    expect(html).toContain('зм')
    expect(html).toContain('Золото героя: 42 зм')
  })

  it('renders zero gold instead of hiding the purse', () => {
    expect(render(0)).toContain('topbar__gold')
    expect(render(0)).toContain('>0</strong>')
  })

  it('omits the purse when gold is not provided', () => {
    expect(render()).not.toContain('topbar__gold')
  })
})
