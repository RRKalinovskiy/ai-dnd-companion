import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  CampaignService,
  CampaignServiceError,
  CompanyService,
  HeroService,
  createCampaignService,
  createServices
} from '../../src/main/services'
import type { WorldConfigDraft } from '../../src/shared/world'
import {
  WORLD_A,
  WORLD_B,
  createCampaignServicesFixture,
  makeWorldDraft,
  type CampaignServicesFixture
} from './campaignServicesFixture'

describe('CampaignService', () => {
  let fixture: CampaignServicesFixture

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
  })

  afterEach(() => {
    fixture?.storage.close()
  })

  it('lists worlds with exactly one active marker and no personal hero data', async () => {
    const list = await fixture.campaigns.listWorlds()
    const worldA = list.find((world) => world.id === WORLD_A)
    const worldB = list.find((world) => world.id === WORLD_B)

    expect(worldA?.isActive).toBe(true)
    expect(worldB?.isActive).toBe(false)
    expect(list.filter((world) => world.isActive)).toHaveLength(1)
    expect(worldA?.heroCount).toBe(2)

    const overview = await fixture.campaigns.getOverview(WORLD_A)
    expect(overview.world.id).toBe(WORLD_A)
    expect(overview.activeHeroId).toBe(fixture.heroA1.id)
    expect(overview.activeHero?.id).toBe(fixture.heroA1.id)
    expect(overview.heroes).toHaveLength(2)
    expect(overview.heroes.filter((hero) => hero.isActive)).toHaveLength(1)

    for (const hero of overview.heroes) {
      expect(hero).not.toHaveProperty('bio')
      expect(hero).not.toHaveProperty('journal')
      expect(hero).not.toHaveProperty('knowledge')
      expect(hero).not.toHaveProperty('sheet')
    }
    expect(JSON.stringify(overview)).not.toContain('Личные заметки героя')
  })

  it('switches the active world transactionally and is idempotent', async () => {
    const switched = await fixture.campaigns.switchWorld(WORLD_B)
    expect(switched.world.id).toBe(WORLD_B)
    expect(switched.world.isActive).toBe(true)
    expect(fixture.storage.worlds.getActive()?.id).toBe(WORLD_B)

    const repeated = await fixture.campaigns.switchWorld(WORLD_B)
    expect(repeated.world.id).toBe(WORLD_B)
    expect(fixture.storage.worlds.getActive()?.id).toBe(WORLD_B)

    const list = await fixture.campaigns.listWorlds()
    expect(list.filter((world) => world.isActive).map((world) => world.id)).toEqual([WORLD_B])

    const active = await fixture.campaigns.getActiveWorld()
    expect(active?.id).toBe(WORLD_B)
  })

  it('rejects archiving the active world and never returns archived worlds as active', async () => {
    await expect(fixture.campaigns.archiveWorld(WORLD_A)).rejects.toMatchObject({
      code: 'world-active-archive'
    })

    await fixture.campaigns.switchWorld(WORLD_B)
    const archived = await fixture.campaigns.archiveWorld(WORLD_A)
    expect(archived.status).toBe('archived')
    expect(archived.isActive).toBe(false)

    await expect(fixture.campaigns.switchWorld(WORLD_A)).rejects.toMatchObject({
      code: 'world-archived'
    })
    expect((await fixture.campaigns.getActiveWorld())?.id).toBe(WORLD_B)

    const list = await fixture.campaigns.listWorlds()
    expect(list.find((world) => world.id === WORLD_A)?.isActive).toBe(false)
    expect(list.filter((world) => world.isActive)).toHaveLength(1)

    const restored = await fixture.campaigns.unarchiveWorld(WORLD_A)
    expect(restored.status).toBe('active')
    await expect(fixture.campaigns.switchWorld(WORLD_A)).resolves.toMatchObject({
      world: { id: WORLD_A, isActive: true }
    })
  })

  it('rejects archiving ending/ended worlds and switching to an ended world', async () => {
    await fixture.campaigns.switchWorld(WORLD_B)

    fixture.storage.db
      .prepare("UPDATE campaigns SET status = 'ending' WHERE id = ?")
      .run(WORLD_A)
    await expect(fixture.campaigns.archiveWorld(WORLD_A)).rejects.toMatchObject({
      code: 'world-ending'
    })

    fixture.storage.db
      .prepare("UPDATE campaigns SET status = 'ended' WHERE id = ?")
      .run(WORLD_A)
    await expect(fixture.campaigns.archiveWorld(WORLD_A)).rejects.toMatchObject({
      code: 'world-ended'
    })
    await expect(fixture.campaigns.switchWorld(WORLD_A)).rejects.toMatchObject({
      code: 'world-ended'
    })
  })

  it('creates an active world shell from a main-generated id and seed', async () => {
    const created = await fixture.campaigns.createWorld(makeWorldDraft('Новый мир'))

    expect(created.world.name).toBe('Новый мир')
    expect(created.world.status).toBe('active')
    expect(created.world.isActive).toBe(true)
    expect(created.world.activeHeroId).toBeNull()
    expect(created.heroes).toEqual([])
    expect(created.world).not.toHaveProperty('config')

    const stored = fixture.storage.worlds.get(created.world.id)
    expect(stored?.config.id).toBe(created.world.id)
    expect(stored?.config.seed.length).toBeGreaterThanOrEqual(8)
    expect(stored?.config.createdAt).toBeTruthy()
    expect(fixture.campaignEvents).toEqual([
      { type: 'world.created', worldId: created.world.id, active: true }
    ])
  })

  it('rejects invalid drafts and duplicate ids with typed errors and no leak', async () => {
    const invalid = {
      ...makeWorldDraft('Секретный мир'),
      extra: 'SECRET_MARKER_WORLD_SERVICE'
    } as unknown as WorldConfigDraft

    const failure = await fixture.campaigns.createWorld(invalid).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(CampaignServiceError)
    expect((failure as CampaignServiceError).code).toBe('invalid-world-input')
    expect((failure as CampaignServiceError).message).not.toContain(
      'SECRET_MARKER_WORLD_SERVICE'
    )

    const duplicate = createCampaignService({
      storage: fixture.storage,
      newId: () => WORLD_A,
      newSeed: () => 'seed-duplicate'
    })
    await expect(duplicate.createWorld(makeWorldDraft('Дубль'))).rejects.toMatchObject({
      code: 'world-already-exists'
    })
  })

  it('emits one typed event per successful world transition', async () => {
    await fixture.campaigns.switchWorld(WORLD_B)
    await fixture.campaigns.archiveWorld(WORLD_A)
    await fixture.campaigns.unarchiveWorld(WORLD_A)

    expect(fixture.campaignEvents).toEqual([
      { type: 'world.switched', worldId: WORLD_B, previousWorldId: WORLD_A },
      { type: 'world.archived', worldId: WORLD_A },
      { type: 'world.unarchived', worldId: WORLD_A }
    ])
  })

  it('registers the world, hero and company services in the service graph', () => {
    const services = createServices({ storage: fixture.storage })

    expect(services.campaigns).toBeInstanceOf(CampaignService)
    expect(services.heroes).toBeInstanceOf(HeroService)
    expect(services.companies).toBeInstanceOf(CompanyService)
  })
})
