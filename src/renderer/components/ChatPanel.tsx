import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactElement
} from 'react'
import type { DiceMode, DiceRollResult } from '@shared/contracts'
import { useI18n } from '../../i18n'
import type { Locale } from '../../i18n'
import { useChat, useDice, useJournal } from '../hooks/useGame'
import type { ChatMessage, ChatRole } from '../store/gameStore'
import { DiceTray } from './DiceTray'
import './ChatPanel.css'

const ROLE_KEYS: Record<ChatRole, string> = {
  player: 'chat.role.player',
  assistant: 'chat.role.assistant',
  system: 'chat.role.system'
}

const DICE_MODE_KEYS: Record<DiceMode, string> = {
  normal: 'dice.mode.normal',
  advantage: 'dice.mode.advantage',
  disadvantage: 'dice.mode.disadvantage'
}

const STARTER_PROMPT_KEYS: readonly string[] = [
  'chat.starter.room',
  'chat.starter.npc',
  'chat.starter.prepare'
]

/** Keeps the chat transcript light; full history stays inside the dice tray. */
const MAX_CHAT_ROLLS = 12

type FeedEntry =
  | { kind: 'message'; message: ChatMessage }
  | { kind: 'roll'; roll: DiceRollResult }

function formatTime(value: string, locale: Locale): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString(locale === 'en' ? 'en-US' : 'ru-RU', {
    hour: '2-digit',
    minute: '2-digit'
  })
}

function messageTitle(text: string, fallback: string): string {
  const firstLine = text.split(/\r?\n/)[0]?.trim() ?? ''
  if (firstLine.length === 0) return fallback
  return firstLine.length > 64 ? `${firstLine.slice(0, 63).trimEnd()}…` : firstLine
}

/**
 * Rolls are shown as cards in the chat transcript. ISO timestamps compare
 * lexicographically, so each roll is inserted before the first later message
 * instead of being appended to the end of the feed forever.
 */
function mergeFeed(
  messages: readonly ChatMessage[],
  rolls: readonly DiceRollResult[]
): FeedEntry[] {
  const entries: FeedEntry[] = messages.map((message) => ({ kind: 'message', message }))
  for (const roll of rolls) {
    const index = entries.findIndex(
      (entry) => entry.kind === 'message' && entry.message.createdAt > roll.timestamp
    )
    entries.splice(index === -1 ? entries.length : index, 0, { kind: 'roll', roll })
  }
  return entries
}

/** Marks which dice the host kept; mirrors the tray without owning its state. */
function describeRollDice(
  roll: DiceRollResult
): Array<{ sides: number; value: number; kept: boolean }> {
  const remaining = [...roll.kept]
  return roll.rolls.map((die) => {
    const index = remaining.indexOf(die.value)
    if (index === -1) return { ...die, kept: false }
    remaining.splice(index, 1)
    return { ...die, kept: true }
  })
}

function DiceIcon(): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M12 2.5 21 7.7v8.6L12 21.5 3 16.3V7.7l9-5.2Z" strokeLinejoin="round" />
      <path d="M12 2.5v19M3 7.7l9 4.8 9-4.8" strokeLinejoin="round" />
    </svg>
  )
}

function RollCard({ roll }: { roll: DiceRollResult }): ReactElement {
  const { t, locale } = useI18n()
  const dice = describeRollDice(roll)
  return (
    <li
      className="chat-roll"
      aria-label={t('chat.rollAria', {
        expression: roll.expression,
        total: roll.total
      })}
    >
      <div className="chat-roll__head">
        <span className="chat-roll__icon" aria-hidden="true">
          <DiceIcon />
        </span>
        <span className="chat-roll__expression">{roll.expression}</span>
        <span className="chat-roll__mode">{t(DICE_MODE_KEYS[roll.mode])}</span>
        <time className="chat-roll__time" dateTime={roll.timestamp}>
          {formatTime(roll.timestamp, locale)}
        </time>
      </div>

      <div className="chat-roll__body">
        <ul className="chat-roll__dice" aria-label={t('chat.rollDiceAria')}>
          {dice.map((die, index) => (
            <li
              key={`${roll.id}-${die.sides}-${die.value}-${index}`}
              className={`chat-roll__pip${
                die.kept ? ' chat-roll__pip--kept' : ' chat-roll__pip--dropped'
              }`}
              title={die.kept ? t('dice.kept') : t('dice.dropped')}
            >
              <span>{die.value}</span>
              <small>d{die.sides}</small>
            </li>
          ))}
        </ul>
        <p className="chat-roll__total">
          <span>{t('dice.total')}</span>
          <strong>{roll.total}</strong>
        </p>
      </div>

      {roll.reason ? <p className="chat-roll__reason">{roll.reason}</p> : null}
    </li>
  )
}

