import { beforeEach, afterEach, describe, expect, it } from 'vitest'

import type { AiTextCompletionRequest } from '../../src/shared/ai'
import { createChatService, createDeathService, createSuccessorService } from '../../src/main/services'
import { HardcoreEndingService, buildFallbackFinale, normalizeFinaleText } from '../../src/main/services/hardcoreEndingService'
import {
  WORLD_A,
  createCampaignServicesFixture,
  makeHeroInput,
  makeWorldDraft,
  type CampaignServicesFixture
} from './campaignServicesFixture'

const CREATED_AT = '2026-11-26T10:00:00.000Z'
const AI_TEXT = [
  'Элиан встретил последний бой у разрушенного моста, когда река уже несла обломки сожжённых лагерей. Он не отступил, хотя сил оставалось лишь на один удар, и этот удар стал последним в его истории.',
  'Без героя поход распался: союзники вернулись к старым спорам, а древняя угроза получила отсрочку, которой никто не хотел. Мир не погиб, но его финал стал тише и горше.',
  'Те, кто пережил ту ночь, поклялись сохранить память о герое. История завершена, но её последствия только начинают менять земли вокруг разрушенного моста.'
].join('\n\n')

interface Setup { worldId: string; heroId: string }

async function setupHardcore(
  fixture: CampaignServicesFixture,
  name = 'Мир Хардкора'
): Promise<Setup> {
  const world = await fixture.campaigns.createWorld(
    { ...makeWorldDraft(name), hardcore: true },
    { activate: false }
  )
  const hero = await fixture.heroes.createHero(world.world.id, makeHeroInput('Элиан'))
  await fixture.heroes.switchActiveHero(world.world.id, hero.id)
  const chat = createChatService({ storage: fixture.storage })
  await chat.appendPlayer(world.world.id, 'Я перехожу мост.')
  await chat.appendAssistant(world.world.id, 'Мост стонет под ногами.')
  const death = createDeathService({
    storage: fixture.storage,
    campaigns: fixture.campaigns,
    chat,
    successors: createSuccessorService({ storage: fixture.storage }),
    now: () => new Date(CREATED_AT)
  })
  await death.handleDefeat(world.world.id, hero.id, 'tpk')
  return { worldId: world.world.id, heroId: hero.id }
}

function makeService(
  fixture: CampaignServicesFixture,
  ai?: { completeText(request: AiTextCompletionRequest): Promise<{ text: string }> }
): HardcoreEndingService {
  return new HardcoreEndingService({
    storage: fixture.storage,
    campaigns: fixture.campaigns,
    chat: createChatService({ storage: fixture.storage }),
    ...(ai === undefined ? {} : { ai })
  })
}

