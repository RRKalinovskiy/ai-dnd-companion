import { z } from 'zod'

import {
  AiNarrationResponseSchema,
  type AiConnectionTest,
  type AiNarrationRequest,
  type AiNarrationResponse,
  type AiSettings,
  type AiUsage
} from './contracts'

/**
 * Provider boundary. The main process creates a provider from settings plus
 * an API key loaded from safeStorage. The renderer never sees the key.
 */
export interface AiProvider {
  testConnection(): Promise<AiConnectionTest>
  narrate(request: AiNarrationRequest): Promise<AiNarrationResponse>
  /**
   * Raw director completion. Returns the assistant content and usage without a
   * second envelope: `AiDirectorService` parses and validates the frozen
   * `AiDirectorResponse` exactly once.
   */
  completeDirector(request: AiDirectorCompletionRequest): Promise<AiDirectorCompletion>
  /**
   * Plain-text completion for short host-owned prose (for example a world
   * introduction). Optional so existing test doubles and older providers stay
   * valid; callers must fall back when it is absent.
   */
  completeText?(request: AiTextCompletionRequest): Promise<AiTextCompletion>
}

export type AiProviderFactory = (settings: AiSettings, apiKey: string) => AiProvider

/**
 * Host-built director prompt. The renderer never supplies any of these fields:
 * the system prefix comes from the world/campaign compiler and the user prompt
 * from the main-owned director context builder.
 */
export const AiDirectorCompletionRequestSchema = z
  .object({
    systemPrompt: z.string().min(1).max(8000),
    userPrompt: z.string().min(1).max(30_000),
    maxOutputTokens: z.number().int().min(1).max(4000).optional(),
    /** Host-only sampling override; used by the single JSON repair retry. */
    temperature: z.number().min(0).max(2).optional()
  })
  .strict()
export type AiDirectorCompletionRequest = z.infer<typeof AiDirectorCompletionRequestSchema>

export interface AiDirectorCompletion {
  /** Raw assistant content, still unvalidated by the director validator. */
  raw: string
  usage?: AiUsage
}

/**
 * Host-built plain-text completion request. Like the director request, every
 * prompt field is compiled in main: the renderer never supplies a system
 * prompt and never receives the raw provider response.
 */
export const AiTextCompletionRequestSchema = z
  .object({
    systemPrompt: z.string().min(1).max(8000),
    userPrompt: z.string().min(1).max(30_000),
    maxOutputTokens: z.number().int().min(1).max(4000).optional(),
    temperature: z.number().min(0).max(2).optional()
  })
  .strict()
export type AiTextCompletionRequest = z.infer<typeof AiTextCompletionRequestSchema>

export interface AiTextCompletion {
  /** Assistant content without a JSON envelope or markdown fences. */
  text: string
  usage?: AiUsage
}

export const DirectorProposalKindSchema = z.enum(['encounter', 'trade', 'successor'])
export type DirectorProposalKind = z.infer<typeof DirectorProposalKindSchema>

/** The successor card opens the player-owned dialog; it never creates a hero. */
export const DirectorProposalActionSchema = z
  .object({
    type: z.literal('successor')
  })
  .strict()
export type DirectorProposalAction = z.infer<typeof DirectorProposalActionSchema>

/**
 * Safe renderer projection of a pending proposal. Receipts, policies, seq and
 * scene stay in main; the renderer needs only enough to draw the confirm card.
 */
export const DirectorProposalViewSchema = z
  .object({
    proposalId: z.string().min(1).max(120),
    kind: DirectorProposalKindSchema,
    title: z.string().min(1).max(200),
    encounterId: z.string().min(1).max(100).optional(),
    merchantId: z.string().min(1).max(100).optional(),
    action: DirectorProposalActionSchema.optional(),
    expiresAt: z.string().datetime()
  })
  .strict()
export type DirectorProposalView = z.infer<typeof DirectorProposalViewSchema>

/**
 * `ai:director-turn` response: the narration projection plus a proposal card
 * projection. Raw directives, receipts and policy codes never cross the IPC.
 */
export const DirectorTurnResponseSchema = AiNarrationResponseSchema.extend({
  proposal: DirectorProposalViewSchema.nullable()
})
export type DirectorTurnResponse = z.infer<typeof DirectorTurnResponseSchema>

export const DirectorConfirmDecisionSchema = z.enum(['confirm', 'decline'])
export type DirectorConfirmDecision = z.infer<typeof DirectorConfirmDecisionSchema>

export const DirectorConfirmRequestSchema = z
  .object({
    proposalId: z.string().min(1).max(120),
    decision: DirectorConfirmDecisionSchema
  })
  .strict()
export type DirectorConfirmRequest = z.infer<typeof DirectorConfirmRequestSchema>

export const DirectorConfirmStatusSchema = z.enum([
  'confirmed',
  'declined',
  'stale',
  'unknown',
  'rejected'
])
export type DirectorConfirmStatus = z.infer<typeof DirectorConfirmStatusSchema>

/** Safe confirm/decline result; no raw envelope, receipts or snapshot. */
export const DirectorConfirmResponseSchema = z
  .object({
    ok: z.boolean(),
    decision: DirectorConfirmDecisionSchema,
    applied: z.number().int().min(0),
    status: DirectorConfirmStatusSchema,
    message: z.string().max(300).optional()
  })
  .strict()
export type DirectorConfirmResponse = z.infer<typeof DirectorConfirmResponseSchema>