interface DiceDialogProps {
  onClose: () => void
}

/**
 * Modal shell owned by the chat: Escape, backdrop click, focus entry and a
 * focus trap work regardless of how the tray itself renders its content.
 */
function DiceDialog({ onClose }: DiceDialogProps): ReactElement {
  const dialogRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const dialog = dialogRef.current
      if (dialog === null) return
      const target =
        dialog.querySelector<HTMLElement>('.dice-tile__face') ??
        dialog.querySelector<HTMLElement>('button, input')
      ;(target ?? dialog).focus()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab') return

    const dialog = dialogRef.current
    if (dialog === null) return

    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      )
    ).filter(
      (element) =>
        !element.closest('[hidden]') && element.getAttribute('aria-hidden') !== 'true'
    )
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (first === undefined || last === undefined) return

    const focusInside = dialog.contains(document.activeElement)
    if (event.shiftKey && (!focusInside || document.activeElement === first)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (!focusInside || document.activeElement === last)) {
      event.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div
      className="chat-dice-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="chat-dice-dialog" ref={dialogRef} onKeyDown={handleKeyDown}>
        <DiceTray variant="modal" onClose={onClose} />
      </div>
    </div>,
    document.body
  )
}

export interface ChatPanelProps {
  /** Explicit successor card action: opens the player-owned dialog, never creates. */
  readonly onOpenSuccessor?: () => void
  /** Ended/archived worlds keep history visible but accept no new messages. */
  readonly readOnly?: boolean
  /** Optional transcript for embedding; defaults to the world chat store. */
  readonly messages?: readonly ChatMessage[]
}

