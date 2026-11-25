import type { HeroGenderDisplay } from '@shared/identity'
import type { LoadHeroSessionRequest } from '@shared/newGame'
import type {
  HeroStatus,
  WorldConfigDraft,
  WorldId
} from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'
import type { HeroCardView } from '@shared/worldManagement'

import type { TranslationKey } from '../../i18n'
import { describeHeroClasses, formatClassId, sortHeroes } from './heroSelectModel'
import {
  createInitialWorldDraft,
  type WorldWizardDraft
} from './worldWizardModel'

/**
 * Pure presentation model for the two-column new-game menu (W7.2).
 *
 * The left column is one authored preset: heroic, hopeful, campaign-length,
 * balanced, with a preset goal and no seed (main owns seeds). The right column
 * lists every created hero of every playable world. A hero that already failed
 * with the host's `session-not-found` outcome is disabled with a hint instead
 * of being offered again.
 *
 * Grouping is deterministic: the active world first, then worlds by name;
 * inside a group the active hero first, then the existing hero status order.
 * Search filters name, species, background, class line and world name.
 */

export const NEW_GAME_HERO_STATUS_KEYS: Record<HeroStatus, TranslationKey> = {
  draft: 'newGame.menu.hero.status.draft',
  active: 'newGame.menu.hero.status.active',
  dead: 'newGame.menu.hero.status.dead',
  archived: 'newGame.menu.hero.status.archived'
}

export const NEW_GAME_HERO_GENDER_KEYS: Record<HeroGenderDisplay, TranslationKey> = {
  male: 'newGame.menu.hero.gender.male',
  female: 'newGame.menu.hero.gender.female',
  unspecified: 'newGame.menu.hero.gender.unspecified'
}

/** Terminal statuses cannot be activated again, even when a session exists. */
const HERO_UNAVAILABLE_HINTS: Partial<Record<HeroStatus, TranslationKey>> = {
  dead: 'newGame.menu.hero.deadHint',
  archived: 'newGame.menu.hero.archivedHint'
}

/**
 * Authored settings plus the not-yet-filled text fields of a world draft. The
 * seed is deliberately absent: main generates it when the world is created.
 */
export type NewGameMenuPresetDraft = Omit<WorldConfigDraft, 'seed'>

export interface NewGameMenuPreset {
  readonly id: 'standard'
  readonly labelKey: TranslationKey
  readonly descriptionKey: TranslationKey
  readonly draft: NewGameMenuPresetDraft
}

/** The single authored preset shown by the menu. */
export const NEW_GAME_MENU_PRESET: NewGameMenuPreset = {
  id: 'standard',
  labelKey: 'newGame.menu.preset.standard',
  descriptionKey: 'newGame.menu.preset.standard.description',
  draft: {
    // The wizard asks for the name and region; the preset only fixes the world
    // settings so "Standard" stays one identifiable starting point.
    name: '',
    setting: { region: '' },
    genreId: 'heroic',
    toneId: 'hopeful',
    sessionLength: 'campaign',
    difficulty: 'balanced',
    goal: { kind: 'preset', presetId: 'avert-catastrophe' },
    hardcore: false,
    contentBoundaries: { lines: [], veils: [] }
  }
}

/**
 * Wizard prefill for the preset. Only authored settings are applied; the name,
 * region and description stay empty for the user, and no seed is ever added.
 */
export function buildPresetWorldWizardDraft(
  preset: NewGameMenuPreset = NEW_GAME_MENU_PRESET
): WorldWizardDraft {
  const base = createInitialWorldDraft()
  const goal = preset.draft.goal
  return {
    ...base,
    genreId: preset.draft.genreId,
    toneId: preset.draft.toneId,
    sessionLength: preset.draft.sessionLength,
    difficulty: preset.draft.difficulty,
    goalKind: goal.kind,
    goalPresetId: goal.kind === 'preset' ? goal.presetId : '',
    goalCustomText: goal.kind === 'custom' ? goal.customText : ''
  }
}

/** A world is browsable when its heroes may actually be continued. */
export function isPlayableWorld(world: WorldSummaryView): boolean {
  return world.status === 'active' || world.status === 'setup'
}

/** Stable key for a `(world, hero)` pair in component state. */
export function heroSessionKey(worldId: WorldId, heroId: string): string {
  return `${worldId}:${heroId}`
}

export interface NewGameMenuCardModel {
  readonly hero: HeroCardView
  readonly worldName: string
  readonly worldIsActive: boolean
  readonly isActiveHero: boolean
  readonly showWorldBadge: boolean
  /** Empty when the hero has no classes; the component shows a fallback. */
  readonly classLine: string
  readonly statusLabelKey: TranslationKey
  readonly genderLabelKey: TranslationKey
  readonly sessionUnavailable: boolean
  readonly canContinue: boolean
  readonly hintKey: TranslationKey | null
  readonly searchText: string
}

export interface NewGameMenuGroupModel {
  readonly worldId: WorldId
  readonly worldName: string
  readonly worldIsActive: boolean
  readonly cards: readonly NewGameMenuCardModel[]
}

export interface NewGameMenuModel {
  readonly groups: readonly NewGameMenuGroupModel[]
  readonly cards: readonly NewGameMenuCardModel[]
  readonly activeWorldId: WorldId | null
  readonly worldCount: number
  readonly totalHeroCount: number
  readonly visibleHeroCount: number
  readonly unavailableSessionCount: number
  readonly unknownWorldHeroCount: number
  readonly showWorldBadge: boolean
  readonly hasHeroes: boolean
  readonly isEmpty: boolean
  readonly noMatches: boolean
  readonly query: string
}

