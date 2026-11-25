import { randomUUID } from 'node:crypto'

import {
  createCampaignService,
  createCompanyService,
  createHeroService,
  type CampaignService,
  type CampaignServiceEvent,
  type CompanyService,
  type CompanyServiceEvent,
  type HeroCard,
  type HeroService,
  type HeroServiceEvent,
  type WorldOverview
} from '../../src/main/services'
import type { HeroGenderInput } from '../../src/shared/identity'
import {
  HeroCreateInputSchema,
  createLegacyWorldConfig,
  type HeroCreateInput,
  type WorldConfigDraft
} from '../../src/shared/world'
import { createStorage, type Storage } from '../../src/storage'

/**
 * Two worlds × two heroes, one active world and one active hero per world.
 * The fresh v3 database also contains the legacy world/hero; tests address
 * their own ids and never rely on exact global counts.
 */
export const WORLD_A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'
export const WORLD_B = '0a8a6f6e-4e3f-4f3e-9f54-3f14a8a4b0c1'

export function makeWorldDraft(name: string): WorldConfigDraft {
  const config = createLegacyWorldConfig()
  return {
    name,
    genreId: config.genreId,
    ...(config.customGenre === undefined ? {} : { customGenre: config.customGenre }),
    toneId: config.toneId,
    ...(config.toneNotes === undefined ? {} : { toneNotes: config.toneNotes }),
    setting: config.setting,
    sessionLength: config.sessionLength,
    goal: config.goal,
    difficulty: config.difficulty,
    hardcore: config.hardcore,
    contentBoundaries: config.contentBoundaries
  }
}

export function makeHeroInput(
  name: string,
  gender: HeroGenderInput = 'female'
): HeroCreateInput {
  return HeroCreateInputSchema.parse({
    name,
    gender,
    species: 'Human',
    background: 'Folk hero',
    classes: [{ classId: 'fighter', level: 1 }],
    bio: 'Личные заметки героя не должны попадать в карточку выбора.'
  })
}

export interface CampaignServicesFixture {
  storage: Storage
  campaigns: CampaignService
  heroes: HeroService
  companies: CompanyService
  worldA: WorldOverview
  worldB: WorldOverview
  heroA1: HeroCard
  heroA2: HeroCard
  heroB1: HeroCard
  heroB2: HeroCard
  campaignEvents: CampaignServiceEvent[]
  heroEvents: HeroServiceEvent[]
  companyEvents: CompanyServiceEvent[]
}

export async function createCampaignServicesFixture(): Promise<CampaignServicesFixture> {
  const storage = createStorage(':memory:')
  const campaignEvents: CampaignServiceEvent[] = []
  const heroEvents: HeroServiceEvent[] = []
  const companyEvents: CompanyServiceEvent[] = []

  const worldIds = [WORLD_A, WORLD_B]
  let worldIdIndex = 0
  let seedIndex = 0
  const campaigns = createCampaignService({
    storage,
    newId: () => worldIds[worldIdIndex++] ?? randomUUID(),
    newSeed: () => `seed-${++seedIndex}-fixture`,
    onEvent: (event) => campaignEvents.push(event)
  })
  const heroes = createHeroService({
    storage,
    onEvent: (event) => heroEvents.push(event)
  })
  const companies = createCompanyService({
    storage,
    onEvent: (event) => companyEvents.push(event)
  })

  await campaigns.createWorld(makeWorldDraft('Мир А'), { activate: true })
  await campaigns.createWorld(makeWorldDraft('Мир Б'), { activate: false })

  const heroA1Draft = await heroes.createHero(WORLD_A, makeHeroInput('Аэлита'))
  // The product guard allows `HeroService.createHero` only in an empty world.
  // The fixture's additional roster rows are therefore authored directly by
  // the repository, exactly like old worlds migrated with several heroes.
  const heroA2Row = storage.heroes.create(WORLD_A, makeHeroInput('Бран', 'male'))
  const heroA2Draft = await heroes.getHero(WORLD_A, heroA2Row.id)
  await heroes.switchActiveHero(WORLD_A, heroA1Draft.id)

  const heroB1Draft = await heroes.createHero(WORLD_B, makeHeroInput('Вейла'))
  const heroB2Row = storage.heroes.create(WORLD_B, makeHeroInput('Грим', 'male'))
  const heroB2Draft = await heroes.getHero(WORLD_B, heroB2Row.id)
  await heroes.switchActiveHero(WORLD_B, heroB1Draft.id)

  const heroA1 = await heroes.getHero(WORLD_A, heroA1Draft.id)
  const heroA2 = await heroes.getHero(WORLD_A, heroA2Draft.id)
  const heroB1 = await heroes.getHero(WORLD_B, heroB1Draft.id)
  const heroB2 = await heroes.getHero(WORLD_B, heroB2Draft.id)

  const worldA = await campaigns.getOverview(WORLD_A)
  const worldB = await campaigns.getOverview(WORLD_B)

  // Tests assert only transitions they trigger themselves.
  campaignEvents.length = 0
  heroEvents.length = 0
  companyEvents.length = 0

  return {
    storage,
    campaigns,
    heroes,
    companies,
    worldA,
    worldB,
    heroA1,
    heroA2,
    heroB1,
    heroB2,
    campaignEvents,
    heroEvents,
    companyEvents
  }
}
