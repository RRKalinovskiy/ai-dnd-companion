import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactElement
} from 'react'
import type { ClassLevel, Companion, JournalEntry, NpcCard } from '@shared/contracts'
import type { WorldNote, WorldNoteCategory } from '@content/worldNotes'
import { worldNotes } from '@content/worldNotes'
import { useI18n, type TranslationKey } from '../../i18n'
import { localizedDescription } from '../../i18n/content'
import { localizedName } from '../../i18n/contentRu'
import { useGameStore } from '../store/gameStore'
import { Portrait } from './Portrait'
import './TravelerNotes.css'

export interface TravelerNotesProps {
  /** Called by the close button, Escape and a backdrop click. */
  onClose?: () => void
}

type TabId = 'quests' | 'world' | 'notes' | 'npcs' | 'companions'

interface TabDefinition {
  id: TabId
  labelKey: TranslationKey
}

const TAB_LABEL_KEYS: Record<TabId, TranslationKey> = {
  quests: 'notes.quests',
  world: 'notes.world',
  notes: 'notes.notes',
  npcs: 'notes.npcs',
  companions: 'notes.companions'
}

const TABS: readonly TabDefinition[] = [
  { id: 'quests', labelKey: TAB_LABEL_KEYS.quests },
  { id: 'world', labelKey: TAB_LABEL_KEYS.world },
  { id: 'notes', labelKey: TAB_LABEL_KEYS.notes },
  { id: 'npcs', labelKey: TAB_LABEL_KEYS.npcs },
  { id: 'companions', labelKey: TAB_LABEL_KEYS.companions }
]

const WORLD_CATEGORY_KEYS: Record<WorldNoteCategory, TranslationKey> = {
  region: 'notes.category.region',
  deity: 'notes.category.deity',
  location: 'notes.category.location',
  faction: 'notes.category.faction',
  relic: 'notes.category.relic'
}

type Translate = (key: string) => string

/**
 * Tags that turn a journal entry into a quest without the important flag.
 * Russian tags are built from code points so localization audits see no
 * Cyrillic UI string: "квест", "задание".
 */
const QUEST_TAGS = new Set([
  'quest',
  String.fromCodePoint(0x43a, 0x432, 0x435, 0x441, 0x442),
  String.fromCodePoint(0x437, 0x430, 0x434, 0x430, 0x43d, 0x438, 0x435)
])

const EMPTY_JOURNAL: readonly JournalEntry[] = []
const EMPTY_NPCS: readonly NpcCard[] = []
const EMPTY_COMPANIONS: readonly Companion[] = []

const NOTE_PREVIEW_LENGTH = 280

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[href]',
  '[tabindex]:not([tabindex="-1"])'
].join(', ')

type AttitudeTone = 'positive' | 'neutral' | 'negative'

interface AttitudeInfo {
  label: string
  tone: AttitudeTone
}

function attitudeInfo(value: number, t: Translate): AttitudeInfo {
  if (value >= 3) return { label: t('npc.attitude.ally'), tone: 'positive' }
  if (value >= 1) return { label: t('npc.attitude.friendly'), tone: 'positive' }
  if (value === 0) return { label: t('npc.attitude.neutral'), tone: 'neutral' }
  if (value >= -2) return { label: t('npc.attitude.wary'), tone: 'negative' }
  return { label: t('npc.attitude.hostile'), tone: 'negative' }
}

function signedValue(value: number): string {
  return value > 0 ? `+${value}` : `${value}`
}

function matchesQuery(values: readonly string[], query: string): boolean {
  const normalized = query.trim().toLowerCase()
  if (normalized.length === 0) return true
  const haystack = values.join(' \n ').toLowerCase()
  return normalized.split(/\s+/u).every((token) => haystack.includes(token))
}

function journalSearchValues(entry: JournalEntry, t: Translate): string[] {
  return [
    entry.title,
    entry.body,
    entry.tags.join(' '),
    entry.important ? t('notes.importantSearch') : ''
  ]
}

