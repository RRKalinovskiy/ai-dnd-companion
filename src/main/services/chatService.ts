import {
  ChatMessageSchema,
  WorldChatSchema,
  WorldIdSchema,
  type ChatMessage,
  type ChatRole,
  type World,
  type WorldChat,
  type WorldId,
  type WorldRecap
} from '@shared/world'
import {
  StorageConflictError,
  StorageCorruptionError,
  StorageScopeError,
  StorageValidationError
} from '@storage/repositories'
import type {
  ChatPageOptions,
  ChatPurgeResult,
  Storage
} from '@storage/types'

import { estimateTokens } from '../aiDirector/directorTurnContext'

/**
 * World chat service (Phase 7 W4.3) and the canonical deterministic
 * `RecapBuilder` (Phase 8 task 1.1).
 *
 * Chat is world-scoped, never hero-scoped: every public method takes an
 * explicit `worldId`, and no message carries a `heroId`. A successor therefore
 * sees the same full history and recap without any copy step; `purge(worldId)`
 * is the only deletion path and removes messages and recaps together.
 *
 * Reads are allowed for archived and ended worlds (the switcher, export and
 * the ending screen still show history). Appending chat is blocked once the
 * world is archived or leaves normal play. The recap is a system artifact of
 * the switch/death flow, so it may still be written while the world is
 * `ending`, but not after archive or end.
 */

export type ChatStorage = Pick<Storage, 'worlds' | 'chat' | 'worldRecaps'>

/** Hard cap for one recap, using the W4.1 estimator (`ceil(length / 3)`). */
export const CHAT_RECAP_MAX_TOKENS = 400

/** 400 tokens * 3 chars is the largest string the estimator maps to 400. */
const CHAT_RECAP_MAX_CHARS = CHAT_RECAP_MAX_TOKENS * 3

const RECAP_SEPARATOR = '\n'
const RECAP_ELLIPSIS = '…'
/** Per-message text cap once the full transcript no longer fits. */
const RECAP_LINE_TEXT_MAX_CHARS = 240

const RECAP_ROLE_LABELS: Record<ChatRole, string> = {
  player: 'Игрок',
  assistant: 'Мастер',
  system: 'Система'
}

/** Deterministic chat id of the one hardcore epilogue for a world. */
export function finaleMessageId(worldId: WorldId): string {
  return `finale-${worldId}`
}

export interface ChatAppendRequest {
  role: ChatRole
  text: string
  /** Idempotency key. Repeating the same id returns the stored row unchanged. */
  id?: string
  /**
   * Chat-session marker stored as-is. Defaults to the world id: one chat
   * stream belongs to one world, and a successor never starts a new one.
   */
  sessionId?: string
  addressed?: string[]
  suggestions?: string[]
  createdAt?: string
}

export interface ChatAppendOptions {
  id?: string
  sessionId?: string
  addressed?: string[]
  suggestions?: string[]
  createdAt?: string
}

export interface BuildRecapOptions {
  /** Inclusive last seq. Defaults to the world's current latest seq. */
  throughSeq?: number
}

export type ChatServiceErrorCode =
  | 'invalid-world-id'
  | 'invalid-chat-input'
  | 'invalid-chat-seq'
  | 'invalid-recap-input'
  | 'recap-out-of-range'
  | 'recap-conflict'
  | 'world-not-found'
  | 'world-archived'
  | 'world-ending'
  | 'world-ended'
  | 'world-not-ending'
  | 'chat-conflict'
  | 'chat-state-invalid'
  | 'storage-failed'

/** Typed chat failure. Messages never contain private record bodies. */
export class ChatServiceError extends Error {
  readonly code: ChatServiceErrorCode

  constructor(code: ChatServiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ChatServiceError'
    this.code = code
  }
}

export function createChatService(options: { storage: ChatStorage }): ChatService {
  return new ChatService(options.storage)
}

export class ChatService {
  private readonly storage: ChatStorage

  constructor(storage: ChatStorage) {
    this.storage = storage
  }

  /** Appends one public message and assigns the next world-local `seq`. */
  async append(worldId: WorldId, input: ChatAppendRequest): Promise<ChatMessage> {
    const worldIdResolved = this.assertChatWritable(worldId)
    const result = this.appendMessage(worldIdResolved, input)
    return this.parseMessage(result)
  }

