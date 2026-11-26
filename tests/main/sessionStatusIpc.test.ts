import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { IpcChannels, type IpcChannel } from '../../src/shared/ipc'
import {
  createChatService,
  createDeathService,
  createHardcoreEndingService,
  createSuccessorService
} from '../../src/main/services'
import {
  registerIpcHandlers,
  type IpcRegistrar
} from '../../src/main/ipc'
import {
  WORLD_A,
  createCampaignServicesFixture,
  makeHeroInput,
  makeWorldDraft,
  type CampaignServicesFixture
} from './campaignServicesFixture'

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>

interface Harness {
  call(channel: IpcChannel, payload?: unknown): Promise<unknown>
}

function createHarness(fixture: CampaignServicesFixture): Harness {
  const handlers = new Map<IpcChannel, Handler>()
  const ipc: IpcRegistrar = {
    handle(channel, listener) {
      handlers.set(channel as IpcChannel, listener as Handler)
    }
  }
  const chat = createChatService({ storage: fixture.storage })
  const hardcoreEndingService = createHardcoreEndingService({
    storage: fixture.storage,
    campaigns: fixture.campaigns,
    chat
  })

  registerIpcHandlers({
    ipc,
    gameService: {} as never,
    settingsService: {} as never,
    aiService: {} as never,
    campaignService: fixture.campaigns,
    hardcoreEndingService,
    getVersion: () => 'test'
  })

  return {
    async call(channel, payload) {
      const handler = handlers.get(channel)
      if (handler === undefined) throw new Error(`handler ${channel} is missing`)
      return handler({}, payload)
    }
  }
}

describe('game:session-status and game:finalize-hardcore', () => {
  let fixture: CampaignServicesFixture

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
  })

  afterEach(() => {
    fixture?.storage.close()
  })

  it('reports a playable world as writable and a dead hardcore world as finalizable', async () => {
    const harness = createHarness(fixture)

    const active = (await harness.call(IpcChannels.gameSessionStatus, {})) as {
      worldId: string
      worldStatus: string
      readOnly: boolean
      archived: boolean
      hardcore: boolean
      canFinalize: boolean
    }
    expect(active).toMatchObject({
      worldId: WORLD_A,
      worldStatus: 'active',
      readOnly: false,
      archived: false,
      hardcore: false,
      canFinalize: false
    })

    const world = await fixture.campaigns.createWorld(
      { ...makeWorldDraft('Мир Финала'), hardcore: true },
      { activate: false }
    )
    const hero = await fixture.heroes.createHero(world.world.id, makeHeroInput('Павший'))
    await fixture.heroes.switchActiveHero(world.world.id, hero.id)
    await fixture.campaigns.switchWorld(world.world.id)
    const death = createDeathService({
      storage: fixture.storage,
      campaigns: fixture.campaigns,
      chat: createChatService({ storage: fixture.storage }),
      successors: createSuccessorService({ storage: fixture.storage })
    })
    await death.handleDefeat(world.world.id, hero.id, 'tpk')

    const pending = (await harness.call(IpcChannels.gameSessionStatus, {})) as {
      worldStatus: string
      heroStatus: string
      readOnly: boolean
      archived: boolean
      hardcore: boolean
      canFinalize: boolean
    }
    expect(pending).toMatchObject({
      worldStatus: 'ending',
      heroStatus: 'dead',
      readOnly: false,
      archived: false,
      hardcore: true,
      canFinalize: true
    })
  })

  it('finalizes through IPC and keeps a repeated call idempotent', async () => {
    const harness = createHarness(fixture)
    const world = await fixture.campaigns.createWorld(
      { ...makeWorldDraft('Мир Эпилога'), hardcore: true },
      { activate: false }
    )
    const hero = await fixture.heroes.createHero(world.world.id, makeHeroInput('Герой'))
    await fixture.heroes.switchActiveHero(world.world.id, hero.id)
    await fixture.campaigns.switchWorld(world.world.id)
    const chat = createChatService({ storage: fixture.storage })
    const death = createDeathService({
      storage: fixture.storage,
      campaigns: fixture.campaigns,
      chat,
      successors: createSuccessorService({ storage: fixture.storage })
    })
    await death.handleDefeat(world.world.id, hero.id, 'character-death')

    const finalized = (await harness.call(IpcChannels.gameFinalizeHardcore, {})) as {
      worldStatus: string
      heroStatus: string
      readOnly: boolean
      archived: boolean
      canFinalize: boolean
    }
    expect(finalized).toMatchObject({
      worldStatus: 'archived',
      heroStatus: 'dead',
      readOnly: true,
      archived: true,
      canFinalize: false
    })

    const before = await chat.list(world.world.id)
    expect(before.filter((message) => message.id === `finale-${world.world.id}`)).toHaveLength(1)

    const repeated = (await harness.call(IpcChannels.gameFinalizeHardcore, {})) as {
      worldStatus: string
      readOnly: boolean
      archived: boolean
    }
    expect(repeated).toMatchObject({
      worldStatus: 'archived',
      readOnly: true,
      archived: true
    })
    expect(await chat.list(world.world.id)).toHaveLength(before.length)
  })
})