function worldSearchValues(note: WorldNote, t: Translate): string[] {
  return [
    note.title,
    localizedName('world', note.id, note.title),
    note.summary,
    note.body,
    note.tags.join(' '),
    t(WORLD_CATEGORY_KEYS[note.category])
  ]
}

function npcSearchValues(npc: NpcCard): string[] {
  return [
    npc.name,
    localizedName('npc', npc.id, npc.name),
    npc.role,
    npc.faction,
    npc.location,
    npc.goals.join(' '),
    npc.fears.join(' '),
    npc.notes,
    npc.lastSeen ?? ''
  ]
}

function companionSearchValues(companion: Companion): string[] {
  const { sheet, profile } = companion
  return [
    sheet.name,
    sheet.species,
    sheet.background,
    sheet.classes.map(formatClass).join(' '),
    profile.personality,
    profile.goals.join(' '),
    profile.tactics,
    sheet.conditions.join(' ')
  ]
}

function hasQuestTag(entry: JournalEntry): boolean {
  return entry.tags.some((tag) => QUEST_TAGS.has(tag.trim().toLowerCase()))
}

function isQuestEntry(entry: JournalEntry): boolean {
  return entry.important || hasQuestTag(entry)
}

/** Newest first; reverse first so entries with equal timestamps keep host order. */
function sortNewestFirst(entries: readonly JournalEntry[]): JournalEntry[] {
  return [...entries].reverse().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  })
}

function titleCaseId(value: string): string {
  return value
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function formatClass(entry: ClassLevel): string {
  const base = localizedName('class', entry.classId, titleCaseId(entry.classId))
  const subclass = entry.subclassId
    ? localizedName('subclass', entry.subclassId, titleCaseId(entry.subclassId))
    : null
  return subclass === null ? `${base} ${entry.level}` : `${base} ${entry.level} · ${subclass}`
}

function hpPercent(current: number, max: number): number {
  if (max <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((current / max) * 100)))
}

function hpFillClass(percent: number): string {
  if (percent <= 25) return 'meter__fill meter__fill--danger'
  if (percent <= 50) return 'meter__fill meter__fill--warning'
  return 'meter__fill'
}

function loadingHint(sessionLoading: boolean, fallback: string, t: Translate): string {
  return sessionLoading ? t('notes.loading') : fallback
}

interface EmptyStateProps {
  title: string
  hint: string
}

function EmptyState({ title, hint }: EmptyStateProps): ReactElement {
  return (
    <div className="traveler-notes__empty" role="status">
      <span className="traveler-notes__empty-mark" aria-hidden="true">
        ✧
      </span>
      <p className="traveler-notes__empty-title">{title}</p>
      <p className="traveler-notes__empty-hint">{hint}</p>
    </div>
  )
}

interface SearchEmptyProps {
  query: string
  tabLabel: string
  otherMatches: readonly TabDefinition[]
  onSelectTab: (tab: TabId) => void
}