  async appendPlayer(
    worldId: WorldId,
    text: string,
    options: ChatAppendOptions = {}
  ): Promise<ChatMessage> {
    return this.append(worldId, { ...options, role: 'player', text })
  }

  async appendAssistant(
    worldId: WorldId,
    text: string,
    options: ChatAppendOptions = {}
  ): Promise<ChatMessage> {
    return this.append(worldId, { ...options, role: 'assistant', text })
  }

  async appendSystem(
    worldId: WorldId,
    text: string,
    options: ChatAppendOptions = {}
  ): Promise<ChatMessage> {
    return this.append(worldId, { ...options, role: 'system', text })
  }

  /**
   * Appends the single deterministic hardcore epilogue. It is the only write
   * allowed outside normal play: while the world is `ending`, and as an
   * idempotent repeat once the finale message already exists in an `ended` or
   * archived world. New finale messages can never be added after the end.
   */
  async appendFinale(
    worldId: WorldId,
    text: string,
    id?: string
  ): Promise<ChatMessage> {
    const world = this.readWorld(worldId, 'chatService.appendFinale')
    const finaleId = id ?? finaleMessageId(world.id)
    const normalized = typeof text === 'string' ? text.trim() : ''
    if (normalized.length === 0) {
      throw new ChatServiceError(
        'invalid-chat-input',
        'Эпилог не может быть пустым.'
      )
    }

    if (world.status === 'ending') {
      return this.parseMessage(
        this.appendMessage(world.id, {
          id: finaleId,
          role: 'assistant',
          text: normalized
        })
      )
    }

    const existing = this.findMessage(world.id, finaleId)
    if (existing !== null && (world.status === 'ended' || world.status === 'archived')) {
      return existing
    }
    if (world.status === 'archived') {
      throw new ChatServiceError('world-archived', 'Мир архивирован: новых сообщений нет.')
    }
    if (world.status === 'ended') {
      throw new ChatServiceError('world-ended', 'Мир завершён: новых сообщений нет.')
    }
    throw new ChatServiceError(
      'world-not-ending',
      'Эпилог доступен только для завершающегося мира.'
    )
  }

  /** Full world history in ascending `seq` order. */
  async list(worldId: WorldId): Promise<ChatMessage[]> {
    const id = this.assertReadableWorld(worldId)
    try {
      return this.storage.chat.list(id).map((message) => this.parseMessage(message))
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать историю чата.')
    }
  }

  /** Latest messages in ascending order; the UI loads 200 by default. */
  async latest(worldId: WorldId, limit = 200): Promise<ChatMessage[]> {
    const id = this.assertReadableWorld(worldId)
    try {
      return this.storage.chat
        .latest(id, limit)
        .map((message) => this.parseMessage(message))
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать последние сообщения.')
    }
  }

  /** One page ending before `beforeSeq`, ascending order. */
  async page(worldId: WorldId, options: ChatPageOptions = {}): Promise<ChatMessage[]> {
    const id = this.assertReadableWorld(worldId)
    try {
      return this.storage.chat
        .page(id, options)
        .map((message) => this.parseMessage(message))
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать страницу чата.')
    }
  }