export function ChatPanel({
  onOpenSuccessor,
  readOnly = false,
  messages: messagesProp
}: ChatPanelProps = {}): ReactElement {
  const { t, locale } = useI18n()
  const {
    messages: storeMessages,
    isNarrating,
    error,
    narrate,
    clearError,
    proposal,
    isResolvingProposal,
    proposalError,
    resolveProposal
  } = useChat()
  const messages = messagesProp ?? storeMessages
  const { history: diceHistory } = useDice()
  const { addJournal } = useJournal()

  const [draft, setDraft] = useState<string>('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [savedIds, setSavedIds] = useState<readonly string[]>([])
  const [diceOpen, setDiceOpen] = useState<boolean>(false)
  const [rollCards, setRollCards] = useState<readonly DiceRollResult[]>([])

  const feedRef = useRef<HTMLOListElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const diceButtonRef = useRef<HTMLButtonElement | null>(null)
  const seenRollIdsRef = useRef<Set<string> | null>(null)

  useEffect(() => {
    const feed = feedRef.current
    if (feed) {
      feed.scrollTop = feed.scrollHeight
    }
  }, [messages, isNarrating, rollCards])

  // Host history may already hold rolls from before the chat mounted: those
  // belong to the dice tray, not the transcript. Only new rolls become cards.
  useEffect(() => {
    if (seenRollIdsRef.current === null) {
      seenRollIdsRef.current = new Set(diceHistory.map((roll) => roll.id))
      return
    }

    const seen = seenRollIdsRef.current
    const fresh = diceHistory.filter((roll) => !seen.has(roll.id))
    if (fresh.length === 0) return

    for (const roll of fresh) seen.add(roll.id)
    setRollCards((previous) =>
      [...previous, ...fresh]
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
        .slice(-MAX_CHAT_ROLLS)
    )
  }, [diceHistory])

  const closeDice = useCallback((): void => {
    setDiceOpen(false)
    window.setTimeout(() => {
      diceButtonRef.current?.focus()
    }, 0)
  }, [])

  function send(): void {
    if (readOnly) return
    const text = draft.trim()
    if (text.length === 0 || isNarrating) return
    setDraft('')
    void narrate(text)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    send()
  }

  function handleComposerKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      send()
    }
  }

  async function addToJournal(message: ChatMessage): Promise<void> {
    if (savedIds.includes(message.id) || busyId !== null) return
    setBusyId(message.id)
    try {
      const added = await addJournal({
        title: messageTitle(message.text, t('chat.masterNote')),
        body: message.text,
        important: false,
        tags: [t('chat.role.assistant')]
      })
      if (added) {
        setSavedIds((previous) => [...previous, message.id])
      }
    } finally {
      setBusyId(null)
    }
  }

  const canSend = draft.trim().length > 0 && !isNarrating && !readOnly
  const feed = useMemo(() => mergeFeed(messages, rollCards), [messages, rollCards])

  return (
    <section className="chat-panel" aria-labelledby="chat-panel-heading">
      <header className="chat-panel__header">
        <div>
          <h2 className="chat-panel__title" id="chat-panel-heading">
            {t('chat.title')}
          </h2>
          <p className="chat-panel__subtitle">{t('chat.subtitle')}</p>
        </div>
      </header>

      {error ? (
        <div className="chat-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="chat-error__dismiss"
            aria-label={t('chat.dismissError')}
            onClick={clearError}
          >
            ×
          </button>
        </div>
      ) : null}

      {proposal && !readOnly ? (
        <section
          className={`chat-proposal chat-proposal--${proposal.kind}`}
          aria-label={t('chat.proposalAria')}
          aria-busy={isResolvingProposal}
        >
          <div className="chat-proposal__text">
            <p className="chat-proposal__kind">
              {proposal.kind === 'encounter'
                ? t('chat.proposalEncounter')
                : proposal.kind === 'trade'
                  ? t('chat.proposalTrade')
                  : t('chat.proposalSuccessor')}
            </p>
            <p className="chat-proposal__title">
              {proposal.kind === 'successor'
                ? t('chat.proposalSuccessorTitle')
                : proposal.title}
            </p>
            <p className="chat-proposal__hint">
              {proposal.kind === 'successor'
                ? t('chat.proposalSuccessorHint')
                : t('chat.proposalUntil', {
                    time: formatTime(proposal.expiresAt, locale)
                  })}
            </p>
          </div>
          <div className="chat-proposal__actions">
            <button
              type="button"
              className="chat-proposal__confirm"
              disabled={isResolvingProposal}
              onClick={() => {
                if (proposal.kind === 'successor') {
                  onOpenSuccessor?.()
                  return
                }
                void resolveProposal('confirm')
              }}
            >
              {isResolvingProposal
                ? t('chat.applying')
                : proposal.kind === 'successor'
                  ? t('successor.open')
                  : t('action.confirm')}
            </button>
            <button
              type="button"
              className="chat-proposal__cancel"
              disabled={isResolvingProposal}
              onClick={() => {
                void resolveProposal('decline')
              }}
            >
              {t('action.cancel')}
            </button>
          </div>
          {proposalError ? (
            <p className="chat-proposal__error" role="alert">
              {proposalError}
            </p>
          ) : null}
        </section>
      ) : null}

      <ol
        className="chat-feed"
        ref={feedRef}
        role="log"
        aria-live="polite"
        aria-label={t('chat.feedAria')}
      >
        {feed.length === 0 && !isNarrating ? (
          <li className="chat-empty">
            <p className="chat-empty__text">{t('chat.emptyText')}</p>
            {readOnly ? null : (
              <>
                <p className="chat-empty__label">{t('chat.starterLabel')}</p>
                <div className="chat-empty__prompts">
                  {STARTER_PROMPT_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      className="chat-starter"
                      onClick={() => {
                        setDraft(t(key))
                        inputRef.current?.focus()
                      }}
                    >
                      {t(key)}
                    </button>
                  ))}
                </div>
              </>
            )}
          </li>
        ) : null}

        {feed.map((entry) => {
          if (entry.kind === 'roll') {
            return <RollCard key={`roll-${entry.roll.id}`} roll={entry.roll} />
          }

          const message = entry.message
          const saved = savedIds.includes(message.id)
          const busy = busyId === message.id
          return (
            <li key={message.id} className={`chat-message chat-message--${message.role}`}>
              <div className="chat-message__meta">
                <span className="chat-message__author">
                  {t(ROLE_KEYS[message.role])}
                </span>
                <time className="chat-message__time" dateTime={message.createdAt}>
                  {formatTime(message.createdAt, locale)}
                </time>
              </div>

              <p className="chat-message__text">{message.text}</p>

              {message.addressed.length > 0 ? (
                <p className="chat-message__addressed">
                  {t('chat.addressed', { names: message.addressed.join(', ') })}
                </p>
              ) : null}

              {message.suggestions.length > 0 && !readOnly ? (
                <div className="chat-message__suggestions">
                  <span className="chat-message__suggestions-label">
                    {t('chat.suggestions')}
                  </span>
                  {message.suggestions.map((suggestion, index) => (
                    <button
                      key={`${message.id}-suggestion-${index}`}
                      type="button"
                      className="chat-suggestion"
                      onClick={() => {
                        setDraft(suggestion)
                        inputRef.current?.focus()
                      }}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              ) : null}

              {message.role === 'assistant' ? (
                <div className="chat-message__actions">
                  <button
                    type="button"
                    className="chat-journal-button"
                    disabled={saved || busyId !== null}
                    aria-busy={busy}
                    onClick={() => {
                      void addToJournal(message)
                    }}
                  >
                    {saved
                      ? `✓ ${t('journal.added')}`
                      : busy
                        ? t('action.saving')
                        : t('journal.addToJournal')}
                  </button>
                </div>
              ) : null}
            </li>
          )
        })}

        {isNarrating ? (
          <li className="chat-message chat-message--assistant chat-message--typing">
            <div className="chat-message__meta">
              <span className="chat-message__author">{t('chat.role.assistant')}</span>
              <span className="chat-typing__label">{t('chat.typing')}</span>
            </div>
            <p className="chat-typing__text">{t('chat.typingText')}</p>
            <span className="chat-typing__dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </li>
        ) : null}
      </ol>

      {readOnly ? (
        <p className="chat-readonly" role="status">
          {t('chat.readOnlyNotice')}
        </p>
      ) : (
        <>
          <form className="chat-composer" onSubmit={handleSubmit}>
            <textarea
              ref={inputRef}
              className="chat-composer__input"
              value={draft}
              rows={2}
              maxLength={2000}
              placeholder={t('chat.placeholder')}
              aria-label={t('chat.messageAria')}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleComposerKeyDown}
            />
            <div className="chat-composer__actions">
              <button
                ref={diceButtonRef}
                type="button"
                className="chat-dice-trigger"
                aria-haspopup="dialog"
                aria-expanded={diceOpen}
                title={t('chat.openDice')}
                onClick={() => setDiceOpen(true)}
              >
                <span className="chat-dice-trigger__icon" aria-hidden="true">
                  <DiceIcon />
                </span>
                {t('dice.title')}
              </button>
              <span className="chat-composer__hint">{t('chat.composerHint')}</span>
              {draft.length > 1800 ? (
                <span className="chat-composer__counter">{draft.length}/2000</span>
              ) : null}
              <button type="submit" className="chat-send" disabled={!canSend}>
                {isNarrating ? t('chat.masterWriting') : t('chat.send')}
              </button>
            </div>
          </form>

          <p className="chat-composer__note">{t('chat.note')}</p>
        </>
      )}

      {diceOpen ? <DiceDialog onClose={closeDice} /> : null}
    </section>
  )
}

export default ChatPanel
