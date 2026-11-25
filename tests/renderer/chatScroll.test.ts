import { createElement, type ReactElement } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { ChatPanel } from '../../src/renderer/components/ChatPanel'
import Layout from '../../src/renderer/components/Layout'
import type { RailView } from '../../src/renderer/components/Layout'

const noop = (): void => undefined

function source(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8')
}

function renderLayout(view: RailView, center: ReactElement): string {
  return renderToStaticMarkup(
    createElement(Layout, {
      campaignName: 'Мир А',
      sessionLabel: 'Сессия',
      activeView: view,
      rightCollapsed: true,
      center,
      right: null,
      overlays: null,
      onNavigate: noop,
      onToggleRight: noop,
      onCloseRight: noop,
      onOpenSettings: noop,
      onCreateCharacter: noop
    })
  )
}

function cssBlock(css: string, selector: string): string {
  const start = css.indexOf(selector)
  expect(start).toBeGreaterThanOrEqual(0)
  const open = css.indexOf('{', start)
  const close = css.indexOf('}', open)
  return css.slice(open + 1, close)
}

describe('chat scroll containment', () => {
  it('marks the workspace with the active view', () => {
    const adventure = renderLayout('adventure', createElement('p', null, 'chat'))
    expect(adventure).toContain('class="workspace"')
    expect(adventure).toContain('data-view="adventure"')

    const journal = renderLayout('journal', createElement('p', null, 'journal'))
    expect(journal).toContain('data-view="journal"')
    expect(journal).not.toContain('data-view="adventure"')
  })

  it('keeps the feed as the scroll container and the composer outside it', () => {
    const markup = renderToStaticMarkup(createElement(ChatPanel))
    const feed = markup.indexOf('class="chat-feed"')
    const feedEnd = markup.indexOf('</ol>')
    const header = markup.indexOf('chat-panel__header')
    const composer = markup.indexOf('class="chat-composer"')
    const note = markup.indexOf('chat-composer__note')

    expect(feed).toBeGreaterThan(header)
    expect(feedEnd).toBeGreaterThan(feed)
    expect(composer).toBeGreaterThan(feedEnd)
    expect(note).toBeGreaterThan(composer)
    expect(markup.slice(feed, feedEnd)).not.toContain('<form')
  })

  it('caps the adventure workspace and lets only the feed scroll', () => {
    const globalCss = source('src/renderer/styles/global.css')
    const adventure = cssBlock(globalCss, ".workspace[data-view='adventure'] {")
    const inner = cssBlock(globalCss, ".workspace[data-view='adventure'] .workspace__inner")
    const panel = cssBlock(globalCss, ".workspace[data-view='adventure'] .chat-panel")

    expect(adventure).toContain('overflow: hidden')
    expect(inner).toContain('height: 100%')
    expect(inner).toContain('min-height: 0')
    expect(panel).toContain('height: 100%')
    expect(panel).toContain('min-height: 0')

    const chatCss = source('src/renderer/components/ChatPanel.css')
    const feed = cssBlock(chatCss, '.chat-feed {')
    expect(feed).toContain('flex: 1 1 auto')
    expect(feed).toContain('min-height: 0')
    expect(feed).toContain('overflow-y: auto')
    expect(cssBlock(chatCss, '.chat-message {')).not.toContain('overflow')
  })
})
