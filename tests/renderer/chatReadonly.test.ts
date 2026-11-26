import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type { WorldSummaryView } from '../../src/shared/worldIpc'
import type { WorldId } from '../../src/shared/world'
import { ru } from '../../src/i18n/ru'
import { ChatPanel } from '../../src/renderer/components/ChatPanel'
import type { ChatPanelProps } from '../../src/renderer/components/ChatPanel'
import { buildNewGameMenuWorldList } from '../../src/renderer/components/newGameMenuModel'
import type { ChatMessage } from '../../src/renderer/store/gameStore'

const MESSAGE_TEXT = 'Последний ход истории.'
const SUGGESTION_TEXT = 'Осмотреть руины'

const MESSAGES: ChatMessage[] = [
  {
    id: 'chat-1',
    role: 'assistant',
    text: MESSAGE_TEXT,
    createdAt: '2026-11-26T10:00:00.000Z',
    addressed: [],
    suggestions: [SUGGESTION_TEXT],
    seq: 1
  }
]

function renderPanel(readOnly: boolean): string {
  const props: ChatPanelProps = readOnly
    ? { readOnly: true, messages: MESSAGES }
    : { messages: MESSAGES }
  return renderToStaticMarkup(createElement<ChatPanelProps>(ChatPanel, props))
}

describe('readonly chat', () => {
  it('hides the composer and suggestions but keeps the scrollable history and notice', () => {
    const markup = renderPanel(true)

    expect(markup).toContain('chat-readonly')
    expect(markup).toContain('История завершена. Чат доступен только для чтения.')
    expect(markup).toContain('chat-feed')
    expect(markup).toContain(MESSAGE_TEXT)
    expect(markup).not.toContain('class="chat-composer"')
    expect(markup).not.toContain('chat-composer__input')
    expect(markup).not.toContain(SUGGESTION_TEXT)
    expect(markup).not.toContain('chat-starter')
  })

  it('keeps the composer and suggestions for a playable world', () => {
    const markup = renderPanel(false)

    expect(markup).toContain('class="chat-composer"')
    expect(markup).toContain('chat-composer__input')
    expect(markup).toContain(SUGGESTION_TEXT)
    expect(markup).not.toContain('chat-readonly')
    expect(markup).not.toContain('История завершена. Чат доступен только для чтения.')
  })
})

function archivedWorld(): WorldSummaryView {
  const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301' as WorldId
  return {
    id,
    name: 'Завершённый мир',
    genreId: 'heroic',
    toneId: 'hopeful',
    sessionLength: 'campaign',
    difficulty: 'balanced',
    hardcore: true,
    status: 'archived',
    isActive: false,
    activeHeroId: null,
    archivedAt: '2026-11-26T10:00:00.000Z',
    createdAt: '2026-11-25T12:00:00.000Z',
    updatedAt: '2026-11-26T10:00:00.000Z',
    lastPlayedAt: '2026-11-26T10:00:00.000Z',
    heroCount: 1
  }
}

describe('archived world menu badge', () => {
  it('marks the archived world and exposes the "В архиве" badge label', () => {
    const list = buildNewGameMenuWorldList([archivedWorld()])
    const card = list.worlds[0]

    expect(card?.isArchived).toBe(true)
    expect(card?.statusLabelKey).toBe('worlds.status.archived')
    expect(ru[card!.statusLabelKey]).toBe('В архиве')
    expect(card?.canSelect).toBe(false)
  })
})
