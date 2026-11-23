import type { HeroGenderDisplay } from '@shared/identity'
import type { HeroClassLevel, HeroStatus, WorldId } from '@shared/world'
import type { HeroCardView } from '@shared/worldManagement'

import type { TranslationKey } from '../../i18n'

/**
 * Pure presentation model for `HeroSelect` (Phase 7 W3.1).
 *
 * A hero roster is always addressed by exactly one world. A card from another
 * world is dropped and counted in `foreignHeroCount`; main denies such a
 * response before it reaches the renderer, and this filter is the second line
 * of defense. Cards never expose journal, notes or the combat sheet.
 *
 * Action rules:
 * - active: read-only selection marker, "continue" only;
 * - draft: can be switched to or archived;
 * - dead: read-only forever, no switch and no archive;
 * - archived: summary only, no actions.
 */

export const HERO_STATUS_LABEL_KEYS: Record<HeroStatus, TranslationKey> = {
  draft: 'heroSelect.status.draft',
  active: 'heroSelect.status.active',
  dead: 'heroSelect.status.dead',
  archived: 'heroSelect.status.archived'
}

export const HERO_GENDER_LABEL_KEYS: Record<HeroGenderDisplay, TranslationKey> = {
  male: 'heroSelect.gender.male',
  female: 'heroSelect.gender.female',
  unspecified: 'heroSelect.gender.unspecified'
}

export type HeroStatusTone = 'success' | 'info' | 'muted' | 'danger'

export interface HeroCompanyCardModel {
  readonly capacity: number
  readonly activeCount: number
  readonly totalCount: number
  readonly availableSlots: number
  readonly isFull: boolean
  readonly isEmpty: boolean
}

export interface HeroSelectCardModel {
  readonly hero: HeroCardView
  readonly isActive: boolean
  readonly isReadOnly: boolean
  readonly canSwitch: boolean
  readonly canArchive: boolean
  readonly statusLabelKey: TranslationKey
  readonly genderLabelKey: TranslationKey
  readonly statusTone: HeroStatusTone
  readonly company: HeroCompanyCardModel | null
  /** Empty when the profile has no classes; the component shows a fallback. */
  readonly classLine: string
}

export interface HeroSelectModel {
  readonly worldId: WorldId
  readonly cards: readonly HeroSelectCardModel[]
  readonly activeHero: HeroCardView | null
  readonly hasHeroes: boolean
  readonly isEmpty: boolean
  /** Cards rejected because they belonged to another world. */
  readonly foreignHeroCount: number
  readonly deadCount: number
  readonly draftCount: number
}

export interface HeroSelectModelOptions {
  /** Localized class name resolver; defaults to a title-cased class id. */
  readonly resolveClassLabel?: (classId: string) => string
}

