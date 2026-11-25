import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactElement
} from 'react'
import type { JournalEntry, JournalEntryInput } from '@shared/contracts'
import { useI18n } from '../../i18n'
import { useJournal } from '../hooks/useGame'
import {
  JOURNAL_DELETE_IDLE,
  beginJournalDelete,
  cancelJournalDelete,
  isJournalDeleteConfirming,
  type JournalDeleteConfirmState
} from './journalDeleteModel'
import './JournalPanel.css'

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function parseTags(raw: string): string[] {
  const tags: string[] = []
  const seen = new Set<string>()
  for (const part of raw.split(',')) {
    const tag = part.trim()
    if (tag.length === 0) continue
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
    if (tags.length >= 8) break
  }
  return tags
}

function sortNewestFirst(entries: readonly JournalEntry[]): JournalEntry[] {
  return [...entries].reverse().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function JournalPanel(): ReactElement {
  const {
    entries,
    loading,
    error,
    addJournal,
    toggleImportant,
    deleteJournal,
    clearError
  } = useJournal()
  const { t } = useI18n()

  const [title, setTitle] = useState<string>('')
  const [body, setBody] = useState<string>('')
  const [tagsText, setTagsText] = useState<string>('')
  const [important, setImportant] = useState<boolean>(false)
  const [search, setSearch] = useState<string>('')
  const [importantOnly, setImportantOnly] = useState<boolean>(false)
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
  const [confirming, setConfirming] = useState<JournalDeleteConfirmState>(
    JOURNAL_DELETE_IDLE
  )
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)

  const titleRef = useRef<HTMLInputElement | null>(null)
  const confirmDeleteRef = useRef<HTMLButtonElement | null>(null)
  const submitLockRef = useRef<boolean>(false)

  // The second step is a real button, so keyboard users land on it directly.
  useEffect(() => {
    if (confirming.entryId === null) return
    confirmDeleteRef.current?.focus()
  }, [confirming.entryId])

  // Ctrl+J is registered by the panel so the shortcut works even when focus is
  // elsewhere in the window; it only moves focus and never alters entries.
  useEffect(() => {
    function handleShortcut(event: KeyboardEvent): void {
      if (!(event.ctrlKey || event.metaKey)) return
      // Physical key so the shortcut works on a Russian keyboard layout too.
      if (event.code !== 'KeyJ') return
      event.preventDefault()
      const input = titleRef.current
      if (input) {
        input.focus()
        input.select()
      }
    }

    window.addEventListener('keydown', handleShortcut)
    return () => {
      window.removeEventListener('keydown', handleShortcut)
    }
  }, [])

  const visibleEntries = useMemo(() => {
    const query = search.trim().toLowerCase()
    const filtered = entries.filter((entry) => {
      if (importantOnly && !entry.important) return false
      if (query.length === 0) return true
      return (
        entry.title.toLowerCase().includes(query) ||
        entry.body.toLowerCase().includes(query) ||
        entry.tags.some((tag) => tag.toLowerCase().includes(query))
      )
    })
    return sortNewestFirst(filtered)
  }, [entries, importantOnly, search])

  async function submitEntry(): Promise<void> {
    const cleanTitle = title.trim()
    if (cleanTitle.length === 0 || submitLockRef.current) return

    const input: JournalEntryInput = {
      title: cleanTitle,
      body: body.trim(),
      important,
      tags: parseTags(tagsText)
    }

    submitLockRef.current = true
    setIsSubmitting(true)
    try {
      const added = await addJournal(input)
      if (added) {
        setTitle('')
        setBody('')
        setTagsText('')
        setImportant(false)
        titleRef.current?.focus()
      }
    } finally {
      submitLockRef.current = false
      setIsSubmitting(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    void submitEntry()
  }

  function handleBodyKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault()
      void submitEntry()
    }
  }

  async function confirmDelete(entry: JournalEntry): Promise<void> {
    if (pendingDeleteId !== null) return
    setPendingDeleteId(entry.id)
    try {
      const deleted = await deleteJournal(entry.id)
      if (deleted) {
        setConfirming(cancelJournalDelete())
      }
    } finally {
      setPendingDeleteId(null)
    }
  }

  function handleConfirmKeyDown(
    event: ReactKeyboardEvent<HTMLDivElement>
  ): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setConfirming(cancelJournalDelete())
    }
  }

  const canSubmit = title.trim().length > 0 && !isSubmitting

  return (
    <section
      className="journal-panel"
      aria-labelledby="journal-panel-heading"
      aria-keyshortcuts="Control+J"
    >
      <header className="journal-panel__header">
        <div>
          <h2 className="journal-panel__title" id="journal-panel-heading">
            {t('journal.title')}
          </h2>
          <p className="journal-panel__subtitle">{t('journal.subtitle')}</p>
        </div>
        <span
          className="journal-panel__badge"
          aria-label={t('journal.totalAria', { count: entries.length })}
        >
          {entries.length}
        </span>
      </header>

      {error ? (
        <div className="journal-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="journal-error__dismiss"
            aria-label={t('journal.dismissError')}
            onClick={clearError}
          >
            ×
          </button>
        </div>
      ) : null}

      <form className="journal-form" onSubmit={handleSubmit}>
        <label className="journal-form__label" htmlFor="journal-title-input">
          {t('journal.titleLabel')}
        </label>
        <input
          ref={titleRef}
          id="journal-title-input"
          className="journal-form__title"
          type="text"
          value={title}
          maxLength={120}
          placeholder={t('journal.titlePlaceholder')}
          onChange={(event) => setTitle(event.target.value)}
        />

        <label className="journal-form__label" htmlFor="journal-body-input">
          {t('journal.entry')}
        </label>
        <textarea
          id="journal-body-input"
          className="journal-form__body"
          value={body}
          rows={3}
          maxLength={5000}
          placeholder={t('journal.bodyPlaceholder')}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={handleBodyKeyDown}
        />

        <div className="journal-form__meta">
          <label className="journal-check">
            <input
              type="checkbox"
              checked={important}
              onChange={(event) => setImportant(event.target.checked)}
            />
            <span>{t('journal.important')}</span>
          </label>

          <label className="journal-form__tags-label" htmlFor="journal-tags-input">
            {t('journal.tags')}
          </label>
          <input
            id="journal-tags-input"
            className="journal-form__tags"
            type="text"
            value={tagsText}
            maxLength={200}
            placeholder={t('journal.tagsPlaceholder')}
            onChange={(event) => setTagsText(event.target.value)}
          />
        </div>

        <div className="journal-form__actions">
          <p className="journal-form__hint">{t('journal.shortcutHint')}</p>
          <button type="submit" className="journal-add" disabled={!canSubmit}>
            {isSubmitting ? t('journal.adding') : t('journal.add')}
          </button>
        </div>
      </form>

      <div className="journal-toolbar">
        <input
          className="journal-search"
          type="search"
          value={search}
          placeholder={t('journal.searchPlaceholder')}
          aria-label={t('journal.search')}
          onChange={(event) => setSearch(event.target.value)}
        />
        <label className="journal-filter">
          <input
            type="checkbox"
            checked={importantOnly}
            onChange={(event) => setImportantOnly(event.target.checked)}
          />
          <span>{t('journal.onlyImportant')}</span>
        </label>
      </div>

      <div className="journal-scroll">
        {loading && entries.length === 0 ? (
          <p className="journal-state">{t('journal.loading')}</p>
        ) : null}

        {!loading && visibleEntries.length === 0 ? (
          <p className="journal-state">
            {entries.length === 0 ? t('journal.emptyAdd') : t('journal.noMatches')}
          </p>
        ) : null}

        {visibleEntries.length > 0 ? (
          <ul className="journal-list">
            {visibleEntries.map((entry) => (
              <li
                key={entry.id}
                className={`journal-entry${entry.important ? ' journal-entry--important' : ''}`}
              >
                <div className="journal-entry__head">
                  <h3 className="journal-entry__title">{entry.title}</h3>
                  <div className="journal-entry__actions">
                    {isJournalDeleteConfirming(confirming, entry.id) ? (
                      <div
                        className="journal-entry__confirm"
                        role="group"
                        aria-label={t('journal.deleteConfirmAria', {
                          title: entry.title
                        })}
                        onKeyDown={handleConfirmKeyDown}
                      >
                        <span className="journal-entry__confirm-text">
                          {t('journal.deleteConfirm')}
                        </span>
                        <button
                          ref={confirmDeleteRef}
                          type="button"
                          className="journal-entry__confirm-yes"
                          disabled={pendingDeleteId === entry.id}
                          onClick={() => {
                            void confirmDelete(entry)
                          }}
                        >
                          {pendingDeleteId === entry.id
                            ? t('journal.deletePending')
                            : t('journal.deleteConfirmYes')}
                        </button>
                        <button
                          type="button"
                          className="journal-entry__confirm-no"
                          disabled={pendingDeleteId === entry.id}
                          onClick={() => setConfirming(cancelJournalDelete())}
                        >
                          {t('journal.deleteCancel')}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="journal-entry__delete"
                        aria-label={t('journal.deleteAria', {
                          title: entry.title
                        })}
                        title={t('journal.delete')}
                        disabled={pendingDeleteId !== null}
                        onClick={() => setConfirming(beginJournalDelete(entry.id))}
                      >
                        ×
                      </button>
                    )}
                    <button
                      type="button"
                      className="journal-entry__star"
                      aria-pressed={entry.important}
                      aria-label={
                        entry.important
                          ? t('journal.unmarkImportantAria', { title: entry.title })
                          : t('journal.markImportantAria', { title: entry.title })
                      }
                      title={
                        entry.important
                          ? t('journal.unmarkImportant')
                          : t('journal.markImportant')
                      }
                      onClick={() => {
                        void toggleImportant(entry.id)
                      }}
                    >
                      {entry.important ? '★' : '☆'}
                    </button>
                  </div>
                </div>

                {entry.body.length > 0 ? (
                  <p className="journal-entry__body">{entry.body}</p>
                ) : null}

                <div className="journal-entry__meta">
                  <time className="journal-entry__time" dateTime={entry.createdAt}>
                    {formatDate(entry.createdAt)}
                  </time>
                  {entry.tags.length > 0 ? (
                    <ul className="journal-entry__tags" aria-label={t('journal.entryTags')}>
                      {entry.tags.map((tag, index) => (
                        <li key={`${entry.id}-tag-${index}`}>{tag}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}

export default JournalPanel