describe('hardcore finale', () => {
  let fixture: CampaignServicesFixture

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
  })

  afterEach(() => {
    fixture?.storage.close()
  })

  it('appends the fallback epilogue once, then archives and turns the chat readonly', async () => {
    const { worldId, heroId } = await setupHardcore(fixture)
    const service = makeService(fixture)
    const chat = createChatService({ storage: fixture.storage })

    const pending = await service.getSessionStatus(worldId)
    expect(pending).toMatchObject({
      worldStatus: 'ending',
      heroStatus: 'dead',
      hardcore: true,
      readOnly: false,
      archived: false,
      canFinalize: true
    })

    const outcome = await service.finalize(worldId)
    expect(outcome.changed).toBe(true)
    expect(outcome.finale?.id).toBe(`finale-${worldId}`)
    expect(outcome.text?.length).toBeGreaterThanOrEqual(400)
    expect(outcome.text?.length).toBeLessThanOrEqual(900)
    expect(outcome.text?.split('\n\n')).toHaveLength(3)

    const messages = await chat.list(worldId)
    expect(messages.filter((message) => message.id === `finale-${worldId}`)).toHaveLength(1)
    expect(messages.at(-1)?.role).toBe('assistant')
    expect(messages.at(-1)?.text).toBe(outcome.text)

    const world = fixture.storage.worlds.get(worldId)
    expect(world?.endedAt).not.toBeNull()
    expect(world?.archivedAt).not.toBeNull()
    expect(world?.status).toBe('archived')
    expect(fixture.storage.heroes.get(worldId, heroId)?.status).toBe('dead')

    const archived = await service.getSessionStatus(worldId)
    expect(archived).toMatchObject({
      worldStatus: 'archived',
      readOnly: true,
      archived: true,
      canFinalize: false
    })

    const repeated = await service.finalize(worldId)
    expect(repeated.changed).toBe(false)
    expect(repeated.finale?.text).toBe(outcome.text)
    expect(await chat.list(worldId)).toHaveLength(messages.length)
    expect(fixture.storage.worlds.get(worldId)?.archivedAt).toBe(world?.archivedAt)
  })

  it('uses a valid AI answer and keeps the deterministic fallback inside the contract', async () => {
    const { worldId } = await setupHardcore(fixture, 'Мир Эха')
    const service = makeService(fixture, {
      completeText: async () => ({ text: AI_TEXT })
    })

    const outcome = await service.finalize(worldId)
    expect(outcome.text).toBe(AI_TEXT)
    expect((await createChatService({ storage: fixture.storage }).list(worldId)).at(-1)?.text).toBe(
      AI_TEXT
    )

    const fallback = buildFallbackFinale({
      worldName: 'Мир',
      genre: 'тёмное фэнтези',
      tone: 'мрачный',
      region: 'Северные пустоши',
      goal: 'спасти город',
      heroName: 'Элиан',
      heroClass: 'Воин',
      heroSpecies: 'Человек',
      heroBackground: 'Солдат',
      recap: 'Короткий пересказ.',
      recentEvents: 'Игрок: я иду вперёд.'
    })
    expect(fallback.length).toBeGreaterThanOrEqual(400)
    expect(fallback.length).toBeLessThanOrEqual(900)
    expect(normalizeFinaleText(AI_TEXT)).toBe(AI_TEXT)
  })

  it('rejects non-hardcore and hardcore worlds without a dead hero', async () => {
    const service = makeService(fixture)
    const normalChat = createChatService({ storage: fixture.storage })
    const death = createDeathService({
      storage: fixture.storage,
      campaigns: fixture.campaigns,
      chat: normalChat,
      successors: createSuccessorService({ storage: fixture.storage })
    })
    await death.handleDefeat(WORLD_A, fixture.heroA1.id, 'character-death')
    await expect(service.finalize(WORLD_A)).rejects.toMatchObject({ code: 'not-hardcore' })

    const world = await fixture.campaigns.createWorld(
      { ...makeWorldDraft('Мир Без Смерти'), hardcore: true },
      { activate: false }
    )
    const hero = await fixture.heroes.createHero(world.world.id, makeHeroInput('Живой'))
    await fixture.heroes.switchActiveHero(world.world.id, hero.id)
    await fixture.campaigns.beginEnding(world.world.id, {
      cause: 'tpk',
      at: CREATED_AT,
      title: 'Гибель отряда',
      summary: 'Отряд погиб.',
      epitaph: '',
      hardcore: true,
      finalSeq: 0
    })

    await expect(service.finalize(world.world.id)).rejects.toMatchObject({
      code: 'hero-not-dead'
    })
  })

  it('rejects every new message after the finale and accepts an existing repeat', async () => {
    const { worldId } = await setupHardcore(fixture)
    const service = makeService(fixture)
    const chat = createChatService({ storage: fixture.storage })
    const outcome = await service.finalize(worldId)

    await expect(chat.appendAssistant(worldId, 'Ещё ход.')).rejects.toMatchObject({
      code: 'world-archived'
    })
    await expect(
      chat.appendFinale(worldId, 'Второй эпилог.', `finale-other-${worldId}`)
    ).rejects.toMatchObject({ code: 'world-archived' })
    await expect(chat.appendFinale(worldId, 'Другой текст.')).resolves.toMatchObject({
      id: `finale-${worldId}`,
      text: outcome.text
    })
  })
})
