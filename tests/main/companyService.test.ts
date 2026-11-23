import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  WORLD_A,
  WORLD_B,
  createCampaignServicesFixture,
  type CampaignServicesFixture
} from './campaignServicesFixture'

describe('CompanyService', () => {
  let fixture: CampaignServicesFixture

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
  })

  afterEach(() => {
    fixture?.storage.close()
  })

  it('returns the hero company with capacity and active slots', async () => {
    const company = await fixture.companies.getCompany(WORLD_A, fixture.heroA1.id)

    expect(company.worldId).toBe(WORLD_A)
    expect(company.heroId).toBe(fixture.heroA1.id)
    expect(company.capacity).toBe(4)
    expect(company.activeCount).toBe(0)
    expect(company.availableSlots).toBe(4)
    expect(company.companions).toEqual([])
  })

  it('adds companions through the repository and lists them per hero', async () => {
    const added = await fixture.companies.addCompanion(
      WORLD_A,
      fixture.heroA1.id,
      { name: 'Дорна', templateId: 'tpl-dorna', source: 'player' }
    )
    expect(added.heroId).toBe(fixture.heroA1.id)
    expect(added.worldId).toBe(WORLD_A)
    expect(added.templateId).toBe('tpl-dorna')

    await fixture.companies.addCompanion(WORLD_A, fixture.heroA1.id, {
      name: 'Сова',
      status: 'inactive'
    })

    const all = await fixture.companies.listCompanions(WORLD_A, fixture.heroA1.id)
    expect(all).toHaveLength(2)

    const active = await fixture.companies.listCompanions(
      WORLD_A,
      fixture.heroA1.id,
      { status: 'active' }
    )
    expect(active.map((companion) => companion.name)).toEqual(['Дорна'])

    const company = await fixture.companies.getCompany(WORLD_A, fixture.heroA1.id)
    expect(company.activeCount).toBe(1)
    expect(company.availableSlots).toBe(3)

    // The other hero's company stays empty.
    expect(
      (await fixture.companies.getCompany(WORLD_A, fixture.heroA2.id)).companions
    ).toEqual([])
  })

  it('enforces capacity through the repository', async () => {
    fixture.storage.companies.update(
      { worldId: WORLD_A, heroId: fixture.heroA1.id },
      { capacity: 1 }
    )

    await fixture.companies.addCompanion(WORLD_A, fixture.heroA1.id, {
      name: 'Первый',
      templateId: 'tpl-one'
    })
    await expect(
      fixture.companies.addCompanion(WORLD_A, fixture.heroA1.id, {
        name: 'Второй',
        templateId: 'tpl-two'
      })
    ).rejects.toMatchObject({ code: 'company-full' })

    const company = await fixture.companies.getCompany(WORLD_A, fixture.heroA1.id)
    expect(company.activeCount).toBe(1)
    expect(company.availableSlots).toBe(0)
  })

  it('rejects a duplicate active template but allows an inactive copy', async () => {
    await fixture.companies.addCompanion(WORLD_A, fixture.heroA1.id, {
      name: 'Дорна',
      templateId: 'tpl-dorna'
    })
    await expect(
      fixture.companies.addCompanion(WORLD_A, fixture.heroA1.id, {
        name: 'Дорна II',
        templateId: 'tpl-dorna'
      })
    ).rejects.toMatchObject({ code: 'duplicate-companion' })

    const inactive = await fixture.companies.addCompanion(
      WORLD_A,
      fixture.heroA1.id,
      {
        name: 'Дорна (архив)',
        templateId: 'tpl-dorna',
        status: 'inactive'
      }
    )
    expect(inactive.status).toBe('inactive')
    expect(
      (await fixture.companies.getCompany(WORLD_A, fixture.heroA1.id)).activeCount
    ).toBe(1)
  })

  it('denies a hero or world owned by another world', async () => {
    await expect(
      fixture.companies.getCompany(WORLD_A, fixture.heroB1.id)
    ).rejects.toMatchObject({ code: 'hero-cross-world' })
    await expect(
      fixture.companies.listCompanions(WORLD_A, fixture.heroB1.id)
    ).rejects.toMatchObject({ code: 'hero-cross-world' })
    await expect(
      fixture.companies.addCompanion(WORLD_A, fixture.heroB1.id, { name: 'Чужой' })
    ).rejects.toMatchObject({ code: 'hero-cross-world' })

    expect(
      (await fixture.companies.listCompanions(WORLD_B, fixture.heroB1.id)).length
    ).toBe(0)
  })

  it('rejects a dead hero and an invalid companion input', async () => {
    await expect(
      fixture.companies.addCompanion(WORLD_A, fixture.heroA1.id, { name: '   ' })
    ).rejects.toMatchObject({ code: 'invalid-companion-input' })

    await fixture.heroes.markHeroDead(WORLD_A, fixture.heroA1.id)
    await expect(
      fixture.companies.addCompanion(WORLD_A, fixture.heroA1.id, { name: 'Поздно' })
    ).rejects.toMatchObject({ code: 'hero-unavailable' })

    // Read-only company access survives death for the death/successor UI.
    const company = await fixture.companies.getCompany(WORLD_A, fixture.heroA1.id)
    expect(company.heroId).toBe(fixture.heroA1.id)
  })

  it('emits a companion.added event without the profile body', async () => {
    const added = await fixture.companies.addCompanion(
      WORLD_A,
      fixture.heroA1.id,
      {
        name: 'Дорна',
        templateId: 'tpl-dorna',
        profile: { secretNote: 'SECRET_COMPANY_PROFILE' }
      }
    )

    expect(fixture.companyEvents).toEqual([
      {
        type: 'companion.added',
        worldId: WORLD_A,
        heroId: fixture.heroA1.id,
        companionId: added.id,
        templateId: 'tpl-dorna'
      }
    ])
    expect(JSON.stringify(fixture.companyEvents)).not.toContain(
      'SECRET_COMPANY_PROFILE'
    )
  })
})
