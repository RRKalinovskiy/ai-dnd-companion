import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { GameIntent, GameSnapshot, JournalEntry } from '@shared/contracts'
import type { DndApi } from '@shared/ipc'

import {
  JOURNAL_DELETE_IDLE,
  beginJournalDelete,
  cancelJournalDelete,
  isJournalDeleteConfirming
} from '../../src/renderer/components/journalDeleteModel'
import { createMockSnapshot } from '../../src/renderer/mock/mockApi'
import { useGameStore } from '../../src/renderer/store/gameStore'

const ENTRY_A: JournalEntry = {
  id: 'entry-a',
  title: 'След у мельницы',
  body: 'Свежие следы ведут к реке.',
  important: true,
  tags: ['сюжет'],
  createdAt: '2026-11-25T10:00:00.000Z'
}

const ENTRY_B: JournalEntry = {
  id: 'entry-b',
  title: 'Письмо трактирщика',
  body: 'Просит вернуться до полуночи.',
  important: false,
  tags: [],
  createdAt: '2026-11-25T11:00:00.000Z'
}

function snapshotWith(journal: readonly JournalEntry[]): GameSnapshot {
  return { ...createMockSnapshot(), journal: [...journal] }
}

function installHost(
  dispatch: (intent: GameIntent) => Promise<GameSnapshot>
): ReturnType<typeof vi.fn> {
  const dispatchMock = vi.fn(dispatch)
  const api = {
    game: { dispatch: dispatchMock }
  } as unknown as DndApi
  ;(globalThis as unknown as { window?: { dnd: DndApi } }).window = { dnd: api }
  return dispatchMock
}

function resetStore(snapshot: GameSnapshot | null = null): void {
  useGameStore.setState({
    snapshot,
    loading: false,
    error: null,
    chat: [],
    lastNarration: null,
    isNarrating: false,
    lastRoll: null,
    isRolling: false,
    usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    proposal: null,
    isResolvingProposal: false,
    proposalError: null
  })
}

describe('journal delete confirmation', () => {
  it('arms exactly one entry and cancels without touching the host', () => {
    let state = JOURNAL_DELETE_IDLE
    expect(isJournalDeleteConfirming(state, ENTRY_A.id)).toBe(false)

    state = beginJournalDelete(ENTRY_A.id)
    expect(isJournalDeleteConfirming(state, ENTRY_A.id)).toBe(true)
    expect(isJournalDeleteConfirming(state, ENTRY_B.id)).toBe(false)

    state = cancelJournalDelete()
    expect(state.entryId).toBeNull()
    expect(isJournalDeleteConfirming(state, ENTRY_A.id)).toBe(false)
  })

  it('renders a keyboard-operable two-step confirm in the journal panel', () => {
    const panel = readFileSync(
      resolve(process.cwd(), 'src/renderer/components/JournalPanel.tsx'),
      'utf8'
    )

    expect(panel).toContain("t('journal.deleteConfirm')")
    expect(panel).toContain("t('journal.deleteConfirmYes')")
    expect(panel).toContain("t('journal.deleteCancel')")
    expect(panel).toContain("event.key === 'Escape'")
    expect(panel).toContain('beginJournalDelete(entry.id)')
    expect(panel).toContain('role="group"')
    expect(panel).not.toContain('onDoubleClick')
  })
})

describe('journal delete dispatch', () => {
  beforeEach(() => {
    resetStore(snapshotWith([ENTRY_A, ENTRY_B]))
  })

  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window
  })

  it('dispatches journal.delete and removes the entry from the snapshot', async () => {
    const dispatch = installHost(async () => snapshotWith([ENTRY_B]))

    const deleted = await useGameStore.getState().deleteJournal(ENTRY_A.id)

    expect(deleted).toBe(true)
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(dispatch).toHaveBeenCalledWith({
      type: 'journal.delete',
      id: ENTRY_A.id
    })
    expect(useGameStore.getState().snapshot?.journal.map((entry) => entry.id)).toEqual([
      ENTRY_B.id
    ])
    expect(useGameStore.getState().error).toBeNull()
  })

  it('reports the host error inside the journal and keeps the entry', async () => {
    installHost(async () => {
      throw new Error('Запись журнала не найдена: entry-a.')
    })

    const deleted = await useGameStore.getState().deleteJournal(ENTRY_A.id)

    expect(deleted).toBe(false)
    expect(useGameStore.getState().error).toContain('Запись журнала не найдена')
    expect(
      useGameStore.getState().snapshot?.journal.map((entry) => entry.id)
    ).toEqual([ENTRY_A.id, ENTRY_B.id])
  })
})
