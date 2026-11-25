import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { WorldId } from '@shared/world'
import type { WorldSummaryView } from '@shared/worldIpc'
import type {
  HeroCardView, HeroDeleteRequest, HeroDeleteResult, WorldDeleteRequest,
  WorldDeleteResult, WorldOverviewView, WorldSwitchRequest
} from '@shared/worldManagement'
import {
  buildNewGameMenuModel, buildNewGameMenuWorldList, deleteHeroInMenu,
  deleteWorldInMenu, switchNewGameWorld, type NewGameMenuManagementApi
} from '../../src/renderer/components/newGameMenuModel'

const A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301' as WorldId
const B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1' as WorldId
const HERO_A = '11111111-1111-4111-8111-111111111111'
const HERO_B = '33333333-3333-4333-8333-333333333333'
const TS = '2026-11-25T12:00:00.000Z'

function makeWorld(
  id: WorldId, name: string, active = false,
  status: WorldSummaryView['status'] = 'active', heroCount = 1
): WorldSummaryView {
  return {
    id, name, genreId: 'heroic', toneId: 'hopeful', sessionLength: 'campaign',
    difficulty: 'balanced', hardcore: false, status, isActive: active,
    activeHeroId: null, archivedAt: null, createdAt: TS, updatedAt: TS,
    lastPlayedAt: TS, heroCount
  }
}

function makeHero(id: string, worldId: WorldId, name: string, active = false): HeroCardView {
  return {
    id, worldId, name, gender: 'female', genderDisplay: 'female', species: 'Elf',
    background: 'Entertainer', level: 5, classes: [{ classId: 'bard', level: 5 }],
    status: active ? 'active' : 'draft', isActive: active, predecessorHeroId: null,
    company: null, createdAt: TS, updatedAt: TS, diedAt: null
  }
}

function makeApi(worlds: WorldSummaryView[], heroes: HeroCardView[]) {
  let W = worlds.map((world) => ({ ...world }))
  let H = heroes.map((hero) => ({ ...hero }))
  const listWorlds = vi.fn(async () => W.map((world) => ({ ...world })))
  const listHeroes = vi.fn(async (worldId: WorldId) =>
    H.filter((hero) => hero.worldId === worldId).map((hero) => ({ ...hero }))
  )
  const switchWorld = vi.fn(
    async ({ worldId }: WorldSwitchRequest): Promise<WorldOverviewView> => {
      const target = W.find((world) => world.id === worldId)
      if (target === undefined) throw new Error('missing world')
      W = W.map((world) => ({ ...world, isActive: world.id === worldId }))
      return {
        world: { ...target, isActive: true }, activeHeroId: null, activeHero: null,
        heroes: H.filter((hero) => hero.worldId === worldId)
      }
    }
  )
  const deleteHero = vi.fn(
    async ({ worldId, heroId }: HeroDeleteRequest): Promise<HeroDeleteResult> => {
      if (!H.some((hero) => hero.id === heroId && hero.worldId === worldId)) {
        return { deleted: false }
      }
      H = H.filter((hero) => hero.id !== heroId)
      W = W.map((world) => world.id === worldId
        ? { ...world, heroCount: Math.max(0, world.heroCount - 1), activeHeroId: null }
        : world)
      return { deleted: true }
    }
  )
  const deleteWorld = vi.fn(
    async ({ worldId }: WorldDeleteRequest): Promise<WorldDeleteResult> => {
      const target = W.find((world) => world.id === worldId)
      if (target === undefined) return { deleted: false }
      W = W.filter((world) => world.id !== worldId)
      H = H.filter((hero) => hero.worldId !== worldId)
      if (target.isActive) {
        const fallback = W.find((w) => w.status === 'active' || w.status === 'setup')
        W = W.map((world) => ({ ...world, isActive: fallback?.id === world.id }))
      }
      return { deleted: true }
    }
  )
  const api: NewGameMenuManagementApi = {
    listWorlds, listHeroes, switchWorld, deleteHero, deleteWorld
  }
  return { api, listWorlds, listHeroes, switchWorld, deleteHero, deleteWorld }
}

function makeData() {
  return makeApi(
    [makeWorld(A, 'Мир А', true), makeWorld(B, 'Мир Б', false, 'setup')],
    [makeHero(HERO_A, A, 'Аэлита', true), makeHero(HERO_B, B, 'Вейла')]
  )
}

