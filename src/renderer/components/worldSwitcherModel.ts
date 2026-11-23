import type {
  SessionLength,
  WorldGenre,
  WorldStatus,
  WorldTone
} from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'

import type { TranslationKey } from '../../i18n'

/**
 * Pure presentation model for `WorldSwitcher` (Phase 7 W3.1).
 *
 * The model owns the switcher rules so the component never decides whether an
 * action is legal:
 *
 * - the active world is always first and cannot be archived;
 * - an archived world can only be restored, never switched to or archived again;
 * - an ended/deleted world is a read-only summary;
 * - an `ending` world stays selectable (the successor screen lives there and
 *   `CampaignService.switchWorld` allows it), but it cannot be archived.
 *
 * Sorting is deterministic: active, playable, archived, ended; then newest
 * `lastPlayedAt`, then name and id. All functions are React-free.
 */

export const WORLD_GENRE_LABEL_KEYS: Record<WorldGenre, TranslationKey> = {
  'dark-fantasy': 'wizard.genre.darkFantasy',
  heroic: 'wizard.genre.heroic',
  intrigue: 'wizard.genre.intrigue',
  exploration: 'wizard.genre.exploration',
  custom: 'wizard.genre.custom'
}

export const WORLD_TONE_LABEL_KEYS: Record<WorldTone, TranslationKey> = {
  grim: 'wizard.tone.grim',
  hopeful: 'wizard.tone.hopeful',
  tense: 'wizard.tone.tense',
  wondrous: 'wizard.tone.wondrous',
  grounded: 'wizard.tone.grounded'
}

export const WORLD_SESSION_LENGTH_LABEL_KEYS: Record<SessionLength, TranslationKey> = {
  'one-shot': 'wizard.length.oneShot',
  short: 'wizard.length.short',
  campaign: 'wizard.length.campaign',
  endless: 'wizard.length.endless'
}

export const WORLD_STATUS_LABEL_KEYS: Record<WorldStatus, TranslationKey> = {
  setup: 'worlds.status.setup',
  active: 'worlds.status.active',
  archived: 'worlds.status.archived',
  ending: 'worlds.status.ending',
  ended: 'worlds.status.ended',
  deleted: 'worlds.status.deleted'
}

/** Badge tone derived from the lifecycle status, never from colour alone. */
export type WorldStatusTone = 'success' | 'info' | 'warning' | 'muted' | 'danger'

export type WorldLastPlayed =
  | { readonly kind: 'unknown' }
  | { readonly kind: 'justNow' }
  | { readonly kind: 'minutes'; readonly count: number }
  | { readonly kind: 'hours'; readonly count: number }
  | { readonly kind: 'days'; readonly count: number }
  | { readonly kind: 'date'; readonly iso: string }

export interface WorldSwitcherCardModel {
  readonly world: WorldSummaryView
  readonly isActive: boolean
  readonly isArchived: boolean
  readonly canSwitch: boolean
  readonly canArchive: boolean
  readonly canUnarchive: boolean
  readonly genreLabelKey: TranslationKey
  readonly toneLabelKey: TranslationKey
  readonly sessionLengthLabelKey: TranslationKey
  readonly statusLabelKey: TranslationKey
  readonly statusTone: WorldStatusTone
  readonly lastPlayed: WorldLastPlayed
}

export interface WorldSwitcherModel {
  readonly cards: readonly WorldSwitcherCardModel[]
  readonly activeWorld: WorldSummaryView | null
  readonly hasWorlds: boolean
  readonly isEmpty: boolean
  /** Visible rows removed because they were soft-deleted. */
  readonly hiddenWorldCount: number
}

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const RECENT_DAYS = 7

/**
 * Relative last-played descriptor. It returns data, not text, so the component
 * can translate it and the test is independent from the active locale. A
 * future timestamp (clock skew) is treated as "just now"; invalid input is
 * `unknown` rather than an epoch date.
 */
export function describeWorldLastPlayed(
  value: string,
  now: Date = new Date()
): WorldLastPlayed {
  const playedAt = Date.parse(value)
  const nowMs = now.getTime()
  if (!Number.isFinite(playedAt) || !Number.isFinite(nowMs)) {
    return { kind: 'unknown' }
  }

  const diff = nowMs - playedAt
  if (diff < MINUTE_MS) {
    return { kind: 'justNow' }
  }
  if (diff < HOUR_MS) {
    return { kind: 'minutes', count: Math.max(1, Math.floor(diff / MINUTE_MS)) }
  }
  if (diff < DAY_MS) {
    return { kind: 'hours', count: Math.max(1, Math.floor(diff / HOUR_MS)) }
  }
  if (diff < RECENT_DAYS * DAY_MS) {
    return { kind: 'days', count: Math.max(1, Math.floor(diff / DAY_MS)) }
  }
  return { kind: 'date', iso: value }
}

