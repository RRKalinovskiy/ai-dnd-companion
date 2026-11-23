import { z } from 'zod'

import {
  ChatMessageSchema,
  ChatRoleSchema,
  type ChatMessage,
  type WorldRecap
} from './world'

/**
 * World-scoped chat IPC contract (W4.3 integration).
 *
 * Every request is strict: the renderer never sends `worldId`. Main resolves
 * the active world from `CampaignService` and scopes both the service call and
 * the response to that id, so a renderer cannot read or write another world's
 * chat by passing an id.
 */

/** Default number of messages loaded into the chat panel. */
export const CHAT_LOAD_DEFAULT_LIMIT = 200

/** Upper bound for one load/page request; the UI never needs more. */
export const CHAT_LOAD_MAX_LIMIT = 500

const ChatLimitSchema = z.number().int().min(1).max(CHAT_LOAD_MAX_LIMIT)

export const ChatLoadRequestSchema = z
  .object({
    limit: ChatLimitSchema.optional()
  })
  .strict()
export type ChatLoadRequest = z.infer<typeof ChatLoadRequestSchema>

export const ChatPageRequestSchema = z
  .object({
    /** Only messages with `seq < beforeSeq` are returned. */
    beforeSeq: z.number().int().min(0).optional(),
    limit: ChatLimitSchema.optional()
  })
  .strict()
export type ChatPageRequest = z.infer<typeof ChatPageRequestSchema>

/**
 * One optimistic message from the renderer. `id` is generated locally once and
 * reused on retry, so the storage layer's idempotency key is stable.
 */
export const ChatAppendRequestSchema = z
  .object({
    id: z.string().min(1).max(100),
    role: ChatRoleSchema,
    text: z.string().trim().min(1).max(4000),
    sessionId: z.string().min(1).max(100).optional(),
    addressed: z.array(z.string().trim().min(1).max(100)).max(8).optional(),
    suggestions: z.array(z.string().trim().min(1).max(200)).max(3).optional()
  })
  .strict()
export type ChatAppendRequest = z.infer<typeof ChatAppendRequestSchema>

/** `chat:recap` takes no arguments; extra fields are rejected. */
export const ChatRecapRequestSchema = z.object({}).strict()
export type ChatRecapRequest = z.infer<typeof ChatRecapRequestSchema>

/** Preload surface exposed as `window.dnd.chat`. */
export interface ChatApi {
  /** Latest messages for the active world, ascending `seq`. */
  load(request?: ChatLoadRequest): Promise<ChatMessage[]>
  /** Persists one message; repeating `id` returns the stored row. */
  append(request: ChatAppendRequest): Promise<ChatMessage>
  /** One older page for the active world, ascending `seq`. */
  page(request?: ChatPageRequest): Promise<ChatMessage[]>
  /** Latest recap of the active world, or `null`. */
  recap(): Promise<WorldRecap | null>
}

/**
 * Stable, renderer-safe chat failure codes. Main never exposes storage
 * bodies, SQL, provider payloads or secrets through these errors.
 */
export type ChatIpcErrorCode =
  | 'no-active-world'
  | 'invalid-chat-input'
  | 'invalid-chat-response'
  | 'chat-state-invalid'
  | 'world-not-found'
  | 'world-archived'
  | 'world-ending'
  | 'world-ended'
  | 'chat-conflict'
  | 'storage-failed'
  | 'chat-failed'

/** Typed main-side chat failure; only `message` crosses the IPC bridge. */
export class ChatIpcError extends Error {
  readonly code: ChatIpcErrorCode

  constructor(code: ChatIpcErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ChatIpcError'
    this.code = code
  }
}

/** Response shape used by main to validate history before it crosses IPC. */
export const ChatMessageListSchema = z.array(ChatMessageSchema)