describe('new game menu worlds', () => {
  it('switches world, reloads its roster and scopes/marks/filters the model', async () => {
    const initialWorlds = [makeWorld(A, 'Мир А', true), makeWorld(B, 'Мир Б', false, 'setup')]
    const data = makeApi(initialWorlds, [
      makeHero(HERO_A, A, 'Аэлита', true), makeHero(HERO_B, B, 'Вейла')
    ])
    const refresh = await switchNewGameWorld(data.api, initialWorlds, B)

    expect(data.switchWorld).toHaveBeenCalledWith({ worldId: B })
    expect(data.listHeroes).toHaveBeenLastCalledWith(B)
    expect(refresh.selectedWorldId).toBe(B)
    expect(refresh.heroes.map((hero) => hero.id)).toEqual([HERO_B])
    expect(refresh.worlds.find((world) => world.id === A)?.isActive).toBe(false)
    expect(refresh.worlds.find((world) => world.id === B)?.isActive).toBe(true)

    const list = buildNewGameMenuWorldList(refresh.worlds, B)
    expect(list.worlds.find((card) => card.isSelected)?.world.id).toBe(B)
    expect(list.worlds.find((card) => card.isActive)?.world.id).toBe(B)
    expect(list.worlds.find((card) => card.world.id === A)?.world.heroCount).toBe(1)
    expect(list.worlds.find((card) => card.world.id === A)?.statusLabelKey).toBe('worlds.status.active')

    const heroes = [makeHero(HERO_A, A, 'Аэлита', true), makeHero(HERO_B, B, 'Вейла')]
    expect(buildNewGameMenuModel(heroes, initialWorlds, { selectedWorldId: B }).totalHeroCount).toBe(1)
    expect(
      buildNewGameMenuModel(heroes, initialWorlds, { selectedWorldId: B, query: 'вейла' }).cards[0]?.hero.id
    ).toBe(HERO_B)
    expect(
      buildNewGameMenuModel(heroes, initialWorlds, { selectedWorldId: B, query: 'аэлита' }).noMatches
    ).toBe(true)
  })
})

describe('new game menu deletion', () => {
  it('deletes a draft hero, reloads world:list and hero:list, skips session reload', async () => {
    const data = makeData()
    const reloadSession = vi.fn(async () => undefined)
    const hero = (await data.api.listHeroes(B))[0]
    expect(hero).toBeDefined()
    if (hero === undefined) return
    data.listHeroes.mockClear()
    data.listWorlds.mockClear()

    const result = await deleteHeroInMenu(data.api, hero, { selectedWorldId: A, reloadSession })

    expect(data.deleteHero).toHaveBeenCalledWith({ worldId: B, heroId: HERO_B })
    expect(data.listWorlds).toHaveBeenCalledTimes(1)
    expect(data.listHeroes).toHaveBeenCalledTimes(1)
    expect(data.listHeroes).toHaveBeenLastCalledWith(A)
    expect(reloadSession).not.toHaveBeenCalled()
    expect(result.wasActive).toBe(false)
    expect(result.refresh.heroes.map((entry) => entry.id)).toEqual([HERO_A])
    expect(result.refresh.worlds.find((world) => world.id === B)?.heroCount).toBe(0)
  })

  it('reloads the snapshot when the deleted hero owns the active pointer', async () => {
    const data = makeData()
    const reloadSession = vi.fn(async () => undefined)
    const hero = (await data.api.listHeroes(A))[0]
    expect(hero).toBeDefined()
    if (hero === undefined) return

    const result = await deleteHeroInMenu(data.api, hero, { selectedWorldId: A, reloadSession })

    expect(result.wasActive).toBe(true)
    expect(result.sessionReloaded).toBe(true)
    expect(reloadSession).toHaveBeenCalledTimes(1)
    expect(result.refresh.heroes).toHaveLength(0)
    expect(result.refresh.worlds[0]?.heroCount).toBe(0)
    expect(
      buildNewGameMenuModel(result.refresh.heroes, result.refresh.worlds, { selectedWorldId: result.refresh.selectedWorldId }).isEmpty
    ).toBe(true)
  })
  it('deletes the last world, drops stale selection and shows the create-world empty state', async () => {
    const data = makeApi([makeWorld(A, 'Мир А', true)], [makeHero(HERO_A, A, 'Аэлита', true)])
    const reloadSession = vi.fn(async () => undefined)
    const world = (await data.api.listWorlds())[0]
    expect(world).toBeDefined()
    if (world === undefined) return
    data.listWorlds.mockClear()
    data.listHeroes.mockClear()

    const result = await deleteWorldInMenu(data.api, world, { selectedWorldId: A, reloadSession })

    expect(data.deleteWorld).toHaveBeenCalledWith({ worldId: A })
    expect(data.listWorlds).toHaveBeenCalledTimes(1)
    expect(reloadSession).toHaveBeenCalledTimes(1)
    expect(result.wasActive).toBe(true)
    expect(result.sessionReloaded).toBe(true)
    expect(result.refresh.selectedWorldId).toBeNull()
    expect(result.refresh.heroes).toHaveLength(0)
    expect(buildNewGameMenuWorldList(result.refresh.worlds, null).isEmpty).toBe(true)
  })
  it('offers only existing heroes and a new world, never a create-hero action', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/renderer/components/NewGameMenu.tsx'), 'utf8')
    expect(source).not.toContain('heroes.create')
    expect(source).not.toContain('onCreateHero')
    expect(source).not.toContain('newGame.menu.createHero')
    expect(source).toContain("t('newGame.menu.worlds.emptyCta')")
    expect(source).toContain("t('newGame.menu.world.deleteAria'")
    expect(source).toContain("t('newGame.menu.hero.deleteAria'")
    expect(source).toContain("'newGame.menu.sessionDeleted.hero'")
  })
})