export interface NewGameMenuModelOptions {
  /** Hero ids (or `heroSessionKey`) already known to have no session. */
  readonly unavailableSessionKeys?: ReadonlySet<string>
  readonly query?: string
  /** Localized class name resolver; defaults to a title-cased class id. */
  readonly resolveClassLabel?: (classId: string) => string
}

export type NewGameMenuSelection =
  | { readonly kind: 'continue'; readonly request: LoadHeroSessionRequest }
  | { readonly kind: 'blocked'; readonly hintKey: TranslationKey }

/** Click outcome for one card: continue the hero or explain why it is disabled. */
export function planNewGameMenuSelection(
  card: NewGameMenuCardModel
): NewGameMenuSelection {
  if (!card.canContinue) {
    return {
      kind: 'blocked',
      hintKey: card.hintKey ?? 'newGame.menu.hero.noSession'
    }
  }
  return {
    kind: 'continue',
    request: { worldId: card.hero.worldId, heroId: card.hero.id }
  }
}

function normalizeQuery(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLocaleLowerCase()
}

function matchesQuery(searchText: string, query: string): boolean {
  return query === '' || searchText.toLocaleLowerCase().includes(query)
}

function compareWorlds(left: WorldSummaryView, right: WorldSummaryView): number {
  if (left.isActive !== right.isActive) {
    return left.isActive ? -1 : 1
  }
  return left.name.localeCompare(right.name, 'ru')
}

function isSessionUnavailable(
  unavailable: ReadonlySet<string>,
  hero: HeroCardView
): boolean {
  return (
    unavailable.has(hero.id) || unavailable.has(heroSessionKey(hero.worldId, hero.id))
  )
}

/**
 * Builds the two-column menu model from `world:list` plus every `hero:list`.
 * Heroes of unknown worlds are dropped and counted; duplicate ids keep the
 * first card so a malformed response can never render a hero twice.
 */
export function buildNewGameMenuModel(
  heroes: readonly HeroCardView[],
  worlds: readonly WorldSummaryView[],
  options: NewGameMenuModelOptions = {}
): NewGameMenuModel {
  const resolveClassLabel = options.resolveClassLabel ?? formatClassId
  const unavailable = options.unavailableSessionKeys ?? new Set<string>()
  const query = normalizeQuery(options.query ?? '')
  const showWorldBadge = worlds.length > 1
  const activeWorldId = worlds.find((world) => world.isActive)?.id ?? null

  const worldById = new Map(worlds.map((world) => [world.id, world]))
  const orderedWorlds = [...worlds].sort(compareWorlds)
  const seenHeroIds = new Set<string>()
  const totalHeroIds = new Set<string>()
  const classLineById = new Map<string, string>()
  const matching: HeroCardView[] = []
  let unknownWorldHeroCount = 0

  for (const hero of heroes) {
    const world = worldById.get(hero.worldId)
    if (world === undefined) {
      unknownWorldHeroCount += 1
      continue
    }
    if (seenHeroIds.has(hero.id)) {
      continue
    }
    seenHeroIds.add(hero.id)
    totalHeroIds.add(hero.id)

    const worldName = world.name
    const classLine = describeHeroClasses(hero.classes, resolveClassLabel)
    classLineById.set(hero.id, classLine)
    const searchText = [
      hero.name,
      hero.species,
      hero.background,
      classLine,
      worldName
    ].join(' ')
    if (matchesQuery(searchText, query)) {
      matching.push(hero)
    }
  }

  const sorted = sortHeroes(matching)
  const groups: NewGameMenuGroupModel[] = []
  const cards: NewGameMenuCardModel[] = []

  for (const world of orderedWorlds) {
    const worldCards = sorted
      .filter((hero) => hero.worldId === world.id)
      .map<NewGameMenuCardModel>((hero) => {
        const sessionUnavailable = isSessionUnavailable(unavailable, hero)
        const statusHintKey = HERO_UNAVAILABLE_HINTS[hero.status]
        const hintKey =
          sessionUnavailable === true
            ? 'newGame.menu.hero.noSession'
            : (statusHintKey ?? null)
        return {
          hero,
          worldName: world.name,
          worldIsActive: world.isActive,
          isActiveHero: hero.isActive,
          showWorldBadge,
          classLine: classLineById.get(hero.id) ?? '',
          statusLabelKey: NEW_GAME_HERO_STATUS_KEYS[hero.status],
          genderLabelKey: NEW_GAME_HERO_GENDER_KEYS[hero.genderDisplay],
          sessionUnavailable,
          canContinue: hintKey === null,
          hintKey,
          searchText: [hero.name, hero.species, hero.background, world.name].join(' ')
        }
      })

    if (worldCards.length === 0) {
      continue
    }

    groups.push({
      worldId: world.id,
      worldName: world.name,
      worldIsActive: world.isActive,
      cards: worldCards
    })
    cards.push(...worldCards)
  }

  const totalHeroCount = totalHeroIds.size
  return {
    groups,
    cards,
    activeWorldId,
    worldCount: worlds.length,
    totalHeroCount,
    visibleHeroCount: cards.length,
    unavailableSessionCount: cards.filter((card) => card.sessionUnavailable).length,
    unknownWorldHeroCount,
    showWorldBadge,
    hasHeroes: totalHeroCount > 0,
    isEmpty: totalHeroCount === 0,
    noMatches: totalHeroCount > 0 && cards.length === 0 && query !== '',
    query
  }
}
