import type { HeroGenderDisplay } from '@shared/identity'
import type { LoadHeroSessionRequest } from '@shared/newGame'
import type {
  HeroStatus,
  WorldConfigDraft,
  WorldId
} from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'
import type {
  HeroCardView,
  HeroDeleteRequest,
  HeroDeleteResult,
  WorldDeleteRequest,
  WorldDeleteResult,
  WorldOverviewView,
  WorldSwitchRequest
} from '@shared/worldManagement'

import type { TranslationKey } from '../../i18n'
import { describeHeroClasses, formatClassId, sortHeroes } from './heroSelectModel'
import {
  WORLD_STATUS_LABEL_KEYS,
  canSwitchWorld,
  worldStatusTone,
  type WorldStatusTone
} from './worldSwitcherModel'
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

/** A menu row can be selected when it is already active or main can switch to it. */
export function isSelectableWorld(world: WorldSummaryView): boolean {
  return world.isActive || canSwitchWorld(world)
}

/** Stable key for a `(world, hero)` pair in component state. */
export function heroSessionKey(worldId: WorldId, heroId: string): string {
  return `${worldId}:${heroId}`
}

// ---------------------------------------------------------------------------
// World column
// ---------------------------------------------------------------------------

export interface NewGameMenuWorldCardModel {
  readonly world: WorldSummaryView
  readonly isActive: boolean
  readonly isSelected: boolean
  readonly isArchived: boolean
  readonly canSelect: boolean
  readonly statusLabelKey: TranslationKey
  readonly statusTone: WorldStatusTone
}

export interface NewGameMenuWorldListModel {
  readonly worlds: readonly NewGameMenuWorldCardModel[]
  readonly selectedWorldId: WorldId | null
  readonly activeWorldId: WorldId | null
  readonly hasWorlds: boolean
  readonly isEmpty: boolean
  /** True when at least one row can be switched to or already owns the session. */
  readonly hasSelectableWorld: boolean
}

/**
 * Picks the world the hero column is scoped to. A preferred id is kept only
 * while it still exists; otherwise the active world wins, then the first
 * playable world, then the first visible row.
 */
export function resolveSelectedWorldId(
  worlds: readonly WorldSummaryView[],
  preferredWorldId: WorldId | null = null
): WorldId | null {
  const visible = worlds.filter((world) => world.status !== 'deleted')
  if (
    preferredWorldId !== null &&
    visible.some((world) => world.id === preferredWorldId)
  ) {
    return preferredWorldId
  }

  const active = visible.find((world) => world.isActive)
  if (active !== undefined) {
    return active.id
  }

  const playable = [...visible].sort(compareWorlds).find(isSelectableWorld)
  return playable?.id ?? visible[0]?.id ?? null
}

/**
 * Builds the world column: active marker, lifecycle status, hero count and the
 * selected row. Soft-deleted rows never reach the menu.
 */