/** Locale-aware short date used by the `date` descriptor. Empty on bad input. */
export function formatWorldDate(
  iso: string,
  locale: 'ru' | 'en'
): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) {
    return ''
  }
  return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(date)
}

/** Genre text with a custom-genre fallback; labels are supplied by the caller. */
export function worldGenreText(
  world: Pick<WorldSummaryView, 'genreId' | 'customGenre'>,
  labelFor: (key: TranslationKey) => string
): string {
  if (world.genreId === 'custom') {
    const custom = world.customGenre?.trim() ?? ''
    return custom === '' ? labelFor(WORLD_GENRE_LABEL_KEYS.custom) : custom
  }
  return labelFor(WORLD_GENRE_LABEL_KEYS[world.genreId])
}

export function worldStatusTone(status: WorldStatus): WorldStatusTone {
  switch (status) {
    case 'active':
      return 'success'
    case 'setup':
      return 'info'
    case 'ending':
      return 'warning'
    case 'archived':
    case 'ended':
      return 'muted'
    case 'deleted':
      return 'danger'
  }
}

/**
 * `CampaignService.switchWorld` allows active/setup/ending worlds and rejects
 * archived/ended/deleted ones. The active row is not switched to itself.
 */
export function canSwitchWorld(world: WorldSummaryView): boolean {
  if (world.isActive) {
    return false
  }
  return (
    world.status === 'setup' ||
    world.status === 'active' ||
    world.status === 'ending'
  )
}

/**
 * Only a non-active playable world can be archived. `ending` is awaiting the
 * successor/final flow and is deliberately not archiveable.
 */
export function canArchiveWorld(world: WorldSummaryView): boolean {
  if (world.isActive) {
    return false
  }
  return world.status === 'setup' || world.status === 'active'
}

/** Archived is the only status that can be restored. */
export function canUnarchiveWorld(world: WorldSummaryView): boolean {
  return world.status === 'archived'
}

function worldRank(world: WorldSummaryView): number {
  if (world.isActive) {
    return 0
  }
  switch (world.status) {
    case 'setup':
    case 'active':
    case 'ending':
      return 1
    case 'archived':
      return 2
    case 'ended':
      return 3
    case 'deleted':
      return 4
  }
}

function compareText(left: string, right: string): number {
  const a = left.toLocaleLowerCase('en')
  const b = right.toLocaleLowerCase('en')
  if (a < b) {
    return -1
  }
  if (a > b) {
    return 1
  }
  return 0
}

function parseTimestamp(value: string): number {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * Sorts worlds for display. The input is not mutated. Soft-deleted rows are
 * removed (the repository hides them too, so this is a defense in depth).
 */
export function sortWorlds(
  worlds: readonly WorldSummaryView[]
): WorldSummaryView[] {
  return [...worlds].sort((left, right) => {
    const rank = worldRank(left) - worldRank(right)
    if (rank !== 0) {
      return rank
    }

    const played = parseTimestamp(right.lastPlayedAt) - parseTimestamp(left.lastPlayedAt)
    if (played !== 0) {
      return played
    }

    const name = compareText(left.name, right.name)
    if (name !== 0) {
      return name
    }
    return compareText(left.id, right.id)
  })
}

/** Builds the complete switcher view. `now` is injectable for tests. */
export function buildWorldSwitcherModel(
  worlds: readonly WorldSummaryView[],
  now: Date = new Date()
): WorldSwitcherModel {
  const visible = worlds.filter((world) => world.status !== 'deleted')
  const sorted = sortWorlds(visible)

  const cards = sorted.map<WorldSwitcherCardModel>((world) => ({
    world,
    isActive: world.isActive,
    isArchived: world.status === 'archived',
    canSwitch: canSwitchWorld(world),
    canArchive: canArchiveWorld(world),
    canUnarchive: canUnarchiveWorld(world),
    genreLabelKey: WORLD_GENRE_LABEL_KEYS[world.genreId],
    toneLabelKey: WORLD_TONE_LABEL_KEYS[world.toneId],
    sessionLengthLabelKey: WORLD_SESSION_LENGTH_LABEL_KEYS[world.sessionLength],
    statusLabelKey: WORLD_STATUS_LABEL_KEYS[world.status],
    statusTone: worldStatusTone(world.status),
    lastPlayed: describeWorldLastPlayed(world.lastPlayedAt, now)
  }))

  return {
    cards,
    activeWorld: cards.find((card) => card.isActive)?.world ?? null,
    hasWorlds: cards.length > 0,
    isEmpty: cards.length === 0,
    hiddenWorldCount: worlds.length - visible.length
  }
}