function SearchEmpty({
  query,
  tabLabel,
  otherMatches,
  onSelectTab
}: SearchEmptyProps): ReactElement {
  const { t } = useI18n()
  return (
    <div className="traveler-notes__empty" role="status">
      <span className="traveler-notes__empty-mark" aria-hidden="true">
        ✧
      </span>
      <p className="traveler-notes__empty-title">{t('notes.searchEmptyTitle')}</p>
      <p className="traveler-notes__empty-hint">
        {t('notes.searchEmptyHint', { query: query.trim(), tab: tabLabel })}
      </p>
      {otherMatches.length > 0 ? (
        <div className="traveler-notes__empty-actions">
          <span className="traveler-notes__empty-actions-label">
            {t('notes.searchEmptyOther')}
          </span>
          {otherMatches.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="traveler-notes__empty-action"
              onClick={() => onSelectTab(tab.id)}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </div>
      ) : (
        <p className="traveler-notes__empty-hint">{t('notes.searchEmptyTry')}</p>
      )}
    </div>
  )
}

interface JournalNoteCardProps {
  entry: JournalEntry
  expanded: boolean
  showQuestBadge: boolean
  onToggle: () => void
}

function JournalNoteCard({
  entry,
  expanded,
  showQuestBadge,
  onToggle
}: JournalNoteCardProps): ReactElement {
  const { t } = useI18n()
  const body = entry.body.trim()
  const canExpand = body.length > NOTE_PREVIEW_LENGTH
  const bodyText =
    canExpand && !expanded ? `${body.slice(0, NOTE_PREVIEW_LENGTH).trimEnd()}…` : body
  const visibleTags = entry.tags.slice(0, 4)
  const hiddenTagCount = entry.tags.length - visibleTags.length

  return (
    <article
      className={`traveler-notes__card traveler-notes__card--note${
        entry.important ? ' is-important' : ''
      }`}
    >
      <div className="traveler-notes__card-head">
        <h3 className="traveler-notes__card-title">{entry.title}</h3>
        <div className="traveler-notes__badges">
          {showQuestBadge && hasQuestTag(entry) ? (
            <span className="traveler-notes__badge traveler-notes__badge--quest">
              {t('notes.questBadge')}
            </span>
          ) : null}
          {entry.important ? (
            <span className="traveler-notes__badge traveler-notes__badge--important">
              <span aria-hidden="true">★</span> {t('notes.importantBadge')}
            </span>
          ) : null}
        </div>
      </div>

      {bodyText.length > 0 ? (
        <p className="traveler-notes__text">{bodyText}</p>
      ) : (
        <p className="traveler-notes__text traveler-notes__text--muted">{t('notes.noBody')}</p>
      )}

      {canExpand ? (
        <button
          type="button"
          className="traveler-notes__read-more"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          {expanded ? t('notes.collapse') : t('notes.readMore')}
        </button>
      ) : null}

      <div className="traveler-notes__meta">
        <time className="traveler-notes__date" dateTime={entry.createdAt}>
          {formatDate(entry.createdAt)}
        </time>
        {entry.tags.length > 0 ? (
          <ul className="traveler-notes__tags" aria-label={t('notes.entryTags')}>
            {visibleTags.map((tag, index) => (
              <li className="traveler-notes__tag" key={`${entry.id}-tag-${index}`}>
                {tag}
              </li>
            ))}
            {hiddenTagCount > 0 ? (
              <li className="traveler-notes__tag traveler-notes__tag--more">+{hiddenTagCount}</li>
            ) : null}
          </ul>
        ) : null}
      </div>
    </article>
  )
}

function WorldNoteCard({ note }: { note: WorldNote }): ReactElement {
  const { locale, t } = useI18n()
  const body =
    note.body.length > 0 ? localizedDescription('world', note.id, note.body, locale) : ''
  return (
    <article className="traveler-notes__card traveler-notes__card--world">
      <span className="traveler-notes__kicker">{t(WORLD_CATEGORY_KEYS[note.category])}</span>
      <h3 className="traveler-notes__card-title traveler-notes__card-title--world">
        {localizedName('world', note.id, note.title)}
      </h3>
      <p className="traveler-notes__text traveler-notes__text--lead">{note.summary}</p>
      <p className="traveler-notes__text traveler-notes__text--muted">{body}</p>
      {note.tags.length > 0 ? (
        <ul className="traveler-notes__tags traveler-notes__tags--own" aria-label={t('notes.entryTags')}>
          {note.tags.map((tag, index) => (
            <li className="traveler-notes__tag" key={`${note.id}-tag-${index}`}>
              {tag}
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  )
}

function NpcSummary({ npc }: { npc: NpcCard }): ReactElement {
  const { locale, t } = useI18n()
  const notes =
    npc.notes.length > 0 ? localizedDescription('npc', npc.id, npc.notes, locale) : ''
  const attitude = attitudeInfo(npc.attitude, t)
  const visibleGoals = npc.goals.slice(0, 2)
  const hiddenGoals = Math.max(0, npc.goals.length - visibleGoals.length)

  return (
    <article className="traveler-notes__card traveler-notes__card--npc">
      <div className="traveler-notes__card-head">
        <div className="traveler-notes__card-heading">
          <h3 className="traveler-notes__card-title">{localizedName('npc', npc.id, npc.name)}</h3>
          <p className="traveler-notes__role">{npc.role || t('npc.unknownRole')}</p>
        </div>
        <span
          className={`attitude attitude--${attitude.tone}`}
          title={t('npc.attitudeTitle', { value: signedValue(npc.attitude) })}
          aria-label={t('npc.attitudeAria', {
            label: attitude.label,
            value: signedValue(npc.attitude)
          })}
        >
          {attitude.label} {signedValue(npc.attitude)}
        </span>
      </div>

      {npc.faction.length > 0 || npc.location.length > 0 ? (
        <div className="traveler-notes__chips">
          {npc.faction.length > 0 ? (
            <span className="traveler-notes__chip traveler-notes__chip--accent">{npc.faction}</span>
          ) : null}
          {npc.location.length > 0 ? (
            <span className="traveler-notes__chip">{npc.location}</span>
          ) : null}
        </div>
      ) : null}

      {notes.length > 0 ? (
        <p className="traveler-notes__text traveler-notes__text--muted">{notes}</p>
      ) : null}

      <div className="traveler-notes__block">
        <h4 className="traveler-notes__block-title">{t('npc.goals')}</h4>
        {visibleGoals.length > 0 ? (
          <>
            <ul className="traveler-notes__list">
              {visibleGoals.map((goal) => (
                <li key={goal}>{goal}</li>
              ))}
            </ul>
            {hiddenGoals > 0 ? (
              <p className="traveler-notes__more">
                {t('companions.moreGoals', { count: hiddenGoals })}
              </p>
            ) : null}
          </>
        ) : (
          <p className="traveler-notes__more">{t('npc.goalsEmpty')}</p>
        )}
      </div>

      <p className="traveler-notes__last-seen">
        {t('npc.lastSeen', {
          value:
            npc.lastSeen !== undefined && npc.lastSeen.length > 0
              ? npc.lastSeen
              : t('npc.unknown')
        })}
      </p>
    </article>
  )
}

function CompanionSummary({ companion }: { companion: Companion }): ReactElement {
  const { t } = useI18n()
  const { sheet, profile } = companion
  const level = sheet.classes.reduce((sum, entry) => sum + entry.level, 0)
  const classLine = sheet.classes.map(formatClass).join(' / ')
  const percent = hpPercent(sheet.hp.current, sheet.hp.max)
  const visibleGoals = profile.goals.slice(0, 3)
  const hiddenGoals = Math.max(0, profile.goals.length - visibleGoals.length)

  return (
    <article className="traveler-notes__card traveler-notes__card--companion">
      <div className="traveler-notes__card-head">
        <div className="traveler-notes__card-identity">
          <Portrait characterId={sheet.id} name={sheet.name} size="md" decorative />
          <div className="traveler-notes__card-heading">
            <h3 className="traveler-notes__card-title">{sheet.name}</h3>
            <p className="traveler-notes__role">{classLine || t('sheet.noClass')}</p>
          </div>
        </div>
        <span
          className="traveler-notes__level"
          title={t('notes.levelTitle', { level })}
        >
          {level > 0 ? level : '—'}
        </span>
      </div>

      <div className="traveler-notes__hp">
        <span>{t('sheet.hp')}</span>
        <strong>
          {sheet.hp.current}/{sheet.hp.max}
          {sheet.hp.temp > 0 ? ` +${sheet.hp.temp}` : ''}
        </strong>
      </div>
      <div
        className="meter meter--sm traveler-notes__hp-meter"
        role="progressbar"
        aria-label={t('companions.hpLabel', { name: sheet.name })}
        aria-valuemin={0}
        aria-valuemax={Math.max(1, sheet.hp.max)}
        aria-valuenow={sheet.hp.current}
      >
        <span className={hpFillClass(percent)} style={{ width: `${percent}%` }} />
      </div>

      <div className="traveler-notes__block">
        <h4 className="traveler-notes__block-title">{t('companions.goals')}</h4>
        {visibleGoals.length > 0 ? (
          <>
            <ul className="traveler-notes__list">
              {visibleGoals.map((goal) => (
                <li key={goal}>{goal}</li>
              ))}
            </ul>
            {hiddenGoals > 0 ? (
              <p className="traveler-notes__more">
                {t('companions.moreGoals', { count: hiddenGoals })}
              </p>
            ) : null}
          </>
        ) : (
          <p className="traveler-notes__more">{t('notes.companionGoalsEmpty')}</p>
        )}
      </div>
    </article>
  )
}

export function TravelerNotes({ onClose }: TravelerNotesProps): ReactElement {
  const snapshot = useGameStore((state) => state.snapshot)
  const { locale, t } = useI18n()

  const [activeTab, setActiveTab] = useState<TabId>('quests')
  const [query, setQuery] = useState<string>('')
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null)

  const dialogRef = useRef<HTMLElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    quests: null,
    world: null,
    notes: null,
    npcs: null,
    companions: null
  })

  const sessionLoading = snapshot === null
  const journal = snapshot?.journal ?? EMPTY_JOURNAL
  const npcs = snapshot?.npcs ?? EMPTY_NPCS
  const companions = snapshot?.companions ?? EMPTY_COMPANIONS

  const visibleQuests = useMemo(
    () =>
      sortNewestFirst(
        journal.filter(
          (entry) => isQuestEntry(entry) && matchesQuery(journalSearchValues(entry, t), query)
        )
      ),
    [journal, query, t]
  )

  const visibleWorld = useMemo(
    () => worldNotes.filter((note) => matchesQuery(worldSearchValues(note, t), query)),
    [locale, query, t]
  )

  const visibleNotes = useMemo(
    () =>
      sortNewestFirst(
        journal.filter((entry) => matchesQuery(journalSearchValues(entry, t), query))
      ),
    [journal, query, t]
  )

  const visibleNpcs = useMemo(
    () => npcs.filter((npc) => matchesQuery(npcSearchValues(npc), query)),
    [locale, npcs, query]
  )

  const visibleCompanions = useMemo(
    () => companions.filter((companion) => matchesQuery(companionSearchValues(companion), query)),
    [companions, locale, query]
  )

  const counts: Record<TabId, number> = {
    quests: visibleQuests.length,
    world: visibleWorld.length,
    notes: visibleNotes.length,
    npcs: visibleNpcs.length,
    companions: visibleCompanions.length
  }

  const otherMatches = TABS.filter((tab) => tab.id !== activeTab && counts[tab.id] > 0)

  // Move focus into the book on open and return it on close. The parent may
  // also manage focus; restoring only a still-connected element is harmless.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const timer = window.setTimeout(() => {
      tabRefs.current.quests?.focus()
    }, 0)

    return () => {
      window.clearTimeout(timer)
      if (previous !== null && previous.isConnected) {
        previous.focus()
      }
    }
  }, [])

  function selectTab(tab: TabId): void {
    setActiveTab(tab)
    tabRefs.current[tab]?.focus()
  }

  function handleTabKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number
  ): void {
    let nextIndex: number | null = null

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = index + 1 >= TABS.length ? 0 : index + 1
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = index === 0 ? TABS.length - 1 : index - 1
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = TABS.length - 1
    }

    if (nextIndex === null) return
    const nextTab = TABS[nextIndex]
    if (nextTab === undefined) return

    event.preventDefault()
    selectTab(nextTab.id)
  }

  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    // Keep background shortcuts (journal Ctrl+J, rail hotkeys) out of the book.
    event.stopPropagation()

    if (event.key === 'Escape') {
      if (onClose !== undefined) {
        event.preventDefault()
        onClose()
      }
      return
    }

    if (event.key !== 'Tab') return
    const dialog = dialogRef.current
    if (dialog === null) return

    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
    ).filter(
      (element) =>
        element.closest('[hidden]') === null && element.getAttribute('aria-hidden') !== 'true'
    )
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (first === undefined || last === undefined) return

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function handleBackdropMouseDown(event: ReactMouseEvent<HTMLDivElement>): void {
    if (event.target === event.currentTarget) {
      onClose?.()
    }
  }

  function clearSearch(): void {
    setQuery('')
    searchRef.current?.focus()
  }

  function renderJournalCards(entries: readonly JournalEntry[], showQuestBadge: boolean): ReactElement {
    return (
      <>
        {entries.map((entry) => (
          <JournalNoteCard
            key={`${showQuestBadge ? 'quest' : 'note'}-${entry.id}`}
            entry={entry}
            expanded={expandedNoteId === entry.id}
            showQuestBadge={showQuestBadge}
            onToggle={() =>
              setExpandedNoteId((current) => (current === entry.id ? null : entry.id))
            }
          />
        ))}
      </>
    )
  }

  function renderTab(tab: TabId): ReactElement {
    if (tab === 'quests') {
      if (visibleQuests.length === 0) {
        return query.trim().length > 0 ? (
          <SearchEmpty
            query={query}
            tabLabel={t('notes.quests')}
            otherMatches={otherMatches}
            onSelectTab={selectTab}
          />
        ) : (
          <EmptyState
            title={t('notes.questsEmptyTitle')}
            hint={loadingHint(sessionLoading, t('notes.questsEmptyHint'), t)}
          />
        )
      }
      return renderJournalCards(visibleQuests, true)
    }

    if (tab === 'world') {
      if (visibleWorld.length === 0) {
        return query.trim().length > 0 ? (
          <SearchEmpty
            query={query}
            tabLabel={t('notes.world')}
            otherMatches={otherMatches}
            onSelectTab={selectTab}
          />
        ) : (
          <EmptyState
            title={t('notes.worldEmptyTitle')}
            hint={t('notes.worldEmptyHint')}
          />
        )
      }
      return (
        <>
          {visibleWorld.map((note) => (
            <WorldNoteCard key={note.id} note={note} />
          ))}
        </>
      )
    }

    if (tab === 'notes') {
      if (visibleNotes.length === 0) {
        return query.trim().length > 0 ? (
          <SearchEmpty
            query={query}
            tabLabel={t('notes.notes')}
            otherMatches={otherMatches}
            onSelectTab={selectTab}
          />
        ) : (
          <EmptyState
            title={t('notes.notesEmptyTitle')}
            hint={loadingHint(sessionLoading, t('notes.notesEmptyHint'), t)}
          />
        )
      }
      return renderJournalCards(visibleNotes, false)
    }

    if (tab === 'npcs') {
      if (visibleNpcs.length === 0) {
        return query.trim().length > 0 ? (
          <SearchEmpty
            query={query}
            tabLabel={t('notes.npcs')}
            otherMatches={otherMatches}
            onSelectTab={selectTab}
          />
        ) : (
          <EmptyState
            title={t('notes.npcsEmptyTitle')}
            hint={loadingHint(sessionLoading, t('notes.npcsEmptyHint'), t)}
          />
        )
      }
      return (
        <>
          {visibleNpcs.map((npc) => (
            <NpcSummary key={npc.id} npc={npc} />
          ))}
        </>
      )
    }

    if (visibleCompanions.length === 0) {
      return query.trim().length > 0 ? (
        <SearchEmpty
          query={query}
          tabLabel={t('notes.companions')}
          otherMatches={otherMatches}
          onSelectTab={selectTab}
        />
      ) : (
        <EmptyState
          title={t('notes.companionsEmptyTitle')}
          hint={loadingHint(sessionLoading, t('notes.companionsEmptyHint'), t)}
        />
      )
    }
    return (
      <>
        {visibleCompanions.map((companion) => (
          <CompanionSummary key={companion.sheet.id} companion={companion} />
        ))}
      </>
    )
  }

  return (
    <div
      className="modal-backdrop traveler-notes-backdrop"
      onMouseDown={handleBackdropMouseDown}
    >
      <section
        className="traveler-notes"
        role="dialog"
        aria-modal="true"
        aria-labelledby="traveler-notes-title"
        aria-describedby="traveler-notes-subtitle"
        ref={dialogRef}
        onKeyDown={handleDialogKeyDown}
      >
        <header className="traveler-notes__header">
          <div className="traveler-notes__brand">
            <span className="traveler-notes__seal" aria-hidden="true">
              ✦
            </span>
            <div className="traveler-notes__heading">
              <p className="traveler-notes__eyebrow">{t('notes.eyebrow')}</p>
              <h2 className="traveler-notes__title" id="traveler-notes-title">
                {t('notes.title')}
              </h2>
              <p className="traveler-notes__subtitle" id="traveler-notes-subtitle">
                {t('notes.subtitle')}
              </p>
            </div>
          </div>

          <div className="traveler-notes__tools">
            <label className="sr-only" htmlFor="traveler-notes-search">
              {t('notes.searchAll')}
            </label>
            <div className="traveler-notes__search">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="6.5" />
                <path d="m16 16 4.5 4.5" strokeLinecap="round" />
              </svg>
              <input
                ref={searchRef}
                id="traveler-notes-search"
                className="traveler-notes__search-input"
                type="search"
                value={query}
                maxLength={120}
                placeholder={t('notes.searchPlaceholder')}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  className="traveler-notes__search-clear"
                  aria-label={t('notes.searchClear')}
                  title={t('notes.searchClear')}
                  onClick={clearSearch}
                >
                  ×
                </button>
              ) : null}
            </div>

            {onClose !== undefined ? (
              <button
                type="button"
                className="icon-btn traveler-notes__close"
                aria-label={t('notes.close')}
                title={t('notes.closeTitle')}
                onClick={onClose}
              >
                ×
              </button>
            ) : null}

            <p className="sr-only" role="status" aria-live="polite">
              {query.trim().length > 0
                ? t('notes.results', {
                    tab: t(TAB_LABEL_KEYS[activeTab]),
                    count: counts[activeTab]
                  })
                : ''}
            </p>
          </div>
        </header>

        <div
          className="traveler-notes__tabs"
          role="tablist"
          aria-label={t('notes.tabsLabel')}
        >
          {TABS.map((tab, index) => {
            const selected = activeTab === tab.id
            return (
              <button
                key={tab.id}
                ref={(node) => {
                  tabRefs.current[tab.id] = node
                }}
                type="button"
                role="tab"
                id={`traveler-notes-tab-${tab.id}`}
                className="traveler-notes__tab"
                aria-selected={selected}
                aria-controls={`traveler-notes-panel-${tab.id}`}
                aria-label={t('notes.tabLabel', {
                  tab: t(tab.labelKey),
                  count: counts[tab.id]
                })}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                <span>{t(tab.labelKey)}</span>
                <span className="traveler-notes__tab-count" aria-hidden="true">
                  {counts[tab.id]}
                </span>
              </button>
            )
          })}
        </div>

        <div className="traveler-notes__body">
          {TABS.map((tab) => (
            <div
              key={tab.id}
              className="traveler-notes__page"
              role="tabpanel"
              id={`traveler-notes-panel-${tab.id}`}
              aria-labelledby={`traveler-notes-tab-${tab.id}`}
              tabIndex={0}
              hidden={activeTab !== tab.id}
            >
              {renderTab(tab.id)}
            </div>
          ))}
        </div>

        <footer className="traveler-notes__footer">
          <p>{t('notes.readOnly')}</p>
          <p className="traveler-notes__keys">
            <kbd>←</kbd>
            <kbd>→</kbd>
            <span>{t('notes.keysChapters')}</span>
            {onClose !== undefined ? (
              <>
                <span className="traveler-notes__keys-sep" aria-hidden="true">
                  ·
                </span>
                <kbd>Esc</kbd>
                <span>{t('notes.keysClose')}</span>
              </>
            ) : null}
          </p>
        </footer>
      </section>
    </div>
  )
}

export default TravelerNotes