/** `fighter` -> `Fighter`, `battle-master` -> `Battle Master`. */
export function formatClassId(classId: string): string {
  return classId
    .split('-')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

/**
 * "Fighter 3 · Bard 1" without any catalog lookup. The caller injects the
 * localized class resolver; levels are ordered high to low so the main class
 * is first even when the profile order differs.
 */
export function describeHeroClasses(
  classes: readonly HeroClassLevel[],
  resolveClassLabel: (classId: string) => string = formatClassId
): string {
  return [...classes]
    .sort((left, right) => {
      if (left.level !== right.level) {
        return right.level - left.level
      }
      if (left.classId < right.classId) {
        return -1
      }
      if (left.classId > right.classId) {
        return 1
      }
      return 0
    })
    .map((entry) => {
      const label = resolveClassLabel(entry.classId).trim()
      const className = label === '' ? formatClassId(entry.classId) : label
      return `${className} ${entry.level}`
    })
    .join(' · ')
}

export function heroStatusTone(status: HeroStatus): HeroStatusTone {
  switch (status) {
    case 'active':
      return 'success'
    case 'draft':
      return 'info'
    case 'dead':
      return 'danger'
    case 'archived':
      return 'muted'
  }
}

/** Only a draft can become active; the active row uses "continue". */
export function canSwitchHero(hero: HeroCardView): boolean {
  return !hero.isActive && hero.status === 'draft'
}

/** Archive is a draft-only action; active/dead/archived rows are refused. */
export function canArchiveHero(hero: HeroCardView): boolean {
  return !hero.isActive && hero.status === 'draft'
}

/** Dead and archived cards are historical summaries without actions. */
export function isReadOnlyHero(hero: HeroCardView): boolean {
  return hero.status === 'dead' || hero.status === 'archived'
}

export function heroCompanyModel(hero: HeroCardView): HeroCompanyCardModel | null {
  if (hero.company === null) {
    return null
  }
  const capacity = Math.max(0, hero.company.capacity)
  const activeCount = Math.max(0, hero.company.activeCompanionCount)
  return {
    capacity,
    activeCount,
    totalCount: Math.max(activeCount, hero.company.totalCompanionCount),
    availableSlots: Math.max(0, capacity - activeCount),
    isFull: activeCount >= capacity,
    isEmpty: activeCount === 0
  }
}

function heroRank(hero: HeroCardView): number {
  switch (hero.status) {
    case 'active':
      return 0
    case 'draft':
      return 1
    case 'dead':
      return 2
    case 'archived':
      return 3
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
 * Sorts a world's roster: active, draft, dead, archived; then most recently
 * updated first, then name and id. The input is not mutated.
 */
export function sortHeroes(heroes: readonly HeroCardView[]): HeroCardView[] {
  return [...heroes].sort((left, right) => {
    const rank = heroRank(left) - heroRank(right)
    if (rank !== 0) {
      return rank
    }

    const updated = parseTimestamp(right.updatedAt) - parseTimestamp(left.updatedAt)
    if (updated !== 0) {
      return updated
    }

    const name = compareText(left.name, right.name)
    if (name !== 0) {
      return name
    }
    return compareText(left.id, right.id)
  })
}

/**
 * Builds one world's roster. Heroes whose `worldId` differs are excluded and
 * counted; duplicate ids keep the first card so a malformed response cannot
 * render the same hero twice.
 */
export function buildHeroSelectModel(
  worldId: WorldId,
  heroes: readonly HeroCardView[],
  options: HeroSelectModelOptions = {}
): HeroSelectModel {
  const resolveClassLabel = options.resolveClassLabel ?? formatClassId
  const seen = new Set<string>()
  const own: HeroCardView[] = []
  let foreignHeroCount = 0

  for (const hero of heroes) {
    if (hero.worldId !== worldId) {
      foreignHeroCount += 1
      continue
    }
    if (seen.has(hero.id)) {
      continue
    }
    seen.add(hero.id)
    own.push(hero)
  }

  const sorted = sortHeroes(own)
  const cards = sorted.map<HeroSelectCardModel>((hero) => ({
    hero,
    isActive: hero.isActive,
    isReadOnly: isReadOnlyHero(hero),
    canSwitch: canSwitchHero(hero),
    canArchive: canArchiveHero(hero),
    statusLabelKey: HERO_STATUS_LABEL_KEYS[hero.status],
    genderLabelKey: HERO_GENDER_LABEL_KEYS[hero.genderDisplay],
    statusTone: heroStatusTone(hero.status),
    company: heroCompanyModel(hero),
    classLine: describeHeroClasses(hero.classes, resolveClassLabel)
  }))

  return {
    worldId,
    cards,
    activeHero:
      cards.find((card) => card.hero.isActive && card.hero.status === 'active')
        ?.hero ?? null,
    hasHeroes: cards.length > 0,
    isEmpty: cards.length === 0,
    foreignHeroCount,
    deadCount: cards.filter((card) => card.hero.status === 'dead').length,
    draftCount: cards.filter((card) => card.hero.status === 'draft').length
  }
}
