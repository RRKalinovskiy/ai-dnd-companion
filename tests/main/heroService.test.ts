import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { HeroServiceError } from '../../src/main/services'
import type { HeroCreateInput } from '../../src/shared/world'
import {
  WORLD_A,
  WORLD_B,
  createCampaignServicesFixture,
  makeHeroInput,
  makeWorldDraft,
  type CampaignServicesFixture
} from './campaignServicesFixture'

describe('HeroService', () => {
  let fixture: CampaignServicesFixture

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
  })

  afterEach(() => {
    fixture?.storage.close()
  })

  it('returns world hero cards with one active hero and company summaries', async () => {
    const cards = await fixture.heroes.listHeroes(WORLD_A)
    expect(cards).toHaveLength(2)
    expect(cards.filter((card) => card.status === 'active')).toHaveLength(1)

    const active = cards.find((card) => card.id === fixture.heroA1.id)
    const draft = cards.find((card) => card.id === fixture.heroA2.id)
    expect(active?.isActive).toBe(true)
    expect(draft?.status).toBe('draft')
    expect(draft?.isActive).toBe(false)
    expect(active?.company?.capacity).toBe(4)
    expect(active?.company?.activeCompanionCount).toBe(0)

    const loaded = await fixture.heroes.getActiveHero(WORLD_A)
    expect(loaded?.id).toBe(fixture.heroA1.id)

    // Every world has its own active hero.
    expect((await fixture.heroes.getActiveHero(WORLD_B))?.id).toBe(fixture.heroB1.id)
  })

  it('requires a gender and creates a draft only in an empty world', async () => {
    const missingGender = { name: 'Без пола' } as unknown as HeroCreateInput
    await expect(
      fixture.heroes.createHero(WORLD_A, missingGender)
    ).rejects.toMatchObject({ code: 'invalid-hero-input' })
    expect(await fixture.heroes.listHeroes(WORLD_A)).toHaveLength(2)

    // A populated world never gains a second hero through `createHero`.
    await expect(
      fixture.heroes.createHero(WORLD_A, makeHeroInput('Новичок', 'male'))
    ).rejects.toMatchObject({ code: 'hero-create-requires-successor' })
    expect(await fixture.heroes.listHeroes(WORLD_A)).toHaveLength(2)
    expect((await fixture.heroes.getActiveHero(WORLD_A))?.id).toBe(fixture.heroA1.id)

    // The first hero is allowed while the roster is still empty.
    const empty = await fixture.campaigns.createWorld(makeWorldDraft('Пустой мир'), {
      activate: false
    })
    const created = await fixture.heroes.createHero(
      empty.world.id,
      makeHeroInput('Новичок', 'male')
    )
    expect(created.status).toBe('draft')
    expect(created.isActive).toBe(false)
    expect(created.genderDisplay).toBe('male')
    expect(await fixture.heroes.getActiveHero(empty.world.id)).toBeNull()
  })

  it('switches the active hero, demotes the previous one to draft and is idempotent', async () => {
    const switched = await fixture.heroes.switchActiveHero(WORLD_A, fixture.heroA2.id)
    expect(switched.id).toBe(fixture.heroA2.id)
    expect(switched.status).toBe('active')
    expect(switched.isActive).toBe(true)

    let cards = await fixture.heroes.listHeroes(WORLD_A)
    expect(cards.find((card) => card.id === fixture.heroA1.id)?.status).toBe('draft')
    expect(cards.filter((card) => card.status === 'active')).toHaveLength(1)
    expect(fixture.storage.worlds.get(WORLD_A)?.activeHeroId).toBe(fixture.heroA2.id)

    const repeated = await fixture.heroes.switchActiveHero(WORLD_A, fixture.heroA2.id)
    expect(repeated.id).toBe(fixture.heroA2.id)
    cards = await fixture.heroes.listHeroes(WORLD_A)
    expect(cards.filter((card) => card.status === 'active')).toHaveLength(1)
  })

  it('does not load a draft hero when the active hero dies', async () => {
    const dead = await fixture.heroes.markHeroDead(WORLD_A, fixture.heroA1.id)
    expect(dead.status).toBe('dead')
    expect(dead.diedAt).not.toBeNull()

    expect(await fixture.heroes.getActiveHero(WORLD_A)).toBeNull()
    expect(fixture.storage.worlds.get(WORLD_A)?.activeHeroId).toBeNull()

    const cards = await fixture.heroes.listHeroes(WORLD_A)
    expect(cards.find((card) => card.id === fixture.heroA2.id)?.status).toBe('draft')
    expect(cards.some((card) => card.isActive)).toBe(false)
  })

  it('rejects archiving the active hero and never activates archived/dead heroes', async () => {
    await expect(
      fixture.heroes.archiveHero(WORLD_A, fixture.heroA1.id)
    ).rejects.toMatchObject({ code: 'hero-active-archive' })

    const archived = await fixture.heroes.archiveHero(WORLD_A, fixture.heroA2.id)
    expect(archived.status).toBe('archived')
    await expect(
      fixture.heroes.switchActiveHero(WORLD_A, fixture.heroA2.id)
    ).rejects.toMatchObject({ code: 'hero-unavailable' })

    await fixture.heroes.markHeroDead(WORLD_A, fixture.heroA1.id)
    await expect(
      fixture.heroes.switchActiveHero(WORLD_A, fixture.heroA1.id)
    ).rejects.toMatchObject({ code: 'hero-unavailable' })
    await expect(
      fixture.heroes.archiveHero(WORLD_A, fixture.heroA1.id)
    ).rejects.toMatchObject({ code: 'hero-dead-archive' })
  })

  it('denies a hero from another world on every mutation and read', async () => {
    await expect(
      fixture.heroes.getHero(WORLD_A, fixture.heroB1.id)
    ).rejects.toMatchObject({ code: 'hero-cross-world' })
    await expect(
      fixture.heroes.switchActiveHero(WORLD_A, fixture.heroB1.id)
    ).rejects.toMatchObject({ code: 'hero-cross-world' })
    await expect(
      fixture.heroes.archiveHero(WORLD_A, fixture.heroB1.id)
    ).rejects.toMatchObject({ code: 'hero-cross-world' })
    await expect(
      fixture.heroes.markHeroDead(WORLD_A, fixture.heroB1.id)
    ).rejects.toMatchObject({ code: 'hero-cross-world' })

    // World B is untouched.
    expect((await fixture.heroes.getActiveHero(WORLD_B))?.id).toBe(fixture.heroB1.id)
  })

  it('marks death idempotently and does not end the world', async () => {
    const first = await fixture.heroes.markHeroDead(WORLD_A, fixture.heroA1.id)
    const second = await fixture.heroes.markHeroDead(WORLD_A, fixture.heroA1.id)

    expect(second.status).toBe('dead')
    expect(second.diedAt).toBe(first.diedAt)
    expect(fixture.storage.worlds.get(WORLD_A)?.status).toBe('active')
    expect(fixture.storage.worlds.getActive()?.id).toBe(WORLD_A)

    // W6.1 may move the world to `ending`; repeating death stays a no-op.
    fixture.storage.db
      .prepare("UPDATE campaigns SET status = 'ending' WHERE id = ?")
      .run(WORLD_A)
    const afterEnding = await fixture.heroes.markHeroDead(WORLD_A, fixture.heroA1.id)
    expect(afterEnding.status).toBe('dead')
    expect(afterEnding.diedAt).toBe(first.diedAt)
  })

  it('keeps hero cards readable in an archived world but blocks active loading', async () => {
    await fixture.campaigns.switchWorld(WORLD_B)
    await fixture.campaigns.archiveWorld(WORLD_A)

    expect(await fixture.heroes.listHeroes(WORLD_A)).toHaveLength(2)
    await expect(fixture.heroes.getActiveHero(WORLD_A)).rejects.toMatchObject({
      code: 'world-archived'
    })
    await expect(
      fixture.heroes.createHero(WORLD_A, makeHeroInput('Нельзя'))
    ).rejects.toMatchObject({ code: 'world-archived' })
  })

  it('emits typed events for activation, death, archive and creation', async () => {
    const empty = await fixture.campaigns.createWorld(makeWorldDraft('Мир В'), {
      activate: false
    })
    await fixture.heroes.switchActiveHero(WORLD_A, fixture.heroA2.id)
    await fixture.heroes.markHeroDead(WORLD_A, fixture.heroA2.id)
    await fixture.heroes.archiveHero(WORLD_A, fixture.heroA1.id)
    const created = await fixture.heroes.createHero(
      empty.world.id,
      makeHeroInput('Наследник')
    )

    expect(fixture.heroEvents).toEqual([
      {
        type: 'hero.activated',
        worldId: WORLD_A,
        heroId: fixture.heroA2.id,
        previousHeroId: fixture.heroA1.id
      },
      { type: 'hero.died', worldId: WORLD_A, heroId: fixture.heroA2.id },
      { type: 'hero.archived', worldId: WORLD_A, heroId: fixture.heroA1.id },
      {
        type: 'hero.created',
        worldId: empty.world.id,
        heroId: created.id
      }
    ])
  })

  it('rejects an invalid hero id with a typed error', async () => {
    const failure = await fixture.heroes
      .getHero(WORLD_A, 'not-a-hero' as never)
      .catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(HeroServiceError)
    expect((failure as HeroServiceError).code).toBe('invalid-hero-id')
  })
})