export function buildNewGameMenuWorldList(
  worlds: readonly WorldSummaryView[],
  selectedWorldId: WorldId | null = null
): NewGameMenuWorldListModel {
  const visible = worlds.filter((world) => world.status !== 'deleted')
  const ordered = [...visible].sort(compareWorlds)
  const resolvedSelectedId = resolveSelectedWorldId(ordered, selectedWorldId)

  const cards = ordered.map<NewGameMenuWorldCardModel>((world) => ({
    world,
    isActive: world.isActive,
    isSelected: world.id === resolvedSelectedId,
    isArchived:
      world.status === 'archived' ||
      world.status === 'ended' ||
      world.archivedAt !== null,
    canSelect: isSelectableWorld(world),
    statusLabelKey: WORLD_STATUS_LABEL_KEYS[world.status],
    statusTone: worldStatusTone(world.status)
  }))

  return {
    worlds: cards,
    selectedWorldId: resolvedSelectedId,
    activeWorldId: ordered.find((world) => world.isActive)?.id ?? null,
    hasWorlds: cards.length > 0,
    isEmpty: cards.length === 0,
    hasSelectableWorld: ordered.some(isSelectableWorld)
  }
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
  /** Restricts both hero groups and world counts to one selected world. */
  readonly selectedWorldId?: WorldId | null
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
  const visibleWorlds = worlds.filter((world) => world.status !== 'deleted')
  const scopedWorlds =
    options.selectedWorldId === undefined || options.selectedWorldId === null
      ? visibleWorlds
      : visibleWorlds.filter((world) => world.id === options.selectedWorldId)
  const showWorldBadge = scopedWorlds.length > 1
  const activeWorldId = scopedWorlds.find((world) => world.isActive)?.id ?? null

  const worldById = new Map(scopedWorlds.map((world) => [world.id, world]))
  const orderedWorlds = [...scopedWorlds].sort(compareWorlds)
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
    worldCount: scopedWorlds.length,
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

// ---------------------------------------------------------------------------
// Host-backed menu actions
// ---------------------------------------------------------------------------

/** Read side of the menu; the component and tests inject a fake. */
export interface NewGameMenuDataApi {
  listWorlds(): Promise<WorldSummaryView[]>
  listHeroes(worldId: WorldId): Promise<HeroCardView[]>
}

/** Write side used by the world and hero actions. */
export interface NewGameMenuManagementApi extends NewGameMenuDataApi {
  switchWorld(request: WorldSwitchRequest): Promise<WorldOverviewView>
  deleteWorld(request: WorldDeleteRequest): Promise<WorldDeleteResult>
  deleteHero(request: HeroDeleteRequest): Promise<HeroDeleteResult>
}

export interface NewGameMenuRefresh {
  readonly worlds: WorldSummaryView[]
  readonly selectedWorldId: WorldId | null
  readonly heroes: HeroCardView[]
}

/**
 * Loads the registry and exactly one world's roster. `world:list` always names
 * the active world, so after any mutation the selected world falls back to it
 * instead of keeping a deleted id.
 */
export async function loadNewGameMenu(
  api: NewGameMenuDataApi,
  preferredWorldId: WorldId | null = null
): Promise<NewGameMenuRefresh> {
  const worlds = await api.listWorlds()
  const selectedWorldId = resolveSelectedWorldId(worlds, preferredWorldId)
  const heroes =
    selectedWorldId === null ? [] : await api.listHeroes(selectedWorldId)
  return { worlds, selectedWorldId, heroes }
}

/**
 * Switches the host's active world and reloads only that world's heroes. The
 * `world:switch` response carries the refreshed summary, used to move the
 * active marker without a second `world:list` call.
 */
export async function switchNewGameWorld(
  api: Pick<NewGameMenuManagementApi, 'switchWorld' | 'listHeroes'>,
  worlds: readonly WorldSummaryView[],
  worldId: WorldId
): Promise<NewGameMenuRefresh> {
  const overview = await api.switchWorld({ worldId })
  const nextWorlds = worlds.map<WorldSummaryView>((world) =>
    world.id === worldId
      ? { ...world, ...overview.world, isActive: true }
      : { ...world, isActive: false }
  )
  const heroes = await api.listHeroes(worldId)
  return { worlds: nextWorlds, selectedWorldId: worldId, heroes }
}

export interface MenuDeleteOptions {
  /** World currently shown by the hero column. */
  readonly selectedWorldId: WorldId | null
  /** Reloads the host snapshot after the active session was deleted. */
  readonly reloadSession?: () => Promise<void> | void
}

export interface MenuDeleteResult {
  /** The deleted row owned the active world/hero pointer. */
  readonly wasActive: boolean
  readonly refresh: NewGameMenuRefresh
  readonly sessionReloaded: boolean
  readonly sessionError: unknown | null
}

async function finishMenuDelete(
  wasActive: boolean,
  refresh: NewGameMenuRefresh,
  options: MenuDeleteOptions
): Promise<MenuDeleteResult> {
  let sessionReloaded = false
  let sessionError: unknown | null = null

  if (wasActive && options.reloadSession !== undefined) {
    try {
      await options.reloadSession()
      sessionReloaded = true
    } catch (error: unknown) {
      sessionError = error
    }
  }

  return { wasActive, refresh, sessionReloaded, sessionError }
}

/**
 * Deletes one hero, reloads `world:list` plus that world's `hero:list`, and
 * reloads the game snapshot only when the active hero was the victim.
 */
export async function deleteHeroInMenu(
  api: Pick<NewGameMenuManagementApi, 'deleteHero' | 'listWorlds' | 'listHeroes'>,
  hero: HeroCardView,
  options: MenuDeleteOptions
): Promise<MenuDeleteResult> {
  const wasActive = hero.isActive || hero.status === 'active'
  await api.deleteHero({ worldId: hero.worldId, heroId: hero.id })
  const refresh = await loadNewGameMenu(api, options.selectedWorldId)
  return finishMenuDelete(wasActive, refresh, options)
}

/**
 * Deletes a world, reloads the registry and the surviving selected world's
 * roster. Deleting the selected world drops the preference so `world:list`
 * decides the fallback (normally the new active world).
 */
export async function deleteWorldInMenu(
  api: Pick<NewGameMenuManagementApi, 'deleteWorld' | 'listWorlds' | 'listHeroes'>,
  world: WorldSummaryView,
  options: MenuDeleteOptions
): Promise<MenuDeleteResult> {
  const wasActive = world.isActive
  await api.deleteWorld({ worldId: world.id })
  const preferred =
    world.id === options.selectedWorldId ? null : options.selectedWorldId
  const refresh = await loadNewGameMenu(api, preferred)
  return finishMenuDelete(wasActive, refresh, options)
}