  async latestSeq(worldId: WorldId): Promise<number> {
    const id = this.assertReadableWorld(worldId)
    try {
      return this.storage.chat.latestSeq(id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать номер хода.')
    }
  }

  async getBySeq(worldId: WorldId, seq: number): Promise<ChatMessage | null> {
    const id = this.assertReadableWorld(worldId)
    if (!Number.isInteger(seq) || seq < 0) {
      throw new ChatServiceError('invalid-chat-seq', 'Некорректный номер сообщения.')
    }
    try {
      const message = this.storage.chat.getBySeq(id, seq)
      return message === null ? null : this.parseMessage(message)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать сообщение.')
    }
  }

  /** Full history plus the latest recap and seq for one world. */
  async getWorldChat(worldId: WorldId): Promise<WorldChat> {
    const id = this.assertReadableWorld(worldId)
    try {
      const messages = this.storage.chat
        .list(id)
        .map((message) => this.parseMessage(message))
      const chat = {
        worldId: id,
        messages,
        recap: this.storage.worldRecaps.latest(id),
        latestSeq: this.storage.chat.latestSeq(id)
      }
      return WorldChatSchema.parse(chat)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось загрузить чат мира.')
    }
  }

  async getRecap(worldId: WorldId): Promise<WorldRecap | null> {
    const id = this.assertReadableWorld(worldId)
    try {
      return this.storage.worldRecaps.latest(id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать пересказ мира.')
    }
  }

  async listRecaps(worldId: WorldId): Promise<WorldRecap[]> {
    const id = this.assertReadableWorld(worldId)
    try {
      return this.storage.worldRecaps.list(id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать пересказы мира.')
    }
  }

  /**
   * Canonical `RecapBuilder`: deterministic, AI-free recap over the world's
   * public messages through `throughSeq` (inclusive).
   *
   * `(worldId, throughSeq)` is the idempotency key. Rebuilding after the same
   * messages returns the stored row; a different text for the same key is a
   * `recap-conflict`. `throughSeq` cannot exceed the world's current latest
   * seq. An empty chat produces an empty recap (no recap block).
   */
  async buildRecap(
    worldId: WorldId,
    options: BuildRecapOptions = {}
  ): Promise<WorldRecap> {
    const id = this.assertRecapWritable(worldId)
    const latestSeq = this.readLatestSeq(id)
    const throughSeq = options.throughSeq ?? latestSeq

    if (!Number.isInteger(throughSeq) || throughSeq < 0) {
      throw new ChatServiceError(
        'invalid-recap-input',
        'Некорректный номер, по который строится пересказ.'
      )
    }
    if (throughSeq > latestSeq) {
      throw new ChatServiceError(
        'recap-out-of-range',
        `Пересказ не может включать ход ${throughSeq}: последний ход мира — ${latestSeq}.`
      )
    }

    let messages: ChatMessage[]
    try {
      messages = this.storage.chat.list(id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать чат для пересказа.')
    }

    const text = buildWorldRecapText(messages, throughSeq)
    try {
      return this.storage.worldRecaps.insert(id, throughSeq, text)
    } catch (error: unknown) {
      if (error instanceof StorageConflictError) {
        throw new ChatServiceError(
          'recap-conflict',
          `Для хода ${throughSeq} уже существует другой пересказ.`,
          { cause: error }
        )
      }
      throw this.mapStorageError(error, 'Не удалось сохранить пересказ.', 'recap')
    }
  }

  /**
   * Deletes the world's chat and recaps in one transaction. A soft-deleted
   * world is purgeable so hardcore cleanup can finish after deletion.
   */
  async purge(worldId: WorldId): Promise<ChatPurgeResult> {
    const id = requireWorldId(worldId, 'purge')
    let world
    try {
      world = this.storage.worlds.get(id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать мир для очистки.')
    }
    if (world === null) {
      throw new ChatServiceError('world-not-found', 'Мир не найден.')
    }

    try {
      return this.storage.chat.purge(world.id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось очистить чат мира.')
    }
  }

  private appendMessage(worldId: WorldId, input: ChatAppendRequest): ChatMessage {
    const { role, text, id, sessionId, addressed, suggestions, createdAt } = input
    try {
      return this.storage.chat.append(worldId, {
        ...(id === undefined ? {} : { id }),
        sessionId: sessionId ?? worldId,
        role,
        text,
        ...(addressed === undefined ? {} : { addressed }),
        ...(suggestions === undefined ? {} : { suggestions }),
        ...(createdAt === undefined ? {} : { createdAt })
      })
    } catch (error: unknown) {
      if (error instanceof StorageScopeError && error.message.includes('belongs to world')) {
        throw new ChatServiceError(
          'chat-conflict',
          'Идентификатор сообщения уже занят в другом мире.',
          { cause: error }
        )
      }
      throw this.mapStorageError(error, 'Не удалось добавить сообщение.')
    }
  }

  private findMessage(worldId: WorldId, messageId: string): ChatMessage | null {
    try {
      const found = this.storage.chat
        .list(worldId)
        .find((message) => message.id === messageId)
      return found === undefined ? null : this.parseMessage(found)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать сообщение.')
    }
  }

  private readLatestSeq(worldId: WorldId): number {
    try {
      return this.storage.chat.latestSeq(worldId)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать номер хода.')
    }
  }

  private readWorld(worldId: WorldId, context: string): World {
    const id = requireWorldId(worldId, context)
    let world
    try {
      world = this.storage.worlds.get(id)
    } catch (error: unknown) {
      throw this.mapStorageError(error, 'Не удалось прочитать мир.')
    }
    if (world === null || world.status === 'deleted') {
      throw new ChatServiceError('world-not-found', 'Мир не найден.')
    }
    return world
  }

  /** Reads (history, recap, export) stay available for archived/ended worlds. */
  private assertReadableWorld(worldId: WorldId): WorldId {
    return this.readWorld(worldId, 'chatService').id
  }

  /**
   * New messages exist only while the world is in normal play. `ending` stops
   * the chat together with AI; archive and end keep history readable only.
   */
  private assertChatWritable(worldId: WorldId): WorldId {
    const world = this.readWorld(worldId, 'chatService')
    if (world.status === 'archived') {
      throw new ChatServiceError('world-archived', 'Мир архивирован: новые сообщения недоступны.')
    }
    if (world.status === 'ending') {
      throw new ChatServiceError('world-ending', 'Мир завершается: чат остановлен.')
    }
    if (world.status === 'ended') {
      throw new ChatServiceError('world-ended', 'Мир завершён: новые сообщения недоступны.')
    }
    return world.id
  }

  /**
   * Recap, unlike chat, is written by the switch/death/ending flow, so it is
   * still allowed while the world is `ending`.
   */
  private assertRecapWritable(worldId: WorldId): WorldId {
    const world = this.readWorld(worldId, 'chatService')
    if (world.status === 'archived') {
      throw new ChatServiceError('world-archived', 'Мир архивирован: пересказ недоступен.')
    }
    if (world.status === 'ended') {
      throw new ChatServiceError('world-ended', 'Мир завершён: пересказ недоступен.')
    }
    return world.id
  }

  private parseMessage(message: ChatMessage): ChatMessage {
    // The repository already validates rows; this boundary guard catches a
    // cross-world projection before it can reach the renderer or a prompt.
    return ChatMessageSchema.parse(message)
  }

  private mapStorageError(
    error: unknown,
    fallback: string,
    context: 'chat' | 'recap' = 'chat'
  ): ChatServiceError {
    if (error instanceof ChatServiceError) {
      return error
    }
    if (error instanceof StorageScopeError) {
      return new ChatServiceError('world-not-found', 'Мир не найден.', { cause: error })
    }
    if (error instanceof StorageConflictError) {
      if (context === 'recap') {
        return new ChatServiceError(
          'recap-conflict',
          'Для этого хода уже существует другой пересказ.',
          { cause: error }
        )
      }
      if (error.message.includes('archived')) {
        return new ChatServiceError('world-archived', 'Мир архивирован.', { cause: error })
      }
      if (error.message.includes('has ended')) {
        return new ChatServiceError('world-ended', 'Мир завершён.', { cause: error })
      }
      if (error.message.includes('ending')) {
        return new ChatServiceError('world-ending', 'Мир завершается.', { cause: error })
      }
      return new ChatServiceError(
        'chat-conflict',
        'Сообщение конфликтует с существующей записью.',
        { cause: error }
      )
    }
    if (error instanceof StorageValidationError) {
      return new ChatServiceError(
        context === 'recap' ? 'invalid-recap-input' : 'invalid-chat-input',
        context === 'recap' ? 'Некорректный пересказ.' : 'Некорректное сообщение чата.',
        { cause: error }
      )
    }
    if (error instanceof StorageCorruptionError) {
      return new ChatServiceError('chat-state-invalid', 'Данные чата повреждены.', {
        cause: error
      })
    }
    return new ChatServiceError('storage-failed', fallback, { cause: error })
  }
}

/**
 * Deterministic recap text. It is a pure function of the persisted public
 * messages and `throughSeq`; the same input always produces the same string,
 * which is what makes `(worldId, throughSeq)` a safe idempotency key.
 *
 * Format:
 *
 *   Ходы 1–4.
 *   [1] Игрок: ...
 *   [2] Мастер: ...
 *
 * If the transcript exceeds the 400-token cap, the opening line and the newest
 * lines are kept with `…` marking the omitted middle. Whitespace is collapsed
 * so formatting noise cannot change the recap.
 */
function buildWorldRecapText(messages: readonly ChatMessage[], throughSeq: number): string {
  const visible = messages.filter((message) => message.seq <= throughSeq)
  if (visible.length === 0) {
    return ''
  }

  const full = collectRecapLines(visible, throughSeq, 0)
  if (full === null) {
    // Defensive: a world can technically contain whitespace-only rows. The
    // recap of a non-empty chat must still be non-empty.
    const first = visible[0]
    return first === undefined ? '' : `Ходы ${first.seq}–${throughSeq}.`
  }

  const header = `Ходы ${full.firstSeq}–${throughSeq}.`
  const fullText = [header, ...full.lines].join(RECAP_SEPARATOR)
  if (estimateTokens(fullText) <= CHAT_RECAP_MAX_TOKENS) {
    return fullText
  }

  // Compact every message first so one huge turn cannot crowd out the rest of
  // the history. The cap scales with the overall 400-token budget.
  const compact = collectRecapLines(visible, throughSeq, RECAP_LINE_TEXT_MAX_CHARS)
  const lines = compact?.lines ?? full.lines
  if (lines.length === 0) {
    return clipRecapText(header, CHAT_RECAP_MAX_CHARS)
  }

  const available = CHAT_RECAP_MAX_CHARS - header.length - RECAP_SEPARATOR.length
  if (available <= 0) {
    return clipRecapText(header, CHAT_RECAP_MAX_CHARS)
  }

  const first = lines[0]
  if (first === undefined) {
    return clipRecapText(header, CHAT_RECAP_MAX_CHARS)
  }

  // A single message has no middle to omit; keep it on one body line.
  if (lines.length === 1) {
    const single = clipRecapText(first, available)
    return clipRecapText(`${header}${RECAP_SEPARATOR}${single}`, CHAT_RECAP_MAX_CHARS)
  }

  const markerCost = RECAP_ELLIPSIS.length + RECAP_SEPARATOR.length
  const headBudget = Math.max(0, Math.floor((available - markerCost) * 0.4))
  const head = clipRecapText(first, headBudget)
  const headCost = head.length === 0 ? 0 : head.length + RECAP_SEPARATOR.length
  const tailBudget = Math.max(0, available - markerCost - headCost)

  const tail: string[] = []
  let tailCost = 0
  for (let index = lines.length - 1; index >= 1; index -= 1) {
    const line = lines[index]
    if (line === undefined) {
      continue
    }
    const cost = line.length + RECAP_SEPARATOR.length
    if (tailCost + cost > tailBudget) {
      break
    }
    tail.unshift(line)
    tailCost += cost
  }

  const body: string[] = []
  if (head.length > 0) {
    body.push(head)
  }
  body.push(RECAP_ELLIPSIS)
  if (tail.length > 0) {
    body.push(...tail)
  }

  return clipRecapText(
    `${header}${RECAP_SEPARATOR}${body.join(RECAP_SEPARATOR)}`,
    CHAT_RECAP_MAX_CHARS
  )
}

interface RecapLines {
  firstSeq: number
  lines: string[]
}

function collectRecapLines(
  messages: readonly ChatMessage[],
  throughSeq: number,
  textLimit: number
): RecapLines | null {
  const lines: string[] = []
  let firstSeq: number | null = null

  for (const message of messages) {
    if (message.seq > throughSeq) {
      break
    }
    let text = normalizeRecapText(message.text)
    if (text.length === 0) {
      continue
    }
    if (textLimit > 0) {
      text = clipRecapText(text, textLimit)
    }
    if (firstSeq === null) {
      firstSeq = message.seq
    }
    lines.push(`[${message.seq}] ${RECAP_ROLE_LABELS[message.role]}: ${text}`)
  }

  if (firstSeq === null || lines.length === 0) {
    return null
  }
  return { firstSeq, lines }
}

function normalizeRecapText(text: string): string {
  return text.replace(/\s+/gu, ' ').trim()
}

function clipRecapText(value: string, maxChars: number): string {
  if (maxChars <= 0) {
    return ''
  }
  if (value.length <= maxChars) {
    return value
  }
  if (maxChars === 1) {
    return RECAP_ELLIPSIS
  }
  return `${value.slice(0, maxChars - 1).trimEnd()}${RECAP_ELLIPSIS}`
}

function requireWorldId(value: unknown, context: string): WorldId {
  const parsed = WorldIdSchema.safeParse(value)
  if (!parsed.success) {
    throw new ChatServiceError(
      'invalid-world-id',
      `${context}: некорректный идентификатор мира.`
    )
  }
  return parsed.data
}
