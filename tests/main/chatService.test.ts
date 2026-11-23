import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { estimateTokens } from '../../src/main/aiDirector/directorTurnContext'
import {
  CHAT_RECAP_MAX_TOKENS,
  ChatService,
  createChatService,
  createServices
} from '../../src/main/services'
import {
  WORLD_A,
  WORLD_B,
  createCampaignServicesFixture,
  makeHeroInput,
  type CampaignServicesFixture
} from './campaignServicesFixture'

const CREATED_AT = '2026-11-23T10:00:00.000Z'

describe('ChatService', () => {
  let fixture: CampaignServicesFixture
  let chat: ChatService

  beforeEach(async () => {
    fixture = await createCampaignServicesFixture()
    chat = createChatService({ storage: fixture.storage })
  })

  afterEach(() => {
    fixture?.storage.close()
  })

  async function appendLongHistory(worldId = WORLD_A, count = 6): Promise<void> {
    for (let index = 1; index <= count; index += 1) {
      await chat.append(worldId, {
        id: `long-${worldId}-${index}`,
        sessionId: 'session-1',
        role: index % 2 === 0 ? 'assistant' : 'player',
        text: `Ход ${index}. Битва у моста. `.repeat(80),
        createdAt: CREATED_AT
      })
    }
  }

  it('appends player, assistant and system messages in world order without hero attribution', async () => {
    const first = await chat.appendPlayer(WORLD_A, 'Я вхожу в таверну.', {
      id: 'chat-a-1',
      sessionId: 'session-a',
      createdAt: CREATED_AT
    })
    const second = await chat.appendAssistant(WORLD_A, 'Трактирщица поднимает взгляд.', {
      id: 'chat-a-2',
      sessionId: 'session-a',
      createdAt: CREATED_AT
    })
    const third = await chat.appendSystem(WORLD_A, 'Начался новый день.', {
      id: 'chat-a-3',
      sessionId: 'session-a',
      createdAt: CREATED_AT
    })

    expect([first.seq, second.seq, third.seq]).toEqual([1, 2, 3])
    expect([first.role, second.role, third.role]).toEqual([
      'player',
      'assistant',
      'system'
    ])
    expect(first.worldId).toBe(WORLD_A)
    expect('heroId' in first).toBe(false)

    const history = await chat.list(WORLD_A)
    expect(history.map((message) => message.text)).toEqual([
      'Я вхожу в таверну.',
      'Трактирщица поднимает взгляд.',
      'Начался новый день.'
    ])
    expect(await chat.latestSeq(WORLD_A)).toBe(3)
    expect((await chat.latest(WORLD_A, 2)).map((message) => message.seq)).toEqual([2, 3])
    expect(
      (await chat.page(WORLD_A, { beforeSeq: 3, limit: 1 })).map(
        (message) => message.seq
      )
    ).toEqual([2])
    expect((await chat.getBySeq(WORLD_A, 2))?.text).toBe(
      'Трактирщица поднимает взгляд.'
    )
  })

  it('is idempotent by message id', async () => {
    const first = await chat.appendPlayer(WORLD_A, 'Первый ход', {
      id: 'chat-idempotent',
      createdAt: CREATED_AT
    })
    const repeated = await chat.appendPlayer(WORLD_A, 'Другой текст', {
      id: 'chat-idempotent',
      createdAt: CREATED_AT
    })

    expect(repeated).toEqual(first)
    expect(await chat.list(WORLD_A)).toHaveLength(1)
    expect(await chat.latestSeq(WORLD_A)).toBe(1)
  })

  it('reloads the same history in a new service instance (restart)', async () => {
    await chat.appendPlayer(WORLD_A, 'До перезапуска.', { createdAt: CREATED_AT })
    await chat.appendAssistant(WORLD_A, 'Ответ мастера.', { createdAt: CREATED_AT })
    const recap = await chat.buildRecap(WORLD_A)

    const restarted = createChatService({ storage: fixture.storage })
    const view = await restarted.getWorldChat(WORLD_A)

    expect(view.messages.map((message) => message.text)).toEqual([
      'До перезапуска.',
      'Ответ мастера.'
    ])
    expect(view.latestSeq).toBe(2)
    expect(view.recap).toEqual(recap)
  })

  it('keeps two worlds isolated and preserves each chat across switch', async () => {
    await chat.appendPlayer(WORLD_A, 'Тайна мира А.', { createdAt: CREATED_AT })
    await chat.appendAssistant(WORLD_A, 'Ответ мира А.', { createdAt: CREATED_AT })
    await chat.appendPlayer(WORLD_B, 'Тайна мира Б.', { createdAt: CREATED_AT })
    const recapA = await chat.buildRecap(WORLD_A)

    const viewB = await chat.getWorldChat(WORLD_B)
    expect(viewB.messages.map((message) => message.text)).toEqual(['Тайна мира Б.'])
    expect(viewB.recap).toBeNull()

    await fixture.campaigns.switchWorld(WORLD_B)
    const switchedB = await chat.getWorldChat(WORLD_B)
    expect(switchedB.messages).toHaveLength(1)
    expect(switchedB.messages[0]?.text).toBe('Тайна мира Б.')
    expect(switchedB.messages.some((message) => message.text.includes('мира А'))).toBe(
      false
    )

    await fixture.campaigns.switchWorld(WORLD_A)
    const restarted = createChatService({ storage: fixture.storage })
    const restoredA = await restarted.getWorldChat(WORLD_A)
    expect(restoredA.messages).toHaveLength(2)
    expect(restoredA.recap).toEqual(recapA)
  })

  it('blocks new messages in archived and ended worlds but keeps history readable', async () => {
    await chat.appendPlayer(WORLD_A, 'История А.', { createdAt: CREATED_AT })
    await chat.appendPlayer(WORLD_B, 'История Б.', { createdAt: CREATED_AT })

    await fixture.campaigns.switchWorld(WORLD_B)
    await fixture.campaigns.archiveWorld(WORLD_A)

    await expect(
      chat.appendPlayer(WORLD_A, 'Нельзя.', { createdAt: CREATED_AT })
    ).rejects.toMatchObject({ code: 'world-archived' })
    await expect(chat.buildRecap(WORLD_A)).rejects.toMatchObject({
      code: 'world-archived'
    })
    expect((await chat.list(WORLD_A)).map((message) => message.text)).toEqual([
      'История А.'
    ])

    fixture.storage.db
      .prepare('UPDATE campaigns SET status = ? WHERE id = ?')
      .run('ended', WORLD_B)

    await expect(
      chat.appendPlayer(WORLD_B, 'Нельзя.', { createdAt: CREATED_AT })
    ).rejects.toMatchObject({ code: 'world-ended' })
    await expect(chat.buildRecap(WORLD_B)).rejects.toMatchObject({
      code: 'world-ended'
    })
    expect((await chat.list(WORLD_B)).map((message) => message.text)).toEqual([
      'История Б.'
    ])
  })

  it('purges messages and recaps for one world only', async () => {
    await chat.appendPlayer(WORLD_A, 'Первый ход.', { createdAt: CREATED_AT })
    await chat.appendAssistant(WORLD_A, 'Второй ход.', { createdAt: CREATED_AT })
    await chat.appendPlayer(WORLD_B, 'Чужой ход.', { createdAt: CREATED_AT })
    await chat.buildRecap(WORLD_A)
    await chat.buildRecap(WORLD_B)

    await expect(chat.purge(WORLD_A)).resolves.toEqual({ messages: 2, recaps: 1 })
    expect(await chat.list(WORLD_A)).toEqual([])
    expect(await chat.getRecap(WORLD_A)).toBeNull()
    expect(await chat.latestSeq(WORLD_A)).toBe(0)

    expect((await chat.list(WORLD_B)).map((message) => message.text)).toEqual([
      'Чужой ход.'
    ])
    expect(await chat.getRecap(WORLD_B)).not.toBeNull()
  })

  it('builds a deterministic non-empty recap within 400 tokens', async () => {
    await appendLongHistory(WORLD_A, 6)

    const recap = await chat.buildRecap(WORLD_A)
    expect(recap.worldId).toBe(WORLD_A)
    expect(recap.throughSeq).toBe(6)
    expect(recap.text.length).toBeGreaterThan(0)
    expect(estimateTokens(recap.text)).toBeLessThanOrEqual(CHAT_RECAP_MAX_TOKENS)
    expect(recap.text.startsWith('Ходы 1–6.')).toBe(true)
    expect(recap.text).toContain('Игрок')
    expect(recap.text).toContain('Мастер')

    const repeated = await chat.buildRecap(WORLD_A)
    expect(repeated).toEqual(recap)

    const partial = await createChatService({ storage: fixture.storage }).buildRecap(
      WORLD_A,
      { throughSeq: 3 }
    )
    expect(partial.text.startsWith('Ходы 1–3.')).toBe(true)
    expect(partial.text).not.toContain('[4]')
  })

  it('returns the existing recap for the same through seq and rejects different text', async () => {
    await chat.appendPlayer(WORLD_A, 'Первый ход.', { createdAt: CREATED_AT })
    await chat.appendAssistant(WORLD_A, 'Второй ход.', { createdAt: CREATED_AT })

    const first = await chat.buildRecap(WORLD_A, { throughSeq: 2 })
    const second = await chat.buildRecap(WORLD_A, { throughSeq: 2 })
    expect(second).toEqual(first)
    expect(await chat.listRecaps(WORLD_A)).toHaveLength(1)

    await chat.appendPlayer(WORLD_B, 'Первый ход.', { createdAt: CREATED_AT })
    await chat.appendAssistant(WORLD_B, 'Второй ход.', { createdAt: CREATED_AT })
    fixture.storage.worldRecaps.insert(WORLD_B, 2, 'Ручной пересказ.')

    await expect(chat.buildRecap(WORLD_B, { throughSeq: 2 })).rejects.toMatchObject({
      code: 'recap-conflict'
    })
    expect((await chat.getRecap(WORLD_B))?.text).toBe('Ручной пересказ.')
  })

  it('writes an empty recap for an empty world (no recap block)', async () => {
    const recap = await chat.buildRecap(WORLD_A)
    expect(recap.worldId).toBe(WORLD_A)
    expect(recap.throughSeq).toBe(0)
    expect(recap.text).toBe('')
    expect((await chat.getWorldChat(WORLD_A)).recap?.text).toBe('')
  })

  it('rejects a recap beyond the latest seq without writing a row', async () => {
    await chat.appendPlayer(WORLD_A, 'Единственный ход.', { createdAt: CREATED_AT })

    await expect(chat.buildRecap(WORLD_A, { throughSeq: 2 })).rejects.toMatchObject({
      code: 'recap-out-of-range'
    })
    await expect(chat.buildRecap(WORLD_A, { throughSeq: -1 })).rejects.toMatchObject({
      code: 'invalid-recap-input'
    })
    expect(await chat.listRecaps(WORLD_A)).toEqual([])
  })

  it('keeps full chat and recap for a successor without copying', async () => {
    await chat.appendPlayer(WORLD_A, 'Предыстория героя.', { createdAt: CREATED_AT })
    await chat.appendAssistant(WORLD_A, 'Илира кивает.', { createdAt: CREATED_AT })
    const recap = await chat.buildRecap(WORLD_A)
    const before = await chat.getWorldChat(WORLD_A)

    const successor = await fixture.heroes.createHero(
      WORLD_A,
      makeHeroInput('Наследница')
    )
    expect(successor.worldId).toBe(WORLD_A)

    const restarted = createChatService({ storage: fixture.storage })
    const afterCreate = await restarted.getWorldChat(WORLD_A)
    expect(afterCreate.messages).toEqual(before.messages)
    expect(afterCreate.recap).toEqual(recap)
    expect(afterCreate.messages).toHaveLength(2)

    const worldView = await restarted.getWorldChat(WORLD_A)
    expect(worldView.messages.every((message) => message.worldId === WORLD_A)).toBe(true)
    expect(worldView.messages.some((message) => 'heroId' in message)).toBe(false)

    await fixture.heroes.markHeroDead(WORLD_A, fixture.heroA1.id)
    const afterDeath = await restarted.getWorldChat(WORLD_A)
    expect(afterDeath.messages).toEqual(before.messages)
    expect(afterDeath.recap).toEqual(recap)
  })

  it('registers the chat service in the service graph', () => {
    const services = createServices({ storage: fixture.storage })
    expect(services.chat).toBeInstanceOf(ChatService)
  })
})
